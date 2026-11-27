// Browser regression test: the game must never get stuck behind a closed pop-up.
// Needs Playwright (installed in /workspace/ww_tools) and a local server:
//   python3 -m http.server 8813   (in the repo)   then   node tests/ui_paused.js [url]
let chromium; try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/workspace/ww_tools/node_modules/playwright')); }
const assert = require('assert');
const base = process.argv[2] || 'http://localhost:8813/index.html';
(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  p.on('pageerror', e => errs.push(e.message));
  const phase = () => p.evaluate(() => window.__ww().phase);
  const actVisible = () => p.locator('#actBtn:not([hidden])').count();
  await p.goto(base + '?seed=21'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#startBtn');
  let final = false;
  for (let i = 0; i < 2000 && !final; i++) {
    await p.waitForTimeout(120);
    if (await p.locator('#mDone').count()) {
      if (await p.evaluate(() => window.__ww().finalMeld)) { final = true; break; }
      await p.click('#mDone'); continue;
    }
    if (await p.locator('#cTop').count()) { await p.click('#cTop'); continue; }
    const lg = p.locator('#myHand .card.legal, #myTable .card.legal');
    if (await lg.count()) await lg.first().click({ force: true });
  }
  assert.ok(final, 'reached the final meld prompt');
  // 1. "Look at my cards" on the final prompt leaves a visible way forward
  await p.click('#mClose'); await p.waitForTimeout(300);
  assert.equal(await actVisible(), 1, 'Done, count meld button visible after Look at my cards');
  assert.equal(await p.locator('#meldBtn:not([hidden])').count(), 1, 'Meld button visible');
  // 2. refresh during the final window resumes with the prompt
  await p.reload(); await p.waitForTimeout(600);
  if (await p.locator('#resumeBtn:not([hidden])').count()) await p.click('#resumeBtn');
  await p.waitForTimeout(600);
  assert.equal(await p.locator('#mDone').count(), 1, 'final meld prompt is back after refresh');
  await p.click('#mClose'); await p.waitForTimeout(200);
  // 3. opening the rules over a paused state and closing it still leaves the button
  await p.evaluate(() => document.querySelector('[data-open="rules"]').click()); await p.waitForTimeout(200);
  await p.click('#sheet [data-close]'); await p.waitForTimeout(200);
  assert.equal(await actVisible(), 1, 'button still there after rules');
  await p.click('#actBtn');
  await p.waitForSelector('#cGo', { timeout: 15000 });
  assert.equal(await p.locator('#cGo').count(), 1, 'meld count shown');
  // 4. tapping the backdrop must not dismiss the meld count; rules over it -> "Meld count" button
  await p.mouse.click(20, 20); await p.waitForTimeout(200);
  assert.equal(await p.locator('#cGo').count(), 1, 'backdrop tap does not close the count');
  await p.evaluate(() => document.querySelector('[data-open="rules"]').click()); await p.waitForTimeout(200);
  await p.click('#sheet [data-close]'); await p.waitForTimeout(200);
  assert.equal(await p.locator('#actBtn').textContent(), 'Meld count');
  await p.click('#actBtn'); await p.waitForTimeout(200);
  await p.click('#cGo'); await p.waitForTimeout(300);
  assert.equal(await phase(), 'play');
  assert.deepEqual(errs, []);
  console.log('ui_paused: all checks passed');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
