// LectureLift plan emails (v140): what to send, when, and the words.
// UK rules for plans that renew (Digital Markets, Competition and Consumers Act 2024, Part 4 Chapter 2, plus the Consumer
// Subscription Contracts (Cancellation and Information) Regulations 2026) cover plans bought from 1 January 2027. They ask for:
//   - the full plan details by email after someone signs up                                      -> welcome()
//   - a reminder before the first payment after a free or cheaper start, then about every six
//     months, and before every yearly payment with an extra, earlier one                          -> remind()
//   - a notice on the day a yearly plan renews: 14 more days to cancel with a refund              -> renewed()
//   - a confirmation within 24 hours when someone cancels                                         -> ended()
// Nothing in this file talks to the outside world, so tests/specs/v140-emails.spec.js can run it with any date.
// If you change the days below, change the payment page, the Terms and the cancel page in index.html to match (tests/specs/v140-plans.spec.js compares them).

export const SITE = "https://lecturelift.co.uk", CANCEL = SITE + "/cancel", HELLO = "hello@lecturelift.co.uk";
const OWNER = "Lewis James Pitman, trading as LectureLift";
export const MAIN = [10, 7], EARLY = [30, 25]; // days before the payment: from the first number down to the second
export const REFUND_DAYS = 14, PRICE_NOTICE = 30, REPLY_DAYS = 5;

// ---------- dates and money ----------
// A day is written "2027-01-05" and always means a UK day.
const UK = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" });
export const ukDay = (sec: number) => UK.format(sec * 1000);
export const addDays = (day: string, n: number) => new Date(Date.parse(day + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const gap = (from: string, to: string) => Math.round((Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 86400000);
export const say = (day: string) => new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });
export const pounds = (pence: number) => "£" + (pence % 100 ? (pence / 100).toFixed(2) : String(pence / 100));
// Stripe counts months in UTC and keeps the day of the month (31 Jan, 28 Feb, 31 Mar).
const addMonths = (sec: number, n: number, dayOfMonth: number) => {
  const d = new Date(sec * 1000), last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0)).getUTCDate();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, Math.min(dayOfMonth, last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()) / 1000;
};

// ---------- reading a Stripe subscription ----------
// Newer Stripe versions keep the period on the item instead of the subscription, so both places are checked.
export const periodStart = (sub: any): number | null => sub.current_period_start ?? sub.items?.data?.[0]?.current_period_start ?? null;
export const periodEnd = (sub: any): number | null => sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null;
// Club plan = a price with metadata plan=club (set in Stripe), or the £30 monthly price. Everything else is Plus.
export const planOf = (sub: any) => {
  const price = sub.items?.data?.[0]?.price;
  if (price?.metadata?.plan === "club" || (price?.recurring?.interval === "month" && price?.unit_amount === 3000)) return "club";
  return price?.recurring?.interval === "year" ? "yearly" : "monthly";
};
export const nameOf = (plan: string) => (plan === "club" ? "the Club plan" : plan === "yearly" ? "yearly Plus" : plan === "monthly" ? "monthly Plus" : "Plus");
const shortName = (plan: string) => (plan === "club" ? "Club plan" : "Plus");
const cycle = (sub: any) => { const r = sub.items?.data?.[0]?.price?.recurring; return (r?.interval === "year" ? 12 : 1) * (r?.interval_count ?? 1); };
const priceOf = (sub: any) => (sub.items?.data?.[0]?.price?.unit_amount ?? 0) * (sub.items?.data?.[0]?.quantity ?? 1);
const everyOf = (sub: any) => (cycle(sub) === 12 ? "year" : "month");
// The day of the month Stripe bills on (a plan started on the 31st is billed on the 28th in February and back on the 31st in March).
const billDay = (sub: any) => new Date((sub.billing_cycle_anchor ?? sub.trial_end ?? sub.start_date ?? sub.created) * 1000).getUTCDate();
const startOf = (sub: any): number => sub.start_date ?? sub.created;
// The day a plan stops: straight away, on a chosen date, or at the end of the time that is paid for. null = it carries on.
export const endOf = (sub: any): number | null => sub.ended_at ?? sub.cancel_at ?? (sub.cancel_at_period_end ? periodEnd(sub) : null);

