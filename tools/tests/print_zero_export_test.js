/* בדיקת ההצעה המודפסת (print.html) במצב "ללא הזרמה": הערך השנתי נקלט גם ללא אגירה, והתוויות משקפות צריכה עצמית; מצב רגיל נשאר כמו שהיה.
 * הרצה: python3 -m http.server 8787 &  ואז  node tools/tests/print_zero_export_test.js   (דורש npm i jsdom@22) */
const { JSDOM, VirtualConsole } = require('jsdom'); const assert = require('assert');
const BASE = process.env.BASE || 'http://localhost:8787';
(async () => {
  const errs = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { const m = String(e.message); if (!/Could not load|Not implemented|reading 'trim'/.test(m)) errs.push(m.slice(0, 200)); });
  const dom = await JSDOM.fromURL(BASE + '/print.html', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = (...a) => fetch(...a); w.alert = () => {}; w.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: () => () => ({}), set: () => true }); } });
  await new Promise((r) => setTimeout(r, 3000)); const w = dom.window;
  const apply = (ra, wb) => JSON.parse(w.eval(`(function(){
    const $=id=>document.getElementById(id);
    ['inp-battery-annual-value','inp-battery-degradation','inp-battery-kwh'].forEach(id=>{ $(id).value = id==='inp-battery-degradation' ? '2.2' : '0'; });
    $('lbl-battery-annual-value').textContent='ערך שנתי מהאגירה, שנה 1 (₪)'; $('lbl-battery-degradation').textContent='שחיקת ערך האגירה השנתית (%)';
    applyQuoteData({ sysSize: 40, sysCost: 100000, rawCalculatorData: { rawAssumptions: ${JSON.stringify(ra)}, withBat: ${JSON.stringify(wb)} } });
    try { updateCalculations(); } catch (e) { return JSON.stringify({ threw: String(e.message) }); }
    return JSON.stringify({ val: $('inp-battery-annual-value').value, deg: $('inp-battery-degradation').value, kwh: $('inp-battery-kwh').value, base: $('inp-base-tariff').value, urban: $('inp-urban-premium').value,
      lblVal: $('lbl-battery-annual-value').textContent, lblDeg: $('lbl-battery-degradation').textContent });
  })()`));
  const common = { yieldPerKwp: 1360, degradationPct: 0.25, urbanPremium: 0.06, urbanYears: 17, opexPerKwp: 80, loanPct: 40, loanRatePct: 5, loanYears: 10, discountRatePct: 3.5, batteryCapex: 0 };
  // ללא הזרמה, ללא אגירה: הערך חייב להיקלט (קודם נקלט רק עם אגירה)
  const a = apply({ ...common, zeroExport: true, weightedTariff: 0, urbanEligible: false, batteryAnnualValue0: 21330.6, batteryDegradationPct: 0.25 }, { batKwh: 0, capex: 100000, capacity: 40 });
  assert(!a.threw, 'חישוב ההצעה: ' + a.threw);
  assert.strictEqual(a.val, '21331'); assert.strictEqual(a.deg, '0.25'); assert.strictEqual(Number(a.base), 0); assert.strictEqual(a.urban, '0');
  assert(/צריכה עצמית/.test(a.lblVal) && /שחיקת החיסכון/.test(a.lblDeg), 'תוויות צריכה עצמית: ' + a.lblVal);
  console.log('✅ ללא הזרמה וללא אגירה: הערך השנתי נקלט (' + a.val + ' ₪), תעריף בסיס 0, תוויות "חיסכון שנתי מצריכה עצמית"');
  // ללא הזרמה, עם אגירה
  const b = apply({ ...common, zeroExport: true, weightedTariff: 0, urbanEligible: false, batteryAnnualValue0: 21401, batteryDegradationPct: 0.25, batteryCapex: 30000 }, { batKwh: 30, capex: 130000, capacity: 40 });
  assert.strictEqual(b.val, '21401'); assert.strictEqual(b.kwh, '30.0'); assert(/צריכה עצמית/.test(b.lblVal));
  console.log('✅ ללא הזרמה, עם אגירה: ערך ' + b.val + ' ₪, אגירה ' + b.kwh + ' קוט"ש');
  // מצב רגיל (עם הזרמה): התוויות המקוריות, והערך נקלט רק עם אגירה כמו קודם
  const c = apply({ ...common, zeroExport: false, weightedTariff: 0.4, urbanEligible: true, batteryAnnualValue0: 5000, batteryDegradationPct: 2.2, batteryCapex: 30000 }, { batKwh: 30, capex: 130000, capacity: 40 });
  assert.strictEqual(c.val, '5000'); assert(/ערך שנתי מהאגירה/.test(c.lblVal) && /שחיקת ערך האגירה/.test(c.lblDeg)); assert.strictEqual(c.deg, '2.20');
  const d = apply({ ...common, zeroExport: false, weightedTariff: 0.4, urbanEligible: true, batteryAnnualValue0: 0, batteryDegradationPct: 2.2 }, { batKwh: 0, capex: 100000, capacity: 40 });
  assert.strictEqual(d.val, '0'); assert(/ערך שנתי מהאגירה/.test(d.lblVal));
  console.log('✅ מצב רגיל (עם הזרמה): תוויות והתנהגות כמו קודם');
  assert.strictEqual(errs.length, 0, 'שגיאות ריצה: ' + errs.join('|'));
  console.log('runtime errors: none'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
