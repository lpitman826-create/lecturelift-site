// LectureLift timetable link (v141): opens the link a student pasted and sends back when their lectures are.
// A web page isn't allowed to read a calendar on another site, so the planner asks this function to do it.
//
// - Only times go back: starts, ends, repeats and cancellations. Titles, rooms, people and notes are left out.
// - Nothing is kept. Neither the link nor the calendar is saved, or written to the log.
// - Anyone can call it, because the planner works without an account. So it is strict: https links on public
//   addresses only, 4 redirects, 8 seconds, 5 MB, 120 links every 10 minutes from one internet address (a whole
//   campus can share one), and no answer unless the link really is a calendar.
//
// To put it live: Supabase > Edge Functions > deploy a new function called "timetable" with this file, with "Verify JWT"
// off (the site's key is a publishable key, which is not a JWT). It needs no secrets. Then set timetable.link to true in LL_CONFIG.

const SITES = ['https://lecturelift.co.uk', 'https://www.lecturelift.co.uk'];
const MAX_BYTES = 5 * 1024 * 1024, MAX_MS = 8000, MAX_HOPS = 4, MAX_EVENTS = 4000, DAY = 864e5;
const PER_PLACE = 120, WINDOW = 10 * 60 * 1000;

// Stops with a short code. The planner turns it into a sentence (WHY in index.html):
// link = not a link we can open, denied = the site said no, page = not a calendar, big, slow, failed, busy.
class Stop extends Error {}

// ---------- which addresses it will open ----------
const NOT_PUBLIC = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa|test|example|invalid|onion|supabase\.(co|com|in|net))$/;

export function address(raw: string, base?: string): URL {
  let u: URL;
  try { u = new URL(raw.trim().replace(/^(webcals?|http):/i, 'https:'), base); } catch { throw new Stop('link'); }
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (u.protocol !== 'https:' || u.port || u.username || u.password) throw new Stop('link');
  if (!/^([a-z0-9_-]+\.)+[a-z]([a-z0-9-]*[a-z0-9])$/.test(host) || NOT_PUBLIC.test(host)) throw new Stop('link');   // a name, never a bare number like 10.0.0.1
  u.hash = '';
  return u;
}

export function isPublic(ip: string): boolean {
  if (ip.includes(':')) return /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2001:0?db8|2002):/i.test(ip);
  const [a, b, c] = ip.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32)
    || (a === 192 && (b === 168 || (b === 0 && c < 3) || (b === 88 && c === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
}

// A public name can still point at a private address, so look it up first. (If a lookup isn't possible, opening it will fail as well.)
async function checkName(host: string): Promise<void> {
  const ask = async (type: 'A' | 'AAAA'): Promise<string[]> => { try { return await Deno.resolveDns(host, type); } catch { return []; } };
  if ((await Promise.all([ask('A'), ask('AAAA')])).flat().some((ip) => !isPublic(ip))) throw new Stop('link');
}

// ---------- opening it ----------
async function open(link: string, signal: AbortSignal): Promise<string> {
  let u = address(link);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    await checkName(u.hostname);
    const r = await fetch(u.href, { redirect: 'manual', signal, headers: { accept: 'text/calendar, text/plain;q=0.8, */*;q=0.5', 'user-agent': 'LectureLift timetable import' } });
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (next) { await r.body?.cancel(); u = address(next, u.href); continue; }
    if (!r.ok) { await r.body?.cancel(); throw new Stop([401, 403, 404, 410].includes(r.status) ? 'denied' : 'failed'); }
    return await read(r);
  }
  throw new Stop('failed');
}

async function read(r: Response): Promise<string> {
  if (!r.body) throw new Stop('page');
  const reader = r.body.getReader(), dec = new TextDecoder();
  let text = '', size = 0, looked = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (value) { size += value.length; text += dec.decode(value, { stream: true }); }
    if (size > MAX_BYTES) { await reader.cancel(); throw new Stop('big'); }
    if (!looked && (done || size > 1024)) {   // a web page, such as a login screen: no need to download the rest
      looked = true;
      if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text)) { await reader.cancel(); throw new Stop('page'); }
    }
    if (done) return text;
  }
}