// The 14 days to change your mind that are open on a given day: from the start, from the first payment after a free start, and from each yearly renewal.
export function refundWindow(sub: any, day: string): { from: string; to: string; renewal: boolean } | null {
  const first = ukDay(startOf(sub)), ps = periodStart(sub), from = ps ? ukDay(ps) : first;
  const open = (d: string, renewal: boolean) => (gap(d, day) >= 0 && gap(d, day) <= REFUND_DAYS ? { from: d, to: addDays(d, REFUND_DAYS), renewal } : null);
  const paidStart = !!sub.trial_end && from === ukDay(sub.trial_end);
  return (from !== first && (cycle(sub) >= 12 || paidStart) ? open(from, true) : null) ?? open(first, false);
}

// The last day of the six months that begin the day after the given day (six months from 1 March end on 31 August).
function sixMonths(day: string) {
  const [y, m, d] = addDays(day, 1).split("-").map(Number), last = new Date(Date.UTC(y, m + 6, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + 5, Math.min(d - 1, last))).toISOString().slice(0, 10);
}
// The payments on a monthly plan that need a reminder, up to and including the given day. The law (section 258): the first payment after a
// free start, and then the last payment in each six months, counted from the day after the plan started or after the last payment that had one.
export function reminderDays(sub: any, until: string): string[] {
  const base = sub.trial_end ?? startOf(sub), pays: string[] = [], out: string[] = [];
  for (let k = 1; !pays.length || gap(until, pays[pays.length - 1]) < 200; k++) pays.push(ukDay(addMonths(base, k * cycle(sub), billDay(sub))));
  let from = ukDay(base); if (sub.trial_end) out.push(from);
  while (from < until) {
    const end = sixMonths(from), hit = pays.filter((d) => d > from && d <= end).pop() ?? pays.find((d) => d > end)!;
    if (hit <= until) out.push(hit);
    from = hit;
  }
  // A payment day that does not fit the pattern (Stripe moved the billing date): better one reminder too many than one too few.
  return out.includes(until) || pays.includes(until) || out[0] === until ? out : [...out, until];
}

// ---------- which emails are due ----------
export type Due = { id: string; kind: "early" | "remind" | "renewed" | "ended"; about: string };
// Looks at one subscription and lists the emails that should have gone out by now. The caller skips the ones already sent (by id).
export function due(sub: any, nowSec: number): Due[] {
  const out: Due[] = [], today = ukDay(nowSec), end = periodEnd(sub), stop = endOf(sub);
  // Cancelled: say so once per cancellation. (Stripe keeps canceled_at as the moment they asked, also when the plan stops weeks later,
  // so that later event has the same id and sends nothing. Stopping sooner than first planned changes the day, so that is confirmed again.)
  if (sub.canceled_at && stop) {
    if (nowSec - Math.max(sub.canceled_at, sub.ended_at ?? 0) < 7 * 86400) out.push({ id: `ended:${sub.id}:${sub.canceled_at}:${ukDay(stop)}`, kind: "ended", about: ukDay(stop) });
    return out;
  }
  if (!end || !["active", "trialing", "past_due"].includes(sub.status)) return out;
  const n = cycle(sub), renews = ukDay(end), left = gap(today, renews);
  // Renewed today or in the last few days, with a new 14 days to change their mind.
  const w = refundWindow(sub, today);
  if (w?.renewal && sub.status !== "trialing") out.push({ id: `renewed:${sub.id}:${w.from}`, kind: "renewed", about: w.from });
  // Reminders: every yearly payment, and the monthly payments that need one.
  if (left >= 1 && (n >= 12 || reminderDays(sub, renews).includes(renews))) {
    if (left <= MAIN[0]) out.push({ id: `remind:${sub.id}:${renews}`, kind: "remind", about: renews });
    else if (n >= 12 && left <= EARLY[0] && gap(ukDay(startOf(sub)), today) >= 2) out.push({ id: `early:${sub.id}:${renews}`, kind: "early", about: renews });
  }
  return out;
}

