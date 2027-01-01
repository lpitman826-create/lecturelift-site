// v150: coming back to your week. Someone whose own week is saved here gets today's session first, or the next one on a rest day, whichever link they used.
// They can tick it off, move it to another free day or leave it out, for this week only. Their week and the planner are underneath, as before.
const { test, expect } = require('@playwright/test');
const { watchErrors, noSidewaysScroll, withProfile } = require('./helpers');
const { pack } = require('./week-mail');

const at = (day, time = '09:00') => new Date(`2027-01-${day}T${time}:00`);                 // Monday is 18 January
const LECTURES = { 0: [9, 10, 11], 2: [9, 10, 11], 3: [9, 10, 11] };                       // Mon, Wed and Thu mornings. Sessions: Mon 12:00, Tue 10:00 run, Wed 12:00, Thu 12:00 run, Fri 11:00
const says = (page, id, words) => expect(page.locator(id)).toHaveText(words);
const come = async (page, day, time, url = '/?src=ad') => { await page.clock.setFixedTime(at(day, time)); await page.goto('about:blank'); await page.goto(url); };
const sessions = (page) => page.evaluate(() => LL.week().map((x) => `${LL.days[x.d]} ${x.time} ${x.run ? 'run' : 'gym'}`));
// A week of their own, made on the Monday: in two taps as most people do, or any other week.
async function quick(page) {
  await page.clock.setFixedTime(at(18, '08:00')); await page.goto('/?src=ig');
  for (const d of [0, 2, 3]) await page.click(`#startBar [data-qsday="${d}"]`);
  await page.click('#startBar [data-qswhen="am"]'); await page.click('#qsGo'); await says(page, '#readyH', 'Your week is sorted');
}
async function week(page, o = {}) {
  await page.clock.setFixedTime(at(18, '08:00')); await page.goto('/#planner');
  await page.evaluate((w) => { LL.unpackPlan(w); localStorage.setItem('ll-start-v1', '1'); }, pack({ lectures: LECTURES, ...o }));
}

test('@quick whichever link they come back by, today’s session is the first thing they see', async ({ page }) => {
  const errors = watchErrors(page); await page.setViewportSize({ width: 390, height: 664 }); await quick(page);
  for (const url of ['/?src=ad', '/', '/plan/?src=ig', '/?src=push#planner', '/#home']) {
    await come(page, 19, '09:00', url);
    await says(page, '#readyH', 'Easy run today'); await says(page, '#backWhen', '10:00, 30 min'); await says(page, '#backCount', '0 of 5 done this week');
    for (const id of ['#readyH', '#backWhen', '#backDone', '#backCant']) await expect(page.locator(id), url).toBeInViewport({ ratio: 1 });
    for (const id of ['#startBar', '.hero h1', '.hero .btnrow', '#readyNext', '#backMove', '#backSee', '#toast']) await expect(page.locator(id), url).toBeHidden();
    expect(await page.evaluate(() => scrollY), url).toBe(0); expect(await page.evaluate(() => document.activeElement === document.body), url).toBe(true);      // nothing jumps, and a screen reader starts at the top
  }
  await says(page, '#backWeekH', 'Your week'); await expect(page.locator('#readyWeek .now')).toHaveText(/^Tue/); await expect(page.locator('#readyWeek')).toHaveAttribute('role', 'img');
  await expect(page.locator('#planner')).toBeVisible(); await expect(page.locator('#plan li').first()).toBeVisible();                                         // the planner is still all there
  await noSidewaysScroll(page); expect(errors).toEqual([]);
});

