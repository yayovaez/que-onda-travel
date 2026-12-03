import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]!));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const payload = await req.json();
    const bookingId = payload?.booking_id;
    const event = payload?.event;
    const targetStatus = payload?.status;
    const isDesignTest = payload?.mode === "design_test";

    if (!isDesignTest && (typeof bookingId !== "string" || event !== "status_changed" || targetStatus !== "confirmed")) {
      return new Response(JSON.stringify({ ok: true, ignored: true, reason: "Only confirmed bookings send customer email" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const brevoApiKey = Deno.env.get("BREVO_API_KEY");
    if (!supabaseUrl || !serviceRoleKey || !brevoApiKey) {
      console.error("Missing required environment configuration");
      return new Response("Email service is not configured", { status: 503, headers: corsHeaders });
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const authHeader = req.headers.get("Authorization") || "";
    const accessToken = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!accessToken) {
      return new Response("Unauthorized", { status: 401, headers: corsHeaders });
    }
    if (accessToken !== serviceRoleKey) {
      const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
      if (authError || authData.user?.email?.toLowerCase() !== "yairnarvaez58@gmail.com") {
        return new Response("Forbidden", { status: 403, headers: corsHeaders });
      }
    }
    let booking: any;
    if (isDesignTest) {
      booking = {
        id: "design-preview-only",
        customer_name: "Yair",
        customer_email: "yairnarvaez58@gmail.com",
        customer_phone: "",
        service: "Private transfer",
        trip_type: "one_way",
        vehicle: "Volkswagen Tiguan",
        distance_km: 32,
        pickup: "Los Cabos International Airport (SJD)",
        destination: "Hotel in Cabo San Lucas",
        travel_date: "2026-12-10",
        travel_time: "10:30",
        passengers: 2,
        estimated_total_mxn: 1250,
        status: "confirmed",
        payment_status: "paid",
        payment_method: "mercadopago",
        preferred_language: payload?.language === "en" ? "en" : "es"
      };
    } else {
      const { data, error } = await supabase
        .from("booking_requests")
        .select("id, customer_name, customer_email, customer_phone, service, trip_type, vehicle, distance_km, pickup, destination, travel_date, travel_time, passengers, estimated_total_mxn, status, payment_status, payment_method, preferred_language")
        .eq("id", bookingId)
        .maybeSingle();
      if (error) throw error;
      booking = data;
      if (!booking || !booking.customer_email || booking.status !== "confirmed") {
        return new Response(JSON.stringify({ ok: true, ignored: true, reason: "Confirmed booking or customer email not found" }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
    }

    const language = (isDesignTest ? (payload?.language === "en" ? "en" : "es") : String(booking.preferred_language || "es").toLowerCase() === "en" ? "en" : "es");
    const isEnglish = language === "en";
    let usdAmount: number | null = null;
    let mxnPerUsd: number | null = null;
    if (booking.estimated_total_mxn != null) {
      try {
        const fxResponse = await fetch("https://hubfiscal.mx/api/v1/public/fx/today");
        if (fxResponse.ok) {
          const fxData = await fxResponse.json();
          const rate = Number(fxData?.rate);
          if (Number.isFinite(rate) && rate > 1) {
            mxnPerUsd = rate - 1;
            usdAmount = Number(booking.estimated_total_mxn) / mxnPerUsd;
          }
        }
      } catch (fxError) { console.warn("USD reference rate unavailable:", fxError); }
    }
    const eventKey = "status_confirmed";
    const sender = { name: "Qué Onda Travel", email: "yairnarvaez58@gmail.com" };
    const customer = String(booking.customer_email).trim();
    const name = escapeHtml(booking.customer_name || "viajero");
    const airportPattern = /\b(aeropuerto|airport|sjd|san jos[eé] del cabo international)\b/i;
    const airportPickup = airportPattern.test(String(booking.pickup || ""));
    const airportDestination = airportPattern.test(String(booking.destination || ""));
    // Only trips ending at SJD receive the farewell message. Airport arrivals keep the existing confirmation.
    const farewellTrip = airportDestination;
    const airportTrip = airportPickup || airportDestination;
    const detailLabels = isEnglish ? ["Vehicle", "Pickup location", "Destination", "Date", "Time", "Passengers", "Estimated fare"] : ["Vehículo", "Lugar de recogida", "Destino", "Fecha", "Hora", "Pasajeros", "Tarifa estimada"];
    const details = [
      [detailLabels[0], booking.vehicle], [detailLabels[1], booking.pickup],
      [detailLabels[2], booking.destination], [detailLabels[3], booking.travel_date], [detailLabels[4], booking.travel_time],
      [detailLabels[5], booking.passengers], [detailLabels[6], booking.estimated_total_mxn == null ? null : (usdAmount != null ? (isEnglish ? "$" + usdAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " USD (approx.) · $" + Number(booking.estimated_total_mxn).toLocaleString("en-US") + " MXN" : "$" + Number(booking.estimated_total_mxn).toLocaleString("en-US") + " MXN · aprox. $" + usdAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " USD") : "$" + Number(booking.estimated_total_mxn).toLocaleString("en-US") + " MXN")]
    ].filter((item) => item[1] !== null && item[1] !== undefined && item[1] !== "")
      .map(([label, value]) => `<tr><td style="padding:12px 14px;border-bottom:1px solid #E6D8C2;color:#819087;font-size:12px;width:40%;">${escapeHtml(label)}</td><td style="padding:12px 14px;border-bottom:1px solid #E6D8C2;color:${label === detailLabels[6] ? "#0B7468" : "#104A43"};font-size:${label === detailLabels[6] ? "17px" : "14px"};font-weight:700;">${escapeHtml(value)}</td></tr>`).join("");
    const heading = isEnglish ? (farewellTrip ? "Thank You for Traveling with Qué Onda Travel!" : "Your transfer is confirmed!") : "¡Tu traslado está confirmado!";
    const intro = isEnglish
      ? (farewellTrip ? `Thank you, ${name}, for choosing Qué Onda Travel. It was our pleasure to be part of your experience in Los Cabos and to accompany you on your farewell journey. We hope you had an unforgettable stay and that we have the pleasure of welcoming you back very soon. Have a safe flight!` : `Hello ${name}, welcome to Los Cabos! Thank you for choosing Qué Onda Travel. Your transfer is confirmed, and we are delighted to be part of your experience. Your assigned driver will contact you to coordinate the details and provide excellent service.`)
      : `Hola ${name}, ¡bienvenido(a) a Los Cabos! Muchas gracias por elegir Qué Onda Travel. Tu traslado está confirmado y estamos felices de acompañarte en esta experiencia. Nuestro conductor asignado se pondrá en contacto contigo para coordinar los detalles y brindarte un servicio excelente.`;
    const isPaidOnline = booking.payment_status === "paid";
    const paymentNote = isEnglish ? (isPaidOnline ? "<strong>Payment:</strong> Paid securely online with Mercado Pago." : "<strong>Payment:</strong> Please pay your driver in cash at the end of the ride.") : (isPaidOnline ? "<strong>Forma de pago:</strong> Pago recibido de forma segura con Mercado Pago." : "<strong>Forma de pago:</strong> El servicio se paga en efectivo al llegar a tu destino.");
    const airportNote = isEnglish
      ? (airportPickup ? "<strong>Welcome to Los Cabos!</strong> We will meet you in the airport parking area, right in front of the terminal. Your assigned driver will contact you to coordinate the meeting." : airportDestination ? "<strong>For your airport departure:</strong> We will meet in the parking area, right in front of the terminal. Your driver will contact you to coordinate the pickup." : "<strong>Your assigned driver</strong> will contact you to coordinate the service and make your trip comfortable.")
      : (airportPickup ? "<strong>¡Bienvenido(a) a Los Cabos!</strong> A tu llegada, nos vemos en el área de estacionamiento (parking), frente a la terminal. El conductor asignado a tu servicio se pondrá en contacto contigo para coordinar el encuentro y cuidar cada detalle." : airportDestination ? "<strong>Para tu traslado al aeropuerto:</strong> Nos encontraremos en el estacionamiento (parking), frente a la terminal. Tu conductor se pondrá en contacto contigo para coordinar la salida." : "<strong>Tu conductor asignado</strong> se pondrá en contacto contigo para coordinar el servicio y cuidar cada detalle de tu experiencia.");
    const notice = paymentNote + "<br><br>" + airportNote;
    const statusLabel = isEnglish ? (farewellTrip ? "THANK YOU FOR TRAVELING WITH US" : "TRANSFER CONFIRMED") : "SERVICIO CONFIRMADO";
    const subject = isEnglish ? (farewellTrip ? "Thank You for Traveling with Qué Onda Travel!" : "Your transfer is confirmed! | Qué Onda Travel") : "¡Tu traslado está confirmado! | Qué Onda Travel";
    const detailHeading = isEnglish ? "🚘　Your transfer details" : "🚘　Detalles de tu traslado";
    const closingHeading = isEnglish ? (farewellTrip ? "We hope to welcome you back soon!" : "See you soon in Los Cabos!") : "¡Nos vemos pronto en Los Cabos!";
    const contactLabel = isEnglish ? "Contact Qué Onda Travel　→" : "Contactar a Qué Onda Travel　→";
    const whatsappMessage = isEnglish
      ? "Hello, Qué Onda Travel! 👋🌴 I’m so excited! 🎉 I understand you’ve received my reservation. Thank you so much for choosing Qué Onda Travel and letting us be part of your Los Cabos experience! ☀️🚘 I can’t wait for the trip!"
      : "¡Hola, Qué Onda Travel! 👋🌴 ¡Qué emoción! 🎉 Entiendo que ya recibieron mi reservación. Muchísimas gracias por elegir Qué Onda Travel y permitirnos ser parte de mi experiencia en Los Cabos. ☀️🚘 ¡Estoy muy feliz por este viaje!";
    const whatsappUrl = "https://wa.me/16395255179?text=" + encodeURIComponent(whatsappMessage);
    const supportLine = isEnglish ? (farewellTrip ? "If you need anything, we are here to help. Have a safe flight!" : "We are here to help. See you soon in Los Cabos!") : "Estamos para ayudarte. ¡Nos vemos pronto en Los Cabos!";
    const serviceLabel = isEnglish ? "Private transportation in Los Cabos, Mexico" : "Traslados privados en Los Cabos, México";
    const preheader = isEnglish ? (farewellTrip ? "Thank you for letting Qué Onda Travel be part of your Los Cabos experience. Have a safe flight!" : "Your transfer in Los Cabos is confirmed. Thank you for choosing Qué Onda Travel.") : "Tu traslado en Los Cabos está confirmado. Gracias por elegir Qué Onda Travel.";
    const htmlContent = `<!doctype html>
<html lang="${isEnglish ? "en" : "es"}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>Qué Onda Travel</title></head>
<body style="margin:0;padding:0;background:#FBF7EF;font-family:'Avenir Next',Avenir,'Helvetica Neue',Arial,sans-serif;color:#183D38;">
<div style="display:none;font-size:1px;color:#FBF7EF;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${preheader}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#FBF7EF;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="620" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;background:#FFFCF6;border-collapse:separate;border-spacing:0;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(23,79,84,.08);">
<tr><td colspan="4" style="height:5px;background:#0B7468;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td colspan="4" align="center" style="padding:28px 22px 23px;background:#FFFCF6;">
<div style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:42px;line-height:1;font-weight:bold;letter-spacing:-1.4px;color:#104A43;">Qué Onda</div>
<div style="margin-top:7px;font-size:10px;line-height:1.3;font-weight:bold;letter-spacing:8px;color:#E64D91;">TRAVEL</div>
<div style="margin-top:15px;font-size:10px;line-height:1.4;font-weight:bold;letter-spacing:2.4px;color:#718078;">LOS CABOS · BAJA CALIFORNIA SUR</div>
</td></tr>
<tr><td colspan="4" style="padding:0;background:#104A43;"><img src="https://images.pexels.com/photos/11128188/pexels-photo-11128188.jpeg?auto=compress&amp;cs=tinysrgb&amp;w=1200" width="620" alt="${farewellTrip ? "The Arch of Cabo San Lucas, Baja California Sur" : "El Arco de Cabo San Lucas, Baja California Sur"}" style="display:block;width:100%;max-width:620px;height:auto;border:0;outline:none;"></td></tr>
<tr><td colspan="4" align="center" style="padding:30px 30px 12px;background:#FFFCF6;">
<div style="display:inline-block;padding:8px 15px;border:1px solid #D7C6A4;border-radius:30px;background:#EEF5EB;color:#0B7468;font-size:10px;line-height:1.2;font-weight:bold;letter-spacing:1.6px;">✓ &nbsp;${statusLabel}</div>
<h1 style="margin:20px 0 12px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:36px;line-height:1.16;font-weight:normal;color:#104A43;">${heading}</h1>
<div style="width:54px;height:3px;margin:0 auto 17px;background:#E64D91;border-radius:3px;"></div>
<p style="margin:0 auto;max-width:490px;font-size:15px;line-height:1.8;color:#5D716A;">${intro}</p>
</td></tr>
<tr><td colspan="4" style="padding:25px 26px 8px;background:#FFFCF6;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border:1px solid #E6D8C2;border-radius:13px;border-collapse:separate;border-spacing:0;background:#FFFCF6;overflow:hidden;">
<tr><td colspan="2" style="padding:19px 19px 13px;background:#F5EBDD;border-bottom:1px solid #E6D8C2;"><div style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:23px;line-height:1.3;color:#104A43;">${detailHeading}</div><div style="margin-top:4px;font-size:10px;letter-spacing:1.5px;color:#819087;">QUÉ ONDA TRAVEL · LOS CABOS</div></td></tr>
${details}</table></td></tr>
<tr><td colspan="4" style="padding:17px 26px 8px;background:#FFFCF6;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#F1F5EA;border:1px solid #D8DFC9;border-radius:12px;border-collapse:separate;border-spacing:0;"><tr><td style="padding:17px 18px;font-size:13px;line-height:1.8;color:#36534B;">${notice}</td></tr></table></td></tr>
<tr><td colspan="4" align="center" style="padding:27px 26px 30px;background:#FFFCF6;">
<p style="margin:0 0 18px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:25px;line-height:1.35;color:#104A43;">${closingHeading}</p>
<a href="${whatsappUrl}" style="display:inline-block;padding:14px 25px;border-radius:28px;background:#0B7468;color:#FFFCF6;text-decoration:none;font-size:13px;line-height:1.2;font-weight:bold;letter-spacing:.3px;">${contactLabel}</a>
<p style="margin:17px 0 0;font-size:12px;line-height:1.7;color:#718078;">${supportLine}</p>
<div style="margin-top:20px;font-family:Georgia,'Times New Roman',serif;font-size:17px;font-style:italic;color:#104A43;">${isEnglish ? "Warm regards," : "Con cariño,"}</div>
<div style="margin-top:4px;font-size:13px;font-weight:bold;letter-spacing:.4px;color:#E64D91;">${isEnglish ? "The Qué Onda Travel Team" : "Equipo Qué Onda Travel"}</div>
</td></tr>
<tr><td colspan="4" align="center" style="padding:22px 18px;background:#104A43;color:#FFFCF6;"><div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;font-weight:bold;">Qué Onda Travel</div><div style="margin-top:7px;font-size:10px;letter-spacing:1.5px;color:#E2EEE5;">${serviceLabel}</div><div style="margin-top:12px;font-size:9px;letter-spacing:2px;color:#E5C783;">YOUR JOURNEY, OUR PLEASURE</div></td></tr>
<tr><td style="height:4px;background:#E64D91;font-size:0;line-height:0;">&nbsp;</td><td style="height:4px;background:#0B7468;font-size:0;line-height:0;">&nbsp;</td><td style="height:4px;background:#D8B978;font-size:0;line-height:0;">&nbsp;</td><td style="height:4px;background:#0B7468;font-size:0;line-height:0;">&nbsp;</td></tr>
</table></td></tr></table></body></html>`;
    const fareText = booking.estimated_total_mxn == null ? "" : (usdAmount != null ? (isEnglish ? `Estimated fare: ${usdAmount.toFixed(2)} USD (approx.) · ${Number(booking.estimated_total_mxn).toLocaleString("en-US")} MXN` : `Tarifa estimada: ${Number(booking.estimated_total_mxn).toLocaleString("en-US")} MXN · aprox. ${usdAmount.toFixed(2)} USD`) : (isEnglish ? `Estimated fare: ${Number(booking.estimated_total_mxn).toLocaleString("en-US")} MXN` : `Tarifa estimada: ${Number(booking.estimated_total_mxn).toLocaleString("en-US")} MXN`));
    const textContent = isEnglish
      ? `${heading}\n\n${intro}\n\n${paymentNote.replace(/<[^>]*>/g, "")}\n\n${airportNote.replace(/<[^>]*>/g, "")}\n\nYour trip:\n${booking.pickup || ""} → ${booking.destination || ""}\nDate: ${booking.travel_date || ""} · Time: ${booking.travel_time || ""}\nVehicle: ${booking.vehicle || ""} · Passengers: ${booking.passengers || ""}\n${fareText}\n\nQué Onda Travel · Los Cabos, Mexico`
      : `${heading}\n\n${intro}\n\n${paymentNote.replace(/<[^>]*>/g, "")}\n\n${airportNote.replace(/<[^>]*>/g, "")}\n\nTu viaje:\n${booking.pickup || ""} → ${booking.destination || ""}\nFecha: ${booking.travel_date || ""} · Hora: ${booking.travel_time || ""}\nVehículo: ${booking.vehicle || ""} · Pasajeros: ${booking.passengers || ""}\n${fareText}\n\nQué Onda Travel · Los Cabos, México`;
    async function send(to: string, mailSubject: string, html: string, textBody: string) {
      const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": brevoApiKey, "Content-Type": "application/json", "accept": "application/json" },
        body: JSON.stringify({ sender, to: [{ email: to }], subject: mailSubject, htmlContent: html, textContent: textBody })
      });
      const body = await response.text();
      if (!response.ok) throw new Error(`Brevo API ${response.status}: ${body.slice(0, 500)}`);
      return body;
    }

    if (isDesignTest) {
      const testRecipient = "yairnarvaez58@gmail.com";
      const providerResponse = await send(testRecipient, "[PRUEBA DE DISEÑO] " + subject, htmlContent, textContent);
      return new Response(JSON.stringify({ ok: true, test: true, sentTo: testRecipient, language, providerResponse }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const { data: claimed, error: claimError } = await supabase
      .from("booking_email_log")
      .insert({ booking_id: bookingId, event: eventKey, recipient: customer, status: "sending" })
      .select("id")
      .maybeSingle();

    let emailLogId = claimed?.id;
    if (claimError?.code === "23505") {
      const { data: existing, error: existingError } = await supabase
        .from("booking_email_log")
        .select("id,status")
        .eq("booking_id", bookingId)
        .eq("event", eventKey)
        .eq("recipient", customer)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existing?.status === "sent" || existing?.status === "sending") {
        return new Response(JSON.stringify({ ok: true, alreadyProcessed: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (existing?.status === "failed") {
        const { error: retryError } = await supabase.from("booking_email_log").update({ status: "sending", provider_response: null }).eq("id", existing.id);
        if (retryError) throw retryError;
        emailLogId = existing.id;
      }
    } else if (claimError) {
      throw claimError;
    }
    if (!emailLogId) throw new Error("Could not claim email delivery");

    try {
      const providerResponse = await send(customer, subject, htmlContent, textContent);
      await supabase.from("booking_email_log").update({ status: "sent", provider_response: providerResponse }).eq("id", emailLogId);
    } catch (sendError) {
      await supabase.from("booking_email_log").update({ status: "failed", provider_response: String(sendError) }).eq("id", emailLogId);
      throw sendError;
    }

    if (event === "new_request") {
      try {
        await send("yairnarvaez58@gmail.com", "Nueva solicitud de reservación | Qué Onda Travel", htmlContent, textContent);
      } catch (adminError) {
        console.error("Admin notification failed:", adminError);
      }
    }

    return new Response(JSON.stringify({ ok: true, sent: true, event: eventKey }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  } catch (error) {
    console.error("send-booking-email:", error);
    return new Response("Email delivery failed", { status: 500, headers: corsHeaders });
  }
});