// ---------- the words ----------
export type Mail = { subject: string; text: string; html: string };
type Part = string | string[] | { h: string } | { go: string; to: string };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const linked = (s: string) => esc(s).replace(/https:\/\/[^\s<)]*[^\s<).,]|hello@lecturelift\.co\.uk/g, (u) => `<a href="${u[0] === "h" && u.includes("://") ? u : "mailto:" + u}" style="color:#3350cc">${u.replace("https://", "")}</a>`);
// One list of parts makes both versions: a string is a paragraph, a list is bullet points, h is a heading and go/to is a button.
function mail(subject: string, parts: Part[]): Mail {
  const text = parts.map((p) => typeof p === "string" ? p : Array.isArray(p) ? p.map((x) => "- " + x).join("\n") : "h" in p ? p.h.toUpperCase() : `${p.go}: ${p.to}`).join("\n\n") + "\n\nLectureLift\n" + SITE + "\n";
  const T = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#1a2440";
  const body = parts.map((p) =>
    typeof p === "string" ? `<p style="margin:0 0 16px">${linked(p)}</p>`
    : Array.isArray(p) ? `<ul style="margin:0 0 20px;padding-left:20px">${p.map((x) => `<li style="margin:0 0 8px">${linked(x)}</li>`).join("")}</ul>`
    : "h" in p ? `<h2 style="margin:28px 0 10px;font-size:18px;line-height:1.3;color:#1a2440">${esc(p.h)}</h2>`
    : `<p style="margin:0 0 20px"><a href="${p.to}" style="display:inline-block;padding:13px 22px;border-radius:12px;background:#3d5ce0;color:#ffffff;font-weight:700;text-decoration:none">${esc(p.go)}</a></p>`).join("\n");
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f3f5fc;${T}"><div style="max-width:560px;margin:0 auto;padding:24px 16px">
<p style="margin:0 0 14px;font-size:20px;font-weight:800;color:#3d5ce0">LectureLift</p>
<div style="background:#ffffff;border-radius:16px;padding:24px 20px 8px">
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:#1a2440">${esc(subject)}</h1>
${body}
</div></div></body></html>`;
  return { subject, text, html };
}

const HOW = [
  `Go to ${CANCEL}, or open My space on the site and tap “Manage or cancel”. You can also email ${HELLO} and say you want to cancel.`,
];
const refundHow = `Email ${HELLO}, or reply to this email, and say you want to cancel and have your money back. You don’t have to give a reason.`;
const refundWhat = (what: string) => `${what} then stops, and we pay you back within 14 days to the card you paid with. We don’t take anything off, even if you have used it.`;
const FEATURES = "the full exercise library and sport sessions, ready-made gym and running programmes, several saved weeks, calendar reminders, full lift charts and history that you can download, and a weekly reset that moves missed sessions into your new week";
const WORKS = "It works in any up-to-date browser on a phone, tablet or computer. You need a LectureLift account, and the internet to log in and to keep your devices in step. We add no other costs.";

function whoAndRights(address: string): Part[] {
  return [
    { h: "Who you are buying from" },
    `${OWNER}, ${address}. Email ${HELLO}.`,
    { h: "If something goes wrong" },
    `Email ${HELLO} and tell us what happened. We reply within ${REPLY_DAYS} working days and do our best to put it right.`,
    "By law, what we supply must be as described, fit for purpose, of satisfactory quality, and provided with reasonable care and skill (Consumer Rights Act 2015). If it isn’t, you can ask us to put it right, and you may be able to get some or all of your money back. Nothing in our Terms takes these rights away. Citizens Advice can help for free: https://www.citizensadvice.org.uk/consumer/",
    `Our Terms are at ${SITE}/#terms`,
  ];
}

// The full plan details, sent as soon as someone signs up. paid = what they paid today, in pence.
export function welcome(sub: any, paid: number, address: string, matched = true): Mail {
  const plan = planOf(sub), what = shortName(plan), price = pounds(priceOf(sub)), every = everyOf(sub), yearly = every === "year";
  const start = ukDay(startOf(sub)), trial = sub.trial_end && sub.trial_end > startOf(sub) ? ukDay(sub.trial_end) : "", next = ukDay(periodEnd(sub)!), last = addDays(start, REFUND_DAYS);
  const first = yearly ? "" : reminderDays(sub, addDays(start, 200))[0];
  return mail(`Your ${what} plan in writing`, [
    ...(matched ? [] : ["We couldn’t match this payment to a LectureLift account, so your plan isn’t switched on yet. Reply with the email address you log in with and we’ll switch it on."]),
    `Thanks for joining ${plan === "club" ? "the Club plan" : "Plus"}. This is your plan in writing, so please keep this email.`,
    { h: "Your plan" },
    [
      `${plan === "club" ? "Club plan" : "LectureLift Plus"}, ${price} a ${every}${yearly ? `, which is about ${pounds(Math.round(priceOf(sub) / 12))} a month` : ""}.`,
      trial ? `It is free until ${say(trial)}. Unless you cancel before then, you pay ${price} on ${say(trial)}, and then ${price} every ${every}.`
        : `You paid ${pounds(paid)} on ${say(start)}. Your next payment is ${price} on ${say(next)}, and then ${price} every ${every}.`,
      `It carries on, and you carry on paying, until you cancel. There is no minimum time${trial ? ", and if you cancel during the free days you pay nothing" : `, so the least you can pay is ${price}`}.`,
      `If we ever change the price, we email you at least ${PRICE_NOTICE} days before. You can cancel before it changes.`,
    ],
    { h: "How to cancel" },
    [...HOW, `You can cancel at any time and you don’t need to give notice. Cancel before the day a payment is due and you won’t be charged again. You keep ${what === "Plus" ? "Plus" : "the plan"} until the end of the time you have paid for.`, "We email you within 24 hours to confirm it."],
    { h: "Reminders" },
    yearly ? `We email you ${EARLY[1]} to ${EARLY[0]} days before each yearly payment, and again ${MAIN[1]} to ${MAIN[0]} days before it.`
      : `About every six months, we email you ${MAIN[1]} to ${MAIN[0]} days before a payment${trial ? ", and the same before your first payment" : `. The first reminder is for your payment on ${say(first)}`}.`,
    { h: "Your 14 days to change your mind" },
    [
      `You can cancel and get all of your money back until the end of ${say(last)}.`,
      ...(trial && !yearly ? [`You get 14 days again from your first payment, until the end of ${say(addDays(trial, REFUND_DAYS))}.`] : []),
      ...(yearly ? [`You get 14 days again each time your plan renews. The first time is from ${say(next)} to the end of ${say(addDays(next, REFUND_DAYS))}, and then from the same day each year.`] : []),
      refundHow, refundWhat(plan === "club" ? "The plan" : "Plus"),
    ],
    { h: "What you get" },
    plan === "club" ? `Everything in Plus for you and up to 30 players in your squads: ${FEATURES}. It starts straight away. ${WORKS}` : `Plus gives you ${FEATURES}. It starts straight away. ${WORKS}`,
    ...whoAndRights(address),
  ]);
}

