/* בדיקת "ללא הזרמה" בשלב 3 (jsdom): שלב 2 מעביר את הנתונים הכלכליים, שלב 3 קולט אותם ומחשב צריכה עצמית באותו מנוע, והמטען להצעה המודפסת נכון.
 * הרצה: python3 -m http.server 8784 &  ואז  node tools/tests/stage3_zero_export_test.js   (דורש npm i jsdom@22) */
const { JSDOM, VirtualConsole } = require('jsdom'); const assert = require('assert');
const BASE = process.env.BASE || 'http://localhost:8784';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(page) {
  const errs = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { const m = String(e.message); if (!/Could not load|Not implemented/.test(m)) errs.push(m.slice(0, 200)); });
  const dom = await JSDOM.fromURL(BASE + '/' + page, { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = (...a) => fetch(...a); w.alerts = []; w.alert = (m) => w.alerts.push(m); w.Element.prototype.scrollIntoView = () => {}; } });
  await wait(2500); return { w: dom.window, errs };
}
const SERIES = (mult) => `(function(){ const s=[]; for(let d=0;d<365;d++) for(let h=0;h<24;h++) s.push({date:new Date(2025,0,1+d,h,0),kwh:${mult}*(h>=8&&h<17?3:(h>=17&&h<22?2:0.7))}); return s; })()`;
// google.script.run מדומה שתופס קריאות
const STUB = `(function(){ window.__calls=[]; window.__customer=null;
  function chain(ok,fail){ return new Proxy({},{get:(_,n)=>{ if(n==='withSuccessHandler') return f=>chain(f,fail); if(n==='withFailureHandler') return f=>chain(ok,f);
    return (...a)=>{ window.__calls.push([n,a]); if(n==='getCustomerData' && ok) ok(window.__customer); else if(ok) ok({ok:true}); }; }}); }
  window.google = Object.assign({}, window.google, { script: Object.assign({}, window.google.script, { run: chain(null, null) }) }); })()`;
