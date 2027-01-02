// v140: the site remembers why someone came: to pay, to join a squad, to claim a gift or to train with a mate.
// It still knows after the email is confirmed, even when that link opens in another browser.
const { test, expect } = require('@playwright/test');
const { watchErrors, mockAccounts, emailLink, noSidewaysScroll, checkEmail } = require('./helpers');

const EMAIL = 'sam@example.com';
async function signUp(page) {
  await page.fill('#cpSuName', 'Sam'); await page.fill('#cpSuEmail', EMAIL); await page.fill('#cpSuPass', 'long-enough'); await page.check('#cpSuTerms');
  await page.click('#cpSuGo');
  await checkEmail(page);
}
const inView = (page, sel) => page.locator(sel).evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
const squadRpc = (state) => (name, body) => {
  if (name === 'squad_by_code') return body.p_code === 'ABCD2345' ? [{ name: 'Met Rugby' }] : [];
  if (name === 'join_squad') { state.joined = body; return [{ squad_id: 's1', name: 'Met Rugby' }]; }
  if (name === 'my_squad_sessions') return state.joined ? [{ session_id: 'x1', squad_id: 's1', squad_name: 'Met Rugby', title: 'Pitch training', day: '2026-12-10', start_time: '18:00', venue: 'Pitch 3', kind: 'training', in_count: state.said === 'in' ? 4 : 3, my_status: state.said || '', is_coach: false }] : [];
  if (name === 'rsvp_session') { state.said = body.p_status; return null; }
  return null;
};
const squadRest = (state) => (u) => (u.includes('/squad_members?select=squad_id') ? (state.joined ? [{ squad_id: 's1', display_name: 'Sam', busy: ['0 1'], squads: { name: 'Met Rugby', join_code: 'ABCD2345', message: '' } }] : []) : undefined);

for (const other of [false, true]) {
  test('choosing the term pass comes back to payment after the email is confirmed, ' + (other ? 'in another browser' : 'in a new tab'), async ({ page, context, browser }) => {
    const errors = watchErrors(page), state = { confirm: true };
    await mockAccounts(context, state);
    await page.goto('/#home');
    // a plan made before signing up
    await page.evaluate(() => { window.LL.setup({ goal: 'fitter', gym: [0, 3], run: [5] }); const o = window.LL.exportData(); o.main.lect[0][3] = 1; o.main.lect[2][7] = 2; o.main.when = 'pm'; window.LL.importData(o); });
    await page.goto('/#checkout');
    await expect(page.locator('#coPay')).toHaveText('Make a free account to continue');
    if (await page.locator('#coTerm').isVisible()) await page.click('#coTerm');   // with only the term pass on sale there is nothing to choose
    await page.click('#coPay');
    await expect(page).toHaveURL(/#signup$/);
    await expect(page.locator('#cpSignup')).toBeVisible();
    await expect(page.locator('#cpWhy')).toContainText('You picked the term pass');
    await signUp(page);
    const ctx = other ? await browser.newContext({ viewport: { width: 390, height: 844 } }) : context;
    if (other) await mockAccounts(ctx, state);
    const tab = await ctx.newPage();
    await tab.goto(emailLink(state));
    if (other) { await expect(tab.locator('#cpLoWho')).toHaveText(EMAIL); await tab.click('#cpLoYes'); }
    await expect(tab).toHaveURL(/#checkout$/);
    await expect(tab.locator('#coTerm')).toHaveAttribute('aria-pressed', 'true');
    await expect(tab.locator('#coPay')).toHaveText('Continue to secure payment');
    const sent = tab.waitForRequest(/buy\.stripe\.com/);
    await tab.route(/buy\.stripe\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'stripe' }));
    // the plan came along too, and is saved to the account
    const main = await tab.evaluate(() => window.LL.exportData().main);
    expect([main.lect[0][3], main.lect[2][7], main.goal, main.when, main.train, main.runDays]).toEqual([1, 2, 'fitter', 'pm', [1, 0, 0, 1, 0, 0, 0], [0, 0, 0, 0, 0, 1, 0]]);
    expect(state.userData['uid-1'].data.main.lect[0][3]).toBe(1);
    await expect.poll(() => state.users[EMAIL].meta.ll).toBeUndefined();     // the note on the account is removed once used
    await tab.check('#coAgree'); await tab.click('#coPay');
    expect((await sent).url()).toContain('client_reference_id=uid-1');
    expect(errors).toEqual([]);
    if (other) await ctx.close();
  });
}