test('ticking it off: done for today, what is next, and one tap back', async ({ page }) => {
  const errors = watchErrors(page); await quick(page); await come(page, 18, '10:00');
  await says(page, '#readyH', 'Upper body today'); await expect(page.locator('#backList li').first()).toContainText('Warm up:'); await expect(page.locator('#backList')).not.toContainText('reps in reserve');
  await page.click('#backDone'); await says(page, '#readyH', 'Done for today'); await expect(page.locator('#readyH')).toBeFocused();
  await says(page, '#readySum', '1 of 5 done this week'); await says(page, '#backWhen', 'Next: tomorrow 10:00'); await says(page, '#backName', 'Easy run, 30 min');
  await says(page, '#toastMsg', 'Done: 12:00 Upper body, 45 min'); await expect(page.locator('#backDone')).toBeHidden(); await expect(page.locator('#backCant')).toBeHidden();
  const row = page.locator('#readyWeek .qs-row[data-d="0"] .dr-b'); await expect(page.locator('#readyWeek .did')).toHaveCount(1);
  expect(new Set(await row.evaluateAll((c) => c.map((x) => Math.round(x.getBoundingClientRect().top)))).size).toBe(1);                                       // the ticked hour stays in line with the others
  await page.click('#toastBtn'); await says(page, '#readyH', 'Upper body today'); await expect(page.locator('#readyWeek .did')).toHaveCount(0);
  await page.click('#backDone'); await come(page, 18, '20:00'); await says(page, '#readyH', 'Done for today');                                               // and it is remembered
  // the whole week, one day at a time
  for (const [day, name] of [[19, 'Easy run today'], [20, 'Lower body today'], [21, 'Intervals today'], [22, 'Full body today']]) { await come(page, day); await says(page, '#readyH', name); await page.click('#backDone'); }
  await says(page, '#readyH', 'Week complete'); await says(page, '#readySum', '5 of 5 done this week'); await says(page, '#backWhen', 'Next: Monday 12:00');
  await come(page, 25); await says(page, '#readyH', 'Upper body today'); await says(page, '#backCount', '0 of 5 done this week');                            // a new week starts clean
  expect(errors).toEqual([]);
});

test('can’t make it: another free day this week, one tap back, and the plan itself stays as it was', async ({ page }) => {
  const errors = watchErrors(page); await quick(page); await come(page, 20); const plan = await page.evaluate(() => LL.packPlan()), usual = await sessions(page);
  await says(page, '#readyH', 'Lower body today'); await page.click('#backCant'); await expect(page.locator('#backCant')).toHaveAttribute('aria-expanded', 'true');
  await says(page, '#backMoveQ', 'When instead?'); expect(await page.locator('#backDays .chip').allTextContents()).toEqual(['Tomorrow 13:00', 'Sat 11:00', 'Sun 11:00', 'Skip it this week']);   // not Friday: it has a gym session
  await page.click('#backCant'); await expect(page.locator('#backMove')).toBeHidden(); await page.click('#backCant');
  await page.click('#backDays >> text=Tomorrow 13:00'); await says(page, '#toastMsg', 'Lower body moved to tomorrow at 13:00.');
  await says(page, '#readyH', 'Rest day'); await says(page, '#backWhen', 'Next: tomorrow 12:00'); await expect(page.locator('#readyH')).toBeFocused();
  const moved = ['Mon 12:00 gym', 'Tue 10:00 run', 'Thu 12:00 run', 'Thu 13:00 gym', 'Fri 11:00 gym'];
  expect(await sessions(page)).toEqual(moved); await expect(page.locator('#plan')).toHaveText('Nothing planned for Wed. It is a free day.');                 // only that one has moved, in the planner underneath too
  await page.click('#toastBtn'); expect(await sessions(page)).toEqual(usual); await says(page, '#readyH', 'Lower body today');
  await page.click('#backCant'); await page.click('#backDays >> text=Tomorrow 13:00');
  // on the day: both of them, one after the other
  await come(page, 21); await says(page, '#readyH', 'Intervals today'); await says(page, '#backThen', 'Then at 13:00: Lower body, 45 min'); await page.click('#backDone');
  await says(page, '#readyH', 'Lower body today'); await expect(page.locator('#backThen')).toBeHidden(); await says(page, '#backWhen', '13:00, 45 min');
  // this week only: next week, the plan they would share or email, and the calendar file are the usual ones
  expect(await page.evaluate(() => LL.packPlan())).toBe(plan); await come(page, 27); await says(page, '#readyH', 'Lower body today'); expect(await sessions(page)).toEqual(usual);
  expect(errors).toEqual([]);
});

test('skipping it, and a week with nowhere left to move it', async ({ page }) => {
  await quick(page); await come(page, 22); await says(page, '#readyH', 'Full body today'); await page.click('#backCant'); await page.click('#backDays >> text=Skip it this week');
  await says(page, '#toastMsg', 'Full body skipped this week.'); await says(page, '#readyH', 'Rest day'); await says(page, '#backWhen', 'Next: Monday 12:00');
  await page.reload(); await says(page, '#readyH', 'Rest day'); await come(page, 29); await says(page, '#readyH', 'Full body today');
  await week(page, { gym: [0, 6], run: [] }); await come(page, 24); await says(page, '#readyH', 'Full body today'); await page.click('#backCant');
  await says(page, '#backMoveQ', 'There’s no other free day left this week.'); expect(await page.locator('#backDays .chip').allTextContents()).toEqual(['Skip it this week']);
});

