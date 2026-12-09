// Loads the legacy modules + extracts named functions from the legacy HTML pages, for independent verification.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = process.env.SPARK_LEGACY_ROOT || path.resolve(__dirname, '../../..');
global.window = global; global.document = { readyState: 'complete', body: null, head: null, addEventListener() {}, getElementById(){ return null; } };
const store = {}; global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
for (const f of ['settings.js', 'holidays.js', 'cities.js', 'solar-model.js', 'selfcons-model.js']) require(path.join(ROOT, f));
global.BS_SETTINGS = window.BS_SETTINGS; global.BS_HOLIDAYS = window.BS_HOLIDAYS;
function extract(file, name) {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('not found ' + name + ' in ' + file);
  let j = src.indexOf('{', i), depth = 0, k = j;
  for (; k < src.length; k++) { const c = src[k]; if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) break; } }
  return src.slice(i, k + 1);
}
function load(file, names, extraPrelude = '') {
  const code = extraPrelude + '\n' + names.map(n => extract(file, n)).join('\n') + '\nreturn {' + names.join(',') + '};';
  return new Function('CALC_CONSTANTS', 'BS_SETTINGS', 'BS_HOLIDAYS', code)(BS_SETTINGS.calcConstants(), BS_SETTINGS, BS_HOLIDAYS);
}
module.exports = { extract, load, BS_SETTINGS, BS_HOLIDAYS, BS_SOLAR: window.BS_SOLAR, BS_SELFCONS: window.BS_SELFCONS, BS_LOCATION: window.BS_LOCATION };
