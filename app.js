const MAX = 100;
const $ = id => document.getElementById(id);
const form = $('form');
let records = [], current = null, scanning = false, stream = null, db = null, photoUrl = null;
let part = 1, dest = null, wipes = 0;
// Google Sheet connection, fixed for this site.
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbw92qJFm5pM2PadmgQhjoiLzu73uvwyTkWbbg94jCNZ_On8Gf7CHquK_9Uxy54oNbQQig/exec';
const TAB_NAME = 'Sheet1';

/* ---------- storage (survives refresh) ---------- */
const idb = req => new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
const store = mode => db.transaction('items', mode).objectStore('items');
const save = r => idb(store('readwrite').put(r));

async function init() {
  const open = indexedDB.open('surgical-scanner', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('items', { keyPath: 'id' });
  db = await idb(open);
  records = (await idb(store('readonly').getAll())).sort((a, b) => a.order - b.order);
  records.forEach(r => { if (r.status === 'processing') r.status = 'queued'; });
  current = records.find(r => !r.verified) || records[0] || null;
  go(records.length ? 'check' : 'add');
  for (const k of ['sheetUrl']) {
    $(k).value = localStorage.getItem(k) || '';
    $(k).onchange = () => localStorage.setItem(k, $(k).value.trim());
  }
  render();
}

/* ---------- adding records ---------- */
const emptyData = () => Object.fromEntries(COLUMNS.map(c => [c[0], '']));

async function addRecord(blob) {
  if (records.length >= MAX) return false;
  const r = {
    id: Date.now() + '-' + Math.random().toString(36).slice(2),
    order: (records.at(-1)?.order || 0) + 1,
    blob, data: emptyData(), status: blob ? 'queued' : 'manual',
    uncertain: [], verified: false, sent: false, error: ''
  };
  await save(r);
  records.push(r);
  if (!current || !blob) current = r;
  if (!blob) go('check');
  render();
  return true;
}

// Shrink to a JPEG: faster uploads, lower cost, fixes phone rotation.
async function shrink(source) {
  const img = await createImageBitmap(source, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.85));
}

async function addFiles(files) {
  const bad = [], batch = wipes; let over = 0;
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    if (records.length >= MAX) { over++; continue; }
    if (wipes !== batch) return;
    try { const blob = await shrink(f); if (wipes !== batch) return; await addRecord(blob); } catch { bad.push(f.name); }
  }
  if (bad.length) alert('Could not open (use JPG or PNG): ' + bad.join(', '));
  if (over) alert(`Limit is ${MAX}. ${over} photo(s) were not added.`);
  startScan();
  if (records.length) go('check');
}
const startScan = () => $('scanBtn').onclick();

$('uploadBtn').onclick = () => $('fileInput').click();
for (const id of ['fileInput', 'cameraInput']) {
  $(id).onchange = async e => { await addFiles(e.target.files); e.target.value = ''; };
}
$('manualBtn').onclick = async () => {
  if (!await addRecord(null)) return alert(`Limit is ${MAX}.`);
  form.elements.name.focus();
};

$('takeBtn').onclick = async () => {
  // Live preview needs localhost or HTTPS. Otherwise use the phone's camera app.
  if (!window.isSecureContext || !navigator.mediaDevices) return $('cameraInput').click();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    });
    $('video').srcObject = stream;
    $('camera').hidden = false;
  } catch (e) { alert('Camera not available: ' + e.message); $('cameraInput').click(); }
};
$('snapBtn').onclick = async () => {
  if (!$('video').videoWidth) return;
  if (!await addRecord(await shrink($('video')))) return alert(`Limit is ${MAX}.`);
  $('snapBtn').textContent = `Capture (${records.length} added)`;
  startScan();
};
$('closeCamBtn').onclick = () => {
  stream?.getTracks().forEach(t => t.stop());
  $('camera').hidden = true;
};

/* ---------- drag and drop ---------- */
for (const type of ['dragover', 'drop']) window.addEventListener(type, e => e.preventDefault());
$('drop').ondragover = () => $('drop').classList.add('over');
$('drop').ondragleave = () => $('drop').classList.remove('over');
$('drop').ondrop = e => { $('drop').classList.remove('over'); addFiles(e.dataTransfer.files); };

