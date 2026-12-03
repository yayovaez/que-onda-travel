const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function paypalToken(base: string, clientId: string, secret: string) {
  const response = await fetch(base + "/v1/oauth2/token", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(clientId + ":" + secret), "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("PayPal authentication failed");
  return data.access_token as string;
}
const validEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const clientId = Deno.env.get("PAYPAL_CLIENT_ID");
    const secret = Deno.env.get("PAYPAL_CLIENT_SECRET");
    const mode = (Deno.env.get("PAYPAL_MODE") || "sandbox").toLowerCase();
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!clientId || !secret || !supabaseUrl || !serviceKey) return json({ error: "Payment service is not configured" }, 503);
    if (mode !== "sandbox" && mode !== "live") return json({ error: "Invalid PayPal mode" }, 500);

    const payload = await req.json();
    const action = payload?.action;
    if (action === "config") return json({ client_id: clientId, mode });

    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.1");
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const base = mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
    const token = await paypalToken(base, clientId, secret);

    if (action === "create") {
      const name = String(payload?.customer_name || "").trim();
      const email = String(payload?.customer_email || "").trim().toLowerCase();
      const phone = String(payload?.customer_phone || "").trim();
      const vehicle = String(payload?.vehicle || "");
      const tripType = String(payload?.trip_type || "");
      const pickup = String(payload?.pickup || "").trim();
      const destination = String(payload?.destination || "").trim();
      const date = String(payload?.travel_date || "");
      const time = String(payload?.travel_time || "");
      const passengers = Number(payload?.passengers);
      const km = Number(payload?.distance_km);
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

      const airportPattern = /\b(aeropuerto|airport|sjd)\b/i;
      const airport = airportPattern.test(pickup) || airportPattern.test(destination);
      const minimumAdvanceHours = vehicle === "Atlas" || vehicle === "Tiguan" ? 4 : airport ? 2 : 0.75;
      if (requested.getTime() < Date.now() + minimumAdvanceHours * 3600000) return json({ error: "Este traslado requiere mínimo " + minimumAdvanceHours + " horas de anticipación." }, 400);
      // Keep airport fares aligned with mercadopago-checkout: Jetta MXN 999,
      // Atlas USD 99 and Tiguan USD 59, converted server-side using the same FX source.
      let usdMxnRate = 17.5;
      try {
        const fxResponse = await fetch("https://hubfiscal.mx/api/v1/public/fx/today");
        if (fxResponse.ok) {
          const fxData = await fxResponse.json();
          const publishedRate = Number(fxData?.rate);
          if (Number.isFinite(publishedRate) && publishedRate > 1) usdMxnRate = publishedRate - 1;
        }
      } catch (fxError) {
        console.warn("Using fallback FX rate for airport fare", fxError);
      }
      const airportRates: Record<string, number> = {
        Jetta: 999,
        Atlas: Math.round(99 * usdMxnRate),
        Tiguan: Math.round(59 * usdMxnRate),
      };
      const rates: Record<string, number> = { Jetta: 26, Atlas: 70, Tiguan: 75 };
      const multiplier = tripType === "Redondo" ? 2 : 1;
      const subtotal = (airport ? airportRates[vehicle] : Math.max(80, km * rates[vehicle])) * multiplier;
      const amount = Math.round(tripType === "Redondo" ? subtotal * 0.85 : subtotal);
      const distanceTotal = Math.round(km * multiplier * 10) / 10;

      const { data: session, error: sessionError } = await db.from("qot_checkout_sessions").insert({
        customer_name: name, customer_email: email, customer_phone: phone,
        service: "Transporte privado", trip_type: tripType, vehicle, distance_km: distanceTotal,
        pickup, destination, travel_date: date, travel_time: time, passengers,
        estimated_total_mxn: amount,
      }).select("id").single();
      if (sessionError || !session) throw sessionError || new Error("Could not create checkout session");

      const response = await fetch(base + "/v2/checkout/orders", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "PayPal-Request-Id": "qot-" + session.id },
        body: JSON.stringify({
          intent: "CAPTURE",
          purchase_units: [{
            reference_id: session.id, custom_id: session.id,
            description: "Private transportation - Qué Onda Travel",
            amount: { currency_code: "MXN", value: amount.toFixed(2) },
          }],
          payment_source: { paypal: { experience_context: {
            brand_name: "Qué Onda Travel", shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW",
            return_url: "https://yayovaez.github.io/que-onda-travel/reservar.html",
            cancel_url: "https://yayovaez.github.io/que-onda-travel/reservar.html",
          } } },
        }),
      });
      const order = await response.json();
      if (!response.ok || !order.id) {
        await db.from("qot_checkout_sessions").update({ status: "failed" }).eq("id", session.id);
        console.error("PayPal create order failed", response.status, order);
        return json({ error: "No pudimos iniciar el pago con PayPal." }, 502);
      }
      const { error: updateError } = await db.from("qot_checkout_sessions").update({ paypal_order_id: order.id }).eq("id", session.id);
      if (updateError) throw updateError;
      return json({ order_id: order.id, session_id: session.id, amount_mxn: amount });
    }

    if (action === "capture") {
      const sessionId = String(payload?.session_id || "");
      const orderId = String(payload?.order_id || "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId) || !orderId) {
        return json({ error: "Datos de pago inválidos." }, 400);
      }
      const { data: session, error: sessionError } = await db.from("qot_checkout_sessions")
        .select("*").eq("id", sessionId).eq("paypal_order_id", orderId).maybeSingle();
      if (sessionError) throw sessionError;
      if (!session) return json({ error: "No encontramos esta sesión de pago." }, 404);
      if (session.booking_id && session.status === "paid") return json({ ok: true, payment_status: "paid", booking_id: session.booking_id });
      if (session.status !== "created" || new Date(session.expires_at).getTime() < Date.now()) {
        return json({ error: "La sesión de pago venció. Inicia una nueva reservación." }, 409);
      }

      const response = await fetch(base + "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "PayPal-Request-Id": "qot-capture-" + orderId },
        body: "{}",
      });
      const result = await response.json();
      if (!response.ok && result?.details?.[0]?.issue !== "ORDER_ALREADY_CAPTURED") {
        console.error("PayPal capture failed", response.status, result);
        return json({ error: "PayPal no pudo confirmar el pago." }, 502);
      }
      const capture = result?.purchase_units?.[0]?.payments?.captures?.[0];
      const paidAmount = Number(capture?.amount?.value);
      if (result.status !== "COMPLETED" || capture?.status !== "COMPLETED" ||
          capture?.amount?.currency_code !== "MXN" || !Number.isFinite(paidAmount) ||
          Math.abs(paidAmount - Number(session.estimated_total_mxn)) > 0.01) {
        return json({ error: "El pago no aparece completado o el importe no coincide." }, 409);
      }

      const { data: booking, error: bookingError } = await db.from("booking_requests").insert({
        customer_name: session.customer_name, customer_email: session.customer_email, customer_phone: session.customer_phone,
        service: session.service, trip_type: session.trip_type, vehicle: session.vehicle, distance_km: session.distance_km,
        pickup: session.pickup, destination: session.destination, travel_date: session.travel_date,
        travel_time: session.travel_time, passengers: session.passengers,
        estimated_total_mxn: session.estimated_total_mxn, status: "pending", payment_method: "card",
        payment_status: "paid", paypal_order_id: orderId, paypal_capture_id: capture.id, paid_at: new Date().toISOString(),
      }).select("id").single();
      if (bookingError || !booking) throw bookingError || new Error("Could not save paid booking");

      const { error: updateError } = await db.from("qot_checkout_sessions")
        .update({ status: "paid", booking_id: booking.id, paid_at: new Date().toISOString() }).eq("id", sessionId).eq("status", "created");
      if (updateError) throw updateError;
      return json({ ok: true, payment_status: "paid", booking_id: booking.id, capture_id: capture.id });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    console.error("paypal-checkout:", error);
    return json({ error: "No pudimos procesar el pago. Inténtalo de nuevo." }, 500);
  }
});