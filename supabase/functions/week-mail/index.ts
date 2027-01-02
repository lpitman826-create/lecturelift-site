// LectureLift "email me my week" (v144): sends someone the week they just planned, with no account and no password.
//
// - The email has their week, a calendar file with the next 7 days, and a link that carries the plan itself, so it opens anywhere.
// - Only if they say yes, on the site (v150: "Email me every Sunday") or from that email: one email on Sunday evenings with the week ahead.
// - Or (v151) they say when their lectures start again, and get their week once more, on the Sunday before that.
// - Anyone can type an address into the site. So the second Sunday email to somebody who has never opened their week from one asks "Keep these
//   coming?", and they pause until somebody does. Nor can the site change the week in the Sunday emails of somebody who has: that takes the link in the email.
// - What we keep (table week_mail): the address and, while a Sunday email is to come, a copy of the week. It goes when they stop, 30 days after the last
//   email if Sundays are off or nobody ever opened one, or after 8 weeks without opening their week. If you change that, change the Privacy policy to match.
// - Anyone can type any address in, so no words from the page go into an email (session names have to be on the lists below), and
//   the database allows 3 emails a day to one address and 70 a day in all: Resend's free plan sends 100, and sign-ups need some of those.
// - Nothing about a person is written to the log.
//
// To put it live: 1) run tools/supabase-v144.sql, then v149, v150 and v151, 2) in Supabase > Edge Functions deploy a new function called "week-mail" with this file and
// "Verify JWT" off (the site's key is not a JWT, and mail apps have no key at all), 3) set weekMail.on to true in LL_CONFIG.
// It uses the same RESEND_API_KEY secret as the plan emails. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

const SITE = 'https://lecturelift.co.uk', SITES = [SITE, 'https://www.lecturelift.co.uk'], ME = 'hello@lecturelift.co.uk';
const SB = Deno.env.get('SUPABASE_URL')!, SK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, RESEND = Deno.env.get('RESEND_API_KEY') || '';
const KEY = /^[0-9a-f]{32}$/, WINDOW = 10 * 60 * 1000, LAST_WEEK = 50;   // LAST_WEEK: days without a look at their week before "this is the last one" (the database deletes after 56)

// Stops with a short code. The page turns it into a sentence (WHY in index.html): email, plan, often, busy, gone, failed.
class Stop extends Error {}

// ---------- a week, as the page sends it ----------
type Item = { d: number; s: number; run: boolean; name: string; mins: number };   // d 0 = Monday, s 0 = 6:00
export type Week = { plan: string; cy: boolean; work: boolean; items: Item[] };   // work: someone with a job, so the words say work, not lectures (v148)
type When = Item & { day: string };

// Every session name a plan can have without Plus, with its Welsh. tests/specs/v144-mail.spec.js checks them against the planner.
export const NAMES: Record<string, string> = {
  'Upper body': 'Rhan uchaf y corff', 'Lower body': 'Rhan isaf y corff', 'Push and pull': 'Gwthio a thynnu', 'Full body': 'Corff cyfan',
  'Cardio intervals': 'Ysbeidiau cardio', 'Full body circuit': 'Cylched i’r corff cyfan', 'Steady cardio': 'Cardio cyson', 'Core and mobility': 'Craidd a symudedd',
  'Strength for sport': 'Cryfder ar gyfer chwaraeon', 'Speed and agility': 'Cyflymder ac ystwythder', 'Conditioning': 'Cyflyru', 'Mobility and recovery': 'Symudedd ac adferiad',
  'Lower body strength and power': 'Cryfder a phŵer rhan isaf y corff', 'Upper body strength': 'Cryfder rhan uchaf y corff', 'Contact conditioning': 'Cyflyru ar gyfer cyswllt',
  'Lower body strength': 'Cryfder rhan isaf y corff', 'Upper body and core': 'Rhan uchaf y corff a’r craidd', 'Rotational core and upper body': 'Craidd cylchdro a rhan uchaf y corff',
  'Jump and landing control': 'Neidio a rheoli glanio', 'Rotation and shoulder care': 'Cylchdroi a gofal ysgwyddau',
  'Easy run': 'Rhediad hawdd', 'Intervals': 'Ysbeidiau', 'Steady run': 'Rhediad cyson', 'Hill run': 'Rhediad bryniau', 'Interval run': 'Rhediad ysbeidiau',
  'Easy recovery run': 'Rhediad adfer hawdd', 'Tempo run': 'Rhediad tempo', 'Hill sprints': 'Gwibiau bryn', 'Repeat sprints': 'Gwibiau ailadrodd',
  'Gym session': 'Sesiwn gampfa', 'Run': 'Rhedeg',
};
const PLAN = /^1\.[0-4]{112}\.(muscle|fitter|sport)\.[01]{7}\.[01]{7}\.(fit|any|am|mid|pm|eve)\.\d\d\.\d\d\.[a-z]{5,12}\.[01]$/;   // packPlan() in index.html