// A single payment: the 12-week term pass, or a gift pass. until = the day the pass ends, code = the gift code.
export function single(kind: "term" | "gift", paid: number, day: string, until: string, code: string, address: string, matched = true): Mail {
  const last = say(addDays(day, REFUND_DAYS)), gift = kind === "gift";
  return mail(gift ? "Your gift pass: the link to send" : "Your term pass in writing", [
    ...(matched ? [] : ["We couldn’t match this payment to a LectureLift account, so Plus isn’t switched on yet. Reply with the email address you log in with and we’ll switch it on."]),
    ...(gift ? [`Thanks for buying a gift. Send this link to your friend: ${SITE}/?gift=${code}`, "When they open it and sign in, they get 12 weeks of Plus. The link works once, so only send it to them."] as Part[]
      : ["Thanks for buying a term pass. This is what you bought in writing, so please keep this email."] as Part[]),
    { h: gift ? "Your gift" : "Your pass" },
    [`LectureLift Plus for 12 weeks. You paid ${pounds(paid)} on ${say(day)}. It is one payment.`, gift ? "The 12 weeks start on the day your friend uses the link." : until ? `It ends by itself on ${say(until)}. There is nothing to cancel, and you won’t be charged again.` : "It ends by itself after 12 weeks. There is nothing to cancel, and you won’t be charged again."],
    { h: "Your 14 days to change your mind" },
    [`You can have all of your money back until the end of ${last}.`, refundHow, gift ? "We pay you back within 14 days to the card you paid with, and the pass is switched off." : refundWhat("Plus")],
    { h: gift ? "What they get" : "What you get" },
    `Plus gives ${gift ? "them" : "you"} ${FEATURES}. ${WORKS.replace("You need", gift ? "They need" : "You need")}`,
    ...whoAndRights(address),
  ]);
}

// Before a payment. next = this payment in pence, prev = the last one (0 if there has not been one).
export function remind(sub: any, next: number, prev: number): Mail {
  const plan = planOf(sub), what = nameOf(plan), every = everyOf(sub), end = periodEnd(sub)!, day = ukDay(end), after = ukDay(addMonths(end, cycle(sub), billDay(sub)));
  return mail(`${plan === "club" ? "Your Club plan" : "Your " + what} renews on ${say(day)} for ${pounds(next)}`, [
    `This is a reminder. ${plan === "club" ? "Your Club plan" : "Your " + what + " plan"} renews by itself, so you will be charged ${pounds(next)} on ${say(day)} unless you cancel first.`,
    [
      `This payment: ${pounds(next)} on ${say(day)}.`,
      prev ? `Your last payment: ${pounds(prev)}. ${next > prev ? `This one is ${pounds(next - prev)} more.` : next < prev ? `This one is ${pounds(prev - next)} less.` : "The price hasn’t changed."}` : "This is your first payment on this plan.",
      `If you don’t cancel, the least you pay is ${pounds(next)}. You can still cancel after that, before the next payment.`,
      `The payment after that: ${say(after)}, and then every ${every}.`,
    ],
    { h: "If you want to stop" },
    `Cancel by the end of ${say(addDays(day, -1))} and you won’t be charged. ${HOW[0]}`,
    { go: "Cancel my plan", to: CANCEL },
    "If you want to carry on, you don’t need to do anything.",
  ]);
}

