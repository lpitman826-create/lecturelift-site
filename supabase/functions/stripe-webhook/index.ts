// LectureLift: Stripe webhook -> entitlements table, and the plan emails (v140, see notices.ts).
// Deploy with JWT verification OFF (Stripe has no Supabase login).
// Secrets needed: STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, RESEND_API_KEY (emails).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Run tools/supabase-plan-emails-v140.sql once before deploying.
import { buttonWords, due, ended, periodEnd, planOf, remind, renewed, single, ukDay, welcome, type Mail } from "./notices.ts";

const SB = Deno.env.get("SUPABASE_URL")!, SK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const STRIPE = Deno.env.get("STRIPE_SECRET_KEY")!, WH = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
const RESEND = Deno.env.get("RESEND_API_KEY") || "";
const ADDRESS = "2 Heol y Feol, CF38 2EQ, United Kingdom"; // shown in the emails; the same as business.address in index.html (tests/specs/v140-emails.spec.js compares them)
const ME = "hello@lecturelift.co.uk";
const TERM_DAYS = 84; // term pass = 12 weeks
// Once the LIVE secret key is in place, test-mode events (for example from the old test payment links) are ignored,
// so a test card can never unlock real Plus. While the key is a test key, test events work as before.
const LIVE_KEY = /^(sk|rk)_live_/.test(STRIPE);

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function verify(body: string, header: string): Promise<boolean> {
  const p = Object.fromEntries(header.split(",").map((s) => s.split("=") as [string, string]));
  const t = p["t"], v1 = header.split(",").filter((s) => s.startsWith("v1=")).map((s) => s.slice(3));
  if (!t || !v1.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WH), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`)));
  // constant-time compare so timing can't leak the signature
  return v1.some((s) => { if (s.length !== sig.length) return false; let d = 0; for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ sig.charCodeAt(i); return d === 0; });
}
const sb = (path: string, init: RequestInit = {}) =>
  fetch(`${SB}/rest/v1/${path}`, { ...init, headers: { apikey: SK, Authorization: `Bearer ${SK}`, "Content-Type": "application/json", Prefer: "return=minimal,resolution=merge-duplicates", ...(init.headers || {}) } });
async function stripe(path: string, body?: Record<string, string>) {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${STRIPE}` }, body: body && new URLSearchParams(body) });
  if (!r.ok) throw new Error(`stripe ${path} ${r.status}`);
  return r.json();
}
const iso = (s?: number | null) => (s ? new Date(s * 1000).toISOString() : null);
// A gift: the site's gift button adds client_reference_id=gift to the gift Payment Link.
const isGift = (sess: any) => sess?.client_reference_id === "gift";
const giftCode = () => { const AB = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", n = crypto.getRandomValues(new Uint8Array(8)); return [...n].map((x) => AB[x % AB.length]).join(""); };
const statusOf = (s: string) => (s === "active" || s === "trialing" ? s : s === "past_due" || s === "unpaid" ? "past_due" : "canceled");

async function upsert(row: Record<string, unknown>) {
  const r = await sb("entitlements?on_conflict=user_id", { method: "POST", body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error("db " + (await r.text()));
}
async function rows(path: string) {
  const r = await sb(path, { headers: { Prefer: "return=representation" } });
  if (!r.ok) throw new Error("db " + (await r.text()));
  return r.json();
}
const getEnt = async (uid: string) => (await rows(`entitlements?user_id=eq.${encodeURIComponent(uid)}&select=*`))[0] ?? null;
async function patchBySub(subId: string, row: Record<string, unknown>) {
  const r = await sb(`entitlements?stripe_subscription_id=eq.${encodeURIComponent(subId)}`, { method: "PATCH", body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }) });
  if (!r.ok) throw new Error("db " + (await r.text()));
}

async function handle(ev: any) {
  const o = ev.data.object;
  if (ev.type === "checkout.session.completed") {
    // v131: a gift term pass. Record it with a code; the buyer's thank-you page shows the link to send.
    if (isGift(o)) {
      if (o.mode === "payment" && o.payment_status === "paid") {
        const r = await sb("gift_claims", { method: "POST", body: JSON.stringify({ session_id: o.id, code: giftCode(), days: TERM_DAYS }), headers: { Prefer: "return=minimal,resolution=ignore-duplicates" } });
        if (!r.ok) throw new Error("db " + (await r.text()));
      }
      return;
    }
    const uid = o.client_reference_id; if (!uid) return; // not made from the site
    if (o.mode === "subscription") {
      const sub = await stripe(`subscriptions/${o.subscription}`), cur = await getEnt(uid);
      // Weeks left on a term pass are not lost when someone starts a plan: they are kept as free time next to it.
      const left = cur?.plan === "term" && cur.status === "active" && cur.current_period_end > (cur.bonus_until ?? "") ? { bonus_until: cur.current_period_end } : {};
      await upsert({ user_id: uid, status: statusOf(sub.status), plan: planOf(sub), current_period_end: iso(periodEnd(sub)), stripe_customer_id: o.customer, stripe_subscription_id: sub.id, ...left });
    } else if (o.mode === "payment" && o.payment_status === "paid") { // term pass
      // Never overwrite a running plan: if they already have Plus, the 12 weeks are added on top of what they have.
      const cur = await getEnt(uid), now = Date.now();
      const curEnd = cur?.current_period_end ? new Date(cur.current_period_end).getTime() : 0;
      const live = cur && (cur.status === "active" || cur.status === "trialing") && (!cur.current_period_end || curEnd > now);
      if (live && cur.stripe_subscription_id) {
        const base = Math.max(now, cur.bonus_until ? new Date(cur.bonus_until).getTime() : 0);
        const r = await sb(`entitlements?user_id=eq.${encodeURIComponent(uid)}`, { method: "PATCH", body: JSON.stringify({ bonus_until: new Date(base + TERM_DAYS * 86400000).toISOString(), updated_at: new Date().toISOString() }) });
        if (!r.ok) throw new Error("db " + (await r.text()));
      } else {
        const base = live && cur.plan === "term" ? curEnd : now;
        await upsert({ user_id: uid, status: "active", plan: "term", current_period_end: new Date(base + TERM_DAYS * 86400000).toISOString(), stripe_customer_id: o.customer ?? cur?.stripe_customer_id ?? null, stripe_subscription_id: null });
      }
    }
  } else if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") {
    await patchBySub(o.id, { status: ev.type.endsWith("deleted") ? "canceled" : statusOf(o.status), plan: planOf(o), current_period_end: iso(periodEnd(o)) });
  } else if (ev.type === "charge.refunded" || ev.type === "charge.dispute.created") {
    // A refunded or disputed one-off term pass: switch that Plus off. (Subscriptions end through the subscription events when you cancel them.)
    const pi = ev.type === "charge.refunded" ? (o.refunded ? o.payment_intent : null) : o.payment_intent;
    if (!pi) return;
    const list = await stripe(`checkout/sessions?payment_intent=${encodeURIComponent(pi)}&limit=1`);
    const sess = list.data?.[0];
    if (isGift(sess)) { // refunded gift: switch it off if the friend has not claimed it yet
      await sb(`gift_claims?session_id=eq.${encodeURIComponent(sess.id)}&claimed_by=is.null`, { method: "PATCH", body: JSON.stringify({ refunded: true }) });
      return;
    }
    if (sess?.mode === "payment" && sess.client_reference_id) {
      const cur = await getEnt(sess.client_reference_id);
      if (cur?.plan === "term") await upsert({ user_id: sess.client_reference_id, status: "canceled", plan: "term", current_period_end: new Date().toISOString() });
    }
  } else if (ev.type === "invoice.payment_failed") {
    const sid = o.subscription ?? o.parent?.subscription_details?.subscription;
    if (sid) await patchBySub(sid, { status: "past_due" });
  }
}

