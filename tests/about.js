// About window (click on the header logo): opens at the top of its text, every time, and keyboard focus stays right
// node tests/about.js <tmp dir>
const { chromium, devices } = require('playwright');
const { makeServer, install, SITE } = require('./cloudmock.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const D = process.argv[2];

(async () => {
  const b = await chromium.launch();
  for (const [name, opts] of [
    ['phone', devices['Pixel 7']], ['small phone', devices['Galaxy S5']],
    ['phone sideways', devices['Pixel 7 landscape']], ['low desktop window', { viewport: { width: 1280, height: 500 } }],
    ['desktop', { viewport: { width: 1280, height: 900 } }]]) {
    const ctx = await b.newContext(opts);
    await install(ctx, makeServer());
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.goto(SITE);
    const state = () => p.evaluate(() => {
      const t = document.querySelector('.about-body');
      return { top: t.scrollTop, long: t.scrollHeight > t.clientHeight, focus: document.activeElement.id };
    });
    const open = async () => { await p.click('#aboutBtn'); await p.waitForTimeout(300); return state(); };

    let s = await open();
    ok(s.top === 0, `${name}: opens at the top (scrolls: ${s.long}, position ${s.top})`);
    ok(s.focus === 'aboutClose', `${name}: focus is on the close button`);
    await p.screenshot({ path: `${D}/about-${name.replace(/ /g, '-')}.png` });
    await p.click('#aboutClose');
    ok(!(await p.isVisible('#aboutOverlay')), `${name}: close button closes`);
    s = await open();
    ok(s.top === 0, `${name}: second opening is at the top too`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    ok(!(await p.isVisible('#aboutOverlay')) && (await state()).focus === 'aboutBtn', `${name}: Escape closes, focus returns to the logo`);
    ok(errs.length === 0, `${name}: no errors ${errs.join(' | ')}`);
    await ctx.close();
  }
  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
