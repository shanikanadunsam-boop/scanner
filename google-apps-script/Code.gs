// Appends rows to a Google Sheet by matching column headings. It never edits existing rows.
// Set a Script Property named SECRET before deploying.
const COLUMNS = [
  ['date', 'Date'], ['name', 'Name'], ['bht', 'BHT Number'], ['age', 'Age'], ['sex', 'Sex'],
  ['surgery', 'Nature of Surgery'], ['outcome', 'Outcome'], ['indication', 'Indication'],
  ['icd10', 'ICD 10 Classification']
];

function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const req = JSON.parse(e.postData.contents);
    const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (!secret || req.secret !== secret) throw new Error('Wrong sheet passcode');
    if (!Array.isArray(req.rows) || !req.rows.length || req.rows.length > 100) throw new Error('Send 1 to 100 rows');

    lock.waitLock(30000);
    const book = SpreadsheetApp.openByUrl(req.sheetUrl);
    const sheet = req.tabName ? book.getSheetByName(req.tabName) : book.getSheets()[0];
    if (!sheet) throw new Error('Tab not found');
    const tz = book.getSpreadsheetTimeZone();
    const lastRow = sheet.getLastRow();
    if (!lastRow) throw new Error('Sheet is empty: add the nine headings first');
    const data = sheet.getRange(1, 1, lastRow, sheet.getLastColumn()).getValues();

    let headerRow = -1, cols = {};
    for (let r = 0; r < Math.min(data.length, 20) && headerRow < 0; r++) {
      const found = {};
      data[r].forEach(function (v, i) {
        const m = COLUMNS.filter(function (c) { return norm(c[1]) === norm(v); })[0];
        if (m && found[m[0]] === undefined) found[m[0]] = i;
      });
      if (Object.keys(found).length === COLUMNS.length) { headerRow = r; cols = found; }
    }
    if (headerRow < 0) throw new Error('Could not find all nine column headings');

    function key(date, bht, surgery) {
      const d = date instanceof Date ? Utilities.formatDate(date, tz, 'yyyy-MM-dd') : date;
      return [d, bht, surgery].map(norm).join('|');
    }
    const seen = {};
    data.slice(headerRow + 1).forEach(function (row) {
      seen[key(row[cols.date], row[cols.bht], row[cols.surgery])] = true;
    });

    const fresh = req.rows.filter(function (d) {
      const k = key(d.date, d.bht, d.surgery);
      if (d.bht && seen[k]) return false;
      seen[k] = true;
      return true;
    });

    if (fresh.length) {
      const start = lastRow + 1;
      const extra = start + fresh.length - 1 - sheet.getMaxRows();
      if (extra > 0) sheet.insertRowsAfter(sheet.getMaxRows(), extra);
      // Write one column at a time so other columns (formulas, notes) are left alone.
      COLUMNS.forEach(function (c) {
        const k = c[0];
        const range = sheet.getRange(start, cols[k] + 1, fresh.length, 1);
        range.setNumberFormat(k === 'date' ? 'yyyy-mm-dd' : k === 'age' ? '0' : '@');
        range.setValues(fresh.map(function (d) {
          let v = String(d[k] || '').slice(0, 500);
          if (k === 'date' && /^\d{4}-\d\d-\d\d$/.test(v)) return [Utilities.parseDate(v, tz, 'yyyy-MM-dd')];
          if (k === 'age' && /^\d{1,3}$/.test(v)) return [Number(v)];
          if (/^[=+\-@]/.test(v)) v = "'" + v;
          return [v];
        }));
      });
    }
    return reply({ ok: true, added: fresh.length, skipped: req.rows.length - fresh.length });
  } catch (err) {
    return reply({ ok: false, error: err.message });
  } finally {
    lock.releaseLock();
  }
}