test('a rest day, a match day, and a move they have swapped', async ({ page }) => {
  await quick(page); await come(page, 23); await says(page, '#readyH', 'Rest day'); await says(page, '#backWhen', 'Next: Monday 12:00'); await says(page, '#backName', 'Upper body, 45 min');
  await expect(page.locator('#backList')).toBeHidden(); await page.click('#backSee'); await expect(page.locator('#backList li').first()).toBeVisible(); await says(page, '#backSee', 'Hide it'); await page.click('#backSee'); await says(page, '#backSee', 'See it');
  await come(page, 24); await says(page, '#backWhen', 'Next: tomorrow 12:00');
  await page.evaluate(() => localStorage.setItem('lecturelift-swaps-v1', JSON.stringify({ 'Dumbbell bench press': 'Press-up' })));
  await come(page, 25); await expect(page.locator('#backList')).toContainText('Press-up: 3 × 8–10'); await expect(page.locator('#backList')).not.toContainText('Dumbbell bench press');
  // Saturday afternoon is a match
  await page.evaluate(() => { const k = 'lecturelift-week-v3', w = localStorage.getItem(k); window.__k = [k, w]; });
  await page.goto('/#planner'); await page.evaluate(() => { const w = LL.packPlan().split('.'), g = w[1]; w[1] = g.slice(0, 5 * 16 + 8) + '33' + g.slice(5 * 16 + 10); LL.unpackPlan(w.join('.')); });
  await come(page, 30); await says(page, '#readyH', 'Match day');
});

test('one session a week: the next one is a week today', async ({ page }) => {
  await week(page, { gym: [4], run: [] }); await come(page, 22); await says(page, '#readyH', 'Full body today'); await page.click('#backDone');
  await says(page, '#readyH', 'Week complete'); await says(page, '#backWhen', /^Next: a week today \d\d:00$/);
});

test('when their lectures change: the two questions with their answers in, or the grid if they set the hours one by one', async ({ page }) => {
  await quick(page); await come(page, 19); await says(page, '#readyDays', 'My lectures changed'); await page.click('#readyDays');
  await expect(page.locator('#startBar')).toBeVisible(); await expect(page.locator('#ready')).toBeHidden();
  expect(await page.locator('#startBar .chip[aria-pressed="true"]').allTextContents()).toEqual(['Mon', 'Wed', 'Thu', 'Mornings']);
  await page.click('#sbX'); await says(page, '#readyH', 'Easy run today');                                                                                   // they only looked
  await page.click('#readyDays'); await page.click('#startBar [data-qsday="1"]'); await page.click('#qsGo'); await says(page, '#readyH', 'Your week is sorted');
  await come(page, 20); await says(page, '#readyH', 'Lower body today'); expect(await page.locator('#readyWeek .qs-row[data-d="1"] .dr-l').count()).toBe(3);
  // 14:00 today on top of that, tapped in the grid: the questions would lose it, so they aren't used
  await page.click('button.c[data-d="2"][data-s="8"]'); await come(page, 21); await page.click('#readyDays'); await expect(page.locator('#startBar')).toBeHidden(); await expect(page.locator('#planner .stephead.first')).toBeInViewport();
});

test('a week filled in by hand, without the two questions, counts as theirs too', async ({ page }) => {
  await page.clock.setFixedTime(at(18, '08:00')); await page.goto('/'); await expect(page.locator('.hero h1')).toBeVisible();
  await page.click('#clr'); for (const s of [3, 4]) await page.click(`button.c[data-d="0"][data-s="${s}"]`);
  await come(page, 19, '09:00', '/'); await expect(page.locator('#backBox')).toBeVisible(); await expect(page.locator('.hero h1')).toBeHidden();
});

test('everyone else keeps the page they know', async ({ page }) => {
  const plain = async () => { await expect(page.locator('#ready')).toBeHidden(); expect(await page.evaluate(() => document.documentElement.classList.contains('back'))).toBe(false); };
  await page.goto('/?src=ig'); await page.click('#sbX'); await page.goto('/?src=ad'); await plain(); await expect(page.locator('h1 .h-ad')).toBeVisible();      // only the example week here
  await week(page, { gym: [], run: [] }); await come(page, 19, '09:00', '/'); await plain(); await expect(page.locator('.hero h1')).toBeVisible();              // no sessions to show
  await week(page); await withProfile(page); await come(page, 19, '09:00', '/#planner'); await plain();                                                       // with an account, the app's own Today page does this
});

test('left open overnight, it moves on to the new day by itself', async ({ page }) => {
  await quick(page); await come(page, 18, '23:50'); await says(page, '#readyH', 'Upper body today');
  await page.clock.setFixedTime(at(19, '07:00')); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await says(page, '#readyH', 'Easy run today');
});

