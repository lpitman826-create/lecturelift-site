// Makes the pictures of the app from the real pages, with a made-up student's week:
//   app-shots-en.webp and app-shots-cy.webp (the two phones on the home page) and og-image.jpg (the picture shown when someone shares a link),
//   and the same for someone who plans around a job (v148): app-shots-work-en.webp, app-shots-work-cy.webp and og-image-gym.jpg.
// Run it from the repo root when the look of Today or the planner changes: cd tests && npm ci && cd .. && node tools/app-pictures.mjs
// (LL_CHROME can point at a Chrome that is already on the computer, as for the tests.)
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
const need = createRequire(new URL('../tests/package.json', import.meta.url));
const { chromium } = need('@playwright/test'), { samsWeek } = need('./specs/helpers.js');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json', '.txt': 'text/plain' };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/\/$/, '/index.html');
  try { const body = readFileSync(join('.', path)); res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body); } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, ok));
const SITE = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.LL_CHROME || undefined });

// Hours from 6:00: 1 is a lecture (or work), 2 is something else
const day = (...at) => Array.from({ length: 16 }, (_, i) => at.reduce((v, [from, to, mark = 1]) => (i + 6 >= from && i + 6 < to ? mark : v), 0));
const WEEK = [day([9, 11], [14, 16]), day([11, 13], [15, 17], [18, 20, 2]), day([9, 12], [14, 16]), day([10, 12], [13, 15], [18, 20, 2]), day([9, 11], [12, 13]), day([14, 16, 2]), day()];
const SHIFTS = [day([6, 14]), day([6, 14]), day([9, 15]), day([14, 22]), day([14, 22]), day(), day()];

async function screen(lang, hash, work) {
  const context = await browser.newContext({ viewport: { width: 390, height: 762 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light', reducedMotion: 'reduce', locale: 'en-GB', timezoneId: 'Europe/London' });
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort());   // nothing here touches the real site or its database
  const page = await context.newPage();
  await samsWeek(page, context, { squad: false, lang });
  await page.clock.setSystemTime(new Date('2026-12-02T09:41:00'));
  await page.addInitScript((w) => { localStorage.setItem('ll-start-v1', '1'); if (w) localStorage.setItem('lecturelift-for-v1', 'work'); }, work);
  await page.goto(SITE + '/' + hash);
  await page.evaluate(([week, when]) => { const o = window.LL.exportData(); o.main.lect = week; if (when) o.main.when = when; window.LL.importData(o); }, work ? [SHIFTS, 'fit'] : [WEEK]);
  if (hash === '#home') {
    await page.click('[data-mode="week"]');
    await page.evaluate(() => { const top = document.querySelector('.viewbar').getBoundingClientRect().top; window.scrollBy({ top: top - document.querySelector('header').offsetHeight - 14, behavior: 'instant' }); });
  } else {
    await page.reload();
    for (const d of [0, 1]) { await page.click(`.daybtn[data-day="${d}"]`); await page.click('#appDayList .tl-c input'); }   // Monday and Tuesday are done
    await page.click('.daybtn[data-day="2"]'); await page.evaluate(() => { document.getElementById('appCelebrate').hidden = true; window.scrollTo(0, 0); });
  }
  await page.clock.runFor(20000);   // any notice has gone by then
  const png = await page.screenshot({ animations: 'disabled' });
  await context.close();
  return 'data:image/png;base64,' + png.toString('base64');
}

const phone = (src, left, top) => `<div class="phone" style="left:${left}px;top:${top}px"><div class="glass"><div class="bar"><b>9:41</b><i></i><u></u></div><img src="${src}"><s></s></div></div>`;
const STYLE = `@font-face{font-family:J;src:url(${SITE}/fonts/jakarta-latin.woff2);font-weight:200 800} *{box-sizing:border-box;margin:0} html,body{background:transparent;font-family:J}
.phones{position:relative;width:460px;height:480px} .phone{position:absolute;width:216px;height:449px;padding:7px;border-radius:38px;background:#0f1530;border:1px solid #39457a;box-shadow:0 14px 26px -8px rgba(20,30,80,.38)}
.glass{height:100%;border-radius:31px;overflow:hidden;background:#f6f8fe} .glass img{display:block;width:100%} .bar{height:27px;position:relative;color:#1f2a50} .bar b{position:absolute;left:24px;top:8px;font-size:9px;font-weight:700}
.bar i{position:absolute;left:50%;top:7px;width:58px;height:16px;margin-left:-29px;border-radius:9px;background:#0f1530} .bar u{position:absolute;right:19px;top:10px;width:16px;height:8px;border:1px solid #1f2a50;border-radius:2.5px} .bar u::after{content:"";position:absolute;inset:1.2px 4px 1.2px 1.2px;border-radius:1px;background:#1f2a50}
.glass s{display:block;height:15px;background:#fff;position:relative} .glass s::after{content:"";position:absolute;left:50%;bottom:4px;width:68px;height:2.5px;margin-left:-34px;border-radius:2px;background:#1f2a50}`;

async function draw(html, width, height, scale, options) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(SITE + '/robots.txt');
  await page.setContent(`<style>${STYLE}</style>${html}`);
  await page.evaluate(() => Promise.all([document.fonts.load('700 20px J'), ...[...document.images].map((i) => i.decode())]));
  const shot = await page.screenshot(options);
  // Chrome makes the .webp, because a screenshot can only be .png or .jpg
  const webp = options.type ? null : await page.evaluate(async (src) => {
    const i = new Image(); i.src = src; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0);
    return c.toDataURL('image/webp', 0.86).split(',')[1];
  }, 'data:image/png;base64,' + shot.toString('base64'));
  await page.close();
  return webp ? Buffer.from(webp, 'base64') : shot;
}