/* ---------- scanning, one at a time ---------- */
$('scanBtn').onclick = async () => {
  if (scanning) return;
  records.forEach(r => { if (r.status === 'error') r.status = 'queued'; });
  scanning = true;
  let failures = 0, r;
  while (scanning && (r = records.find(x => x.status === 'queued'))) {
    r.status = 'processing'; r.error = ''; render();
    try {
      const out = await readPhoto(r.blob);
      COLUMNS.forEach(([k]) => r.data[k] = out.fields[k]);
      r.text = out.text; r.confidence = out.confidence;
      // OCR can misread anything: highlight every field until a person verifies it.
      r.uncertain = COLUMNS.map(c => c[0]);
      r.status = 'done'; failures = 0;
    } catch (e) {
      r.status = 'error'; r.error = e.message;
      // Stop early if the reader itself is broken.
      if (++failures >= 3) { scanning = false; alert('Scanning stopped: ' + e.message); }
    }
    if (records.includes(r)) await save(r);
    render();
  }
  scanning = false; render();
};
$('pauseBtn').onclick = () => { scanning = false; render(); };

/* ---------- screens ---------- */
const TEXT = {
  add: ['Add records', 'Take a photo, upload, or type it in.'],
  check: ['Check records', 'Compare each one with its photo.'],
  save: ['Save records', 'Sent records are removed from this device.']
};
function showPart(n) {
  part = n;
  $('part1').hidden = n !== 1; $('part2').hidden = n !== 2;
  $('okBtn').textContent = n === 1 ? 'Next: surgery details' : 'Correct, next record';
  document.querySelectorAll('[data-part]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.part === n));
}
function showDest(name) {
  dest = name;
  $('destMenu').hidden = !!name; $('destBack').hidden = !name;
  for (const d of ['csv', 'xlsx', 'sheet']) $('dest-' + d).hidden = d !== name;
}
document.querySelectorAll('[data-part]').forEach(b => b.onclick = () => showPart(+b.dataset.part));
document.querySelectorAll('[data-dest]').forEach(b => b.onclick = () => showDest(b.dataset.dest));
$('destBack').onclick = () => showDest(null);

function go(name) {
  [$('title').textContent, $('subtitle').textContent] = TEXT[name];
  if (name === 'save') showDest(null);
  scrollTo(0, 0);
  document.body.dataset.screen = name;
  if (name !== 'add') $('closeCamBtn').onclick();
  for (const s of ['add', 'check', 'save']) $('step-' + s).hidden = s !== name;
  document.querySelectorAll('.step').forEach(el =>
    el.dataset.step === name ? el.setAttribute('aria-current', 'step') : el.removeAttribute('aria-current'));
}
document.querySelectorAll('[data-step],[data-go]').forEach(el => el.onclick = () => go(el.dataset.step || el.dataset.go));

/* ---------- review ---------- */
let shownKey = '';
const stateOf = r => r.verified ? 'ok' : r.status;
const LABEL = { queued: 'Waiting', processing: 'Reading', done: 'Needs check', manual: 'Needs check', ok: 'Checked', error: 'Failed' };

function showCurrent() {
  if (!current) {
    shownKey = '';
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = null; $('photo').removeAttribute('src'); $('rawText').textContent = ''; form.reset();
    return;
  }
  const key = current.id + current.status;
  const i = records.indexOf(current);
  $('recTitle').textContent = `Record ${i + 1} of ${records.length}`;
  $('badge').textContent = LABEL[stateOf(current)];
  $('badge').className = stateOf(current);
  $('recInfo').textContent =
    current.error ? `Could not read this photo (${current.error}). Type the details, or read it again.` :
    current.status === 'processing' ? 'Reading the photo…' :
    current.status === 'queued' ? (scanning ? 'Waiting its turn.' : 'Press "Start scanning" to read it.') :
    current.verified ? 'Checked and ready to save.' :
    current.status === 'manual' ? 'Fill in the details, then press "Correct, next".' :
    'Compare the yellow fields with the photo, fix any mistakes, then press "Correct, next".' +
      (current.confidence != null ? ` Reader confidence ${current.confidence}%.` : '');
  $('rawText').textContent = current.text || '';
  $('rawBox').hidden = !current.text;
  COLUMNS.forEach(([k]) => form.elements[k].classList.toggle('uncertain', current.uncertain.includes(k)));
  $('rescanBtn').hidden = !current.blob;
  $('rescanBtn').disabled = current.status === 'processing';
  $('prevBtn').disabled = i === 0;
  $('nextBtn').disabled = i === records.length - 1;
  $('okBtn').disabled = ['queued', 'processing'].includes(current.status);
  if (key === shownKey) return; // do not overwrite what is being typed
  if (!shownKey.startsWith(current.id)) showPart(1);
  shownKey = key;
  COLUMNS.forEach(([k]) => {
    form.elements[k].value = current.data[k];
    form.elements[k].disabled = current.status === 'processing';
    form.elements[k].classList.remove('missing');
  });
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = current.blob ? URL.createObjectURL(current.blob) : null;
  $('photoBtn').hidden = $('zoomTip').hidden = !photoUrl;
  $('photoBtn').classList.remove('zoom');
  $('noPhoto').hidden = !!photoUrl;
  if (photoUrl) $('photo').src = photoUrl;
}
$('photoBtn').onclick = () => $('photoBtn').classList.toggle('zoom');

function open_(r) { current = r; $('allBox').open = false; go('check'); render(); }

function render() {
  const any = records.length > 0;
  $('board').hidden = !any;
  $('reviewSection').hidden = $('tableBox').hidden = !any;
  $('toCheck').disabled = !any;
  $('toSave').hidden = !records.some(r => r.verified);
  $('emptyCheck').hidden = any;
  const scanable = records.filter(r => r.blob);
  const finished = scanable.filter(r => ['done', 'error'].includes(r.status)).length;
  const checked = records.filter(r => r.verified).length;
  const failed = records.filter(r => r.status === 'error').length;
  const waiting = records.filter(r => ['queued', 'processing'].includes(r.status)).length;
  $('progress').max = scanable.length || 1;
  $('progress').value = finished;
  $('progress').hidden = !waiting;
  $('progressText').textContent = waiting
    ? `${scanning ? 'Reading' : 'Paused:'} ${finished} of ${scanable.length} photos read`
    : `${checked} of ${records.length} records checked` + (failed ? `, ${failed} failed` : '');
  $('scanBtn').hidden = scanning || !(waiting || failed);
  $('scanBtn').textContent = waiting ? 'Start scanning' : 'Retry failed';
  $('pauseBtn').hidden = !scanning;
  $('addCount').textContent = any ? `${records.length} added` : '';
  $('checkCount').textContent = any ? `${records.length - checked} left` : '';
  $('saveCount').textContent = checked ? `${checked} ready` : '';
  $('saveSummary').textContent = !any ? 'Nothing to save yet. Add and check some records first.'
    : `${checked} of ${records.length} records are checked. Only checked records are sent.`;

  $('tiles').replaceChildren(...records.map((r, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = i + 1; b.className = stateOf(r);
    b.title = b.ariaLabel = `Record ${i + 1}: ${LABEL[stateOf(r)]}`;
    if (r === current) b.setAttribute('aria-current', 'true');
    b.onclick = () => open_(r);
    return b;
  }));
  $('thead').replaceChildren(row('th', ['#', 'State', ...COLUMNS.map(c => c[1])]));
  $('tbody').replaceChildren(...records.map((r, i) => {
    const tr = row('td', [i + 1, LABEL[stateOf(r)], ...COLUMNS.map(c => r.data[c[0]])]);
    if (r === current) tr.className = 'active';
    tr.onclick = () => open_(r);
    return tr;
  }));
  showCurrent();
}
function row(tag, values) {
  const tr = document.createElement('tr');
  values.forEach(v => { const c = document.createElement(tag); c.textContent = v; tr.append(c); });
  return tr;
}

form.addEventListener('input', e => {
  const k = e.target.name;
  if (!current || !k) return;
  current.data[k] = e.target.value;
  current.verified = false; current.sent = false;
  current.uncertain = current.uncertain.filter(f => f !== k);
  save(current); render();
});
const move = step => {
  const i = records.indexOf(current) + step;
  if (records[i]) { current = records[i]; render(); }
};
$('prevBtn').onclick = () => move(-1);
$('nextBtn').onclick = () => move(1);
form.onsubmit = async e => {
  e.preventDefault();
  if (!current) return;
  const missing = ['date', 'name', 'bht'].filter(k => !current.data[k].trim());
  ['date', 'name', 'bht'].forEach(k => form.elements[k].classList.toggle('missing', missing.includes(k)));
  if (missing.length) { showPart(1); form.elements[missing[0]].focus(); return say('Fill in Date, BHT Number and Name first.'); }
  if (part === 1) return showPart(2);
  if (['queued', 'processing'].includes(current.status)) return;
  current.verified = true; current.uncertain = [];
  await save(current);
  // Jump to the next record that still needs checking.
  const i = records.indexOf(current);
  const next = [...records.slice(i + 1), ...records.slice(0, i)].find(r => !r.verified);
  if (next) current = next;
  else { go('save'); say('All records are checked. Now save them.'); }
  render();
};
$('rescanBtn').onclick = async () => {
  if (!confirm('Scan again? Typed values for this record will be replaced.')) return;
  Object.assign(current, { status: 'queued', verified: false, sent: false, uncertain: [], error: '', text: '' });
  await save(current); render();
  startScan();
};
$('deleteBtn').onclick = async () => {
  if (!confirm('Delete this record and its photo?')) return;
  const i = records.indexOf(current);
  await idb(store('readwrite').delete(current.id));
  records.splice(i, 1);
  current = records[i] || records[i - 1] || null;
  render();
};
function ask(title, text, yes) {
  const box = $('ask');
  $('askTitle').textContent = title; $('askText').textContent = text; $('askYes').textContent = yes;
  box.returnValue = '';
  box.showModal();
  return new Promise(ok => box.addEventListener('close', () => ok(box.returnValue === 'yes'), { once: true }));
}

$('clearBtn').onclick = async () => {
  if (!await ask('Delete everything?', 'All records, photos and saved sheet settings will be removed from this device. This cannot be undone.', 'Delete everything')) return;
  wipes++; scanning = false;
  $('closeCamBtn').onclick();
  await idb(store('readwrite').clear());
  records = []; current = null;
  for (const k of ['sheetUrl', 'tabName', 'scriptUrl']) localStorage.removeItem(k);
  for (const k of ['sheetUrl', 'secret', 'xlsxInput']) $(k).value = '';
  go('add'); render(); say('Everything was deleted.');
};

// Remembers exactly what was sent, so a record edited meanwhile is never deleted.
const snapshot = list => list.map(r => [r, JSON.stringify(r.data)]);
async function removeSent(sent) {
  const gone = sent.filter(([r, data]) => records.includes(r) && r.verified && JSON.stringify(r.data) === data).map(([r]) => r);
  for (const r of gone) await idb(store('readwrite').delete(r.id));
  records = records.filter(r => !gone.includes(r));
  if (!records.includes(current)) { current = records.find(r => !r.verified) || records[0] || null; shownKey = ''; }
  if (!records.length) go('add');
  render();
  return gone.length;
}
async function confirmRemove(sent, title, text) {
  if (!await ask(title, text, `Delete ${sent.length} record(s)`)) return say('Records kept on this device.');
  say(`Deleted ${await removeSent(sent)} record(s) from this device.`);
}

/* ---------- export ---------- */
const hasData = r => Object.values(r.data).some(v => v.trim());
const verified = () => records.filter(r => r.verified);
let sayTimer;
const say = msg => {
  $('saveMsg').textContent = msg;
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => $('saveMsg').textContent = '', 6000);
};
const today = () => new Date().toLocaleDateString('en-CA');

