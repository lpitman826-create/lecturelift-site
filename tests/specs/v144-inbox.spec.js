// v144: "Email my week", from the page to the inbox and back. The page, the real function and the real database script run together,
// in the pretend world from week-mail.js. The function on its own is in v144-mail.spec.js.
const { test, expect } = require('@playwright/test');
const { world, pack, SITE, FN } = require('./week-mail');
const { watchErrors, noSidewaysScroll, withProfile } = require('./helpers');

const PLAN = pack({ lectures: { 0: [9, 10, 11], 2: [9, 10, 11], 3: [9, 10, 11] } });   // lectures Mon, Wed and Thu mornings
const ITEMS = [[0, 6, 0, 'Upper body', 45], [1, 4, 1, 'Easy run', 30], [2, 6, 0, 'Lower body', 45], [3, 6, 1, 'Intervals', 30], [4, 5, 0, 'Full body', 45]];
let w;
test.beforeAll(async () => { w = await world(); });
test.beforeEach(async () => { await w.reset(); });
test.afterAll(async () => { await w.close(); });

// A device: the email box is switched on, its clock is the pretend one, and only the function answers. Everything else outside this computer gets an empty page.
async function device(page, on = true) {
  await page.context().route((u) => u.hostname !== 'localhost', async (route) => {
    const req = route.request();
    if (!req.url().endsWith('/functions/v1/week-mail')) return route.fulfill({ status: 200, body: '' });
    const r = await w.run(new Request(FN, { method: req.method(), headers: { origin: SITE }, body: req.postData() }));
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: await r.text() });
  });
  await page.context().addInitScript((v) => { let c; Object.defineProperty(window, 'LL_CONFIG', { configurable: true, get: () => c, set: (x) => { x.weekMail = { on: v }; c = x; } }); }, on);
  await page.clock.install({ time: new Date(w.now) });
  return page;
}
async function another(browser, info) {
  const { colorScheme, baseURL } = info.project.use;
  return device(await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block', colorScheme, baseURL })).newPage());
}
// The address behind some words in an email, on this computer instead of the live site.
const linkIn = (words, mail = w.mails[w.mails.length - 1]) => mail.html.match(new RegExp(`href="${SITE}([^"]+)"[^>]*>${words}<`))[1].replace(/&amp;/g, '&');
const planOn = (page) => page.evaluate(() => LL.packPlan());
const saved = async (page) => { await page.clock.fastForward(5000); return expect.poll(async () => ((await w.rows())[0] || {}).plan); };   // the page waits a few seconds before it sends a change
async function quickStart(page, days = [0, 2, 3], when = 'am') {
  for (const d of days) await page.click(`#startBar [data-qsday="${d}"]`);
  await page.click(`#startBar [data-qswhen="${when}"]`); await page.click('#qsGo');
  await expect(page.locator('#readyH')).toHaveText('Your week is sorted');
}
async function emailIt(page, to = 'sam@example.com') { await page.fill('#mcIn', to); await page.click('#mcOne'); await expect(page.locator('#mcH')).toHaveText('Sent. Check your inbox.'); }

test('someone from Instagram emails themselves their week, opens it in another browser and asks for Sundays', async ({ page, browser }, info) => {
  const errors = watchErrors(page); await device(page); await page.setViewportSize({ width: 390, height: 664 });       // an iPhone, inside Instagram
  await page.goto('/plan/?src=ig'); await quickStart(page); await expect(page.locator('#mcGo')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#mailCard')).toBeVisible(); await expect(page.locator('#saveCard')).toBeHidden();   // one thing to do next, not two
  for (const id of ['#mcIn', '#mcGo']) expect((await page.locator(id).boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.fill('#mcIn', 'sam'); await page.click('#mcGo');
  await expect(page.locator('#mcMsg')).toHaveText('Check the address. It should look like name@example.com.'); await expect(page.locator('#mcIn')).toBeFocused();
  await emailIt(page); await noSidewaysScroll(page);
  await expect(page.locator('#mcTo')).toHaveText('sam@example.com');
  const plan = await planOn(page), onPage = await page.evaluate(() => LL.week().map((x) => `${x.time}: ${x.name}, ${x.mins} min`).sort());
  expect(plan).toBe(PLAN);
  expect(w.mails[0].text.match(/^- .+$/gm).map((l) => l.split(', ').slice(1).join(', ')).sort()).toEqual(onPage);      // the email says what the page says

  // their own browser, where nothing is saved yet
  const laptop = await another(browser, info), errors2 = watchErrors(laptop);
  await laptop.goto(linkIn('Open my week'));
  await expect(laptop.locator('#readyH')).toHaveText('Lower body today');                                            // v150: a Wednesday, so it opens on Wednesday's session
  expect(await planOn(laptop)).toBe(plan); expect(new URL(laptop.url()).search).toBe('?src=week');                    // the key has left the address bar
  await expect(laptop.locator('#mnH')).toHaveText('Want the week ahead every Sunday?');
  await laptop.click('#mnGo'); await expect(laptop.locator('#mnH')).toHaveText('Sunday emails are on');
  expect((await w.rows())[0]).toMatchObject({ plan, lang: 'en' });
  await laptop.reload(); expect(await planOn(laptop)).toBe(plan);                                                     // and it stays on this device
  // a change goes to the next Sunday email by itself
  await laptop.evaluate(() => LL.setup({ goal: 'muscle', gym: [0, 1, 4], run: [2] })); const newer = await planOn(laptop); expect(newer).not.toBe(plan);
  (await saved(laptop)).toBe(newer);
  expect(errors).toEqual([]); expect(errors2).toEqual([]); await laptop.context().close();
});

test('the Sunday email: an older week on this device, an easier week, and stopping', async ({ page }) => {
  const errors = watchErrors(page); await device(page);
  await w.ask({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS });
  await page.goto(linkIn('Yes, email me on Sundays')); await expect(page.locator('#mnH')).toHaveText('Want the week ahead every Sunday?');
  await page.click('#mnGo'); await expect(page.locator('#mnH')).toHaveText('Sunday emails are on');
  // on another device they moved to four gym days
  const newer = PLAN.replace('1010100.0101000', '1101100.0010000'), { key } = (await w.rows())[0];
  await w.ask({ do: 'sunday', key, plan: newer, lang: 'en', items: [[0, 6, 0, 'Upper body', 45], [1, 5, 0, 'Lower body', 45], [2, 6, 1, 'Easy run', 30], [3, 6, 0, 'Push and pull', 45], [4, 5, 0, 'Lower body', 45]] });
  w.now = Date.parse('2026-12-27T17:00:10Z'); expect(await w.sunday()).toEqual({ sent: 1, failed: 0 }); await page.clock.setSystemTime(new Date(w.now));
  // the first email still has the older week in it: the page asks, and nothing is lost until they choose
  await page.goto(linkIn('Open my week', w.mails[0]));
  await expect(page.locator('#mnH')).toHaveText('Use this week on Sundays too?'); await page.clock.fastForward(6000); expect((await w.rows())[0].plan).toBe(newer);
  await page.click('#mnNo'); await expect(page.locator('#mailNote')).toBeHidden(); expect(await planOn(page)).toBe(newer);

  // an easier week is one tap, and one tap back
  await page.goto(linkIn('Switch to an easier one'));
  const easy = PLAN.replace('1010100.0101000', '1000100.0010000');
  await expect(page.locator('#toastMsg')).toHaveText('Switched to the easier week.'); expect(await planOn(page)).toBe(easy); (await saved(page)).toBe(easy);
  await page.goto(linkIn('Open my week')); await page.click('#mnGo'); await expect(page.locator('#readyH')).toHaveText('Rest day');   // two different weeks: they pick the one from the email, on a Sunday
  expect(await planOn(page)).toBe(newer);

  await page.goto(linkIn('Stop these emails')); await expect(page.locator('#mnH')).toHaveText('Stop emails from LectureLift?');
  expect(await w.rows()).toHaveLength(1);                                                                              // opening the link alone does nothing
  await page.click('#mnGo'); await expect(page.locator('#mnH')).toHaveText('Done. No more emails.');
  expect(await w.rows()).toEqual([]); expect(await planOn(page)).toBe(newer);                                          // their week stays on the device
  expect(errors).toEqual([]);
});

test('says what went wrong, and lets them try again', async ({ page }) => {
  await device(page);
  await page.goto('/?src=ig'); await quickStart(page);
  for (const [how, words] of [['down', 'That didn’t send. Try again in a minute.'], ['full', 'Lots of emails are going out just now. Try again tomorrow, or make a free account to keep your week.'], ['refuses', 'Check the address. It should look like name@example.com.']]) {
    w.resend = how; await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo'); await expect(page.locator('#mcMsg')).toHaveText(words); await expect(page.locator('#mcGo')).toHaveText('Email me every Sunday');
  }
  w.resend = 'up';
  for (let i = 0; i < 3; i++) { await emailIt(page); await page.click('#mcAgain'); await expect(page.locator('#mcIn')).toBeFocused(); }
  await page.fill('#mcIn', 'sam@example.com'); await page.click('#mcGo'); await expect(page.locator('#mcMsg')).toContainText('We’ve sent a few to that address today already.');
});

test('a different week on this device is never lost without asking', async ({ page }) => {
  await device(page);
  const mine = pack({ lectures: { 1: [14, 15] }, gym: [1], run: [] });
  await page.goto(`/?src=week&week=${mine}`); await expect(page.locator('#readyH')).toHaveText('Here’s your week'); expect(await planOn(page)).toBe(mine);
  await page.goto(`/?src=week&week=${PLAN}`); await expect(page.locator('#mnH')).toHaveText('Which week do you want?'); expect(await planOn(page)).toBe(mine);
  await page.click('#mnNo'); await expect(page.locator('#mailNote')).toBeHidden(); expect(await planOn(page)).toBe(mine);
  await page.goto(`/?src=week&week=${PLAN}`); await page.click('#mnGo'); await expect(page.locator('#readyH')).toHaveText('Here’s your week'); expect(await planOn(page)).toBe(PLAN);
  for (const bad of ['1.2.3', PLAN + '.9', '<b>', '%00']) { await page.goto(`/?src=week&week=${bad}&mail=zz`); expect(await planOn(page)).toBe(PLAN); }   // a broken link changes nothing
});

test('opens in Welsh for someone who used the site in Welsh', async ({ page }) => {
  await device(page);
  await page.goto(`/?src=week&week=${PLAN}&lang=cy`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'cy'); await expect(page.locator('#readyH')).toHaveText('Dyma eich wythnos');
  expect(page.url()).not.toContain('lang');
});

test('every message, question and answer reads in Welsh', async ({ page, context }) => {
  await device(page); const missed = []; await page.exposeFunction('__miss', (m) => { missed.push(m); });
  await page.addInitScript(() => { localStorage.setItem('ll-lang-v1', 'cy'); window.__cyMiss = (kind, key, view) => window.__miss(`${view} | ${kind} | ${key}`); });
  const says = (id, words) => expect(page.locator(id)).toHaveText(words), send = async (to = 'sam@example.com', b = '#mcOne') => { await page.fill('#mcIn', to); await page.click(b); };
  await page.goto('/?src=ig'); await page.click('#startBar [data-qsday="0"]'); await page.click('#qsGo');
  await says('#readyH', 'Mae’ch wythnos yn barod'); await says('#readySum', '3 sesiwn gampfa a 2 rediad, wedi’u ffitio o gwmpas eich darlithoedd ar ddydd Llun.'); await expect(page.locator('#readyFirst')).toContainText('Yn gyntaf: ');
  await page.click('#readySee'); await says('#readySee', 'Cuddio');
  // everything that can go wrong
  await send('sam'); await says('#mcMsg', 'Gwiriwch y cyfeiriad. Dylai edrych fel enw@example.com.');
  for (const [how, words] of [['down', 'Aeth hynny ddim drwodd. Rhowch gynnig arall arni ymhen munud.'], ['full', /^Mae llawer o e-byst yn mynd allan ar hyn o bryd\./]]) { w.resend = how; await send(); await says('#mcMsg', words); }
  w.resend = 'up'; await context.setOffline(true); await page.route('**/week-mail', (r) => r.abort('internetdisconnected'));
  await send(); await says('#mcMsg', 'Rydych chi all-lein. Rhowch gynnig arall arni pan fydd gennych chi signal.'); await page.unroute('**/week-mail'); await context.setOffline(false);
  for (let i = 0; i < 3; i++) { await send(); await says('#mcH', 'Wedi’i anfon. Edrychwch yn eich mewnflwch.'); await page.click('#mcAgain'); }
  await send(); await says('#mcMsg', /^Rydyn ni eisoes wedi anfon rhai i’r cyfeiriad hwnnw heddiw\./);
  await page.evaluate(() => LL.setup({ goal: 'muscle', gym: [], run: [] })); await send('ela@example.com'); await says('#mcMsg', 'Does dim i’w anfon eto. Dewiswch ddiwrnodau i hyfforddi yn gyntaf.'); await says('#readySum', 'Dewiswch ddiwrnodau i hyfforddi o dan “Dewiswch eich nod a’ch diwrnodau”.');
  // the questions behind each link, in the words the email uses
  await page.goto(linkIn('Agor fy wythnos')); await says('#mnH', 'Pa wythnos ydych chi ei heisiau?'); await page.click('#mnGo'); await says('#readyH', /^(Diwrnod gorffwys|.+ heddiw)$/);
  await expect(page.locator('#mailNote')).toBeHidden();                                                               // v150: they said "just this once" here, so opening it doesn't ask again. The email's own button does.
  await page.goto(linkIn('Ydw, e-bostiwch fi ar ddydd Sul')); await says('#mnH', 'Eisiau’r wythnos i ddod bob dydd Sul?'); await says('#mnGo', 'Ydw, e-bostiwch fi ar ddydd Sul'); await page.click('#mnGo'); await says('#mnH', 'Mae e-byst dydd Sul ymlaen');
  const { key } = (await w.rows())[0]; await w.ask({ do: 'sunday', key, plan: PLAN, lang: 'cy', items: ITEMS });
  await page.goto(linkIn('Agor fy wythnos')); await says('#mnH', 'Defnyddio’r wythnos hon ar ddydd Sul hefyd?'); await page.click('#mnGo'); await says('#toastMsg', 'Wedi’i wneud. Mae’r wythnos hon yn eich e-byst dydd Sul nawr.');
  await page.goto(`/?src=sunday&week=${PLAN.replace('1010100.0101000', '1000100.0010000')}&mail=${key}&ask=easy`); await says('#toastMsg', 'Wedi newid i’r wythnos haws.');
  await page.goto(linkIn('Ei ddileu nawr')); await says('#mnH', 'Stopio e-byst gan LectureLift?'); await page.click('#mnGo'); await says('#mnH', 'Wedi’i wneud. Dim mwy o e-byst.');
  await page.goto(linkIn('Ydw, e-bostiwch fi ar ddydd Sul')); await page.click('#mnGo'); await page.waitForTimeout(100); if (await page.locator('#mnH').textContent() !== 'Mae e-byst dydd Sul ymlaen') await page.click('#mnGo');
  await says('#mnMsg', 'Mae’r ddolen honno wedi dod i ben. Gofynnwch am eich wythnos drwy e-bost eto i gael un newydd.');
  expect(missed).toEqual([]);
});

test('switched off, there is no email box anywhere and the one ask is a free account', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 }); await device(page, false); await page.goto('/?src=ig'); await quickStart(page);
  await expect(page.locator('#readyAsk #saveCard')).toBeVisible(); await expect(page.locator('#svGo')).toBeInViewport({ ratio: 1 }); await expect(page.locator('#mailCard')).toBeHidden(); await expect(page.locator('#mailOpen')).toBeHidden();
  await page.goto(`/?src=week&week=${PLAN}&mail=0123456789abcdef0123456789abcdef`); expect(page.url()).not.toContain('mail=');
});

test('someone with an account keeps their own week, and can still stop the emails', async ({ page }) => {
  await device(page); await withProfile(page); await page.goto('/#planner');
  const mine = await planOn(page); await w.ask({ do: 'send', to: 'sam@example.com', plan: PLAN, lang: 'en', items: ITEMS });
  await expect(page.locator('#mailOpen')).toBeHidden(); await expect(page.locator('#mailCard')).toBeHidden();
  await page.goto(linkIn('Open my week')); expect(await planOn(page)).toBe(mine); await expect(page.locator('#ready')).toBeHidden(); await expect(page.locator('#mailNote')).toBeHidden();
  await page.goto(linkIn('Delete it now')); await expect(page.locator('#mnH')).toHaveText('Stop emails from LectureLift?');
  await page.click('#mnGo'); await expect(page.locator('#mnH')).toHaveText('Done. No more emails.'); expect(await w.rows()).toEqual([]);
});
