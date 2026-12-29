// LectureLift phone reminders (v149): one notification an hour before each session, for phones that switched them on. No account, name or email.
//
// - The page sends the phone's push address and the week; table push_subs (tools/supabase-v149.sql) keeps them until reminders are turned off,
//   the phone says it has gone, or 8 weeks pass without LectureLift being opened. If you change that, change the Privacy policy to match.
// - No words from the page go into a notification: session names have to be on the list below (the same as week-mail's).
// - Only the big browser makers' push services are ever contacted.
// - The signing keys are made here the first time and kept in launch_settings, so there is no secret to set up.
//
// To put it live: run tools/supabase-v149.sql, deploy this as a new function called "push" with "Verify JWT" off, then set push.on to true in LL_CONFIG.

const SITE = 'https://lecturelift.co.uk', SITES = [SITE, 'https://www.lecturelift.co.uk'];
const SB = Deno.env.get('SUPABASE_URL')!, SK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

class Stop extends Error {}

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

// ---------- what the page sends ----------
type Item = [number, number, number, string, number, number];   // day (0 = Monday), slot (0 = 6:00), run, name, minutes, straight after a lecture
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export function readEndpoint(v: unknown): string {
  try { const u = new URL(String(v)); if (u.protocol === 'https:' && !u.port && !u.username && HOSTS.test(u.hostname) && u.href.length < 600) return u.href; } catch { /* said below */ }
  throw new Stop('phone');
}
export function readSave(b: any) {
  const whole = (n: unknown, lo: number, hi: number) => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
  const k = b?.sub?.keys;
  if (typeof k?.p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}=?$/.test(k.p256dh) || typeof k.auth !== 'string' || !/^[A-Za-z0-9_-]{22}(==)?$/.test(k.auth)) throw new Stop('phone');
  if (!Array.isArray(b.items) || b.items.length > 28) throw new Stop('plan');
  const items: Item[] = b.items.map((x: any) => {
    if (!Array.isArray(x) || !whole(x[0], 0, 6) || !whole(x[1], 0, 15) || !whole(x[2], 0, 1) || !whole(x[4], 10, 120)) throw new Stop('plan');
    return [x[0], x[1], x[2], typeof x[3] === 'string' && Object.hasOwn(NAMES, x[3]) ? x[3] : x[2] ? 'Run' : 'Gym session', x[4], x[5] === 1 ? 1 : 0];
  });
  return { endpoint: readEndpoint(b.sub.endpoint), p256dh: k.p256dh, auth: k.auth, items, lang: b.lang === 'cy' ? 'cy' : 'en', work: b.work === 1 };
}

// ---------- the words ----------
export function words(x: Item, cy: boolean, work: boolean) {
  const [, slot, run, name, mins, after] = x, time = `${slot + 6}:00`;
  const title = `${run ? (cy ? 'Rhedeg' : 'Run') : (cy ? 'Campfa' : 'Gym')} ${cy ? 'am' : 'at'} ${time}`;
  const then = after ? (cy ? `, ar ôl eich ${work ? 'gwaith' : 'darlith'}` : `, after your ${work ? 'work' : 'lecture'}`) : '';
  return { title, body: `${cy ? NAMES[name] : name}, ${mins} ${cy ? 'munud' : 'min'}${then}.`, url: '/?src=push#planner' };
}

// ---------- signing and locking a message (Web Push: RFC 8291 and RFC 8292) ----------
type Keys = { pub: string; priv: JsonWebKey };
const enc = new TextEncoder();
const join = (...a: Uint8Array[]) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of a) { out.set(x, at); at += x.length; } return out; };
const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) =>
  new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));

export async function makeKeys(): Promise<Keys> {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  return { pub: b64(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), priv: await crypto.subtle.exportKey('jwk', k.privateKey) };
}

export async function lock(message: string, p256dh: string, auth: string): Promise<Uint8Array> {
  const theirs = unb64(p256dh), mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, mine.privateKey, 256));
  const ikm = await hkdf(unb64(auth), shared, join(enc.encode('WebPush: info\0'), theirs, pub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(enc.encode(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, body);
}

export async function signature(endpoint: string, keys: Keys, now: number): Promise<string> {
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const what = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 3600, sub: 'mailto:hello@lecturelift.co.uk' })}`;
  const key = await crypto.subtle.importKey('jwk', keys.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return `vapid t=${what}.${b64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(what))))}, k=${keys.pub}`;
}

// ---------- database ----------
async function db(a: Record<string, unknown>): Promise<any> {
  const r = await fetch(`${SB}/rest/v1/rpc/push_do`, { method: 'POST', headers: { apikey: SK, Authorization: `Bearer ${SK}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ a }) });
  if (!r.ok) { console.error('push: database', r.status); throw new Stop('failed'); }
  return r.json();
}
async function keys(): Promise<Keys> {
  return (await db({ do: 'keys' })) || db({ do: 'keys', keys: JSON.stringify(await makeKeys()) });   // the second answer is whichever pair got there first
}

