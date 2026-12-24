// Old files: opening and saving gives exactly the same file as the previous version of the site,
// and files with notes and locations survive a window that still runs the previous version.
// node tests/old-files.js <tmp dir> <folder with the previous version of the site>
const { chromium, devices } = require('playwright');
const path = require('path'), fs = require('fs');
const NEW = process.cwd(), OLD = process.argv[3];
const URL_ = 'http://vitalcheck.test/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const it = (n, o) => ({ id: `item_00${n}`, name: `פריט ${n}`, category: 'כללי', quantity: n, expiry: '2028-06', ...o });
const now = new Date().toISOString();
const FILES = {
  'מערך פריטים בלבד (הפורמט הראשון)': [it(1), it(2, { expiry: null, quantity: null })],
  'בלי כותרת וקטגוריות': { items: [it(1), { name: 'בלי מספר', expiry: '06/28' }] },
  'תוקף בפורמטים אחרים': { title: 'א', categories: ['כללי'], items: [it(1, { expiry: '06/28' }), it(2, { expiry: '06/2028' }), it(3, { expiry: '2028-06-15' }), it(4, { expiry: 'לא ידוע' })] },
  'מספרים כפולים ושדות חסרים': { title: 'א', categories: [], items: [it(1), it(1), {}, null, 5] },
  'קובץ מלא: חידוש, סל ויומן': { title: 'מרפאה "א"', categories: ['כללי', 'עירויים'], items: [it(1, { renewedAt: '2026-11-24' }), it(2, { category: 'עירויים' })], trash: [it(9, { deletedAt: now })], log: [{ at: now, text: 'נוסף "פריט 1"' }] },
  'תיק ריק': { title: 'ריק', categories: ['כללי'], items: [] },
  'תיק גדול': { title: 'גדול', categories: ['כללי'], items: Array.from({ length: 300 }, (_, i) => ({ id: `item_${String(i + 1).padStart(3, '0')}`, name: `פריט ${i}`, category: 'כללי', quantity: 1, expiry: '2028-06' })) },
};
const WITH_NOTES = { title: 'עם הערות', categories: ['כללי'], items: [it(1, { notes: 'שורה\nשנייה', notesPinned: true, location: 'מגירה 2' }), it(2)] };

// Opens the file as a file on the device, edits the first item's quantity through the window, and returns everything
async function run(b, root, data, dev) {
  const c = await b.newContext(dev ? devices[dev] : {});
  await c.route('http://vitalcheck.test/**', r => {
    const f = path.join(root, decodeURIComponent(new URL(r.request().url()).pathname));
    return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' });
  });
  const p = await c.newPage(); p.setDefaultTimeout(8000);
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.clock.setFixedTime(new Date(now)).catch(() => {});
  await p.addInitScript(`window.__disk=${JSON.stringify(JSON.stringify(data))}; window.__writes=0;
    const h={name:'kit.json',kind:'file',queryPermission:async()=>'granted',requestPermission:async()=>'granted',
      getFile:async()=>new File([window.__disk],'kit.json'),isSameEntry:async o=>o===h,
      createWritable:async()=>{let buf='';return {write:async t=>{buf=t},close:async()=>{window.__disk=buf;window.__writes++},abort:async()=>{}}}};
    window.showOpenFilePicker=async()=>[h];`);
  await p.goto(URL_); await p.click('#openExistingBtn'); await p.waitForSelector('#appContent', { state: 'visible' });
  const opened = await p.evaluate(() => serializeData());
  const writesOnOpen = await p.evaluate(() => window.__writes);
  const rows = await p.locator('#tableBody tr').count();
  let saved = null;
  if (rows) {
    await p.locator('.edit-btn').first().click(); await p.fill('#modalQuantity', '77'); await p.click('#modalSave');
    if (await p.locator('#dialogActions button.primary').isVisible()) await p.click('#dialogActions button.primary');
    await p.waitForFunction(() => window.__disk.includes('"quantity": 77') && !hasUnsavedData());
    saved = await p.evaluate(() => window.__disk);
  }
  await c.close();
  return { opened, writesOnOpen, rows, saved, errs };
}

(async () => {
  const b = await chromium.launch();
  await Promise.all(['', 'Pixel 7'].map(async dev => {
    const tag = (dev || 'desktop') + ': ';
    for (const [name, data] of Object.entries(FILES)) {
      const [o, n] = await Promise.all([run(b, OLD, data, dev), run(b, NEW, data, dev)]);
      ok(n.opened === o.opened && n.rows === o.rows && n.writesOnOpen === o.writesOnOpen, `${tag}${name} — נטען בדיוק כמו בגרסה הקודמת (${n.rows} פריטים)`);
      ok(n.saved === o.saved && !/"(notes|location)/.test(n.saved || ''), `${tag}${name} — נשמר בדיוק אותו קובץ`);
      ok(!n.errs.length, `${tag}${name} — בלי שגיאות ${n.errs}`);
    }
    const o = await run(b, OLD, WITH_NOTES, dev);
    const back = JSON.parse(o.saved).items[0], first = WITH_NOTES.items[0];
    ok(back.notes === first.notes && back.notesPinned === true && back.location === first.location && !o.errs.length, tag + 'חלון שעדיין מריץ את הגרסה הקודמת שומר על ההערות והמיקום');
    const n = await run(b, NEW, JSON.parse(o.saved), dev);
    ok(JSON.parse(n.saved).items[0].notes === first.notes && JSON.parse(n.saved).items[0].location === first.location, tag + 'ונפתח שוב בגרסה החדשה עם ההערות והמיקום');
  }));
  await b.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
