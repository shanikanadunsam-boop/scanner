// CSV, Excel and Google Sheet export.
const COLUMNS = [
  ['date', 'Date'], ['name', 'Name'], ['bht', 'BHT Number'], ['age', 'Age'], ['sex', 'Sex'],
  ['surgery', 'Nature of Surgery'], ['outcome', 'Outcome'], ['indication', 'Indication'],
  ['icd10', 'ICD 10 Classification']
];
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const dupKey = d => [d.date, d.bht, d.surgery].map(norm).join('|');

function buildCsv(rows) {
  const cell = v => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const lines = [COLUMNS.map(c => cell(c[1])).join(',')];
  rows.forEach(d => lines.push(COLUMNS.map(c => cell(d[c[0]])).join(',')));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function cellText(cell) {
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) v = cell.text;
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim();
}

// Find the tab and row that hold all nine headings (within the first 20 rows).
function findHeader(workbook) {
  for (const ws of workbook.worksheets) {
    for (let r = 1; r <= Math.min(ws.rowCount, 20); r++) {
      const cols = {};
      ws.getRow(r).eachCell((cell, n) => {
        const match = COLUMNS.find(c => norm(c[1]) === norm(cellText(cell)));
        if (match && !cols[match[0]]) cols[match[0]] = n;
      });
      if (COLUMNS.every(c => cols[c[0]])) return { ws, headerRow: r, cols };
    }
  }
  throw new Error('No tab has all nine column headings: ' + COLUMNS.map(c => c[1]).join(', '));
}

async function appendToXlsx(arrayBuffer, rows) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);
  const { ws, headerRow, cols } = findHeader(workbook);

  let last = headerRow;
  const existing = new Set();
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const d = {};
    COLUMNS.forEach(([k]) => d[k] = cellText(ws.getRow(r).getCell(cols[k])));
    if (Object.values(d).some(Boolean)) { last = r; existing.add(dupKey(d)); }
  }

  let added = 0, skipped = 0;
  const template = last > headerRow ? ws.getRow(last) : null;
  for (const d of rows) {
    if (d.bht && existing.has(dupKey(d))) { skipped++; continue; }
    existing.add(dupKey(d));
    const row = ws.getRow(last + 1 + added);
    if (template) {
      template.eachCell({ includeEmpty: true }, (c, n) => { row.getCell(n).style = { ...c.style }; });
    }
    for (const [k] of COLUMNS) {
      const cell = row.getCell(cols[k]);
      const v = d[k] || '';
      if (k === 'date' && /^\d{4}-\d\d-\d\d$/.test(v)) {
        cell.value = new Date(v + 'T00:00:00Z');
        if (!cell.numFmt || cell.numFmt === 'General') cell.style = { ...cell.style, numFmt: 'yyyy-mm-dd' };
      } else if (k === 'age' && /^\d{1,3}$/.test(v)) {
        cell.value = Number(v);
      } else {
        cell.value = v; // a string is never run as a formula
        if (k === 'bht') cell.style = { ...cell.style, numFmt: '@' };
      }
    }
    added++;
  }
  return { buffer: await workbook.xlsx.writeBuffer(), added, skipped };
}

async function sendToSheet({ scriptUrl, sheetUrl, tabName, secret }, rows) {
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(scriptUrl)) throw new Error('Enter the Apps Script URL ending in /exec');
  if (!sheetUrl.startsWith('https://docs.google.com/spreadsheets/')) throw new Error('Enter a Google Sheets link');
  // text/plain avoids a CORS preflight, which Apps Script cannot answer.
  const res = await fetch(scriptUrl, {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ secret, sheetUrl, tabName, rows })
  });
  const out = await res.json().catch(() => { throw new Error('Unexpected reply. Check the Apps Script deployment settings.'); });
  if (!out.ok) throw new Error(out.error);
  return out;
}