// ---------- only the times ----------
const WHEN = /^\d{8}(T\d{6}Z?)?$/;
export function times(text: string, now = Date.now()): string {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
  const from = day(now - 220 * DAY), to = day(now + 220 * DAY);   // the planner looks 30 weeks each way
  const ids = new Map<string, number>(), out = ['BEGIN:VCALENDAR'];
  let ev: Record<string, string> | null = null, skipped: string[] = [], inside = 0, n = 0;
  for (const line of text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')) {
    const at = line.indexOf(':'); if (at < 1) continue;
    const name = line.slice(0, at).split(';')[0].toUpperCase(), value = line.slice(at + 1).trim();
    if (name === 'BEGIN') { if (ev) inside++; else if (value.toUpperCase() === 'VEVENT') { ev = {}; skipped = []; inside = 0; } continue; }
    if (!ev) continue;
    if (name === 'END' && inside) { inside--; continue; }   // the end of a reminder inside the event
    if (inside) continue;
    if (name !== 'END') {
      if (/^(DTSTART|DTEND|RECURRENCE-ID)$/.test(name) && WHEN.test(value)) ev[name] = value;
      else if (name === 'DURATION' && /^P[0-9DTHMSW]+$/.test(value)) ev[name] = value;
      else if (name === 'RRULE' && /^[A-Z0-9=;,:+-]+$/i.test(value)) ev[name] = value;
      else if (name === 'STATUS' && /^CANCELLED$/i.test(value)) ev[name] = 'CANCELLED';
      else if (name === 'EXDATE') skipped.push(...value.split(',').filter((v) => WHEN.test(v)));
      else if (name === 'UID') { if (!ids.has(value)) ids.set(value, ids.size + 1); ev.UID = String(ids.get(value)); }   // a plain number instead of the calendar's own id
      continue;
    }
    const e = ev, start = (e.DTSTART || '').slice(0, 8), until = /UNTIL=(\d{8})/i.exec(e.RRULE || '');
    ev = null;
    if (!/T/.test(e.DTSTART || '') || n >= MAX_EVENTS) continue;   // all-day events are not lectures
    if (e.RRULE ? (until && until[1] < from) : (!e['RECURRENCE-ID'] && (start < from || start > to))) continue;
    n++;
    out.push('BEGIN:VEVENT', ...Object.keys(e).map((k) => k + ':' + e[k]), ...(skipped.length ? ['EXDATE:' + skipped.join(',')] : []), 'END:VEVENT');
  }
  return out.concat('END:VCALENDAR').join('\n');
}

// ---------- not too many at once ----------
const seen = new Map<string, number[]>();   // in memory only, and forgotten after ten minutes
function tooMany(who: string, now = Date.now()): boolean {
  for (const [k, v] of seen) if (now - v[v.length - 1] > WINDOW) seen.delete(k);
  const mine = (seen.get(who) || []).filter((t) => now - t < WINDOW);
  if (mine.length >= PER_PLACE) return true;
  seen.set(who, [...mine, now]);
  return false;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('origin') || '';
  const cors = { 'access-control-allow-origin': SITES.includes(origin) ? origin : SITES[0], 'access-control-allow-headers': 'apikey, content-type', 'access-control-allow-methods': 'POST', 'access-control-max-age': '86400', vary: 'Origin' };
  const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST' || !SITES.includes(origin)) return say(403, { error: 'link' });
  const stop = new AbortController();
  let clock: ReturnType<typeof setTimeout> | undefined;
  try {
    const from = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    if (from && tooMany(from)) throw new Stop('busy');
    const asked = await req.text();
    let link: unknown;
    try { link = asked.length < 5000 ? JSON.parse(asked).link : ''; } catch { /* said below */ }
    if (typeof link !== 'string' || !link) throw new Stop('link');
    const late = new Promise<never>((_, no) => { clock = setTimeout(() => { no(new Stop('slow')); stop.abort(); }, MAX_MS); });
    return say(200, { calendar: times(await Promise.race([open(link, stop.signal), late])) });
  } catch (err) {
    const code = err instanceof Stop ? err.message : 'failed';
    return say(code === 'busy' ? 429 : 422, { error: code });
  } finally {
    clearTimeout(clock);
  }
});
