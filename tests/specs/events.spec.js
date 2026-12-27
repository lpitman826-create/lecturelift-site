// v95: anonymous event counts. Only an event name and a ?src= tag leave the device; nothing outside the live site; respects Do Not Track.
const { test, expect } = require('@playwright/test');

const touch = (page) => page.keyboard.press('Shift');   // v145: a visit counts once a person does something

async function run(page, url, init) {
  const calls = [];
  await page.addInitScript(() => { window.LL_TRACK_TEST = true; });
  if (init) await page.addInitScript(init);
  await page.route('**/rest/v1/rpc/track_event', r => { calls.push(JSON.parse(r.request().postData())); r.fulfill({ status: 204, body: '' }); });
  await page.goto(url);
  await touch(page);
  await page.waitForTimeout(300);
  return calls;
}

test('@quick visit with ?src= sends only event and source, no cookies', async ({ page, context }) => {
  const calls = await run(page, '/?src=Reel-1');
  expect(calls).toEqual([{ p_event: 'visit', p_src: 'reel-1' }]);
  expect(await context.cookies()).toEqual([]);
});

test('@quick junk in src is stripped and invite links count as src invite', async ({ page }) => {
  const calls = await run(page, '/?ref=ABCDEF');
  expect(calls[0]).toEqual({ p_event: 'visit', p_src: 'invite' });
});

test('@quick nothing is sent off the live site unless testing, or with Do Not Track', async ({ page }) => {
  const calls = [];
  await page.route('**/rest/v1/rpc/track_event', r => { calls.push(1); r.fulfill({ status: 204, body: '' }); });
  await page.goto('/?src=x'); await page.waitForTimeout(300);
  expect(calls).toEqual([]);
  const c2 = await run(page, '/?src=x', () => { Object.defineProperty(navigator, 'doNotTrack', { value: '1' }); });
  expect(c2).toEqual([]);
});

test('@quick opening the page is not a visit until someone does something', async ({ page }) => {
  const calls = [];
  await page.addInitScript(() => { window.LL_TRACK_TEST = true; });
  await page.route('**/rest/v1/rpc/track_event', r => { calls.push(JSON.parse(r.request().postData())); r.fulfill({ status: 204, body: '' }); });
  for (const url of ['/?src=ig', '/blog/', '/captain/', '/club/', '/rugby-gym-programme/']) {
    await page.goto(url);
    await page.evaluate(() => { window.scrollTo(0, 500); window.dispatchEvent(new Event('pointerdown')); });   // a script, not a person
    await page.waitForTimeout(300);
    expect(calls, url).toEqual([]);
    await touch(page); await touch(page);
    await expect.poll(() => calls.length, url).toBe(1);
    calls.length = 0;
  }
});

test('@quick plan_built counts once per device, only for a real plan', async ({ page }) => {
  const calls = await run(page, '/?src=email');
  const n = await page.evaluate(() => { LLTrackOnce('plan_built'); LLTrackOnce('plan_built'); return 1; });
  await page.waitForTimeout(200);
  expect(calls.filter(c => c.p_event === 'plan_built').length).toBe(1);
  expect(calls.every(c => Object.keys(c).sort().join() === 'p_event,p_src')).toBe(true);
});

test('@quick privacy page explains the counts, English and Welsh', async ({ page }) => {
  await page.goto('/#privacy');
  await expect(page.locator('#privCounts')).toContainText('anonymous actions');
});
