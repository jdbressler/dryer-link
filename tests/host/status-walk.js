// Clicks through the status page (components/dryer_link/status.html) opened as a plain file, where it runs against
// its built-in pretend dryer: every state it can show, the controls, the sheets, a lost connection, phone and
// computer sizes.
//   node status-walk.js            needs Playwright with Chromium
// Screenshots go to build/shots/. What the page does when a module is behind it: status-live.js.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const url = 'file://' + path.resolve(process.argv[2] || path.join(__dirname, '..', '..', 'components', 'dryer_link', 'status.html'));
const SHOTS = path.join(__dirname, 'build', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const shot = (name) => path.join(SHOTS, 'status_' + name + '.png');
let checks = 0, failed = 0;
const ok = (c, what, got) => { checks++; if (!c) { failed++; console.log('  FAILED: ' + what + (got !== undefined ? '\n     got: ' + String(got).slice(0, 300) : '')); } };
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const open = async (w, h) => { const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 }); const p = await ctx.newPage();
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); }); p.on('pageerror', e => errs.push('PAGEERROR ' + e.message.slice(0, 200)));
    await p.goto(url); await p.waitForSelector('#now h1 span'); return p; };
  const T = (p, sel) => p.locator(sel).first().innerText();
  const top = (p) => p.evaluate(() => { scrollTo(0, 0); const w = document.querySelector('#wrap'); if (w) w.scrollTop = 0; });
  const sc = async (p, k) => { await p.click(`[data-sc=${k}]`); await p.waitForTimeout(350); await top(p); };

  console.log('1. first view: a dryer like mine, running, a newer version out');
  let p = await open(390, 844);
  ok(/34 min\s*left/.test(await T(p, '#now h1')), 'headline is the time left', await T(p, '#now h1'));
  ok((await T(p, '#now .lead')) === 'Drying · Cottons', 'what it is doing and the cycle', await T(p, '#now .lead'));
  ok((await T(p, '#now .tag')).trim() === 'LIVE', 'marked live');
  ok((await p.locator('#stage .co').count()) === 2 && /Yellow: dryer answering/.test(await T(p, '#stage')), 'both lights labelled on the picture');
  ok(/lit/.test(await p.getAttribute('#stage img', 'alt')), 'the picture has a description');
  ok((await p.locator('#stage img').evaluate(i => i.naturalWidth)) > 500, 'the picture loads');
  ok(/Setting\s*Sensor Dry/.test(await T(p, '#facts')) && /Door\s*Closed/.test(await T(p, '#facts')), 'settings card', await T(p, '#facts'));
  ok(!/Dryness|Heat/.test(await T(p, '#facts')), 'nothing shown that this dryer does not have');
  ok(/Extended Tumble/.test(await T(p, '#ctl')) && (await p.locator('[data-act=stop]').count()) === 1, 'controls: Extended Tumble and Stop');
  ok(/cannot start/.test(await T(p, '#ctl')), 'says it cannot start a cycle');
  ok(/0\.2\.0 → 0\.2\.1/.test(await T(p, '#upd')) && (await p.locator('[data-act=install]').count()) === 1, 'update card with both versions and Install', await T(p, '#upd'));
  ok(/Rejoins your Wi-Fi sooner/.test(await T(p, '#upd')) && /Release notes/.test(await T(p, '#upd')) && /the dryer keeps running/.test(await T(p, '#upd')), 'and what is in it, in the release\'s own words', await T(p, '#upd'));
  ok(/Answering/.test(await T(p, '#mod')) && /Wi-Fi\s*Good/.test(await T(p, '#mod')) && /Since last restart\s*3 h 41 min/.test(await T(p, '#mod')), 'module facts in plain words', await T(p, '#mod'));
  ok(/None\. Anyone on your Wi-Fi/.test(await T(p, '#own')), 'password: none, and what that means');
  ok(/dryer-link-3fa2c4\.local · 192\.168\.1\.57/.test(await T(p, '#foot')), 'address at the foot');
  const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(over <= 0, 'no sideways scrolling at 390 px', over);
  const small = await p.evaluate(() => [...document.querySelectorAll('#device button, #device a')].filter(e => e.offsetParent && (e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44)).map(e => e.textContent.trim() + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)));
  ok(small.length === 0, 'every button is at least 44 px', small.join(', '));
  await p.screenshot({ path: shot('1_running') });
  await p.waitForFunction(() => /3[0-3] min/.test(document.querySelector('#now h1').textContent), null, { timeout: 9000 });
  ok(true, 'the time left counts down by itself');

  console.log('2. Extended Tumble');
  await p.click('[data-act=eton]');
  await p.waitForFunction(() => document.querySelector('.sw').classList.contains('busy'), null, { timeout: 450 });
  ok(true, 'shows it is waiting for the dryer');
  await p.waitForFunction(() => document.querySelector('[data-act=eton]').getAttribute('aria-pressed') === 'true' && !document.querySelector('.sw').classList.contains('busy'), null, { timeout: 3000 });
  ok(true, 'On is shown once the module confirms');
  ok(await p.evaluate(() => document.activeElement && document.activeElement.dataset.act === 'eton'), 'the button keeps the keyboard after the card redraws');

  console.log('3. Stop');
  await p.click('[data-act=stop]');
  ok((await T(p, '#sheetTitle')) === 'Stop the dryer?', 'asks first');
  ok(/cannot start a cycle/.test(await T(p, '#sheetBody')), 'says it cannot be started again from here');
  ok(/Stop the dryer\s*Don't stop$/.test((await T(p, '#sheetBody .stack')).trim()), 'both buttons say what they do', await T(p, '#sheetBody .stack'));
  await p.keyboard.press('Escape');
  ok(await p.locator('#sheet').isHidden() && await p.evaluate(() => document.activeElement.dataset.act === 'stop'), 'Escape closes it and focus goes back to Stop');
  await p.click('[data-act=stop]'); await p.click('[data-act=stopgo]');
  await p.waitForFunction(() => /Stopping/.test(document.querySelector('#now').textContent), null, { timeout: 800 });
  ok(await p.locator('[data-act=stop]').isDisabled(), 'shows Stopping while it waits, and Stop cannot be pressed twice');
  await p.waitForFunction(() => /Not running/.test(document.querySelector('#now h1').textContent), null, { timeout: 3000 });
  ok((await p.locator('[data-act=stop]').count()) === 0, 'stopped: headline changes and Stop goes away');
  ok(/Your dryer: Not running/.test(await p.locator('#say').textContent()), 'the change is announced to screen readers');
  ok(/Cycle\s*Cottons/.test(await T(p, '#facts')), 'the selected cycle moves into the card when nothing is running');

  console.log('4. the other states');
  await sc(p, 'done'); ok((await T(p, '#now h1')) === 'Done' && /finished/.test(await T(p, '#now .lead')), 'finished', await T(p, '#now'));
  ok((await p.locator('[data-act=stop]').count()) === 0, 'nothing to stop when finished');
  await p.screenshot({ path: shot('4_done') });
  await sc(p, 'paused'); ok((await T(p, '#now h1')) === 'Paused' && /door is open/.test(await T(p, '#now .lead')) && /21 min left/.test(await T(p, '#now .lead')), 'paused with the door open', await T(p, '#now'));
  ok(/Door\s*Open/.test(await T(p, '#facts')) && (await p.locator('#facts .pill.on').count()) === 1 && (await p.locator('[data-act=stop]').count()) === 1, 'door shown open; Stop offered');
  await sc(p, 'delay'); ok(/Starts in 45 min/.test(await T(p, '#now h1')) && /Delayed start · Cottons/.test(await T(p, '#now .lead')), 'delayed start', await T(p, '#now'));
  await sc(p, 'idle'); ok((await T(p, '#now h1')) === 'Not running', 'idle');
  await sc(p, 'silent');
  ok((await T(p, '#now h1')) === 'No answer from the dryer' && /cable is clicked in/.test(await T(p, '#now .lead')), 'dryer not answering: says so and what to check', await T(p, '#now'));
  ok(/Only the green/.test(await p.getAttribute('#stage img', 'alt')) && /Yellow is off/.test(await T(p, '#stage')), 'the picture shows yellow off');
  ok((await p.locator('#facts .stale').count()) === 1 && /Last known/.test(await T(p, '#facts')), 'old readings are marked as old');
  ok(/Not answering/.test(await T(p, '#mod')) && (await p.locator('[data-act=stop]').count()) === 0, 'module card says not answering; no Stop');
  ok(await p.locator('[data-act=eton]').isDisabled(), 'a dryer that is not answering cannot be switched');
  await p.screenshot({ path: shot('4_silent') });
  await sc(p, 'newer');
  ok(/blocked vent\. Clean the lint filter and check the vent duct/.test(await T(p, '#now .alert')) && /Dryness\s*More Dry/.test(await T(p, '#facts')) && /Heat\s*Medium/.test(await T(p, '#facts')), 'a dryer with more to report shows more', await T(p, '#facts'));
  await p.click('[data-act=eton]'); await p.waitForFunction(() => document.querySelector('[data-act=eton]').getAttribute('aria-pressed') === 'true', null, { timeout: 3000 });
  ok(true, 'Extended Tumble works under its other name on newer dryers');

  console.log('5. all readings');
  await p.click('[data-act=details]');
  const det = await T(p, '#sheetBody');
  ok(/Serial number\s*AB123456C/.test(det) && /Chip temperature\s*41\.3 °C/.test(det) && /Cycles run\s*412/.test(det) && /Why it last restarted\s*power-on event/.test(det) && /Free memory\s*183 kB/.test(det), 'every reading, in plain words', det);
  ok(!/Remaining Time|Bus Connected/.test(det), 'not repeating what the page already shows');
  await p.click('[data-act=close]');

  console.log('6. installing the newer version');
  await sc(p, 'running');
  await p.click('[data-act=install]');
  await p.waitForFunction(() => /Installing 0\.2\.1/.test(document.querySelector('#upd').textContent), null, { timeout: 3000 });
  ok(true, 'shows Installing');
  await p.waitForFunction(() => /restarting/.test(document.querySelector('#now').textContent), null, { timeout: 6000 });
  ok(await p.locator('#banner').isHidden(), 'an expected restart is not shown as an error');
  ok((await T(p, '#now .tag')).trim() === 'NOT LIVE' && (await p.locator('#stage .co').count()) === 0, 'while it is away the page says it is not live');
  await p.waitForFunction(() => /0\.2\.1\s*up to date/.test(document.querySelector('#mod').textContent), null, { timeout: 9000 });
  ok((await T(p, '#upd')).trim() === '' && /under a minute/.test(await T(p, '#mod')), 'back by itself on the new version, card gone', await T(p, '#mod'));
  await p.click('[data-up="1"]'); await p.waitForTimeout(200); ok(/newer version is ready/.test(await T(p, '#upd')), 'preview switch: update back');
  await p.click('[data-up="0"]'); await p.waitForTimeout(200); ok((await T(p, '#upd')).trim() === '', 'preview switch: update gone');

  console.log('7. losing the connection');
  await p.click('[data-drop]'); await p.waitForTimeout(300);
  ok(await p.locator('#banner').isVisible() && /keeps trying/.test(await T(p, '#banner')), 'banner says what is happening');
  ok((await p.locator('#mod .stale').count()) === 1, 'readings are dimmed');
  await top(p); await p.screenshot({ path: shot('7_lost') });
  await p.waitForFunction(() => document.querySelector('#banner').hidden, null, { timeout: 10000 });
  ok((await T(p, '#now .tag')).trim() === 'LIVE', 'recovers by itself');

  console.log('8. the password');
  await p.click('[data-act=own]');
  ok((await T(p, '#sheetTitle')) === 'Add a password' && await p.evaluate(() => document.activeElement.id === 'ownpw'), 'sheet opens with the cursor in the box');
  await p.fill('#ownpw', 'short'); await p.click('[data-act=ownsave]');
  ok(/at least 8/.test(await T(p, '#ownerr')), 'too short: says so in words');
  await p.fill('#ownpw', 'has a space in'); await p.click('[data-act=ownsave]');
  ok(/without spaces/.test(await T(p, '#ownerr')), 'spaces: says so');
  await p.fill('#ownpw', 'maple-syrup-42'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => /Set\. This page asks for it/.test(document.querySelector('#own').textContent), null, { timeout: 3000 });
  ok((await T(p, '#sheetTitle')) === 'Password saved' && /user name is admin/.test(await T(p, '#sheetBody')), 'saved: says what the browser will ask for', await T(p, '#sheetBody'));
  await p.click('#sheetBody .stack button');
  ok(await p.locator('#sheet').isHidden() && (await T(p, '[data-act=own]')) === 'Change', 'and the row says Set');
  await p.click('[data-act=own]'); ok((await T(p, '#sheetTitle')) === 'Your password' && (await p.locator('[data-act=ownnone]').count()) === 1, 'can be changed or removed');
  await p.click('[data-act=ownnone]'); await p.waitForFunction(() => /None\./.test(document.querySelector('#own').textContent), null, { timeout: 3000 }); ok(true, 'removed');

  console.log('9. help: report, log, restart');
  await p.click('#help');
  ok(/Nothing here can start your dryer/.test(await T(p, '#sheetBody')) && /Change Wi-Fi or erase everything\. Unplug Dryer Link's cable .* five times in a row/.test(await T(p, '#sheetBody')), 'help says what cannot happen and how to start over', await T(p, '#sheetBody'));
  ok(!/\bmodule\b/i.test(await p.evaluate(() => document.querySelector('#wrap').innerText + document.querySelector('#sheetBody').innerText)), 'the owner reads one name for the device: Dryer Link');
  await p.click('[data-act=copy]'); await p.waitForTimeout(500);
  ok(/Report copied/.test(await T(p, '#sheetBody')) || /Dryer Link report/.test(await p.locator('#rep').textContent()), 'report copied, or shown to copy by hand');
  await p.click('[data-act=log]');
  ok(/Installing firmware 0\.2\.1/.test(await p.locator('#logbox').textContent()), 'log shows what the module noted', await p.locator('#logbox').textContent());
  ok(!/\u001b/.test(await p.locator('#logbox').textContent()), 'colour codes are stripped from log lines');
  await p.click('[data-act=close]'); await p.click('#help'); await p.click('[data-act=restart]');
  ok((await T(p, '#sheetTitle')) === 'Restart Dryer Link?', 'restart asks first');
  await p.click('[data-act=restartgo]');
  await p.waitForFunction(() => /restarting/.test(document.querySelector('#now').textContent), null, { timeout: 3000 });
  await p.waitForFunction(() => /under a minute/.test(document.querySelector('#mod').textContent) && document.querySelector('#now .tag').textContent.trim() === 'LIVE', null, { timeout: 9000 });
  ok(await p.locator('#banner').isHidden(), 'restarted and back, without an error banner');

  console.log('10. small phone and computer');
  const s = await open(320, 640);
  ok((await s.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0, 'no sideways scrolling at 320 px');
  await s.screenshot({ path: shot('10_small') });
  const d = await open(1280, 900);
  ok(await d.evaluate(() => document.body.classList.contains('demoing') && Math.round(document.querySelector('#device').getBoundingClientRect().width) === 390), 'on a computer the preview shows a phone, as the walkthrough does');
  await d.screenshot({ path: shot('10_desk_phone') });
  await d.click('[data-view=wide]'); await d.waitForTimeout(200);
  const g = await d.evaluate(() => { const a = document.querySelector('#now').getBoundingClientRect(), m = document.querySelector('#mod').getBoundingClientRect(); return { side: m.left > a.right - 5, w: Math.round(document.querySelector('#device').getBoundingClientRect().width) }; });
  ok(g.side && g.w === 960, 'computer view: dryer on the left, module on the right', JSON.stringify(g));
  await d.click('[data-act=stop]'); ok(await d.locator('#sheet').isVisible(), 'sheets work in the computer view');
  await d.screenshot({ path: shot('10_desk_wide') });

  ok(errs.length === 0, 'no errors in the browser console', [...new Set(errs)].join(' | '));
  console.log(`${checks} checks, ${failed} failed`);
  await b.close(); process.exit(failed ? 1 : 0);
})();
