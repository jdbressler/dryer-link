// The status page as a module serves it, against tools/status_preview.py: a stand-in that answers in the format of
// ESPHome 2026.10.2's web server and of Dryer Link's own /dl/ addresses. Checks that the page reads a module's
// event stream, that its buttons reach the right addresses, and how it behaves behind the owner's login.
//   node status-live.js            needs Playwright with Chromium, and python3
// What the firmware itself lets in and serves where is checked in sim.cpp, not here.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const STANDIN = path.join(__dirname, '..', '..', 'tools', 'status_preview.py');
let checks = 0, failed = 0, port = 8700 + Math.floor(Math.random() * 100);
const ok = (c, what, got) => { checks++; if (!c) { failed++; console.log('  FAILED: ' + what + (got !== undefined ? '\n     got: ' + String(got).slice(0, 300) : '')); } };

async function withModule(extra, fn) {
  const p = ++port, base = 'http://127.0.0.1:' + p;
  const srv = spawn('python3', [STANDIN, String(p), '--hours', '0.05', ...extra], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.once('data', r));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, httpCredentials: { username: 'admin', password: 'maple-syrup-42' } });   // what the owner would type into the browser's login box
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/401/.test(m.text())) errs.push(m.text()); });
  const T = (sel) => page.locator(sel).first().innerText();
  try { await page.goto(base + '/'); await page.waitForSelector('#now h1 span', { timeout: 5000 }); await fn({ page, base, T }); }
  catch (e) { ok(false, 'test run', e.message); }
  ok(errs.length === 0, 'no errors in the browser console', errs.join(' | '));
  await b.close(); srv.kill();
}