// ---------- plan emails (v140) ----------
// Every email has an id and is written down in plan_emails once it is sent, which is also the dated record the law expects a seller to have.
async function unsent(ids: string[]) {
  const had = new Set((await rows(`plan_emails?select=id&id=in.(${encodeURIComponent(ids.map((i) => `"${i}"`).join(","))})`)).map((r: any) => r.id));
  return ids.filter((i) => !had.has(i));
}
async function send(id: string, kind: string, subId: string | null, about: string, to: string | null | undefined, m: Mail) {
  if (!RESEND) throw new Error("RESEND_API_KEY is not set");
  if (!to) throw new Error("no email address in Stripe");
  let r: Response;
  for (let i = 0; ; i++) {
    // The id goes along as well, so if two tries happen at the same moment Resend still sends one email (and answers the other with 409).
    r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json", "Idempotency-Key": id }, body: JSON.stringify({ from: `LectureLift <${ME}>`, to: [to], ...(to === ME ? {} : { bcc: [ME] }), reply_to: ME, subject: m.subject, text: m.text, html: m.html }) });
    if (r.status !== 429 || i === 3) break;
    await new Promise((ok) => setTimeout(ok, 1100)); // too many in one second: wait a moment
  }
  if (!r.ok && r.status !== 409) throw new Error("resend " + r.status);
  const w = await sb("plan_emails?on_conflict=id", { method: "POST", body: JSON.stringify({ id, kind, subscription_id: subId, about, resend_id: r.ok ? (await r.json()).id ?? null : null }), headers: { Prefer: "return=minimal,resolution=ignore-duplicates" } });
  if (!w.ok) throw new Error("db " + w.status);
}
const mailOf = async (customer: any) => (typeof customer === "string" ? (await stripe(`customers/${customer}`)).email : customer?.email);
const lastInvoice = async (sub: any) => { const i = sub.latest_invoice; return i ? (typeof i === "string" ? await stripe(`invoices/${i}`) : i) : null; };
// What the next payment will be, with any discount. If Stripe can't say, the plain price.
async function nextAmount(sub: any) {
  try { return (await stripe("invoices/create_preview", { subscription: sub.id })).total as number; }
  catch { const it = sub.items?.data?.[0]; return (it?.price?.unit_amount ?? 0) * (it?.quantity ?? 1); }
}
// Send whatever one subscription is due today. Returns how many went out.
async function notices(sub: any) {
  const all = due(sub, Date.now() / 1000); if (!all.length) return 0;
  const left = await unsent(all.map((d) => d.id)); if (!left.length) return 0;
  const to = await mailOf(sub.customer), inv = await lastInvoice(sub);
  for (const d of all.filter((x) => left.includes(x.id))) {
    const m = d.kind === "ended" ? ended(sub, inv?.amount_paid ?? 0) : d.kind === "renewed" ? renewed(sub, inv?.total ?? (await nextAmount(sub))) : remind(sub, await nextAmount(sub), inv?.total ?? 0);
    await send(d.id, d.kind, sub.id, d.about, to, m);
  }
  return left.length;
}
// Send what one Stripe event calls for: the plan in writing after a sign-up, and a confirmation after a cancellation.
async function tell(ev: any) {
  const o = ev.data.object;
  if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") return notices(o);
  if (ev.type !== "checkout.session.completed") return 0;
  const id = `welcome:${o.id}`; if (!(await unsent([id])).length) return 0;
  const uid = o.client_reference_id, to = o.customer_details?.email ?? o.customer_email, day = ukDay(o.created), paid = o.amount_total ?? 0;
  if (o.mode === "subscription") {
    const sub = await stripe(`subscriptions/${o.subscription}`);
    await send(id, "welcome", sub.id, day, to, welcome(sub, paid, ADDRESS, !!uid));
  } else if (o.mode === "payment" && o.payment_status === "paid") {
    if (isGift(o)) {
      const g = (await rows(`gift_claims?session_id=eq.${encodeURIComponent(o.id)}&select=code`))[0]; if (!g) throw new Error("gift code missing");
      await send(id, "gift", null, day, to, single("gift", paid, day, "", g.code, ADDRESS));
    } else {
      const ent = uid ? await getEnt(uid) : null, until = ent?.plan === "term" ? ent.current_period_end : ent?.bonus_until;
      await send(id, "term", null, day, to, single("term", paid, day, until ? ukDay(Date.parse(until) / 1000) : "", "", ADDRESS, !!uid));
    }
  } else return 0;
  return 1;
}
// Stripe's own pages: keep the words next to the Subscribe button the same as in notices.ts, and speak up if people can no longer cancel there.
async function stripePages() {
  for (const p of (await stripe("payment_links?active=true&limit=100&expand[]=data.line_items")).data) {
    const price = p.line_items?.data?.[0]?.price; if (!price?.recurring || !price.unit_amount) continue;
    const words = buttonWords(planOf({ items: { data: [{ price }] } }), price.unit_amount, p.subscription_data?.trial_period_days ?? 0);
    if (p.custom_text?.submit?.message !== words) await stripe(`payment_links/${p.id}`, { "custom_text[submit][message]": words });
  }
  const portal = (await stripe("billing_portal/configurations?is_default=true&limit=1")).data[0];
  if (!portal?.active || !portal.features?.subscription_cancel?.enabled) throw new Error("cancelling is switched off in Stripe (Settings, Billing, Customer portal, Cancellations)");
}
// Once a day (started by the database, see tools/supabase-plan-emails-v140.sql): reminders, and anything that did not go out when it should have.
async function everyDay() {
  const failed: string[] = []; let plans = 0, sent = 0;
  const attempt = async (what: string, job: () => Promise<number | void>) => { try { sent += (await job()) || 0; } catch (e) { failed.push(`${what}: ${(e as Error).message}`); console.error(what, e); } };
  const each = (what: string, list: string, job: (x: any) => Promise<unknown>) => attempt(what, async () => {
    for (let after = "", more = true; more;) {
      const l = await stripe(`${list}&limit=100${after}`);
      for (const x of l.data) await job(x);
      more = l.has_more; after = `&starting_after=${l.data.at(-1)?.id}`;
    }
  });
  await each("list of plans", "subscriptions?expand[]=data.customer", (sub) => { plans++; return attempt(sub.id, () => notices(sub)); });
  const since = Math.floor(Date.now() / 1000) - 3 * 86400;
  await each("list of events", `events?types[]=checkout.session.completed&types[]=customer.subscription.deleted&created[gte]=${since}`, (ev) => attempt(ev.data.object.id, () => tell(ev)));
  await attempt("Stripe pages", stripePages);
  // The very first run sends you one email, so a missing or wrong Resend key shows up now and not on the day the first reminder is due.
  await attempt("first email", async () => {
    if (!(await unsent(["ready"])).length) return 0;
    const text = "The plan emails are switched on, and this is the first one.\n\nFrom now on they send themselves. You get a copy of each one here, and an email like this if one ever fails.\n";
    await send("ready", "ready", null, ukDay(Date.now() / 1000), ME, { subject: "LectureLift: plan emails are on", text, html: `<pre style="white-space:pre-wrap">${text}</pre>` });
    return 1;
  });
  if (failed.length) await attempt("telling you", async () => {
    const day = ukDay(Date.now() / 1000), text = `These did not work today. The next try is tomorrow morning.\n\n${failed.join("\n")}\n`;
    await send(`failed:${day}`, "failed", null, day, ME, { subject: `LectureLift: ${failed.length} plan email${failed.length > 1 ? "s" : ""} didn’t go out`, text, html: `<pre style="white-space:pre-wrap">${text}</pre>` });
    return 0;
  });
  await sb("launch_settings?on_conflict=key", { method: "POST", body: JSON.stringify({ key: "plan_emails_last_run", value: `${new Date().toISOString()} plans ${plans} sent ${sent} failed ${failed.length}` }) });
  return { plans, sent, failed: failed.length };
}

