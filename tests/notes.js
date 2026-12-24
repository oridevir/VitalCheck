// Optional "notes" field: add, edit, clear, display, search, trash, and files with/without notes — on both clouds
// node tests/notes.js <tmp dir> [dropbox|gdrive] [device name]
const { chromium, devices } = require('playwright');
const { makeServer, install, SITE } = require('./cloudmock.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const D = process.argv[2], provider = process.argv[3] || 'dropbox', dev = process.argv[4] || '';
const NOTE = 'נמצא במגירה השנייה <b>"דחוף"</b> & עוד\nלהזמין אצל Medtechnica';

(async () => {
  const b = await chromium.launch();
  const S = makeServer();
  const kit = { title: 'תיק לדוגמה', categories: ['כללי', 'עירויים'], items: [
    { id: 'item_001', name: 'סליין 10 מ"ל', category: 'עירויים', quantity: 10, expiry: '2028-06' },
    { id: 'item_002', name: 'פלסטר', category: 'כללי', quantity: null, expiry: null },
    { id: 'item_003', name: 'הערה לא תקינה', category: 'כללי', quantity: null, expiry: null, notes: 5 }] };
  const id = S.addFile(provider, 'תיק לדוגמה.json', JSON.stringify(kit, null, 2));
  const ctx = await b.newContext({ ...(dev ? devices[dev] : {}), acceptDownloads: true });
  await install(ctx, S);
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(SITE);
  const btn = provider === 'dropbox' ? '#cloudDropboxBtn' : '#cloudGdriveBtn';
  await p.click(btn); await p.waitForTimeout(1200);
  if (!(await p.isVisible('#cloudModalOverlay'))) await p.click(btn);
  await p.click('#cloudList .t1'); await p.waitForSelector('#tableBody tr');

  const saved = async () => { await p.waitForTimeout(300); await p.waitForFunction(() => !hasUnsavedData(), null, { timeout: 15000 }); return JSON.parse(S.files[id].text); };
  const item = (d, i) => d.items.find(x => x.id === i);
  const row = i => p.locator('#tableBody tr', { has: p.getByLabel(`עריכת ${i}`, { exact: true }) });
  const edit = async (name, note) => { await row(name).locator('.edit-btn').click(); if (await p.isVisible('#modalOverlay .note-edit')) await p.click('#modalOverlay .note-edit'); await p.fill('#modalNotes', note); await p.click('#modalSave'); };

  ok(S.uploads === 0 && S.files[id].text === JSON.stringify(kit, null, 2), 'opening an old file does not change it');
  ok(await p.locator('.item-note').count() === 0, 'no note shown when there is none (or it is not text)');

  await edit('סליין 10 מ"ל', '  ' + NOTE + '\n');
  let d = await saved();
  ok(item(d, 'item_001').notes === NOTE, 'note saved, trimmed, with its line break');
  ok(JSON.stringify(item(d, 'item_002')) === JSON.stringify(kit.items[1]), 'other items unchanged, no notes field');
  ok(d.log[0].text.includes('נוספה הערה') && !JSON.stringify(d.log).includes('Medtechnica'), 'log records the change without the note text');
  const R = row('סליין 10 מ"ל');
  const noteWin = async (note, pin) => { await R.locator('.note-btn').click(); if (note !== null) { if (await p.isVisible('#noteModalOverlay .note-edit')) await p.click('#noteModalOverlay .note-edit'); await p.fill('#noteText', note); } await p.setChecked('#notePinned', pin); await p.click('#noteSave'); };
  ok(await p.locator('.note-btn.has-note').count() === 1 && await p.locator('.item-note').count() === 0, 'by default the text is hidden; the button of the item with a note is highlighted');
  let before = S.files[id].text;
  await R.locator('.note-btn').click();
  ok(await p.textContent('#noteModalOverlay .note-view-text') === NOTE && await p.locator('#noteModalOverlay .note-view-text b').count() === 0 && !(await p.isVisible('#noteText')) && !(await p.isChecked('#notePinned')), 'existing note opens read-only, checkbox off by default');
  const btns = async () => [(await p.textContent('#noteSave')).trim(), await p.isVisible('#noteCancel')].join();
  ok(await btns() === 'סגירה,false', 'only viewed: a single "close" button');
  await p.check('#notePinned'); const b1 = await btns(); await p.uncheck('#notePinned');
  ok(b1 === 'שמירה,true' && await btns() === 'סגירה,false', 'checkbox changed: save/cancel; changed back: close');
  await p.keyboard.type('אאא');
  ok(await p.textContent('#noteModalOverlay .note-view-text') === NOTE && await p.inputValue('#noteText') === NOTE, 'typing in the read-only window changes nothing');
  if (D) await p.screenshot({ path: `${D}/notes-window-${dev ? 'phone' : 'desktop'}.png` });
  await p.click('#noteModalOverlay .note-edit');
  ok(await p.isVisible('#noteText') && !(await p.isVisible('#noteModalOverlay .note-view')) && await p.inputValue('#noteText') === NOTE && await p.locator('#noteText').evaluate(e => e === document.activeElement), 'pencil opens the note for editing');
  if (D) await p.screenshot({ path: `${D}/notes-edit-${dev ? 'phone' : 'desktop'}.png` });
  await p.fill('#noteText', 'לא לשמור');
  const b2 = await btns(); await p.fill('#noteText', NOTE); const b3 = await btns(); await p.fill('#noteText', 'לא לשמור');
  ok(b2 === 'שמירה,true' && b3 === 'סגירה,false', 'text changed: save/cancel; changed back: close');
  await p.click('#noteCancel'); await saved();
  await noteWin(null, false); await saved();
  ok(S.files[id].text === before, 'cancel, or saving without a change, leaves the file as it was');
  await noteWin(null, true); d = await saved();
  ok(item(d, 'item_001').notesPinned === true && await R.locator('.item-note').textContent() === NOTE && await p.locator('.item-note b').count() === 0, 'checkbox on: shown by the name as plain text, saved in the file');
  await p.reload(); await p.waitForSelector('#tableBody tr');
  ok(await R.locator('.item-note').isVisible(), 'still shown after reopening');
  await noteWin('זמני', false); d = await saved();
  ok(item(d, 'item_001').notes === 'זמני' && !('notesPinned' in item(d, 'item_001')) && await p.locator('.item-note').count() === 0 && d.log[0].text.includes('ההערה עודכנה') && !d.log[0].text.includes('זמני'), 'text edited and checkbox off: hidden again, logged without the text');
  await noteWin('', true); d = await saved();
  ok(!('notes' in item(d, 'item_001')) && !('notesPinned' in item(d, 'item_001')) && await p.locator('.note-btn.has-note').count() === 0, 'empty note: both fields removed, button back to normal');
  await R.locator('.note-btn').click();
  ok(await p.isVisible('#noteText') && !(await p.isVisible('#noteModalOverlay .note-edit')) && await btns() === 'שמירה,true', 'no note yet: opens straight for writing, with save/cancel');
  await p.click('#noteCancel');
  await noteWin(NOTE, true); d = await saved();
  ok(item(d, 'item_001').notes === NOTE && d.log[0].text.includes('נוספה הערה'), 'note added from the note window');

  await p.fill('#searchInput', 'medtech');
  ok(await p.locator('#tableBody tr').count() === 1, 'search finds text in a note');
  await p.fill('#searchInput', '');

  await row('סליין 10 מ"ל').locator('.edit-btn').click();
  ok(await p.textContent('#modalOverlay .note-view-text') === NOTE && !(await p.isVisible('#modalNotes')), 'edit window shows the note read-only');
  await p.fill('#modalQuantity', '11'); await p.click('#modalSave'); d = await saved();
  ok(item(d, 'item_001').quantity === 11 && item(d, 'item_001').notes === NOTE && item(d, 'item_001').notesPinned === true && !d.log[0].text.includes('הערה'), 'editing another field leaves the note as it is');
  await R.locator('.edit-btn').click(); await p.click('#modalOverlay .note-edit');
  ok(await p.isVisible('#modalNotes') && await p.inputValue('#modalNotes') === NOTE, 'pencil opens the note in the edit window');
  await p.focus('#modalNotes'); await p.keyboard.press('End'); await p.keyboard.press('Enter');
  ok(await p.isVisible('#modalOverlay'), 'Enter in the note is a new line, not save');
  await p.click('#modalCancel');
  if (!(await p.isVisible('#addItemBtn'))) await p.click('#mobileToolbarToggle');
  await p.click('#addItemBtn');
  ok(await p.isVisible('#modalNotes') && !(await p.isVisible('#modalOverlay .note-edit')) && await p.inputValue('#modalNotes') === '', 'add window starts with an empty note');
  await p.fill('#modalName', 'מזרק'); await p.focus('#modalNotes'); await p.keyboard.insertText('א'.repeat(400));
  ok((await p.inputValue('#modalNotes')).length === 300, 'note is limited to 300 characters');
  await p.fill('#modalNotes', 'חדש'); await p.click('#modalSave');
  d = await saved();
  ok(d.items.find(i => i.name === 'מזרק').notes === 'חדש', 'new item with a note');

  await row('סליין 10 מ"ל').locator('.renew-btn').click();
  ok(await p.textContent('#renewModalOverlay .note-view-text') === NOTE && !(await p.isVisible('#renewNotes')), 'renew window shows the note read-only');
  if (D) await p.screenshot({ path: `${D}/notes-renew-${dev ? 'phone' : 'desktop'}.png` });
  await p.fill('#renewExpiry', '11/29'); await p.click('#renewModalOverlay .note-edit'); await p.fill('#renewNotes', 'אחרי חידוש'); await p.click('#renewSave'); d = await saved();
  ok(item(d, 'item_001').notes === 'אחרי חידוש' && d.log[0].text.includes('ההערה עודכנה') && !d.log[0].text.includes('אחרי'), 'note edited while renewing');
  await p.click('#toastUndo'); d = await saved();
  ok(item(d, 'item_001').notes === NOTE && item(d, 'item_001').notesPinned === true && item(d, 'item_001').expiry === '2028-06', 'undoing the renewal restores the note too');
  await R.locator('.renew-btn').click();
  await p.fill('#renewExpiry', '12/29'); await p.click('#renewSave'); d = await saved();
  ok(item(d, 'item_001').expiry === '2029-12' && item(d, 'item_001').notes === NOTE, 'renewing keeps the note');
  await row('סליין 10 מ"ל').locator('.delete-btn').click(); await p.click('#dialogActions button.danger-fill'); d = await saved();
  ok(d.trash[0].notes === NOTE, 'trash keeps the note');
  await p.evaluate(() => restoreFromTrash(trash[0])); d = await saved();
  ok(item(d, 'item_001').notes === NOTE, 'restoring brings the note back');

  if (!(await p.isVisible('#fileMenuBtn'))) await p.click('#mobileToolbarToggle');
  await p.click('#fileMenuBtn');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#excelBtn')]);
  const xlsx = require('fs').readFileSync(await dl.path(), 'utf8');
  ok(xlsx.includes('<t xml:space="preserve">הערות</t>') && xlsx.includes('להזמין אצל Medtechnica'), 'Excel export has a notes column');
  if (D) await dl.saveAs(`${D}/notes-${provider}.xlsx`);

  await edit('סליין 10 מ"ל', '   '); d = await saved();
  ok(!('notes' in item(d, 'item_001')) && !('notesPinned' in item(d, 'item_001')) && d.log[0].text.includes('ההערה נמחקה'), 'clearing the note removes the field');
  const uploads = S.uploads; before = S.files[id].text;
  await p.reload(); await p.waitForSelector('#tableBody tr');
  ok(S.uploads === uploads && S.files[id].text === before, 'reopening changes nothing');
  ok(!errs.length, 'no errors: ' + errs.join('; '));
  await b.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