// ---------- the hourly run ----------
const UK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
async function run(now: number): Promise<{ sent: number; failed: number }> {
  const p = Object.fromEntries(UK.formatToParts(now + 3600e3).map((x) => [x.type, x.value]));   // one hour from now, in the UK
  const day = `${p.year}-${p.month}-${p.day}`, slot = +p.hour - 6, weekday = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;
  let sent = 0, failed = 0;
  if (slot < 0 || slot > 15) return { sent, failed };
  const due = await db({ do: 'due', day, slot, weekday }), k = due.length ? await keys() : null;
  const one = async (s: any) => {
    const x = (s.items as Item[]).find((i) => i[0] === weekday && i[1] === slot)!;
    try {
      const r = await fetch(readEndpoint(s.endpoint), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { Authorization: await signature(s.endpoint, k!, now), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' },
        body: await lock(JSON.stringify(words(x, s.lang === 'cy', s.work)), s.p256dh, s.auth),
      });
      if (r.status === 404 || r.status === 410) await db({ do: 'off', endpoint: s.endpoint });   // the phone has gone
      if (r.ok) sent++; else failed++;
    } catch { failed++; }
  };
  for (let i = 0; i < due.length; i += 20) await Promise.all(due.slice(i, i + 20).map(one));
  if (failed) console.error('push: sent', sent, 'failed', failed);
  return { sent, failed };
}

const seen = new Map<string, number[]>();   // in memory only, forgotten after ten minutes
function tooMany(who: string, now = Date.now()): boolean {
  for (const [k, v] of seen) if (now - v[v.length - 1] > 600e3) seen.delete(k);
  const mine = (seen.get(who) || []).filter((t) => now - t < 600e3);
  if (mine.length >= 200) return true;
  seen.set(who, [...mine, now]);
  return false;
}

async function answer(b: any): Promise<Record<string, unknown>> {
  if (b?.do === 'key') return { ok: true, key: (await keys()).pub };
  if (b?.do === 'off') { await db({ do: 'off', endpoint: readEndpoint(b.endpoint) }); return { ok: true }; }
  if (b?.do !== 'save') throw new Stop('failed');
  const row = readSave(b);
  const p = Object.fromEntries(UK.formatToParts(Date.now()).map((x) => [x.type, x.value]));
  const done = await db({ do: 'save', ...row, day: `${p.year}-${p.month}-${p.day}` });
  if (done?.error) throw new Stop(done.error);
  return { ok: true };
}

Deno.serve(async (req: Request): Promise<Response> => {
  const ticket = req.headers.get('x-ll-ticket');
  if (ticket) {
    if (!/^[0-9a-f-]{36}$/.test(ticket) || !(await db({ do: 'ticket', ticket }))) return new Response('bad ticket', { status: 400 });
    return Response.json(await run(Date.now()));
  }
  const origin = req.headers.get('origin') || '';
  const cors = { 'access-control-allow-origin': SITES.includes(origin) ? origin : SITE, 'access-control-allow-headers': 'apikey, content-type', 'access-control-allow-methods': 'POST', 'access-control-max-age': '86400', vary: 'Origin' };
  const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST' || !SITES.includes(origin)) return say(403, { error: 'failed' });
  try {
    if (tooMany((req.headers.get('x-forwarded-for') || '').split(',')[0].trim())) throw new Stop('busy');
    const asked = await req.text();
    let b: unknown = null;
    try { b = asked.length < 5000 ? JSON.parse(asked) : null; } catch { /* said below */ }
    return say(200, await answer(b));
  } catch (err) {
    const code = err instanceof Stop ? err.message : 'failed';
    if (!(err instanceof Stop)) console.error('push:', err instanceof Error ? err.name : 'error');
    return say(code === 'busy' ? 429 : 422, { error: code });
  }
});