Deno.serve(async (req) => {
  // The daily run. The database makes a ticket and sends it here; each ticket works once, so nobody else can start it.
  const ticket = req.headers.get("x-ll-ticket");
  if (ticket) {
    if (!/^[0-9a-f-]{36}$/.test(ticket)) return new Response("bad ticket", { status: 400 });
    const r = await sb(`job_tickets?id=eq.${ticket}&made_at=gte.${new Date(Date.now() - 900000).toISOString()}`, { method: "DELETE", headers: { Prefer: "return=representation" } });
    if (!r.ok || !(await r.json()).length) return new Response("bad ticket", { status: 400 });
    const res = await everyDay();
    return Response.json(res, { status: res.failed ? 500 : 200 });
  }
  const body = await req.text();
  if (!(await verify(body, req.headers.get("stripe-signature") || ""))) return new Response("bad signature", { status: 400 });
  const ev = JSON.parse(body);
  if (LIVE_KEY && ev.livemode === false) return new Response("test event ignored", { status: 200 });
  const seen = await sb("stripe_events", { method: "POST", body: JSON.stringify({ id: ev.id }), headers: { Prefer: "return=minimal" } });
  if (seen.status === 409) return new Response("duplicate", { status: 200 });
  try { await handle(ev); } catch (e) {
    await sb(`stripe_events?id=eq.${ev.id}`, { method: "DELETE" }); // let Stripe retry
    console.error(e); return new Response("error", { status: 500 });
  }
  // An email that fails never holds up Plus: the daily run sends it later.
  try { await tell(ev); } catch (e) { console.error("plan email", ev.type, e); }
  return new Response("ok", { status: 200 });
});