(async () => {
  console.log('1. a release build');
  await withModule([], async ({ page, base, T }) => {
    ok(!(await page.evaluate(() => document.body.classList.contains('demoing'))) && (await page.locator('#demo button').count()) === 0, 'served by a module: no preview controls');
    ok(/34 min\s*left/.test(await T('#now h1')) && (await T('#now .lead')) === 'Drying · Cottons', 'reads the dryer from the event stream', await T('#now'));
    ok((await page.locator('#stage img').evaluate((i) => i.complete && i.naturalWidth)) > 500, 'the picture loads');
    ok(/Setting\s*Sensor Dry/.test(await T('#facts')) && /Door\s*Closed/.test(await T('#facts')), 'settings card');
    ok(/Answering/.test(await T('#mod')) && /Wi-Fi\s*(Good|Strong)/.test(await T('#mod')) && /3 h 4\d min/.test(await T('#mod')) && /0\.2\.0/.test(await T('#mod')), 'module card', await T('#mod'));
    ok(/0\.2\.0 → 0\.2\.1/.test(await T('#upd')) && /installs by itself/.test(await T('#upd')), 'update card: both versions, and that this module installs by itself', await T('#upd'));
    ok(/None\./.test(await T('#own')), 'password row from /dl/status');
    ok(/dryer-link-3fa2c4\.local · 192\.168\.1\.57/.test(await T('#foot')), 'foot shows the module\'s name and address', await T('#foot'));
    await page.click('[data-act=eton]');
    await page.waitForFunction(() => document.querySelector('[data-act=eton]').getAttribute('aria-pressed') === 'true' && !document.querySelector('.sw').classList.contains('busy'), null, { timeout: 4000 });
    ok(true, 'Extended Tumble: the request reaches the module and its answer comes back');
    await page.click('[data-act=details]');
    ok(/Chip temperature\s*41\.3 °C/.test(await T('#sheetBody')) && /Serial number\s*AB123456C/.test(await T('#sheetBody')), 'all readings');
    await page.click('[data-act=close]');

    ok((await fetch(base + '/dl/password?new=maple-syrup-42')).status === 403, 'a bare request cannot set the password');
    ok(/newer version is ready/.test(await T('#upd')) && !/Dryer Link 0\.2\.1/.test(await T('#upd')), 'a release with nothing but its name as its summary adds no line to the card', await T('#upd'));
    await page.click('[data-act=own]'); await page.fill('#ownpw', 'maple-syrup-42'); await page.click('[data-act=ownsave]');
    await page.waitForFunction(() => document.querySelector('#sheetTitle') && document.querySelector('#sheetTitle').textContent === 'Password saved', null, { timeout: 5000 });
    ok(/user name is admin/.test(await T('#sheetBody')), 'saved: the page first says what the browser is about to ask', await T('#sheetBody'));
    await Promise.all([page.waitForNavigation({ timeout: 5000 }), page.click('#sheetBody .stack button')]);     // then it reloads, so the browser asks for the password
    await page.waitForFunction(() => /Set\. This page asks for it/.test(document.querySelector('#own').textContent), null, { timeout: 5000 });
    ok(true, 'password saved from the page; it reloads and, logged in, shows it as set');
    ok((await fetch(base + '/')).status === 401 && (await fetch(base + '/dl/status')).status === 401 && (await fetch(base + '/events')).status === 401, 'without the login nothing is served any more');
    ok(/3[0-4] min\s*left/.test(await T('#now h1')) && (await T('#now .tag')).trim() === 'LIVE', 'behind the login the page is live again', await T('#now'));
    await page.click('#help'); await page.click('[data-act=copy]'); await page.waitForTimeout(400);
    ok(/Report copied/.test(await T('#sheetBody')) || /stand-in/.test(await page.locator('#rep').textContent()), 'report fetched from /dl/report');
    await page.click('[data-act=close]');
    await page.click('[data-act=install]');
    await page.waitForFunction(() => /Installing 0\.2\.1/.test(document.querySelector('#upd').textContent), null, { timeout: 3000 });
    await page.waitForFunction(() => /0\.2\.1\s*up to date/.test(document.querySelector('#mod').textContent), null, { timeout: 6000 });
    ok((await T('#upd')).trim() === '', 'Install: asked through ESPHome\'s own update address, then shown as up to date');
    await page.click('[data-act=stop]'); await page.click('[data-act=stopgo]');
    await page.waitForFunction(() => /Not running/.test(document.querySelector('#now h1').textContent), null, { timeout: 4000 });
    ok(true, 'Stop: pressed through ESPHome\'s button address');
    await page.click('#help'); await page.click('[data-act=log]');
    ok(/Stop pressed/.test(await page.locator('#logbox').textContent()), 'log lines arrive');
    await page.click('[data-act=close]');
    await page.click('[data-act=own]');
    await Promise.all([page.waitForNavigation({ timeout: 5000 }), page.click('[data-act=ownnone]')]);
    await page.waitForFunction(() => /None\./.test(document.querySelector('#own').textContent), null, { timeout: 5000 });
    ok((await fetch(base + '/')).status === 200, 'password removed from the page: open again');
  });

  console.log('2. a test build');
  await withModule(['--test-build'], async ({ page, T }) => {
    ok(/0\.0\.0-test → 0\.2\.1/.test(await T('#upd')) && /Install it when it suits you/.test(await T('#upd')) && !/installs by itself/.test(await T('#upd')),
      'update card does not say the module installs by itself', await T('#upd'));
    await page.click('[data-act=own]'); await page.fill('#ownpw', 'maple-syrup-42'); await page.click('[data-act=ownsave]');
    await page.waitForFunction(() => document.querySelector('#sheetTitle') && document.querySelector('#sheetTitle').textContent === 'Password saved', null, { timeout: 5000 });
    await Promise.all([page.waitForNavigation({ timeout: 5000 }), page.keyboard.press('Escape')]);     // closing it any other way loads the page again too
    await page.waitForFunction(() => /does not ask for it/.test(document.querySelector('#own').textContent), null, { timeout: 5000 });
    ok(true, 'a password in a build whose page has no login: the row says so');
  });

  console.log(`${checks} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
