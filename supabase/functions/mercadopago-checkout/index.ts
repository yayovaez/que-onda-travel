const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const accessToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!accessToken || !supabaseUrl || !serviceKey) return json({ error: "Payment service is not configured" }, 503);

    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.1");
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    async function sendBookingConfirmationEmail(bookingId: string): Promise<boolean> {
      try {
        const response = await fetch(supabaseUrl + "/functions/v1/send-booking-email", {
          method: "POST",
          headers: { "Authorization": "Bearer " + serviceKey, "apikey": serviceKey, "Content-Type": "application/json" },
          body: JSON.stringify({ booking_id: bookingId, event: "status_changed", status: "confirmed" }),
        });
        const result = await response.json().catch(() => ({}));
        return response.ok && (result?.sent === true || result?.alreadyProcessed === true);
      } catch (error) {
        console.error("Automatic customer confirmation email failed", error);
        return false;
      }
    }

    const payload = await req.json();
    const action = String(payload?.action || "");

    if (action === "create" || action === "cash") {
      const language = String(payload?.preferred_language || "es").toLowerCase() === "en" ? "en" : "es";
      const name = String(payload?.customer_name || "").trim();
      const email = String(payload?.customer_email || "").trim().toLowerCase();
      // Require a real, email-verified customer session for every new booking or checkout.
      // The public anon key alone is not sufficient authentication.
      const authorization = req.headers.get("Authorization") || "";
      const bearerToken = authorization.match(/^Bearer\\s+(.+)$/i)?.[1] || "";
      if (!bearerToken) return json({ error: "Inicia sesión para continuar con tu reservación." }, 401);
      const { data: authData, error: authError } = await db.auth.getUser(bearerToken);
      const account = authData?.user;
      if (authError || !account) return json({ error: "Tu sesión no es válida. Inicia sesión nuevamente." }, 401);
      if (!account.email_confirmed_at) return json({ error: "Confirma tu correo electrónico antes de reservar." }, 403);
      if (!account.email || account.email.toLowerCase() !== email) {
        return json({ error: "El correo de la reservación debe coincidir con el de tu cuenta." }, 403);
      }
      const phone = String(payload?.customer_phone || "").trim();
      const vehicle = String(payload?.vehicle || "");
      const tripType = String(payload?.trip_type || "");
      const pickup = String(payload?.pickup || "").trim();
      const destination = String(payload?.destination || "").trim();
      const date = String(payload?.travel_date || "");
      const time = String(payload?.travel_time || "");
      const passengers = Number(payload?.passengers);
      const km = Number(payload?.distance_km);
      let returnUrl: URL | null = null;
      if (action === "create") {
        const returnRaw = String(payload?.return_url || "");
        try { returnUrl = new URL(returnRaw); } catch { return json({ error: "Return URL is invalid" }, 400); }
        if (returnUrl.protocol !== "https:" || returnUrl.hostname !== "yayovaez.github.io" ||
            !returnUrl.pathname.endsWith("/que-onda-travel/reservar.html")) return json({ error: "Return URL is not allowed" }, 400);
      }
      if (name.length < 2 || name.length > 100 || !validEmail(email) || phone.length < 7 || phone.length > 30 ||
          !["Jetta", "Atlas", "Tiguan"].includes(vehicle) ||
          !["Sencillo", "Redondo"].includes(tripType) || !pickup || pickup.length > 500 ||
          !destination || destination.length > 500 || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !/^\d{2}:\d{2}$/.test(time) || !Number.isInteger(passengers) || passengers < 1 || passengers > 20 ||
          !Number.isFinite(km) || km <= 0 || km > 2000) return json({ error: "Revisa los datos del viaje; hay información inválida." }, 400);
      const capacity: Record<string, number> = { Jetta: 4, Atlas: 5, Tiguan: 6 };
      if (passengers > capacity[vehicle]) return json({ error: "El vehículo seleccionado no tiene capacidad para ese grupo." }, 400);
      const requested = new Date(date + "T" + time + ":00-07:00");
      if (!Number.isFinite(requested.getTime()) || requested.getTime() <= Date.now()) return json({ error: "La fecha y hora del viaje deben ser futuras." }, 400);

      const airport = /\b(aeropuerto|airport|sjd)\b/i.test(pickup) || /\b(aeropuerto|airport|sjd)\b/i.test(destination);
      const minimumAdvanceHours = vehicle === "Atlas" || vehicle === "Tiguan" ? 4 : airport ? 2 : 0.75;
      if (requested.getTime() < Date.now() + minimumAdvanceHours * 3600000) return json({ error: "Este traslado requiere mínimo " + minimumAdvanceHours + " horas de anticipación." }, 400);
      // Airport fares: Jetta MXN 999, Atlas USD 99, Tiguan USD 59; USD is converted server-side.
      // Match the booking page's FX source and customer conversion rate.
      let usdMxnRate = 17.5;
      try {
        const fxResponse = await fetch("https://hubfiscal.mx/api/v1/public/fx/today");
        if (fxResponse.ok) {
          const fxData = await fxResponse.json();
          const publishedRate = Number(fxData?.rate);
          if (Number.isFinite(publishedRate) && publishedRate > 1) usdMxnRate = publishedRate - 1;
        }
      } catch (fxError) {
        console.warn("Using fallback FX rate for Atlas fare", fxError);
      }
      const airportRates: Record<string, number> = { Jetta: 999, Atlas: Math.round(99 * usdMxnRate), Tiguan: Math.round(59 * usdMxnRate) };
      const rates: Record<string, number> = { Jetta: 26, Atlas: 70, Tiguan: 75 };
      const multiplier = tripType === "Redondo" ? 2 : 1;
      const baseAmount = airport ? airportRates[vehicle] : Math.max(80, km * rates[vehicle]);
      const roundTripSubtotal = tripType === "Redondo" ? baseAmount * 2 : baseAmount;
      const amount = tripType === "Redondo" ? Math.round(roundTripSubtotal * 0.85) : Math.round(roundTripSubtotal);
      const distanceTotal = Math.round(km * multiplier * 10) / 10;

      if (action === "cash") {
        const { data: booking, error: bookingError } = await db.from("booking_requests").insert({
          customer_name: name,
          customer_email: email,
          customer_phone: phone,
          service: "Transporte privado",
          trip_type: tripType,
          vehicle,
          distance_km: distanceTotal,
          pickup,
          destination,
          travel_date: date,
          travel_time: time,
          passengers,
          estimated_total_mxn: amount,
          preferred_language: language,
          payment_method: "cash",
          payment_status: "unpaid",
          status: "pending",
        }).select("id").single();
        if (bookingError || !booking) throw bookingError || new Error("Could not create cash booking");
        return json({ ok: true, booking_id: booking.id, amount_mxn: amount });
      }

      const { data: session, error: sessionError } = await db.from("qot_checkout_sessions").insert({
        customer_name: name, customer_email: email, customer_phone: phone,
        service: "Transporte privado", trip_type: tripType, vehicle, distance_km: distanceTotal,
        pickup, destination, travel_date: date, travel_time: time, passengers, estimated_total_mxn: amount, preferred_language: language,
      }).select("id").single();
      if (sessionError || !session) throw sessionError || new Error("Could not create checkout session");

      // Use a short, clean callback URL. The original booking URL may contain
      // long Google Maps route parameters that Mercado Pago rejects as invalid return URLs.
      const returnBase = new URL(returnUrl!.origin + returnUrl!.pathname);
      const successUrl = new URL(returnBase.toString()); successUrl.searchParams.set("mp_return", "success"); successUrl.searchParams.set("session_id", session.id);
      const failureUrl = new URL(returnBase.toString()); failureUrl.searchParams.set("mp_return", "failure"); failureUrl.searchParams.set("session_id", session.id);
      const pendingUrl = new URL(returnBase.toString()); pendingUrl.searchParams.set("mp_return", "pending"); pendingUrl.searchParams.set("session_id", session.id);

      const orderBody = {
        type: "online",
        processing_mode: "manual",
        capture_mode: "automatic_async",
        total_amount: amount.toFixed(2),
        external_reference: session.id,
        description: "Transporte privado - Qué Onda Travel",
        payer: { email },
        items: [{ title: "Traslado privado " + vehicle + " · " + tripType, quantity: 1, unit_price: amount.toFixed(2), type: "travel", category_id: "travels" }],
        notification_url: supabaseUrl + "/functions/v1/mercadopago-webhook",
      config: { online: { success_url: successUrl.toString(), failure_url: failureUrl.toString(), pending_url: pendingUrl.toString(), auto_return: "approved" } },
      };
      const mpResponse = await fetch("https://api.mercadopago.com/v1/orders", {
        method: "POST",
        headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json", "X-Idempotency-Key": session.id },
        body: JSON.stringify(orderBody),
      });
      const order = await mpResponse.json();
      if (!mpResponse.ok || !order.id || !order.checkout_url) {
        await db.from("qot_checkout_sessions").update({ status: "failed" }).eq("id", session.id);
        console.error("Mercado Pago order creation failed", mpResponse.status, order);
        return json({ error: "No pudimos iniciar el pago con Mercado Pago. Revisa la configuración de credenciales." }, 502);
      }
      const { error: updateError } = await db.from("qot_checkout_sessions")
        .update({ mercadopago_order_id: order.id }).eq("id", session.id);
      if (updateError) throw updateError;
      return json({ checkout_url: order.checkout_url, order_id: order.id, session_id: session.id, amount_mxn: amount });
    }

    if (action === "verify") {
      const sessionId = String(payload?.session_id || "");
      if (!isUuid(sessionId)) return json({ error: "Sesión de pago inválida" }, 400);
      const { data: session, error: sessionError } = await db.from("qot_checkout_sessions")
        .select("*").eq("id", sessionId).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || !session.mercadopago_order_id) return json({ error: "No encontramos esta sesión de Mercado Pago." }, 404);
      if (session.booking_id && session.status === "paid") {
        const emailSent = await sendBookingConfirmationEmail(session.booking_id);
        return json({ ok: true, payment_status: "paid", booking_status: "confirmed", email_sent: emailSent, booking_id: session.booking_id, amount_mxn: session.estimated_total_mxn, trip: { customer_name: session.customer_name, pickup: session.pickup, destination: session.destination, travel_date: session.travel_date, travel_time: session.travel_time, passengers: session.passengers, vehicle: session.vehicle, preferred_language: session.preferred_language || "es" } });
      }
      if (session.status !== "created" || new Date(session.expires_at).getTime() < Date.now()) return json({ error: "La sesión de pago venció. Inicia una nueva reservación." }, 409);

      const mpResponse = await fetch("https://api.mercadopago.com/v1/orders/" + encodeURIComponent(session.mercadopago_order_id), {
        headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
      });
      const order = await mpResponse.json();
      if (!mpResponse.ok) {
        console.error("Mercado Pago order verification failed", mpResponse.status, order);
        return json({ error: "No pudimos verificar el estado del pago todavía." }, 502);
      }
      if (order.external_reference !== session.id || Number(order.total_amount) !== Number(session.estimated_total_mxn) || order.currency !== "MXN") {
        return json({ error: "Los datos del pago no coinciden con la reservación." }, 409);
      }
      if (order.status !== "processed" || order.status_detail !== "accredited") {
        return json({ ok: false, payment_status: order.status || "unknown", message: "Mercado Pago todavía no confirma el pago." });
      }
      const payments = order?.transactions?.payments || [];
      const paidPayment = payments.find((p: any) => p.status === "processed" && p.status_detail === "accredited" && Number(p.paid_amount || p.amount) === Number(session.estimated_total_mxn));
      if (!paidPayment) return json({ error: "El pago no aparece acreditado por el importe esperado." }, 409);

      const { data: completion, error: completionError } = await db.rpc("complete_qot_checkout_session", {
        p_session_id: sessionId,
        p_payment_id: String(paidPayment.id),
        p_order_id: session.mercadopago_order_id,
      });
      if (completionError) throw completionError;
      const completionRow = Array.isArray(completion) ? completion[0] : completion;
      if (!completionRow?.booking_id) throw new Error("Could not complete paid booking");
      const bookingId = completionRow.booking_id;
      if (completionRow.already_paid) {
        const emailSent = await sendBookingConfirmationEmail(bookingId);
        return json({ ok: true, payment_status: "paid", booking_status: "confirmed", email_sent: emailSent, booking_id: bookingId, amount_mxn: session.estimated_total_mxn, trip: { customer_name: session.customer_name, pickup: session.pickup, destination: session.destination, travel_date: session.travel_date, travel_time: session.travel_time, passengers: session.passengers, vehicle: session.vehicle } });
      }

      const emailSent = await sendBookingConfirmationEmail(bookingId);
      return json({ ok: true, payment_status: "paid", booking_status: "confirmed", email_sent: emailSent, booking_id: bookingId, amount_mxn: session.estimated_total_mxn, trip: { customer_name: session.customer_name, pickup: session.pickup, destination: session.destination, travel_date: session.travel_date, travel_time: session.travel_time, passengers: session.passengers, vehicle: session.vehicle } });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("mercadopago-checkout:", error);
    return json({ error: "No pudimos procesar el pago. Inténtalo de nuevo." }, 500);
  }
});