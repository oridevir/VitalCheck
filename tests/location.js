// Optional "location" field: column, sorting with headings, item window, search, Excel, trash, renewal — on both clouds
// node tests/location.js <tmp dir> [dropbox|gdrive] [device name]
const { chromium, devices } = require('playwright');
const { makeServer, install, SITE } = require('./cloudmock.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const D = process.argv[2], provider = process.argv[3] || 'dropbox', dev = process.argv[4] || '';
const tag = dev ? 'phone' : 'desktop';

(async () => {
  const b = await chromium.launch();
  const S = makeServer();
  const kit = { title: 'תיק לדוגמה', categories: ['כללי', 'תרופות', 'עירויים', 'החייאה'], items: [
    { id: 'item_001', name: 'אדרנלין 1 מ"ג', category: 'תרופות', quantity: 5, expiry: '2030-01' },
    { id: 'item_002', name: 'אטרופין 1 מ"ג', category: 'תרופות', quantity: 4, expiry: '2029-08' },
    { id: 'item_003', name: 'סליין 500 מ"ל', category: 'עירויים', quantity: 4, expiry: '2029-02' },
    { id: 'item_004', name: 'אמבו מבוגר', category: 'החייאה', quantity: 1, expiry: null },
    { id: 'item_005', name: 'פלסטרים', category: 'כללי', quantity: 20, expiry: null, location: 7 }] };
  const other = { title: 'תיק שני', categories: ['כללי'], items: [
    { id: 'item_001', name: 'ב', category: 'כללי', quantity: null, expiry: '2030-01' },
    { id: 'item_002', name: 'א', category: 'כללי', quantity: null, expiry: '2029-01' }] };
  const id = S.addFile(provider, 'תיק לדוגמה.json', JSON.stringify(kit, null, 2));
  S.addFile(provider, 'תיק שני.json', JSON.stringify(other, null, 2));
  const ctx = await b.newContext({ ...(dev ? devices[dev] : { viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 }), acceptDownloads: true });
  await install(ctx, S);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(SITE);
  const btn = provider === 'dropbox' ? '#cloudDropboxBtn' : '#cloudGdriveBtn';
  await p.click(btn); await p.waitForTimeout(1200);
  if (!(await p.isVisible('#cloudModalOverlay'))) await p.click(btn);
  await p.locator('#cloudList .t1', { hasText: 'תיק לדוגמה' }).click(); await p.waitForSelector('#tableBody tr');

  const saved = async () => { await p.waitForTimeout(300); await p.waitForFunction(() => !hasUnsavedData(), null, { timeout: 15000 }); return JSON.parse(S.files[id].text); };
  const item = (d, i) => d.items.find(x => x.id === i);
  const row = n => p.locator('#tableBody tr', { has: p.getByLabel(`עריכת ${n}`, { exact: true }) });
  const cell = n => row(n).locator('td[data-label="מיקום"]');
  const order = () => p.locator('#tableBody tr').evaluateAll(t => t.map(r => r.className === 'location-row' ? '#' + r.textContent.trim() : r.cells[0].firstChild.textContent));
  const setPlace = async (n, place, isNew) => {
    await row(n).locator('.edit-btn').click();
    await p.selectOption('#modalLocation', isNew ? '__new__' : place);
    if (isNew) await p.fill('#modalNewLocation', place);
    await p.click('#modalSave');
  };
  const sortBtn = dev ? '#locationSortBtn' : 'th[data-key="location"]';

  // Not in use
  ok(S.uploads === 0 && S.files[id].text === JSON.stringify(kit, null, 2), 'opening an old file does not change it');
  ok(await p.locator('td[data-label="מיקום"]').count() === 0 && !(await p.isVisible('th[data-key="location"]')) && !(await p.isVisible('#locationSortBtn')), 'no column and no button while no item has a location (or it is not text)');
  await row('פלסטרים').locator('.edit-btn').click();
  const labels = await p.locator('#modalOverlay .modal > label, #modalOverlay .optional-sep').allTextContents();
  ok(labels.map(l => l.split(' ')[0]).join() === 'שם,קטגוריה,תוקף,לא,כמות,מיקום,הערות' && labels.filter(l => l.includes('(לא חובה)')).length === 3, 'field order: required, separator, optional: ' + labels.join(' | '));
  ok((await p.locator('#modalLocation option').allTextContents()).join() === 'ללא מיקום,+ מיקום חדש...', 'location list starts empty');
  await p.click('#modalSave'); await p.waitForTimeout(2500);
  ok(S.uploads <= 1 && item(JSON.parse(S.files[id].text), 'item_005').location === 7, 'saving without a change leaves an unknown value alone');

  // Setting
  await row('אדרנלין 1 מ"ג').locator('.edit-btn').click();
  await p.selectOption('#modalLocation', '__new__'); await p.click('#modalSave');
  ok(await p.isVisible('#modalOverlay') && (await p.textContent('#modalOverlay')).includes('יש להזין שם למיקום החדש'), 'new location without a name: message, not saved');
  await p.fill('#modalNewLocation', '  מגירה   10 '); await p.press('#modalNewLocation', 'Enter');
  let d = await saved();
  ok(item(d, 'item_001').location === 'מגירה 10' && d.log[0].text.includes('מיקום: — ← מגירה 10'), 'new location saved (extra spaces removed) and logged');
  ok(JSON.stringify(item(d, 'item_002')) === JSON.stringify(kit.items[1]), 'other items get no location field');
  ok(await cell('אדרנלין 1 מ"ג').textContent() === 'מגירה 10', 'column appears after the first location');
  if (dev) ok(await cell('אדרנלין 1 מ"ג').isVisible() && !(await cell('פלסטרים').isVisible()), 'phone: the row shows only for items that have a location');
  await setPlace('אטרופין 1 מ"ג', 'מגירה 10');
  await setPlace('סליין 500 מ"ל', 'Drawer <b>2</b>', true);
  await setPlace('אמבו מבוגר', 'מגירה 2', true);
  d = await saved();
  ok(['item_002', 'item_003', 'item_004'].map(i => item(d, i).location).join() === 'מגירה 10,Drawer <b>2</b>,מגירה 2', 'existing and new locations saved');
  ok(await p.locator('#tableBody b').count() === 0, 'a location is shown as plain text');
  await setPlace('סליין 500 מ"ל', 'drawer <B>2</B>', true); await p.waitForTimeout(100);
  ok(await p.evaluate(() => allLocations().length) === 3, 'typing an existing location again does not make a second one');

  // Sorting
  const byExpiry = await order();
  ok(byExpiry.join() === 'סליין 500 מ"ל,אטרופין 1 מ"ג,אדרנלין 1 מ"ג,אמבו מבוגר,פלסטרים', 'default order is by expiry, without headings: ' + byExpiry);
  if (D) await p.screenshot({ path: `${D}/${tag}-expiry.png` });
  await p.click(sortBtn);
  let o = await order();
  const expected = ['#📍 מגירה 2 (פריט אחד)', 'אמבו מבוגר', '#📍 מגירה 10 (2 פריטים)', 'אטרופין 1 מ"ג', 'אדרנלין 1 מ"ג', '#📍 Drawer <b>2</b> (פריט אחד)', 'סליין 500 מ"ל', '#ללא מיקום (פריט אחד)', 'פלסטרים'];
  const heb = o.filter(x => x[0] === '#' && x.includes('מגירה'));
  ok(o.length === 9 && [...o].sort().join() === [...expected].sort().join() && heb[0].includes('מגירה 2 ') && o.at(-1) === 'פלסטרים' && o.indexOf('אטרופין 1 מ"ג') < o.indexOf('אדרנלין 1 מ"ג'), 'sorted by location: 2 before 10, by expiry inside, no location last: ' + o.join(' / '));
  if (dev) { await p.locator('#locationSortBtn').evaluate(e => e.scrollIntoView()); ok(!(await cell('אמבו מבוגר').isVisible()), 'phone: location row hidden under its heading'); }
  if (D) await p.screenshot({ path: `${D}/${tag}-by-location.png` });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
  if (!dev) {
    for (const w of [1000, 800, 730]) { await p.setViewportSize({ width: w, height: 900 }); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scrolling at width ${w}`); }
    await p.setViewportSize({ width: 1200, height: 900 });
    ok(await p.getAttribute(sortBtn, 'aria-sort') === 'ascending', 'sorted header is announced');
    await p.click(sortBtn); o = await order();
    ok(o.at(-1) === 'פלסטרים' && o.indexOf('אטרופין 1 מ"ג') < o.indexOf('אדרנלין 1 מ"ג'), 'reversed: no location still last, expiry order kept inside');
    await p.click('th[data-key="expiry"]');
  } else await p.click(sortBtn);
  ok((await order()).join() === byExpiry.join(), 'back to the order by expiry');
  await p.click(sortBtn);
  if (dev) await p.evaluate(() => { if (mainToolbar.classList.contains('collapsed')) document.getElementById('mobileToolbarToggle').click(); });
  await p.fill('#searchInput', 'מגירה 10');
  ok((await order()).join() === '#📍 מגירה 10 (2 פריטים),אטרופין 1 מ"ג,אדרנלין 1 מ"ג', 'search finds a location; headings count what is shown');
  await p.fill('#searchInput', '');
  await p.evaluate(() => buildPrintReport());
  ok(!(await p.textContent('#printReport')).includes('מגירה'), 'printed report has no locations');

  // Other actions keep the location
  await row('אדרנלין 1 מ"ג').locator('.edit-btn').click();
  ok(await p.inputValue('#modalLocation') === 'מגירה 10', 'edit window shows the current location');
  if (D) await p.screenshot({ path: `${D}/${tag}-edit.png` });
  await p.fill('#modalQuantity', '6'); await p.click('#modalSave'); d = await saved();
  ok(item(d, 'item_001').quantity === 6 && item(d, 'item_001').location === 'מגירה 10' && !d.log[0].text.includes('מיקום'), 'editing another field keeps it');
  await row('אדרנלין 1 מ"ג').locator('.renew-btn').click(); await p.fill('#renewExpiry', '12/31'); await p.click('#renewSave'); d = await saved();
  ok(item(d, 'item_001').expiry === '2031-12' && item(d, 'item_001').location === 'מגירה 10', 'renewing keeps it');
  await row('אדרנלין 1 מ"ג').locator('.delete-btn').click(); await p.click('#dialogActions button.danger-fill'); d = await saved();
  ok(d.trash[0].location === 'מגירה 10', 'trash keeps it');
  await p.evaluate(() => restoreFromTrash(trash[0])); d = await saved();
  ok(item(d, 'item_001').location === 'מגירה 10', 'restoring brings it back');
  await p.evaluate(() => document.getElementById('addItemBtn').click());
  ok(await p.inputValue('#modalLocation') === '', 'add window starts without a location');
  await p.fill('#modalName', 'מזרק'); await p.selectOption('#modalLocation', 'מגירה 2'); await p.click('#modalSave'); d = await saved();
  ok(d.items.find(i => i.name === 'מזרק').location === 'מגירה 2', 'new item with a location');

  // Excel
  const excel = async () => { const [dl] = await Promise.all([p.waitForEvent('download'), p.evaluate(() => document.getElementById('excelBtn').click())]); return dl; };
  let dl = await excel(), x = require('fs').readFileSync(await dl.path(), 'utf8');
  ok(x.includes('>מיקום</t>') && x.includes('>מגירה 10</t>') && /autoFilter ref="A1:H\d+"/.test(x), 'Excel export has a location column');
  if (D) await dl.saveAs(`${D}/location-${provider}-${tag}.xlsx`);

  // Reload, another kit, and removing
  let before = S.files[id].text, uploads = S.uploads;
  await p.reload(); await p.waitForSelector('#tableBody tr');
  ok(S.uploads === uploads && S.files[id].text === before && await cell('אדרנלין 1 מ"ג').textContent() === 'מגירה 10', 'reopening shows the locations and changes nothing');
  await p.click(sortBtn);
  await p.evaluate(t => { parseData(t); render(); }, JSON.stringify(other));
  ok((await order()).join() === 'א,ב' && !(await p.isVisible('th[data-key="location"]')) && !(await p.isVisible('#locationSortBtn')), 'a kit without locations opens by expiry, without the column');
  await p.evaluate(t => { parseData(t); render(); }, before);
  for (const n of ['אדרנלין 1 מ"ג', 'אטרופין 1 מ"ג', 'סליין 500 מ"ל', 'אמבו מבוגר', 'מזרק']) await setPlace(n, '');
  d = await saved();
  ok(d.items.every(i => i.id === 'item_005' || !('location' in i)) && await p.locator('td[data-label="מיקום"]').count() === 0, 'removing the last location removes the field and the column');
  dl = await excel(); x = require('fs').readFileSync(await dl.path(), 'utf8');
  ok(!x.includes('>מיקום</t>') && /autoFilter ref="A1:G\d+"/.test(x), 'Excel is as before when locations are not used');
  ok(!errs.length, 'no errors: ' + errs.join('; '));
  await b.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
