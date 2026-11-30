// Clicks through the real setup page in a phone-sized browser, against the firmware's own logic (build/sim --serve).
//   node walk.js            needs ./build.sh to have been run, and Playwright with Chromium
// Screenshots go to build/shots/.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const SPEED = 10;                      // module time runs this much faster than the clock
const SHOTS = path.join(__dirname, 'build', 'shots');
const ABSENT = '["0x204D","0x2050","0x2003","0x2047","0x206F","0x2053"]';   // what a GTD65 does not have
let port = 8200, failed = 0, checks = 0;

function check(ok, what, detail) { checks++; if (!ok) { failed++; console.log('  FAILED: ' + what + (detail ? '\n     got: ' + detail : '')); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withModule(dryer, fn, extra = []) {
  const p = ++port;
  const sim = spawn(path.join(__dirname, 'build', 'sim'), ['--serve', String(p), '--speed', String(SPEED), '--dryer', dryer, '--log', '1', ...extra], { stdio: ['ignore', 'inherit', 'inherit'] });
  await sleep(400);
  const base = 'http://127.0.0.1:' + p;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const sim_ = async (q) => (await fetch(base + '/sim/' + q)).json();
  const sees = async (text, ms = 8000) => { try { await page.getByText(text, { exact: false }).first().waitFor({ timeout: ms }); return true; } catch (e) { return false; } };
  const expectSees = async (text, ms) => check(await sees(text, ms), 'page shows "' + text + '"', (await page.locator('#app').innerText()).slice(0, 300).replace(/\n+/g, ' | '));
  const tap = (name) => page.getByRole('button', { name }).first().click();
  // Every screen that is photographed is also read: the owner sees one name for the device. (The report is for support and keeps its own words.)
  const words = () => page.evaluate(() => { const r = document.querySelector('#rep'); return document.querySelector('#device').innerText.replace(r ? r.innerText : '\u0000', ''); });
  const shot = async (name) => { const t = await words(); check(!/\bmodule\b|setup network|hotspot/i.test(t), 'screen "' + name + '" says Dryer Link and setup Wi-Fi, nothing else for them', (t.match(/.{0,40}(module|setup network|hotspot).{0,40}/i) || [''])[0]);
    return page.screenshot({ path: path.join(SHOTS, dryer + (extra.includes('--test-build') ? '_testbuild' : '') + '_' + name + '.png') }); };
  try { await fn({ page, base, sim: sim_, sees, expectSees, tap, shot }); } finally {
    check(errors.length === 0, 'no script errors on the page', errors.join(' / '));
    await browser.close(); sim.kill();
  }
}
// from the Found screen to the end of the check
async function toChecked({ expectSees, tap }) {
  await tap('Get started');
  await expectSees('Found your dryer', 12000);
  await tap('Check my dryer');
  await expectSees('Check finished', 30000);
}
async function join({ page, expectSees, tap }, password) {
  await expectSees('Choose your home Wi-Fi');
  await page.getByRole('button', { name: /^Maple House, / }).click();
  await page.locator('#psk').fill(password);
  await tap('Next');
  await expectSees('One tap left');
  await tap('Join Maple House');
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });

  console.log('1. the whole walkthrough on a dryer like the GTD65');
  await withModule('gtd65', async (m) => {
    const { page, base, sim, sees, expectSees, tap, shot } = m;
    await page.goto(base + '/hotspot-detect.html');           // what an iPhone asks for when it joins the hotspot
    await expectSees("Let's connect your dryer");
    check(!(await page.locator('#demo').innerText()).trim(), 'no "preview only" controls on the real module');
    await tap('Get started');
    await expectSees('Found your dryer');
    await expectSees('GTD65GBSJ3WS');
    await expectSees('Clothes Dryer');
    check(!(await sees('Serial', 300)), 'the serial number stays off the screen');
    await shot('01_found');
    await tap('Check my dryer');
    await expectSees('Reading what your dryer can report');
    await sleep(2500);
    await shot('02_checking');
    const pct = Number(await page.locator('#bar').getAttribute('aria-valuenow'));
    check(pct > 3 && pct < 60, 'progress is moving', String(pct));
    await expectSees('Check finished', 30000);
    await expectSees('What the dryer is doing');
    await expectSees('Extended Tumble');
    await expectSees("6 things this model doesn't have were left out");
    check(!(await sees('Dryness level', 300)), 'absent things are not listed');
    // The page asks the module to watch the door; the reading follows the real door.
    await expectSees('Open the dryer door and watch this change');
    await sim('door?open=1');
    await expectSees('Seen it open. Now close it.');
    check((await page.locator('.pill').innerText()).trim() === 'Open', 'the door reading says Open');
    await shot('03_door_open');
    await sim('door?open=0');
    await expectSees('The door reports correctly.');
    await shot('04_checked');
    await tap('Continue to Wi-Fi');
    await expectSees('Choose your home Wi-Fi');
    await expectSees('NETGEAR-5G-2241');
    check((await page.locator('#nets button').count()) === 3, 'networks listed once each', String(await page.locator('#nets button').count()));
    await shot('05_wifi');
    await page.getByRole('button', { name: /^Maple House, / }).click();
    await expectSees('Password for');
    await page.locator('#psk').fill('short');
    await tap('Next');
    await expectSees('Wi-Fi passwords have at least 8 characters');
    check(!(await sees('One tap left', 300)), 'a password under 8 characters goes no further');
    await page.locator('#psk').fill('wrongpass');
    await tap('Next');
    await expectSees('One tap left');
    await expectSees('dryer-link-3fa2c4');
    // Out of the box the module has no password. Choosing one is optional and takes effect at once.
    await expectSees('None. Adding one is optional.');
    let st = await (await fetch(base + '/dl/status')).json();
    check(st.secured === false && st.login === false, 'no password out of the box', JSON.stringify({ secured: st.secured, login: st.login }));
    await tap('Add one');
    await page.locator('#own').fill('short');
    await tap('Save password');
    await expectSees('Use at least 8 characters.');
    await page.locator('#own').fill('maple-leaf-99');
    await tap('Save password');
    await expectSees("Set. Dryer Link's page asks for it.");
    await sleep(300);
    st = await (await fetch(base + '/dl/status')).json();
    check(st.secured === true && st.login === true, 'the module took the password', JSON.stringify({ secured: st.secured, login: st.login }));
    check(!JSON.stringify(st).includes('maple-leaf'), 'the password is not served back');
    await shot('06_finish');
    await tap('Join Maple House');
    await expectSees('Joining Maple House');
    await expectSees("Dryer Link couldn't join", 12000);            // a join that failed is not always a wrong password, so the page does not say it is
    await expectSees("Usually the password is mistyped. It's still in the box");
    check((await page.locator('#psk').inputValue()) === 'wrongpass', 'the refused password is still in the box');
    await shot('07_wrong_password');
    await page.locator('#psk').fill('the right one');
    await tap('Try again');
    // The module joins and closes its setup network, so the page can no longer reach it. That is the normal ending.
    await expectSees('You should be connected', 12000);
    await expectSees('check that the green light on Dryer Link is on');
    await tap('Web browser');
    await expectSees("If the address doesn't open, use the IP address your router lists for");
    await expectSees('Sign in as admin with the password you chose.');
    await expectSees('dryer-link-3fa2c4.local');
    check(!(await sees('Lost the connection', 300)), 'no "lost the connection" warning on a successful join');
    await shot('08_done');
    await sleep(2500);                                        // the module restarts itself a few seconds after joining
    const info = await sim('info');
    check(info.boots === 2, 'the module restarted once after joining Wi-Fi', JSON.stringify(info));
    check(JSON.stringify(info.hidden) === ABSENT, 'exactly the absent features are hidden', JSON.stringify(info.hidden));
    check(info.writes === 1 && info.faults === 0, 'one write (the Extended Tumble check), no faults', JSON.stringify(info));
    check(info.hotspot === false, 'hotspot is gone');
    for (const p of ['/setup', '/dl/find', '/dl/learn?mode=full'])
      check((await fetch(base + p)).status === 404, 'not served on the home network: ' + p);
    for (const p of ['/', '/dl/status', '/dl/report'])       // this owner chose a password, so the status page and what it asks for want the login
      check((await fetch(base + p)).status === 401, 'asks for the login on the home network: ' + p);
  });

  console.log('1b. a test build, and an owner who never touches the door');
  await withModule('gtd65', async (m) => {
    const { page, base, sim, sees, expectSees, tap } = m;
    await page.goto(base + '/');
    await toChecked(m);
    await tap('Continue to Wi-Fi');                           // straight on: not trying the door must not hide it
    await join(m, 'the right one');
    await expectSees("You're connected", 12000);              // in this pretend set-up the page can still reach the module
    await tap('Web browser');
    check(!(await sees('Sign in as', 300)), 'no sign-in hint when the status page has no login');
    await sleep(2500);
    const info = await sim('info');
    check(info.boots === 2 && info.hotspot === false, 'restarted once, hotspot gone', JSON.stringify(info));
    check(JSON.stringify(info.hidden) === ABSENT, 'the door is still shown', JSON.stringify(info.hidden));
    const report = await (await fetch(base + '/dl/report')).text();
    check(/model: GTD65GBSJ3WS/.test(report) && /learned: yes, quick check/.test(report), 'report is there after the restart', report.slice(0, 200));
    const home = await fetch(base + '/');                     // on the home network / is the status page, built to talk to a module
    const html = await home.text();
    check(home.status === 200 && /<title>Dryer Link<\/title>/.test(html) && /const LIVE = true;/.test(html) && /ledG: "data:image\/webp/.test(html),
      'on the home network / is the status page, with its pictures inside', html.slice(0, 120));
    check((await fetch(base + '/dl/password?new=maple-syrup-42')).status === 403 && (await fetch(base + '/dl/password?new=maple-syrup-42', { headers: { 'X-Dryer-Link': '1' } })).status === 200,
      'there the password changes only for a request with the page\'s own header');
    await page.goto(base + '/setup');                         // opening the page again later lands on the result
    await expectSees('Check finished');
  }, ['--test-build']);

  console.log('1c. the watch runs out untouched, the owner carries on: the door stays');
  await withModule('gtd65', async (m) => {
    const { base, sim, expectSees, tap } = m;
    await m.page.goto(base + '/');
    await toChecked(m);
    await expectSees('No change seen', 12000);                // 45 s of module time
    await m.shot('01_no_change');
    await tap('Continue to Wi-Fi');
    await join(m, 'the right one');
    await expectSees("You're connected", 12000);
    await sleep(2500);
    const info = await sim('info');
    check(JSON.stringify(info.hidden) === ABSENT, 'not trying the door does not hide it', JSON.stringify(info.hidden));
  }, ['--test-build']);

  console.log('1d. "Hide the door reading" hides it, and watching again brings it back');
  await withModule('gtd65', async (m) => {
    const { base, sim, expectSees, tap } = m;
    await m.page.goto(base + '/');
    await toChecked(m);
    await expectSees('No change seen', 12000);
    await tap('Hide the door reading');
    await expectSees('Door reading hidden');
    let report = await (await fetch(base + '/dl/report')).text();
    check(/door check: no movement seen, door hidden/.test(report), 'the module has marked the door as not reporting', (report.match(/door check.*/) || [''])[0]);
    await tap('Watch the door again');
    await expectSees('Open the dryer door and watch this change');
    await sim('door?open=1');
    await expectSees('Seen it open. Now close it.');
    await sim('door?open=0');
    await expectSees('The door reports correctly.');
    report = await (await fetch(base + '/dl/report')).text();
    check(/door check: passed or not run/.test(report), 'a door that then moves is shown again', (report.match(/door check.*/) || [''])[0]);
  }, ['--test-build']);

  console.log('2. no dryer on the cable, then it is plugged in');
  await withModule('none', async ({ page, base, sim, expectSees, tap, shot }) => {
    await page.goto(base + '/');
    await tap('Get started');
    await expectSees('No answer from the dryer yet', 12000);
    await shot('01_not_found');
    await page.locator('#help').click();
    await expectSees('Join Wi-Fi without a dryer');
    await page.getByRole('button', { name: 'Copy the report' }).click();
    await sleep(600);
    await shot('02_help');
    await tap('Close');
    await sim('cable?in=1');
    await expectSees('Found your dryer', 12000);               // without tapping anything
    await tap('Check my dryer');
    await expectSees('Reading what your dryer can report');
    await sleep(1500);
    await page.reload();                                      // the phone closed the page; it is opened again
    await expectSees('Reading what your dryer can report');
    check(Number(await page.locator('#bar').getAttribute('aria-valuenow')) > 5, 'a reopened page shows the check already running');
    await sim('cable?in=0');                                  // and now the cable falls out
    await expectSees('No answer from the dryer yet', 20000);
    const st = await (await fetch(base + '/dl/status')).json();
    check(st.learn.state === 'idle', 'the interrupted check left nothing behind', JSON.stringify(st.learn));
    await page.locator('#help').click();
    await tap('Join Wi-Fi without a dryer');
    await expectSees('Choose your home Wi-Fi');
  });

  console.log('3. a washer');
  await withModule('washer', async ({ page, base, expectSees, tap, shot }) => {
    await page.goto(base + '/');
    await tap('Get started');
    await expectSees("Dryer Link doesn't know this appliance");
    await expectSees('clothes washer');
    await shot('01_washer');
    await tap('Get help');                                    // the button says what it is for, and Help is where the report is
    await expectSees('Copy the report');
  });

  console.log('4. a dryer that speaks the new language, and the full scan from Help');
  await withModule('new', async ({ page, base, sees, expectSees, tap, shot }) => {
    await page.goto(base + '/');
    await tap('Get started');
    await expectSees('Found your dryer', 12000);
    await expectSees('PTD60GBSRWS');
    await page.locator('#help').click();
    await expectSees('About 12 minutes');
    await shot('01_help_full_scan');
    await tap('Run the full scan');
    await expectSees('Full scan in progress');
    await expectSees("join Dryer Link's setup Wi-Fi (dryer-link-");   // the network to rejoin is named
    await expectSees('Check finished', 40000);
    check(!(await sees('Extended Tumble', 300)), 'a control this dryer lacks is not offered');
    await tap('Continue to Wi-Fi');
    await expectSees('Choose your home Wi-Fi');
  });

  console.log(checks + ' checks, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
