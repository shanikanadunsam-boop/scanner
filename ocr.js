// Free OCR in the browser (Tesseract.js). Photos never leave the device.
const LABELS = [
  ['date', 'date(?: of surgery)?'],
  ['name', "(?:patient(?:'s)? )?name"],
  ['bht', 'b\\.? ?h\\.? ?t\\.?(?: ?(?:number|no\\.?))?'],
  ['age', 'age'],
  ['sex', 'sex|gender'],
  ['surgery', 'nature of (?:surgery|operation)|surgery|operation|procedure'],
  ['outcome', 'outcome'],
  ['indication', 'indication|diagnosis'],
  ['icd10', 'icd[ \\-]?(?:10|1o|lo)(?: ?(?:classification|code))?']
];

// Common indications only. Exact wording must match, so "with cholecystitis" etc. gets no guess.
const ICD = {
  'acute appendicitis': 'K35.8', 'inguinal hernia': 'K40.9', 'right inguinal hernia': 'K40.9',
  'left inguinal hernia': 'K40.9', 'umbilical hernia': 'K42.9', 'gallstones': 'K80.2',
  'haemorrhoids': 'K64.9', 'hemorrhoids': 'K64.9', 'fistula in ano': 'K60.3',
  'anal fissure': 'K60.2', 'pilonidal sinus': 'L05.9', 'hydrocele': 'N43.3',
  'phimosis': 'N47', 'goitre': 'E04.9', 'varicose veins': 'I83.9'
};

function toIsoDate(s) {
  let y, m, d, x;
  if ((x = s.match(/\b(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})\b/))) [, y, m, d] = x;
  else if ((x = s.match(/\b(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{4}|\d{2})\b/))) [, d, m, y] = x; // day first
  else return '';
  if (y.length === 2) y = '20' + y;
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const t = new Date(iso + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().startsWith(iso) ? iso : '';
}

function parseRecord(text) {
  const out = Object.fromEntries(LABELS.map(l => [l[0], '']));
  // A label must be followed by ":" (BHT, Age and Sex may omit it).
  const any = new RegExp('\\b(?:' + LABELS.map(([k, p]) =>
    `(?<${k}>(?:${p})${['bht', 'age', 'sex'].includes(k) ? '(?=\\s*[:;=\\-]|\\s+(?:\\d|male|female|[mf]\\b))' : '(?=\\s*[:;=]|\\s+-\\s)'})`
  ).join('|') + ')\\s*[:;=\\-]*\\s*', 'gi');
  for (const line of text.split('\n')) {
    const hits = [...line.matchAll(any)];
    hits.forEach((h, i) => {
      const key = Object.keys(h.groups).find(k => h.groups[k]);
      const value = line.slice(h.index + h[0].length, hits[i + 1]?.index ?? line.length).replace(/[|_,;]+$/, '').trim();
      if (value && !out[key]) out[key] = value;
    });
  }
  out.date = toIsoDate(out.date);
  out.age = out.age.replace(/\s*(years?|yrs?|y)\.?$/i, '');
  out.sex = /^f/i.test(out.sex) ? 'Female' : /^m/i.test(out.sex) ? 'Male' : '';
  out.icd10 = out.icd10.toUpperCase().replace(/(\d),\s?(\d)/, '$1.$2').replace(/\s/g, '');
  if (!out.icd10) out.icd10 = ICD[out.indication.toLowerCase().replace(/[^a-z ]/g, '').trim()] || '';
  return out;
}

let workerPromise = null;
function getWorker() {
  const url = p => new URL(p, location.href).href;
  workerPromise ||= Tesseract.createWorker('eng', 1, {
    workerPath: url('vendor/worker.min.js'), corePath: url('vendor/core'),
    langPath: url('vendor/lang'), workerBlobURL: false
  }).catch(e => { workerPromise = null; throw new Error('Could not load the reader: ' + (e.message || e)); });
  return workerPromise;
}

async function readPhoto(blob) {
  const worker = await getWorker();
  const { data } = await worker.recognize(blob);
  return { fields: parseRecord(data.text), text: data.text, confidence: Math.round(data.confidence) };
}