test('a squad invite is the first thing on the page, and survives signing up in another browser', async ({ page, context, browser }) => {
  const errors = watchErrors(page), state = { confirm: true };
  state.rpc = squadRpc(state); state.rest = squadRest(state);
  await page.clock.setFixedTime(new Date('2026-12-08T18:00:00'));
  await mockAccounts(context, state);
  await page.goto('/?join=abcd2345');
  await expect(page.locator('#ssJoinName')).toHaveText('Met Rugby');
  await expect(page.locator('#view-club .about-top')).toBeHidden();
  expect(await inView(page, '#ssJoinSignup')).toBe(true);
  await noSidewaysScroll(page);
  await page.click('#ssJoinSignup');
  await expect(page.locator('#cpWhy')).toContainText('You’re joining a squad');
  await signUp(page);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await mockAccounts(ctx, state);
  const tab = await ctx.newPage();
  await tab.clock.setFixedTime(new Date('2026-12-08T18:00:00'));
  await tab.goto(emailLink(state));
  await tab.click('#cpLoYes');
  await expect(tab).toHaveURL(/#club$/);
  await expect(tab.locator('#jnSquad')).toHaveText('Met Rugby');
  expect(await inView(tab, '#jnSquad')).toBe(true);
  await expect(tab.locator('#jnName')).toHaveValue('Sam');
  // an empty new week does not mean "free all week"
  await tab.click('#jnGo');
  await expect(tab.locator('#jnMsg')).toContainText('Tap the times you are busy');
  expect(state.joined).toBeUndefined();
  await tab.locator('#jnBz tbody tr').nth(0).locator('button').nth(1).click();
  await tab.click('#jnGo');
  await expect(tab.locator('#jnDone')).toContainText('You have joined');
  expect(state.joined).toEqual({ p_code: 'ABCD2345', p_name: 'Sam', p_busy: ['0 1'] });
  await expect(tab.locator('#jnSessList')).toContainText('Pitch training');
  await expect.poll(() => inView(tab, '#jnSess > h3')).toBe(true);     // (the page glides there)
  await noSidewaysScroll(tab);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('a reminder link opened by someone already in the squad goes to the reply buttons, and the reply is clear', async ({ page, context }) => {
  const state = { users: { [EMAIL]: { id: 'uid-1', email: EMAIL, password: 'long-enough', name: 'Sam' } }, joined: true };
  state.rpc = squadRpc(state); state.rest = squadRest(state);
  await page.clock.setFixedTime(new Date('2026-12-08T18:00:00'));
  await mockAccounts(context, state);
  // signed out in this browser: log in from the invite
  await page.goto('/?join=ABCD2345');
  await page.click('#ssJoinLogin');
  await page.fill('#cpLiEmail', EMAIL); await page.fill('#cpLiPass', 'long-enough'); await page.click('#cpLiGo');
  await expect(page).toHaveURL(/#club$/);
  const yes = page.locator('#jnSessList button', { hasText: 'I’m in' }), no = page.locator('#jnSessList button', { hasText: 'Can’t make it' });
  await expect(yes).toBeVisible();
  await expect.poll(() => inView(page, '#jnSessList .tl-a')).toBe(true);
  await expect(page.locator('#jnFound')).toBeHidden();
  await expect(yes).toHaveAttribute('aria-pressed', 'false');
  await expect(no).toHaveAttribute('aria-pressed', 'false');
  await yes.click();
  await expect(yes).toHaveAttribute('aria-pressed', 'true');
  await expect(no).toHaveAttribute('aria-pressed', 'false');
  const bg = (l) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await bg(yes)).not.toBe(await bg(no));       // the chosen one looks chosen
  // the invite is used up: the next visit is the normal page
  expect(await page.evaluate(() => localStorage.getItem('ll-join-code-v1'))).toBeNull();
  await expect(page.locator('#view-club')).not.toHaveAttribute('data-invited', '1');
});

test('an invite can be put aside, and one that no longer works says so', async ({ page, context }) => {
  const state = {}; state.rpc = squadRpc(state);
  await mockAccounts(context, state);
  await page.goto('/?join=ABCD2345');
  await expect(page.locator('#ssJoinName')).toHaveText('Met Rugby');
  await page.click('#ivNo');
  await expect(page.locator('#view-club .about-top')).toBeVisible();
  await expect(page.locator('#ssJoinHint')).toBeHidden();
  await page.goto('about:blank');
  await page.goto('/?join=WXYZ9999');
  await expect(page.locator('body')).toContainText('That invite link no longer works');
  await expect(page.locator('#view-club .about-top')).toBeVisible();
});

test('a gift stays on screen until it is claimed', async ({ page, context }) => {
  const errors = watchErrors(page), state = { confirm: true, claims: [] };
  state.rpc = (n, b) => { if (n === 'claim_gift_code') { state.claims.push(b.p_code); return 'ok'; } return null; };
  await mockAccounts(context, state);
  await page.clock.install();
  await page.goto('/?gift=ABCDEFGH');
  await expect(page.locator('#giftBar')).toBeVisible();
  await page.clock.fastForward(60000);
  await expect(page.locator('#giftBar')).toBeVisible();
  await noSidewaysScroll(page);
  await page.click('#giftGo');
  await expect(page.locator('#cpSignup')).toBeVisible();
  await expect(page.locator('#cpWhy')).toContainText('You have a gift: free Plus.');
  await expect(page.locator('#giftBar')).toBeHidden();
  await signUp(page);
  await page.goto('about:blank'); await page.goto(emailLink(state));
  await expect(page).toHaveURL(/#app$/);
  await expect.poll(() => state.claims).toEqual(['ABCDEFGH']);
  await page.goto('/#home');
  await expect(page.locator('#giftBar')).toBeHidden();
  expect(errors).toEqual([]);
});

test('an email link that has run out offers a new one', async ({ page, context }) => {
  const state = { confirm: true };
  await mockAccounts(context, state);
  await page.goto('/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  await expect(page.locator('#cpLiMsg')).toContainText('Send a new link');
  await page.click('#cpLiResend');
  await expect(page.locator('#cpLiMsg')).toContainText('Type your email above');
  await page.fill('#cpLiEmail', EMAIL); await page.click('#cpLiResend');
  await expect(page.locator('#cpLiMsg')).toContainText('we’ve sent a new link');
  expect(state.resent).toEqual([{ type: 'signup', email: EMAIL }]);
  // and after signing up, once a minute has gone by (v151)
  await page.clock.install(); await page.goto('/#signup'); await page.reload(); await signUp(page);
  await expect(page.locator('#cpSeAgain')).toBeDisabled(); await page.clock.fastForward(60500); await page.click('#cpSeAgain');
  await expect.poll(() => state.resent.length).toBe(2);
});

test('odd values in the account note are ignored', async ({ page, context }) => {
  const state = { users: { [EMAIL]: { id: 'uid-1', email: EMAIL, password: 'long-enough', name: 'Sam', meta: { ll: { w: 'https://example.com', squad: '<img>', gift: 'x', ref: '../..', plan: '1.' + '9'.repeat(112) + '.evil.x.x.x.1.1.x.1' } } } } };
  await mockAccounts(context, state);
  await page.goto('/#login');
  await page.fill('#cpLiEmail', EMAIL); await page.fill('#cpLiPass', 'long-enough'); await page.click('#cpLiGo');
  await expect(page).toHaveURL(/#app$/);
  expect(await page.evaluate(() => ['ll-join-code-v1', 'll-gift-code-v1', 'll-ref-from-v1', 'll-why-v1'].map((k) => localStorage.getItem(k)))).toEqual([null, null, null, null]);
  expect(await page.evaluate(() => window.LL.summary().lectures)).toBe(0);
});