(async () => {
  // ---------- שלב 2: המטען ----------
  const s2 = await open('sizing.html');
  const payload = JSON.parse(s2.w.eval(`(function(){
    ${STUB}
    const $=id=>document.getElementById(id);
    const s=${SERIES(10)}; stage1ConsumptionSeries=s; globalRawSeries=s; clientIdS2='X1';
    $('zeroExport').value='true'; $('azimuth').value='0.85'; $('shading').value='0.9'; $('capexPV').value='2300'; $('loanPercent').value='40'; $('calc_targetKw').value='40'; $('actualBatteryKwh').value='30';
    saveAndContinueToStage3();
    const call=window.__calls.find(c=>c[0]==='saveSizingRecommendation');
    const sc = (function(){ const prep=prepareSelfConsumptionData(); return simulateSelfConsumption(prep, 40, CALC_CONSTANTS.yieldBase*0.85*0.9, 0, 0).annualValue; })();
    return JSON.stringify({ sent: call ? JSON.parse(call[1][0]).sizingRecommendation : null, stage2PvOnlyValue: sc });
  })()`));
  assert(payload.sent, 'המטען נשלח'); const eco = payload.sent.economicInputs;
  assert.strictEqual(eco.zeroExport, 'true'); assert.strictEqual(eco.azimuth, '0.85'); assert.strictEqual(eco.shading, '0.9'); assert.strictEqual(eco.capexPV, '2300'); assert.strictEqual(eco.loanPercent, '40');
  assert.strictEqual(payload.sent.recommendedPanelsKw, 40);
  console.log('✅ שלב 2: המטען כולל zeroExport, כיוון, הצללה, עלויות ומימון:', JSON.stringify(eco).slice(0, 160));
  // ללא נתוני צריכה: ללא הזרמה לא נשמר
  const blocked = s2.w.eval(`(function(){ window.__calls.length=0; globalRawSeries=[]; saveAndContinueToStage3(); return JSON.stringify({sent: window.__calls.some(c=>c[0]==='saveSizingRecommendation'), msg: document.getElementById('continueStatus').textContent}); })()`);
  const b = JSON.parse(blocked); assert.strictEqual(b.sent, false); assert(/ללא הזרמה/.test(b.msg));
  console.log('✅ שלב 2: ללא נתוני צריכה, "ללא הזרמה" נחסם עם הודעה');
  assert.strictEqual(s2.errs.length, 0, 'שגיאות שלב 2: ' + s2.errs.join('|'));

  // ---------- שלב 3: קליטה וחישוב ----------
  const s3 = await open('finance.html');
  const r = JSON.parse(s3.w.eval(`(function(){
    ${STUB}
    const $=id=>document.getElementById(id);
    window.__customer = { 'המלצת גודל מערכת (JSON)': ${JSON.stringify(payload.sent)} };
    clientIdS3='X1'; bootstrapStage3();
    const res = { fields: { az:$('azimuth').value, sh:$('shading').value, zero:$('zeroExport').value, capex:$('capexPV').value, loan:$('loanPercent').value, kw:$('calc_targetKw').value, bat:$('actualBatteryKwh').value },
                  banner: $('loadedFromPrevStagesBanner').textContent };
    globalRawSeries=${SERIES(10)};
    $('calcBtn').disabled=false; $('calcBtn').click();
    const g=globalSimulationData;
    res.stage3PvOnlyValue=g.pvOnly.selfConsAnnualValue; res.pvProfit=Math.round(g.pvOnly.totalProfit); res.pvCapex=Math.round(g.pvOnly.capex); res.batValue=Math.round(g.withBat.selfConsAnnualValue); res.irr=g.pvOnly.irrEquity.toFixed(1);
    res.row = /חיסכון שנתי מצריכה עצמית/.test($('resBody').textContent);
    // ההזרמה כבויה: אותה מערכת כמכירה לרשת
    $('zeroExport').value='false'; $('calcBtn').click(); res.exportProfit=Math.round(globalSimulationData.pvOnly.totalProfit); res.exportSelfCons=globalSimulationData.pvOnly.selfConsAnnualValue; res.exportRow=/חיסכון שנתי מצריכה עצמית/.test($('resBody').textContent);
    // מטען להצעה המודפסת (ללא הזרמה)
    $('zeroExport').value='true'; $('calcBtn').click(); window.__calls.length=0; saveResultsAndReturnToIndex();
    const upd=window.__calls.find(c=>c[0]==='updateCalculatorResults');
    const ra = upd ? JSON.parse(upd[1][0]).rawCalculatorData.rawAssumptions : null; res.print = ra && { weightedTariff: ra.weightedTariff, urban: ra.urbanEligible, zero: ra.zeroExport, v0: Math.round(ra.batteryAnnualValue0), degr: ra.batteryDegradationPct };
    res.finalBatValue = Math.round(globalSimulationData.withBat.selfConsAnnualValue);
    return JSON.stringify(res); })()`));
  console.log(JSON.stringify(r).slice(0, 700));
  assert.deepStrictEqual(r.fields, { az: '0.85', sh: '0.9', zero: 'true', capex: '2300', loan: '40', kw: '40', bat: '30' }, 'שלב 3 קלט את הנתונים משלב 2');
  assert(/ללא הזרמה/.test(r.banner), 'הבאנר מציין ללא הזרמה');
  assert(Math.abs(r.stage3PvOnlyValue - payload.stage2PvOnlyValue) < 1e-6, 'אותו מנוע ואותם נתונים: שלב 3 = שלב 2 (' + r.stage3PvOnlyValue + ' מול ' + payload.stage2PvOnlyValue + ')');
  assert(r.stage3PvOnlyValue > 0 && r.row, 'חיסכון מצריכה עצמית מוצג'); assert(r.batValue > r.stage3PvOnlyValue, 'אגירה מוסיפה חיסכון');
  assert(r.exportSelfCons === null && r.exportRow === false && r.exportProfit !== r.pvProfit, 'עם הזרמה: מודל מכירה לרשת, בלי שורת צריכה עצמית');
  assert(r.print && r.print.weightedTariff === 0 && r.print.urban === false && r.print.zero === true && r.print.v0 === r.finalBatValue && r.print.degr === 0.25, 'מטען הצעה מודפסת: תעריף 0, ערך שנתי = צריכה עצמית, שחיקה 0.25: ' + JSON.stringify(r.print));
  console.log('✅ שלב 3: קלט כיוון/הצללה/עלויות/ללא הזרמה משלב 2; צריכה עצמית זהה לשלב 2 (' + Math.round(r.stage3PvOnlyValue) + ' ₪/שנה); עם הזרמה מודל מכירה; מטען להצעה: תעריף 0 וערך שנתי = צריכה עצמית');
  assert.strictEqual(s3.errs.length, 0, 'שגיאות שלב 3: ' + s3.errs.join('|'));
  console.log('runtime errors: none'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