// The day a yearly plan renews (or the first payment after a free start): a new 14 days to cancel with a refund.
export function renewed(sub: any, paid: number): Mail {
  const plan = planOf(sub), w = refundWindow(sub, ukDay(periodStart(sub)!))!, every = everyOf(sub), next = ukDay(periodEnd(sub)!);
  return mail(`Your ${shortName(plan)} plan has renewed: you have 14 days to change your mind`, [
    `Your ${plan === "club" ? "Club" : nameOf(plan)} plan renewed on ${say(w.from)} and is carrying on. The next payment is on ${say(next)}, and then every ${every}.`,
    `You have the right to cancel it now and get your money back.`,
    [
      `Your 14 days start on ${say(w.from)} and finish at the end of ${say(w.to)}.`,
      refundHow,
      `${plan === "club" ? "The plan" : "Plus"} then stops, and we pay back the full ${pounds(paid)} within 14 days to the card you paid with. We don’t take anything off, even if you have used it.`,
    ],
  ]);
}

// Someone cancelled, or the plan was stopped. paid = the last payment, in pence.
export function ended(sub: any, paid: number): Mail {
  const plan = planOf(sub), what = plan === "club" ? "Club plan" : nameOf(plan) + " plan", day = ukDay(endOf(sub)!), now = !!sub.ended_at;
  const w = refundWindow(sub, ukDay(sub.canceled_at)), thing = plan === "club" ? "the plan" : "Plus";
  if (sub.cancellation_details?.reason === "payment_failed") return mail(`Your ${what} has ended`, [`We couldn’t take your last payment, so your ${what} ended on ${say(day)}. You won’t be charged again.`, `Your account is back on the free version, and your timetable and saved weeks are still there. If this isn’t what you wanted, you can join again at ${SITE}/#pricing or reply to this email.`]);
  return mail(`You’ve cancelled your ${what}`, [
    now ? `This is to confirm that your ${what} was cancelled and ended on ${say(day)}. You won’t be charged again.` : `This is to confirm that you’ve cancelled your ${what}. It ends on ${say(day)}, and you won’t be charged again.`,
    now ? "Your account is back on the free version, and your timetable and saved weeks are still there." : `You keep ${thing} until then. After that your account goes back to the free version, and your timetable and saved weeks stay.`,
    ...(now ? ["If you cancelled inside your 14 days to change your mind, you get all of your money back within 14 days, to the card you paid with. If it hasn’t arrived by then, reply to this email."]
      : w && paid ? [`You are still inside your 14 days to change your mind, which finish at the end of ${say(w.to)}. If you would rather stop now and have your ${pounds(paid)} back, reply to this email by then and say so.`] : []),
    ...(now ? [] : [`Want to stay after all? You can switch it back on before ${say(day)}: open My space on the site and tap “Manage or cancel”.`]),
  ]);
}

// The words next to the Subscribe button on Stripe's own page (plain text with **bold**, up to 1,200 characters).
export function buttonWords(plan: string, pence: number, freeDays = 0): string {
  const price = pounds(pence), every = plan === "yearly" ? "year" : "month", yearly = plan === "yearly";
  return [
    `**You pay ${freeDays ? `nothing for ${freeDays} days` : `${price} today`}, then ${price} every ${every} until you cancel.**${yearly ? ` That is about ${pounds(Math.round(pence / 12))} a month.` : ""} There is no minimum time, so the least you pay is ${price}. We email you at least ${PRICE_NOTICE} days before any price change.`,
    `**To cancel:** go to lecturelift.co.uk/cancel, or email ${HELLO}. Cancel at any time, with no notice.`,
    `**Reminders:** we email you ${yearly ? `${EARLY[1]} to ${EARLY[0]} days before each yearly payment, and again ${MAIN[1]} to ${MAIN[0]} days before it` : `${MAIN[1]} to ${MAIN[0]} days before a payment, about every six months`}.`,
    `**14 days to change your mind:** full refund within 14 days of starting${yearly ? ", and of each yearly renewal" : ""}. The full details are at lecturelift.co.uk/#terms`,
  ].join("\n\n");
}