export function readWeek(b: any): Week {
  const whole = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
  if (typeof b?.plan !== 'string' || !PLAN.test(b.plan) || !Array.isArray(b.items) || !b.items.length || b.items.length > 28) throw new Stop('plan');
  const items = b.items.map((x: any) => {
    if (!Array.isArray(x) || !whole(x[0], 0, 6) || !whole(x[1], 0, 15) || !whole(x[2], 0, 1) || !whole(x[4], 10, 120)) throw new Stop('plan');
    return { d: x[0], s: x[1], run: x[2] === 1, name: typeof x[3] === 'string' && Object.hasOwn(NAMES, x[3]) ? x[3] : x[2] ? 'Run' : 'Gym session', mins: x[4] };
  });
  const lang = typeof b.lang === 'string' ? b.lang : '';   // en or cy, and in the database also en-work or cy-work
  return { plan: b.plan, cy: lang.startsWith('cy'), work: b.work === 1 || lang.endsWith('-work'), items: items.sort((a: Item, z: Item) => a.d - z.d || a.s - z.s) };
}

export function readAddress(v: unknown): string {
  const to = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (to.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(to)) throw new Stop('email');
  return to;
}

// ---------- days, always in UK time ----------
const UK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
export function ukNow(ms: number) {
  const p = Object.fromEntries(UK.formatToParts(ms).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour };
}
const noon = (day: string) => new Date(day + 'T12:00:00Z');
const plus = (day: string, n: number) => new Date(+noon(day) + n * 864e5).toISOString().slice(0, 10);
const gap = (from: string, to: string) => Math.round((+noon(to) - +noon(from)) / 864e5);
const weekday = (day: string) => (noon(day).getUTCDay() + 6) % 7;

// v151: the page sends the Monday their lectures start again, and their week goes out on the Sunday before it. Never today or earlier, and ten weeks ahead at most.
export function sundayBefore(monday: unknown, today: string): string {
  const day = typeof monday === 'string' && /^\d{4}-\d\d-\d\d$/.test(monday) && !Number.isNaN(+noon(monday)) ? plus(monday, -1) : '', away = day ? gap(today, day) : 0;
  if (away < 1 || away > 70 || weekday(day) !== 6) throw new Stop('failed');
  return day;
}

// Each session's next turn from now on, soonest first: the same rule as the calendar buttons on the site.
export function upNext(w: Week, now: number): When[] {
  const { day, hour } = ukNow(now), today = weekday(day);
  return w.items.map((x) => { const off = (x.d - today + 7) % 7; return { ...x, day: plus(day, off || x.s + 6 > hour ? off : 7) }; })
    .sort((a, z) => a.day.localeCompare(z.day) || a.s - z.s);
}
const weekFrom = (w: Week, monday: string): When[] => w.items.map((x) => ({ ...x, day: plus(monday, x.d) }));

// ---------- the words, in English and Welsh (style: i18n/GLOSSARY.md) ----------
const EN_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], CY_DAYS = ['Llun', 'Mawrth', 'Mercher', 'Iau', 'Gwener', 'Sadwrn', 'Sul'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CY_MONTHS = ['Ionawr', 'Chwefror', 'Mawrth', 'Ebrill', 'Mai', 'Mehefin', 'Gorffennaf', 'Awst', 'Medi', 'Hydref', 'Tachwedd', 'Rhagfyr'];
const sundayAfter = (day: string) => plus(day, 6 - weekday(day) || 7);   // never today: an email asked for on a Sunday has the coming week in it already
const short = (d: number, cy: boolean) => cy ? ['Llun', 'Maw', 'Mer', 'Iau', 'Gwe', 'Sad', 'Sul'][d] : EN_DAYS[d].slice(0, 3);
const date = (day: string, cy: boolean) => `${noon(day).getUTCDate()} ${(cy ? CY_MONTHS : EN_MONTHS)[noon(day).getUTCMonth()]}`;
const time = (s: number) => `${s + 6}:00`;
const nameOf = (x: Item, cy: boolean) => cy ? NAMES[x.name] : x.name;
const minutes = (n: number, cy: boolean) => cy ? `${n} munud` : `${n} min`;

// "3 gym sessions and 2 runs"
export function count(gym: number, run: number, cy: boolean): string {
  const g = gym ? (cy ? `${gym} sesiwn gampfa` : `${gym} gym session${gym === 1 ? '' : 's'}`) : '';
  const r = run ? (cy ? `${run} ${run === 2 ? 'rediad' : 'rhediad'}` : `${run} run${run === 1 ? '' : 's'}`) : '';
  return g && r ? `${g} ${cy ? (run === 1 || run === 8 || run === 11 ? 'ac' : 'a') : 'and'} ${r}` : g || r;
}
const countOf = (w: Week) => { const run = w.items.filter((x) => x.run).length; return count(w.items.length - run, run, w.cy); };

// A link that carries the week. The page takes the week and the key out of the address as soon as it opens.
// on (v150): the day they made it, so that a phone that has never seen this plan can still tell that they came back. It stays on that phone.
const link = (src: string, o: { plan?: string; key?: string; ask?: string; on?: string; cy?: boolean; work?: boolean }) =>
  `${SITE}/?src=${src}${o.plan ? `&week=${o.plan}` : ''}${o.key ? `&mail=${o.key}` : ''}${o.ask ? `&ask=${o.ask}` : ''}${o.on ? `&on=${o.on}` : ''}${o.cy ? '&lang=cy' : ''}${o.work ? '&for=work' : ''}`;
// Who asked, for an address that nobody has shown is theirs, with an easy way out if it isn't.
const typed = (src: string, key: string, cy: boolean, when = cy ? 'bob dydd Sul' : 'every Sunday') => cy
  ? `Cawsoch yr e-bost hwn am i rywun deipio’r cyfeiriad hwn yn LectureLift a gofyn am ei wythnos ${when}. Nid chi oedd hynny? [Stopiwch yr e-byst hyn](${link(src, { key, ask: 'stop', cy })}) a byddwn ni’n dileu’r cyfeiriad. ${privacy(cy)}.`
  : `You got this because someone typed this address into LectureLift and asked for their week ${when}. Wasn’t that you? [Stop these emails](${link(src, { key, ask: 'stop' })}) and we’ll delete the address. ${privacy(cy)}.`;

// ---------- one list of parts makes both versions of an email ----------
// A string is a paragraph, and [words](address) in it is a link. h = heading, go/to = button, html/text = something drawn, small = the last lines.
export type Mail = { subject: string; text: string; html: string };
type Part = string | { h: string } | { go: string; to: string } | { html: string; text: string } | { small: string };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const linked = (s: string) => esc(s).replace(/\[([^\]]+)\]\((https:[^)\s]+)\)/g, '<a href="$2" style="color:#3350cc">$1</a>');
const plain = (s: string) => s.replace(/\[([^\]]+)\]\((https:[^)\s]+)\)\.?/g, '$1: $2');   // no full stop right after an address