for (const work of [false, true]) for (const lang of ['en', 'cy']) {
  const phones = `<div class="phones">${phone(await screen(lang, '#app', work), 8, 30)}${phone(await screen(lang, '#home', work), 236, 0)}</div>`;
  writeFileSync(`app-shots-${work ? 'work-' : ''}${lang}.webp`, await draw(phones, 460, 480, 2, { omitBackground: true }));
  if (lang === 'en') {
    writeFileSync(work ? 'og-image-gym.jpg' : 'og-image.jpg', await draw(`<style>body{width:1200px;height:630px;position:relative;overflow:hidden;background:linear-gradient(135deg,#fff,#eaeffc);color:#1f2a50} .side{position:absolute;right:0;top:0;width:520px;height:630px;border-bottom-left-radius:120px;background:linear-gradient(150deg,#4a6cf0,#3350c9 55%,#6a4be0)}
      .phones{position:absolute;left:706px;top:66px;transform:scale(1.06);transform-origin:0 0} .t{position:absolute;left:72px} .t img{width:58px;border-radius:14px;vertical-align:middle;margin-right:16px} h1{font-size:68px;line-height:1.08;letter-spacing:-.035em;font-weight:800}</style>
      <div class="side"></div>${phones}<p class="t" style="top:66px;font-size:36px;font-weight:800;letter-spacing:-.02em"><img src="${SITE}/icon-192.png">LectureLift</p><h1 class="t" style="top:${work ? 236 : 206}px;width:600px">Gym plans that fit around your ${work ? 'job' : 'lectures'}</h1><p class="t" style="top:${work ? 419 : 462}px;font-size:27px;color:#56627f;width:560px;line-height:1.4">${work ? 'Tap the days you work. Get your week of sessions. Free, no account needed.' : 'Add your timetable. Get your week of sessions. Free for students.'}</p>`, 1200, 630, 1, { type: 'jpeg', quality: 86 }));
  }
}
await browser.close(); server.close();
console.log('Made app-shots-en.webp, app-shots-cy.webp, app-shots-work-en.webp, app-shots-work-cy.webp, og-image.jpg and og-image-gym.jpg');
