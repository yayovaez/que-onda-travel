const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-signature, x-request-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function validSignature(req: Request, dataId: string, secret: string): Promise<boolean> {
  const signature = req.headers.get("x-signature") || "";
  const requestId = req.headers.get("x-request-id") || "";
  const parts = Object.fromEntries(signature.split(",").map((part) => {
    const [key, ...value] = part.trim().split("=");
    return [key, value.join("=")];
  }));
  const ts = parts.ts;
  const received = parts.v1;
  if (!ts || !received || !requestId || !dataId) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest)));
  const expected = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (expected.length !== received.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ received.charCodeAt(i);
  return mismatch === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const accessToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");
    const webhookSecret = Deno.env.get("MERCADOPAGO_WEBHOOK_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!accessToken || !webhookSecret || !supabaseUrl || !serviceKey) return json({ error: "Webhook is not configured" }, 503);
    const url = new URL(req.url);
    const body = await req.json().catch(() => ({}));
    const dataId = String(url.searchParams.get("data.id") || ""); // Mercado Pago signs the query-string data.id; do not substitute an unsigned body value.
    const eventType = String(url.searchParams.get("type") || body?.type || "");
    if (eventType && eventType !== "order") return json({ ok: true, ignored: true });
    if (!dataId || !(await validSignature(req, dataId, webhookSecret))) return json({ error: "Invalid webhook signature" }, 401);

    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.1");
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const orderResponse = await fetch("https://api.mercadopago.com/v1/orders/" + encodeURIComponent(dataId), {
      headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    });
    const order = await orderResponse.json().catch(() => ({}));
    if (!orderResponse.ok) return json({ error: "Could not verify Mercado Pago order" }, 502);
    const sessionId = String(order.external_reference || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
      return json({ ok: true, ignored: true, reason: "No matching checkout session reference" });
    }
    const { data: session, error: sessionError } = await db.from("qot_checkout_sessions")
      .select("id, mercadopago_order_id, estimated_total_mxn, status, expires_at, booking_id")
      .eq("id", sessionId).maybeSingle();
    if (sessionError) throw sessionError;
    if (!session || session.mercadopago_order_id !== dataId) return json({ ok: true, ignored: true, reason: "Order does not match checkout session" });
    if (session.booking_id && session.status === "paid") {
      await sendConfirmationEmail(supabaseUrl, serviceKey, session.booking_id);
      return json({ ok: true, alreadyPaid: true });
    }
    // Do not reject a verified, accredited payment solely because the browser checkout session expired; webhooks can arrive after the customer returns or closes the page.
    if (session.status !== "created") return json({ ok: true, ignored: true, reason: "Checkout session is not active" });
    if (order.external_reference !== session.id || Number(order.total_amount) !== Number(session.estimated_total_mxn) || order.currency !== "MXN") {
      return json({ error: "Order details do not match checkout session" }, 409);
    }
    if (order.status !== "processed" || order.status_detail !== "accredited") return json({ ok: true, pending: true });
    const payments = order?.transactions?.payments || [];
    const paidPayment = payments.find((payment: any) =>
      payment.status === "processed" && payment.status_detail === "accredited" &&
      Number(payment.paid_amount || payment.amount) === Number(session.estimated_total_mxn)
    );
    if (!paidPayment) return json({ error: "No accredited payment for expected amount" }, 409);
    const { data: completion, error: completionError } = await db.rpc("complete_qot_checkout_session", {
      p_session_id: sessionId, p_payment_id: String(paidPayment.id), p_order_id: session.mercadopago_order_id,
    });
    if (completionError) throw completionError;
    const row = Array.isArray(completion) ? completion[0] : completion;
    if (!row?.booking_id) throw new Error("Could not complete paid booking");
    const emailSent = await sendConfirmationEmail(supabaseUrl, serviceKey, row.booking_id);
    return json({ ok: true, payment_status: "paid", booking_id: row.booking_id, email_sent: emailSent });
  } catch (error) {
    console.error("mercadopago-webhook:", error);
    return json({ error: "Webhook processing failed" }, 500);
  }
});

async function sendConfirmationEmail(supabaseUrl: string, serviceKey: string, bookingId: string): Promise<boolean> {
  try {
    const response = await fetch(supabaseUrl + "/functions/v1/send-booking-email", {
      method: "POST",
      headers: { "Authorization": "Bearer " + serviceKey, "apikey": serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify({ booking_id: bookingId, event: "status_changed", status: "confirmed" }),
    });
    const result = await response.json().catch(() => ({}));
    return response.ok && (result?.sent === true || result?.alreadyProcessed === true);
  } catch (error) {
    console.error("Confirmation email attempt failed", error);
    return false;
  }
}