function mail(subject: string, preview: string, cy: boolean, parts: Part[]): Mail {
  const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const text = parts.map((p) => typeof p === 'string' ? plain(p) : 'h' in p ? p.h.toUpperCase() : 'go' in p ? `${p.go}: ${p.to}` : 'small' in p ? '--\n' + plain(p.small) : p.text).filter(Boolean).join('\n\n') + '\n';
  const body = parts.map((p) =>
    typeof p === 'string' ? `<p style="margin:0 0 16px">${linked(p)}</p>`
    : 'h' in p ? `<h2 style="margin:26px 0 8px;font-size:18px;line-height:1.3;color:#1a2440">${esc(p.h)}</h2>`
    : 'go' in p ? `<p style="margin:0 0 20px"><a href="${esc(p.to)}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#3d5ce0;color:#ffffff;font-weight:700;text-decoration:none">${esc(p.go)}</a></p>`
    : 'small' in p ? '' : p.html).join('\n');
  const foot = parts.map((p) => typeof p === 'object' && 'small' in p ? `<p style="margin:16px 4px 0;font-size:13px;line-height:1.5;color:#56627f">${linked(p.small)}</p>` : '').join('');
  const html = `<!doctype html><html lang="${cy ? 'cy' : 'en-GB'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f3f5fc;${FONT};font-size:16px;line-height:1.55;color:#1a2440"><div style="display:none;max-height:0;overflow:hidden">${esc(preview)}</div>
<div style="max-width:560px;margin:0 auto;padding:24px 16px"><p style="margin:0 0 14px;font-size:20px;font-weight:800;color:#3d5ce0">LectureLift</p>
<div style="background:#ffffff;border-radius:16px;padding:24px 20px 8px">
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:#1a2440">${esc(subject)}</h1>
${body}
</div>${foot}</div></body></html>`;
  return { subject, text, html };
}

// The coloured week, drawn like the one on the site: a row for each day and a box for each hour. The list under it says the same in words.
function picture(w: Week): Part {
  const FILL: Record<string, string> = { '1': '#c1c5cf', '2': '#dde0e7', '3': '#8a4fd3', g: '#3d5ce0', r: '#f08a3c', '': '#f3f5fc' };
  const marks = w.plan.split('.')[1], box = [...Array(7)].map((_, d) => [...marks.slice(d * 16, d * 16 + 16)].map((v) => v === '0' || v === '4' ? '' : v));
  w.items.forEach((x) => { box[x.d][x.s] = x.run ? 'r' : 'g'; });
  let lo = 3, hi = 10, last = 5;   // 9:00 to 16:00, Monday to Friday, and wider only when the week is
  box.forEach((row, d) => row.forEach((v, s) => { if (v) { lo = Math.min(lo, s); hi = Math.max(hi, s); last = Math.max(last, d + 1); } }));
  const hours = [...Array(hi - lo + 1)].map((_, i) => lo + i), small = 'font-size:12px;line-height:16px;color:#56627f';
  const rows = box.slice(0, last).map((row, d) => `<tr><td width="38" style="width:38px;font-size:13px;line-height:20px;font-weight:700">${short(d, w.cy)}</td>`
    + hours.map((s) => `<td bgcolor="${FILL[row[s]]}" style="background:${FILL[row[s]]};border-radius:5px;height:20px;font-size:1px;line-height:20px">&nbsp;</td>`).join('') + '</tr>');
  const used = (v: string) => box.some((row) => row.includes(v));
  const key = ([['1', w.work ? 'Work' : 'Lecture', w.work ? 'Gwaith' : 'Darlith'], ['g', 'Gym', 'Campfa'], ['r', 'Run', 'Rhedeg'], ['2', 'Other', 'Arall'], ['3', 'Match', 'Gêm']] as const)
    .filter(([v]) => used(v)).map(([v, en, cy]) => `<span style="color:${FILL[v]}">&#9632;</span>&nbsp;${w.cy ? cy : en}`).join('&nbsp;&nbsp; ');
  return {
    text: '',
    html: `<p style="margin:0 0 4px;font-size:13px;color:#56627f">${key}</p>
<table role="presentation" aria-hidden="true" width="100%" cellpadding="0" cellspacing="3" style="width:100%;margin:0 0 20px;border-collapse:separate;border-spacing:3px;table-layout:fixed">
<tr><td width="38" style="width:38px"></td>${hours.map((s) => `<td style="${small};overflow:visible;white-space:nowrap">${s % 3 ? '' : time(s)}</td>`).join('')}</tr>
${rows.join('\n')}
</table>`,
  };
}

