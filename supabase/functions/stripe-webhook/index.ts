// LectureLift: Stripe webhook -> entitlements table. Deploy with JWT verification OFF (Stripe has no Supabase login).
// Secrets needed: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
const SB = Deno.env.get("SUPABASE_URL")!, SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const STRIPE = Deno.env.get("STRIPE_SECRET_KEY")!, WH = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
const TERM_DAYS = 84; // term pass = 12 weeks

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function verify(body: string, header: string): Promise<boolean> {
  const p = Object.fromEntries(header.split(",").map((s) => s.split("=") as [string, string]));
  const t = p["t"], v1 = header.split(",").filter((s) => s.startsWith("v1=")).map((s) => s.slice(3));
  if (!t || !v1.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WH), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  return v1.some((s) => s.length === sig.length && s === sig);
}
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${SB}/rest/v1/${path}`, { ...init, headers: { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json", Prefer: "return=minimal,resolution=merge-duplicates", ...(init.headers || {}) } });
async function stripeGet(path: string) {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, { headers: { Authorization: `Bearer ${STRIPE}` } });
  if (!r.ok) throw new Error(`stripe ${path} ${r.status}`);
  return r.json();
}
const iso = (s?: number | null) => (s ? new Date(s * 1000).toISOString() : null);
const periodEnd = (sub: any) => sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null;
// Club plan = a price with metadata plan=club (set in Stripe), or the £30 monthly price. Everything else is Plus.
const planOf = (sub: any) => {
  const price = sub.items?.data?.[0]?.price;
  if (price?.metadata?.plan === "club" || (price?.recurring?.interval === "month" && price?.unit_amount === 3000)) return "club";
  return price?.recurring?.interval === "year" ? "yearly" : "monthly";
};
const statusOf = (s: string) => (s === "active" || s === "trialing" ? s : s === "past_due" || s === "unpaid" ? "past_due" : "canceled");

async function upsert(row: Record<string, unknown>) {
  const r = await sb("entitlements?on_conflict=user_id", { method: "POST", body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error("db " + (await r.text()));
}
async function patchBySub(subId: string, row: Record<string, unknown>) {
  const r = await sb(`entitlements?stripe_subscription_id=eq.${encodeURIComponent(subId)}`, { method: "PATCH", body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error("db " + (await r.text()));
}

async function handle(ev: any) {
  const o = ev.data.object;
  if (ev.type === "checkout.session.completed") {
    const uid = o.client_reference_id; if (!uid) return; // not made from the site
    if (o.mode === "subscription") {
      const sub = await stripeGet(`subscriptions/${o.subscription}`);
      await upsert({ user_id: uid, status: statusOf(sub.status), plan: planOf(sub), current_period_end: iso(periodEnd(sub)), stripe_customer_id: o.customer, stripe_subscription_id: sub.id });
    } else if (o.mode === "payment" && o.payment_status === "paid") { // term pass
      await upsert({ user_id: uid, status: "active", plan: "term", current_period_end: iso(Math.floor(Date.now() / 1000) + TERM_DAYS * 86400), stripe_customer_id: o.customer ?? null, stripe_subscription_id: null });
    }
  } else if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") {
    await patchBySub(o.id, { status: ev.type.endsWith("deleted") ? "canceled" : statusOf(o.status), plan: planOf(o), current_period_end: iso(periodEnd(o)) });
  } else if (ev.type === "invoice.payment_failed") {
    const sid = o.subscription ?? o.parent?.subscription_details?.subscription;
    if (sid) await patchBySub(sid, { status: "past_due" });
  }
}

Deno.serve(async (req) => {
  const body = await req.text();
  if (!(await verify(body, req.headers.get("stripe-signature") || ""))) return new Response("bad signature", { status: 400 });
  const ev = JSON.parse(body);
  const seen = await sb("stripe_events", { method: "POST", body: JSON.stringify({ id: ev.id }), headers: { Prefer: "return=minimal" } });
  if (seen.status === 409) return new Response("duplicate", { status: 200 });
  try { await handle(ev); } catch (e) {
    await sb(`stripe_events?id=eq.${ev.id}`, { method: "DELETE" }); // let Stripe retry
    console.error(e); return new Response("error", { status: 500 });
  }
  return new Response("ok", { status: 200 });
});