$('csvBtn').onclick = async () => {
  const list = verified();
  if (!list.length) return say('Check at least one record first.');
  const sent = snapshot(list);
  download(new Blob([buildCsv(list.map(r => r.data))], { type: 'text/csv;charset=utf-8' }), `surgery-records-${today()}.csv`);
  await confirmRemove(sent, 'Is the file saved?', 'Look in your Downloads first. Once deleted, these records and photos cannot be recovered.');
};

$('xlsxBtn').onclick = async () => {
  const file = $('xlsxInput').files[0];
  if (!file) return alert('Choose your .xlsx file first.');
  if (!verified().length) return alert('Verify at least one record first.');
  if (!window.ExcelJS) return alert('The Excel library did not load. Check public/vendor/exceljs.min.js exists.');
  const list = verified(), sent = snapshot(list);
  $('xlsxBtn').disabled = true;
  try {
    say('Working…');
    const out = await appendToXlsx(await file.arrayBuffer(), list.map(r => ({ ...r.data })));
    if (out.added) download(new Blob([out.buffer]), file.name.replace(/\.xlsx$/i, '') + ` updated ${today()}.xlsx`);
    await confirmRemove(sent, out.added ? 'Is the file saved?' : 'Nothing new to add',
      `${out.added} added, ${out.skipped} already in the file (same date, BHT and surgery). ` +
      (out.added ? 'Open the downloaded copy and check it before deleting.' : 'Delete them from this device?'));
  } catch (e) { say('Not saved: ' + e.message); }
  $('xlsxBtn').disabled = false;
};

$('sheetBtn').onclick = async () => {
  const list = verified();
  if (!list.length) return alert('Verify at least one record first.');
  $('sheetBtn').disabled = true;
  try {
    say('Sending…');
    const cfg = { scriptUrl: SCRIPT_URL, tabName: TAB_NAME, sheetUrl: $('sheetUrl').value.trim(), secret: $('secret').value.trim() };
    const sent = snapshot(list);
    const out = await sendToSheet(cfg, list.map(r => ({ ...r.data })));
    // The sheet confirmed every row, so delete straight away. Duplicates need a person to decide.
    if (!out.skipped) say(`Added ${out.added} to the sheet and deleted ${await removeSent(sent)} from this device.`);
    else await confirmRemove(sent, 'Some were already in the sheet',
      `${out.added} added, ${out.skipped} skipped because the date, BHT and surgery match an existing row. Check the sheet before deleting.`);
  } catch (e) { say('Not saved: ' + e.message); }
  $('sheetBtn').disabled = false;
};

init();