function sessions(list: When[], cy: boolean): Part {
  const say = (x: When) => `${short(weekday(x.day), cy)} ${date(x.day, cy)}, ${time(x.s)}`;
  return {
    text: list.map((x) => `- ${say(x)}: ${nameOf(x, cy)}, ${minutes(x.mins, cy)}`).join('\n'),
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 18px;border-collapse:collapse">
${list.map((x) => `<tr><td style="padding:9px 0 9px 12px;border-left:4px solid ${x.run ? '#f08a3c' : '#3d5ce0'};border-bottom:6px solid #ffffff"><strong>${say(x)}</strong><br>${esc(nameOf(x, cy))}, ${minutes(x.mins, cy)}</td></tr>`).join('\n')}
</table>`,
  };
}

// ---------- the emails ----------
const privacy = (cy: boolean) => `[${cy ? 'Preifatrwydd' : 'Privacy'}](${SITE}/#privacy)`;

// The offer of Sunday emails, for somebody who doesn't get them.
const wantSundays = (src: string, { plan, cy, work }: Week, key: string, on: string): Part[] => [
  { h: cy ? 'Eisiau’r wythnos i ddod bob dydd Sul?' : 'Want the week ahead every Sunday?' },
  cy ? `Un e-bost ar nos Sul, fel ei bod hi’n hawdd ailgydio ar ôl colli sesiwn. [Ydw, e-bostiwch fi ar ddydd Sul](${link(src, { plan, key, ask: 'sunday', on, cy, work })})`
    : `One email on Sunday evening, so it’s easy to pick up again after a missed session. [Yes, email me on Sundays](${link(src, { plan, key, ask: 'sunday', on, work })})`,
];

// Straight away, when someone asks for their week. Their Sunday emails are off; on (they stay as they are); new, asked for just now; or other, which is on,
// asked for again now, and with a different week in them that only a link in that inbox may change.
// v151: later is the copy for now, when they have said when their lectures start again. wait is a single email while that one is still to come. back is its Sunday.
export function firstMail(w: Week, key: string, now: number, sundays: 'off' | 'on' | 'new' | 'other' | 'later' | 'wait' = 'off', wantsTips = false, back = ''): Mail {
  const { cy, plan, work } = w, list = upNext(w, now), what = countOf(w), on = ukNow(now).day, off = gap(on, list[0].day), file = fileName(cy);
  const when = off === 0 ? (cy ? 'heddiw' : 'today') : off === 1 ? (cy ? 'yfory' : 'tomorrow') : short(list[0].d, cy);
  return mail(cy ? `Eich wythnos: ${what}` : `Your week: ${what}`, `${cy ? 'Yn gyntaf' : 'First up'}: ${when} ${time(list[0].s)}, ${nameOf(list[0], cy)}`, cy, [
    cy ? `Dyma’r wythnos wnaethoch chi ar LectureLift, gyda’ch sesiynau wedi’u ffitio o gwmpas eich ${work ? 'gwaith' : 'darlithoedd'}.` : `Here’s the week you made on LectureLift, with your sessions fitted around your ${work ? 'work' : 'lectures'}.`,
    picture(w),
    { go: cy ? 'Agor fy wythnos' : 'Open my week', to: link('week', { plan, key, on, cy, work }) },
    cy ? 'Cadwch yr e-bost hwn. Mae’r botwm yn agor eich wythnos ar unrhyw ffôn neu liniadur, heb gyfrinair.' : 'Keep this email. The button opens your week on any phone or laptop, with no password.',
    { h: cy ? 'Eich 7 diwrnod nesaf' : 'Your next 7 days' },
    sessions(list, cy),
    cy ? `I’w rhoi yn eich calendr, agorwch y ffeil ${file} sydd gyda’r e-bost hwn.` : `To put them in your calendar, open the file ${file} that came with this email.`,
    ...({
      on: [],
      wait: [],
      off: wantSundays('week', w, key, on),
      later: [
        { h: cy ? `Daw’r un nesaf ddydd Sul ${date(back, cy)}` : `The next one comes on Sunday ${date(back, cy)}` },
        cy ? 'Mae hynny mewn pryd i’ch darlithoedd ailddechrau. Os bydd eich amserlen yn newid cyn hynny, agorwch eich wythnos gyda’r botwm uchod a newidiwch hi yno. Bydd yr un nesaf yn cynnwys eich wythnos newydd.'
          : 'That’s in time for your lectures starting again. If your timetable changes before then, open your week with the button above and change it there. The next one will have your new week.',
      ],
      new: [
        { h: cy ? `Daw’r un nesaf ddydd Sul ${date(sundayAfter(on), cy)}` : `The next one comes on Sunday ${date(sundayAfter(on), cy)}` },
        cy ? 'Un e-bost bob nos Sul gyda’r wythnos i ddod, fel ei bod hi’n hawdd ailgydio ar ôl colli sesiwn.' : 'One email every Sunday evening with the week ahead, so it’s easy to pick up again after a missed session.',
      ],
      other: [
        { h: cy ? 'Mae wythnos wahanol yn eich e-byst dydd Sul' : 'Your Sunday emails have a different week in them' },
        cy ? `Eisiau hon o hyn ymlaen? [Defnyddio’r wythnos hon yn ei lle](${link('week', { plan, key, ask: 'sunday', on, cy, work })})` : `Want this one from now on? [Use this week instead](${link('week', { plan, key, ask: 'sunday', on, work })})`,
      ],
    } as Record<string, Part[]>)[sundays],
    ...(wantsTips ? [cy ? `Fe wnaethoch chi dicio “awgrymiadau a chynigion” hefyd. Agorwch eich wythnos o’r e-bost hwn i gadarnhau. Os nad chi oedd hynny, anwybyddwch hyn: heb gadarnhad, fyddwn ni ddim yn eu hanfon. [Stopio pob e-bost](${link('week', { key, ask: 'stop', cy })}).`
      : `You also ticked “tips and offers”. Open your week from this email to confirm. If that wasn’t you, ignore this: without that, we won’t send them. [Stop all emails](${link('week', { key, ask: 'stop' })}).`] : []),
    { small: sundays === 'new' ? typed('week', key, cy) : sundays === 'later' ? typed('week', key, cy, cy ? `nawr ac ar ddydd Sul ${date(back, cy)}` : `now and on Sunday ${date(back, cy)}`) : sundays === 'wait'
      ? (cy ? `Cawsoch yr e-bost hwn am i rywun deipio’r cyfeiriad hwn yn LectureLift a gofyn am ei wythnos. Mae’r un ar gyfer dydd Sul ${date(back, cy)} yn dal i ddod. [Stopio pob e-bost](${link('week', { key, ask: 'stop', cy })}). ${privacy(cy)}.`
        : `You got this because someone typed this address into LectureLift and asked for their week. The one for Sunday ${date(back, cy)} is still coming. [Stop all emails](${link('week', { key, ask: 'stop' })}). ${privacy(cy)}.`)
      : sundays !== 'off'
      ? (cy ? `Cawsoch yr e-bost hwn am i rywun deipio’r cyfeiriad hwn yn LectureLift a gofyn am ei wythnos. Mae’r e-bost dydd Sul yn dal i ddod. [Stopio pob e-bost](${link('week', { key, ask: 'stop', cy })}). ${privacy(cy)}.`
        : `You got this because someone typed this address into LectureLift and asked for their week. Your Sunday email carries on as before. [Stop all emails](${link('week', { key, ask: 'stop' })}). ${privacy(cy)}.`)
      : (cy ? `Cawsoch yr e-bost hwn am i rywun deipio’r cyfeiriad hwn yn LectureLift a gofyn am ei wythnos. ${wantsTips ? 'Ar wahân i’r awgrymiadau rydych chi’n eu cadarnhau, fyddwn' : 'Fyddwn'} ni ddim yn anfon un arall oni bai eich bod chi’n gofyn, a byddwn ni’n dileu cyfeiriad eich wythnos ar ôl 30 diwrnod. [Ei ddileu nawr](${link('week', { key, ask: 'stop', cy })}). ${privacy(cy)}.`
        : `You got this because someone typed this address into LectureLift and asked for their week. ${wantsTips ? 'Apart from any tips you confirm, we' : 'We'} won’t send another unless you ask, and we delete your week’s address after 30 days. [Delete it now](${link('week', { key, ask: 'stop' })}). ${privacy(cy)}.`) },
  ]);
}

// A smaller version of the same week: the first and last gym days and one run. null if there is nothing to take away.
export function easier(w: Week): { plan: string; gym: number; run: number } | null {
  const p = w.plan.split('.'), days = (run: boolean) => [...new Set(w.items.filter((x) => x.run === run).map((x) => x.d))], g = days(false), r = days(true);
  if (p[1].includes('4') || (g.length < 3 && r.length < 2)) return null;   // 4: they placed their gym sessions by hand
  const gym = g.length > 2 ? [g[0], g[g.length - 1]] : g, run = r.length > 1 ? [r.find((d) => !gym.includes(d)) ?? r[0]] : r;
  const bits = (on: number[]) => [0, 1, 2, 3, 4, 5, 6].map((d) => +on.includes(d)).join('');
  p[3] = bits(gym); p[4] = bits(run);
  return { plan: p.join('.'), gym: gym.length, run: run.length };
}

// Sunday evening, only for people who said yes. on = the day they made that week. last = they have not opened it for so long that the emails are about to stop.
// unseen = nobody has opened it from that inbox yet. With last as well, this is the second Sunday email, and there is no third without a tap.
export function sundayMail(w: Week, key: string, sunday: string, { on = '', last = false, unseen = false } = {}): Mail {
  const { cy, plan, work } = w, monday = plus(sunday, 1), end = plus(sunday, 7), less = easier(w), what = countOf(w), easy = less && link('sunday', { plan: less.plan, key, ask: 'easy', on, cy, work });
  const keep = last && unseen, head = cy ? `Eich wythnos i ddod: ${what}` : `Your week ahead: ${what}`;
  return mail(keep ? `${cy ? 'Eisiau dal i gael y rhain?' : 'Keep these coming?'} ${head}` : head, keep ? (cy ? 'Dyma’r un olaf, oni bai eich bod chi’n gofyn am ragor.' : 'This is the last one, unless you ask for more.') : cy ? 'Dechreuwch o’r newydd gyda hon.' : 'Start fresh with this one.', cy, [
    ...(keep ? [cy ? 'Dydyn ni ddim yn gwybod a yw’r e-byst dydd Sul hyn o ddefnydd i chi, felly dyma’r un olaf, oni bai eich bod chi’n gofyn am ragor neu’n agor eich wythnos.' : 'We can’t tell whether these Sunday emails are any use to you, so this is the last one, unless you ask for more or open your week.',
      { go: cy ? 'Ydw, daliwch i’w hanfon' : 'Yes, keep them coming', to: link('sunday', { plan, key, ask: 'keep', on, cy, work }) }] as Part[] : []),
    cy ? `Dydd Llun ${date(monday, cy)} i ddydd Sul ${date(end, cy)}.` : `Monday ${date(monday, cy)} to Sunday ${date(end, cy)}.`,
    ...(last && !unseen ? [cy ? 'Dydych chi ddim wedi agor eich wythnos ers sbel, felly dyma’r e-bost dydd Sul olaf. Eisiau eu cadw? Agorwch eich wythnos.' : 'You haven’t opened your week for a while, so this is the last Sunday email. Want to keep them? Just open your week.'] : []),
    picture(w),
    { go: cy ? 'Agor fy wythnos' : 'Open my week', to: link('sunday', { plan, key, on, cy, work }) },
    { h: cy ? 'Eich sesiynau' : 'Your sessions' },
    sessions(weekFrom(w, monday), cy),
    { h: cy ? 'Wedi colli rhai yr wythnos diwethaf?' : 'Missed some last week?' },
    cy ? 'Peidiwch â cheisio dal i fyny. Dechreuwch o’r newydd gyda hon.' : 'Don’t try to catch up. Start fresh with this one.',
    ...(less ? [cy ? `Gormod yr wythnos hon? [Newidiwch i un haws](${easy}) gyda ${count(less.gym, less.run, cy)}.` : `Too much this week? [Switch to an easier one](${easy}) with ${count(less.gym, less.run, cy)}.`] : []),
    { small: unseen ? typed('sunday', key, cy) : cy ? `Fe wnaethoch chi ofyn am yr e-bost hwn bob dydd Sul. [Stopio’r e-byst hyn](${link('sunday', { key, ask: 'stop', cy })}). ${privacy(cy)}.` : `You asked for this email every Sunday. [Stop these emails](${link('sunday', { key, ask: 'stop' })}). ${privacy(cy)}.` },
  ]);
}

// v151. The Sunday before their lectures start again, once. Plans are often made weeks earlier, so how to change the days comes first. late = it couldn't go
// that Sunday, so it goes a week after: still their week, but not the first one back.
export function backMail(w: Week, key: string, sunday: string, { on = '', late = false } = {}): Mail {
  const { cy, plan, work } = w, monday = plus(sunday, 1), end = plus(sunday, 7), less = easier(w), what = countOf(w);
  const go = (ask: string, to = plan) => link('term', { plan: to, key, ask, on, cy, work });
  return mail(late ? (cy ? `Eich wythnos i ddod: ${what}` : `Your week ahead: ${what}`) : cy ? `Eich wythnos gyntaf yn ôl: ${what}` : `Your first week back: ${what}`,
    cy ? 'Amserlen newydd y tymor hwn? Newidiwch eich diwrnodau a bydd eich sesiynau’n symud i ffitio.' : 'New timetable this term? Change your days and your sessions move to fit.', cy, [
    cy ? `Mewn pryd i’ch darlithoedd ailddechrau: dydd Llun ${date(monday, cy)} i ddydd Sul ${date(end, cy)}.` : `In time for your lectures starting again: Monday ${date(monday, cy)} to Sunday ${date(end, cy)}.`,
    picture(w),
    { go: cy ? 'Agor fy wythnos' : 'Open my week', to: go('') },
    { h: cy ? 'Amserlen newydd y tymor hwn?' : 'New timetable this term?' },
    cy ? `[Newidiwch eich diwrnodau darlithoedd](${go('days')}) a bydd eich sesiynau’n symud i ffitio.` : `[Change your lecture days](${go('days')}) and your sessions move to fit.`,
    { h: cy ? 'Eich sesiynau' : 'Your sessions' },
    sessions(weekFrom(w, monday), cy),
    ...(less ? [cy ? `Gormod ar gyfer yr wythnos gyntaf? [Newidiwch i un haws](${go('easy', less.plan)}) gyda ${count(less.gym, less.run, cy)}.` : `Too much for a first week? [Switch to an easier one](${go('easy', less.plan)}) with ${count(less.gym, less.run, cy)}.`] : []),
    ...wantSundays('term', w, key, on),
    { small: cy ? `Cawsoch yr e-bost hwn am i rywun deipio’r cyfeiriad hwn yn LectureLift a gofyn am ei wythnos mewn pryd i’w ddarlithoedd ailddechrau. Fyddwn ni ddim yn anfon un arall oni bai eich bod chi’n gofyn, a byddwn ni’n dileu’r cyfeiriad ar ôl 30 diwrnod. [Ei ddileu nawr](${link('term', { key, ask: 'stop', cy })}). ${privacy(cy)}.`
      : `You got this because someone typed this address into LectureLift and asked for their week in time for their lectures. We won’t send another unless you ask, and we delete the address after 30 days. [Delete it now](${link('term', { key, ask: 'stop' })}). ${privacy(cy)}.` },
  ]);
}

// ---------- the calendar file ----------
const fileName = (cy: boolean) => cy ? 'fy-wythnos.ics' : 'my-week.ics';

// The next 7 days, at the times on the plan, with no alarms. The same session on the same day always has the same id, so opening a newer file updates it.
export function calendar(w: Week, now: number): string {
  const text = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,'), two = (n: number) => String(n).padStart(2, '0');
  const at = (day: string, mins: number) => `${day.replace(/-/g, '')}T${two(Math.floor(mins / 60))}${two(mins % 60)}00`;
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d+/g, '');
  const fold = (l: string) => { let out = '', n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 75) { out += '\r\n '; n = 1; } out += c; n += b; } return out; };   // a line is 75 bytes at most
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LectureLift//Week//EN', 'CALSCALE:GREGORIAN', ...upNext(w, now).flatMap((x) => [
    'BEGIN:VEVENT', `UID:ll-${x.day}-${x.s}-${x.run ? 'r' : 'g'}@lecturelift.co.uk`, `DTSTAMP:${stamp}`,
    `DTSTART:${at(x.day, (x.s + 6) * 60)}`, `DTEND:${at(x.day, (x.s + 6) * 60 + x.mins)}`,
    `SUMMARY:${text(`LectureLift: ${nameOf(x, w.cy)}`)}`, `DESCRIPTION:${text(w.cy ? 'Wedi’i gynllunio gyda LectureLift.' : 'Planned with LectureLift.')} ${SITE}`, 'END:VEVENT',
  ]), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