test('from the gym poster it says work', async ({ page }) => {
  await page.clock.setFixedTime(at(18, '08:00')); await page.goto('/gym/'); for (const d of [0, 1, 2, 3, 4]) await page.click(`#startBar [data-qsday="${d}"]`); await page.click('#qsGo');
  await come(page, 19, '07:00', '/?src=gym'); await says(page, '#readyDays', 'My work hours changed'); await page.click('#readyDays'); expect(await page.locator('#startBar [data-qsday][aria-pressed="true"]').count()).toBe(5);
});

test('it fits small phones, large text and a laptop, in English and Welsh', async ({ page }) => {
  const errors = watchErrors(page); await quick(page);
  for (const [lang, size, width, height] of [['en', '', 320, 568], ['en', 'xl', 390, 664], ['cy', '', 360, 616], ['cy', 'xl', 320, 568], ['cy', '', 1280, 900]]) {
    await page.setViewportSize({ width, height }); await page.evaluate(([l, z]) => { localStorage.setItem('ll-lang-v1', l); localStorage.setItem('ll-textsize-v1', z); }, [lang, size]);
    await come(page, 20); await expect(page.locator('#backCant')).toBeVisible(); await page.click('#backCant'); await noSidewaysScroll(page);
    const small = await page.evaluate(() => [...document.querySelectorAll('#backDone, #backCant, #backDays .chip, #readyDays, #readyTimes, #mcGo, #mcOne')].filter((b) => b.offsetParent && (b.getBoundingClientRect().height < 43.5 || b.scrollWidth > b.clientWidth + 1)).map((b) => b.id || b.textContent));
    expect(small, `${lang} ${size} ${width}`).toEqual([]);
    const box = async (id) => page.locator(id).boundingBox(), card = await box('#backBox'), wk = await box('#readyWeek');
    if (width > 860) expect(wk.x).toBeGreaterThan(card.x + card.width); else expect(wk.y).toBeGreaterThan(card.y + card.height);                             // side by side on a laptop, one above the other on a phone
  }
  expect(errors).toEqual([]);
});

test('all of it reads in Welsh', async ({ page }) => {
  const missed = []; await page.exposeFunction('__miss', (m) => { missed.push(m); }); await quick(page);
  await page.addInitScript(() => { if (!/^http/.test(location.href)) return; localStorage.setItem('ll-lang-v1', 'cy'); window.__cyMiss = (kind, key, view) => window.__miss(`${view} | ${kind} | ${key}`); });
  await come(page, 20); await says(page, '#readyH', 'Rhan isaf y corff heddiw'); await says(page, '#backWhen', '12:00, 45 munud'); await says(page, '#backCount', '0 o 5 wedi’u gwneud yr wythnos hon'); await says(page, '#backDone', 'Marcio’n gyflawn');
  await page.click('#backCant'); await says(page, '#backMoveQ', 'Pryd yn lle hynny?'); expect(await page.locator('#backDays .chip').allTextContents()).toEqual(['Yfory 13:00', 'Sad 11:00', 'Sul 11:00', 'Ei hepgor yr wythnos hon']);
  await page.click('#backDays [data-to="1"]'); await says(page, '#toastMsg', 'Rhan isaf y corff wedi’i symud i ddydd Sadwrn am 11:00.'); await says(page, '#readyH', 'Diwrnod gorffwys'); await says(page, '#backWhen', 'Nesaf: yfory 12:00');
  await page.click('#toastBtn'); await page.click('#backCant'); await page.click('#backDays [data-to="0"]'); await says(page, '#toastMsg', 'Rhan isaf y corff wedi’i symud i yfory am 13:00.');
  await come(page, 21); await says(page, '#backThen', 'Yna am 13:00: Rhan isaf y corff, 45 munud'); await page.click('#backDone'); await page.click('#backDone'); await says(page, '#readyH', 'Wedi gorffen am heddiw');
  await come(page, 22); await page.click('#backCant'); await page.click('#backDays [data-to="no"]'); await says(page, '#toastMsg', 'Gwthio a thynnu wedi’i hepgor yr wythnos hon.'); await says(page, '#backWhen', 'Nesaf: dydd Llun 12:00');
  await says(page, '#readyDays', 'Mae fy narlithoedd wedi newid'); await says(page, '#readyTimes', 'Cynllunydd llawn'); await page.click('#backSee'); await page.waitForTimeout(150);
  expect(missed).toEqual([]);
});