const base64 = (s: string) => btoa(Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(''));

// ---------- sending ----------
// The id stops the same email going out twice if a try is repeated. busy = Resend has no emails left for today or this month.
async function send(id: string, to: string, m: Mail, extra: Record<string, unknown> = {}): Promise<void> {
  for (let i = 0; ; i++) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json', 'Idempotency-Key': id },
      body: JSON.stringify({ from: `LectureLift <${ME}>`, to: [to], reply_to: ME, subject: m.subject, text: m.text, html: m.html, ...extra }),
    });
    if (r.ok) return;
    const why = await r.json().then((j) => String(j?.name), () => '');
    if (r.status === 429 && /quota/.test(why)) throw new Stop('busy');
    if (r.status === 422 && /^(validation_error|invalid_to_address)$/.test(why) && to !== ME) { console.error('week-mail: resend 422', why); throw new Stop('email'); }
    if (r.status !== 429 || i === 3) { console.error('week-mail: resend', r.status, why); throw new Stop('failed'); }
    await new Promise((ok) => setTimeout(ok, 1100));   // too many in one second: wait a moment
  }
}

// Everything in the database goes through one function there (week_mail_do in tools/supabase-v151.sql), so counting and saving happen in one step.
async function db(a: Record<string, unknown>): Promise<any> {
  const r = await fetch(`${SB}/rest/v1/rpc/week_mail_do`, { method: 'POST', headers: { apikey: SK, Authorization: `Bearer ${SK}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ a }) });
  if (!r.ok) { console.error('week-mail: database', r.status); throw new Stop('failed'); }
  return r.json();
}

// The "tips and offers" list (v149, tips_do in tools/supabase-v149.sql). It never gets in the way of the week itself.
async function tips(a: Record<string, unknown>): Promise<void> {
  try {
    const r = await fetch(`${SB}/rest/v1/rpc/tips_do`, { method: 'POST', headers: { apikey: SK, Authorization: `Bearer ${SK}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ a }) });
    if (!r.ok) console.error('week-mail: tips', r.status);
  } catch { console.error('week-mail: tips'); }
}
const saved = (w: Week) => ({ plan: w.plan, lang: (w.cy ? 'cy' : 'en') + (w.work ? '-work' : ''), items: w.items.map((x) => [x.d, x.s, +x.run, x.name, x.mins]) });   // how the database keeps a week
// The stop button that some mail apps show next to our name, on anything that comes every Sunday.
const stopButton = (key: string) => ({ headers: { 'List-Unsubscribe': `<${SB}/functions/v1/week-mail?k=${key}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
const stop = async (key: string) => { await tips({ do: 'stop', key }); await db({ do: 'stop', key }); };   // tips first: it needs to know whose key it is

// The Sunday run. The database starts it at 5pm and 6pm UTC, and the second time picks up whatever did not go the first time.
async function sundays(now: number): Promise<{ sent: number; failed: number }> {
  const { day } = ukNow(now); let sent = 0, failed = 0;
  if (weekday(day) !== 6) return { sent, failed };
  const due = await db({ do: 'due', day });
  for (const p of due.list) {
    try {
      const w = readWeek(p), unseen = !p.seen_on, last = unseen ? p.sundays > 0 : gap(p.seen_on, day) >= LAST_WEEK;
      await send(`sunday:${p.key}:${day}`, p.email, p.back ? backMail(w, p.key, day, { on: p.sent_on, late: p.back !== day }) : sundayMail(w, p.key, day, { on: p.sent_on, last, unseen }), stopButton(p.key));
      await db({ do: 'sent', key: p.key, day }); sent++;
    } catch { failed++; }
  }
  failed += due.left;
  await db({ do: 'ran', note: `${new Date(now).toISOString()} sent ${sent} failed ${failed}` });
  if (failed && new Date(now).getUTCHours() >= 18) {   // no more tries today, so tell Lewis (with no addresses)
    const text = `${sent} went out. ${failed} did not. If this keeps happening, look at the number of emails sent in Resend: its free plan stops at 100 a day.\n`;
    await send(`sunday-failed:${day}`, ME, { subject: `LectureLift: ${failed} Sunday email${failed === 1 ? '' : 's'} didn’t go out`, text, html: `<p>${text}</p>` }).catch(() => {});
  }
  return { sent, failed };
}

// ---------- not too many at once from one place ----------
const seen = new Map<string, number[]>();   // in memory only, and forgotten after ten minutes. A whole campus can share one address.
function tooMany(who: string, most: number, now = Date.now()): boolean {
  for (const [k, v] of seen) if (now - v[v.length - 1] > WINDOW) seen.delete(k);
  const mine = (seen.get(who) || []).filter((t) => now - t < WINDOW);
  if (mine.length >= most) return true;
  seen.set(who, [...mine, now]);
  return false;
}

async function answer(b: any, from: string): Promise<Record<string, unknown>> {
  const now = Date.now(), { day } = ukNow(now), key = KEY.test(b?.key) ? b.key : '';
  if (b?.do === 'send') {
    const to = readAddress(b.to), w = readWeek(b), back = b.later === undefined ? '' : sundayBefore(b.later, day);   // v151: "When do your lectures start again?"
    if (from && tooMany('send ' + from, 20)) throw new Stop('busy');
    const row = await db({ do: 'send', email: to, day, plan: w.plan });
    if (row.error) throw new Stop(row.error);
    const asks = b.sunday === true || !!back, yes = asks && !row.opened;   // v150: "Email me every Sunday". Somebody who gets those, and has opened one, has that Sunday covered too
    try {
      await send(`week:${crypto.randomUUID()}`, to, firstMail(w, row.key, now, yes ? (back ? 'later' : 'new') : row.sunday ? (asks && row.other ? 'other' : 'on') : row.back ? 'wait' : 'off', b.tips === true, back || row.back || ''),
        { attachments: [{ filename: fileName(w.cy), content: base64(calendar(w, now)) }], ...(yes ? stopButton(row.key) : {}) });
    } catch (err) { await db({ do: 'undo', key: row.key, day, fresh: row.fresh }); throw err; }
    if (yes && !(await db({ do: back ? 'later' : 'yes', key: row.key, day, back, ...saved(w) }))) throw new Stop('failed');
    if (b.tips === true) await tips({ do: 'ask', email: to });
    return { ok: true };   // never the key: only the person who can read that inbox gets it
  }
  if (from && tooMany(from, 200)) throw new Stop('busy');
  if (b?.do === 'stop') { if (key) await stop(key); return { ok: true }; }
  if (b?.do !== 'look' && b?.do !== 'sunday' && b?.do !== 'week') throw new Stop('failed');
  if (!key) throw new Stop('gone');
  const w = b.do === 'look' ? null : readWeek(b);   // sunday: Sundays on, or a change to the week they carry. week (v151): a change to the one that is waiting for its Sunday
  const row = await db(w ? { do: b.do, key, day, ...saved(w) } : { do: 'look', key, day });
  if (!row) throw new Stop('gone');
  await tips({ do: 'ok', key });   // they have the key, so the inbox is theirs
  return { ok: true, ...row };   // sunday: are they on? With "look" also plan, the week they carry, so another device can catch up, and back, the Sunday it is waiting for.
}

Deno.serve(async (req: Request): Promise<Response> => {
  const k = new URL(req.url).searchParams.get('k') || '';
  // That stop button. The app itself POSTs here. A person who opens the link lands on the site, which asks first.
  if (KEY.test(k)) {
    if (req.method !== 'POST') return new Response(null, { status: 302, headers: { location: link('sunday', { key: k, ask: 'stop' }) } });
    try { await stop(k); return new Response(null, { status: 200 }); } catch { return new Response(null, { status: 500 }); }
  }
  // The Sunday run. The database makes a ticket and sends it here, and each ticket works once, so nobody else can start it.
  const ticket = req.headers.get('x-ll-ticket');
  if (ticket) {
    if (!/^[0-9a-f-]{36}$/.test(ticket) || !(await db({ do: 'ticket', ticket }))) return new Response('bad ticket', { status: 400 });
    return Response.json(await sundays(Date.now()));
  }
  const origin = req.headers.get('origin') || '';
  const cors = { 'access-control-allow-origin': SITES.includes(origin) ? origin : SITE, 'access-control-allow-headers': 'apikey, content-type', 'access-control-allow-methods': 'POST', 'access-control-max-age': '86400', vary: 'Origin' };
  const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST' || !SITES.includes(origin)) return say(403, { error: 'failed' });
  try {
    const asked = await req.text();
    let b: unknown = null;
    try { b = asked.length < 5000 ? JSON.parse(asked) : null; } catch { /* said below */ }
    return say(200, await answer(b, (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()));
  } catch (err) {
    const code = err instanceof Stop ? err.message : 'failed';
    if (!(err instanceof Stop)) console.error('week-mail:', err instanceof Error ? err.name : 'error');
    return say(code === 'busy' || code === 'often' ? 429 : 422, { error: code });
  }
});
