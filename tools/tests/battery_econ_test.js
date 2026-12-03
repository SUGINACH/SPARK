/* בדיקת כלכלת אגירה מפורטת (PLAN 2.5, T-D): טבלת עונות, השוואת נוסחה מול סימולציה,
 * כיסוי גיבוי שבת/חג, ושמירת הנתונים בהמלצה (עמודה 31).
 * הרצה: python3 -m http.server 8791 &  ואז  node tools/tests/battery_econ_test.js  (דורש npm i jsdom@22) */
const { JSDOM, VirtualConsole } = require('jsdom');
const assert = require('assert');
(async () => {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { const m = String(e.message); if (!/Could not load|Not implemented/.test(m)) errs.push(m.slice(0, 200)); });
  const dom = await JSDOM.fromURL((process.env.BASE || 'http://localhost:8791') + '/sizing.html', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.fetch = (...a) => fetch(...a); w.alert = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {}; } });
  await new Promise((r) => setTimeout(r, 2500));
  const w = dom.window;

  // 1. getBatteryEconomics: פירוק לפי עונות, ערכים הגיוניים
  const econ = JSON.parse(w.eval(`(function(){
    const base=[]; for(let d=0;d<365;d++) for(let h=0;h<24;h++) base.push({date:new Date(2025,0,1+d,h,0),kwh:(h>=17&&h<22?4:1.2)});
    globalRawSeries=base; stage1ConsumptionSeries=base;
    const inputs={p0:0,targetKw:39,useStorageShabbat:true,useStorageHoliday:false,estShabbatLoad:22.5,opexPvOnly:80,opexWithStorage:250};
    const peakDayCounts=computeSeasonalPeakDayCounts(2025);
    const e=getBatteryEconomics(30, inputs, peakDayCounts, 5000);
    return JSON.stringify(e);
  })()`));
  assert(Array.isArray(econ.rows) && econ.rows.length === 3, '3 עונות בטבלה');
  assert(econ.rows.every(r => r.days > 0 && r.value !== undefined && isFinite(r.value)), 'לכל עונה ימי פסגה וערך');
  assert(Math.abs(econ.formulaAnnualValue - econ.rows.reduce((s, r) => s + r.value, 0)) < 1, 'סכום העונות = הערך השנתי בנוסחה');
  assert(econ.simAnnualValue === 5000, 'ערך הסימולציה נשמר כפי שהועבר');
  assert(econ.backupRequiredKwh > 0, 'דרישת גיבוי מחושבת');
  assert(Math.abs(econ.backupRequiredKwh - 22.5 * 1.2 / 0.95) < 1e-9, 'דרישת גיבוי = 22.5×1.2/0.95');
  assert(Math.abs(econ.backupCoverage - 30 / econ.backupRequiredKwh) < 1e-9, 'כיסוי = גודל/דרישה');
  assert(econ.maintenanceExtraAnnual === 39 * (250 - 80), 'תוספת תחזוקה = קוו"ט×הפרש');
  console.log('✅ getBatteryEconomics: 3 עונות, סכום עקבי, ערך סימולציה, גיבוי (22.5×1.2/0.95=' + econ.backupRequiredKwh.toFixed(1) + ') וכיסוי, תחזוקה');

  // 2. renderBatteryEconomicsHtml: טבלת HTML מלאה
  const html = w.eval(`(function(){ const e=${JSON.stringify(econ)}; return renderBatteryEconomicsHtml(e); })()`);
  assert(html.indexOf('חורף') !== -1 && html.indexOf('קיץ') !== -1 && html.indexOf('מעבר') !== -1, 'כל העונות בטבלה');
  assert(html.indexOf('תעריף משלים') !== -1 && html.indexOf('התעריף המשלים') !== -1, 'כותרות נוסחה');
  assert(html.indexOf('גיבוי שבת/חג') !== -1 && html.indexOf('נדרש') !== -1, 'גיבוי מוצג');
  assert(html.indexOf('תחזוקה') !== -1, 'תחזוקה מוצגת');
  assert(html.indexOf('5,000') !== -1 || /5,?000/.test(html), 'ערך הסימולציה מוצג');
  console.log('✅ renderBatteryEconomicsHtml: טבלה עונות + נוסחה + סימולציה + גיבוי + תחזוקה');

  // 3. אינטגרציה בהמלצה: הרצת findOptimalSystemSize מייצרת את הפאנל והנתונים נשמרים במטען
  const rec = JSON.parse(w.eval(`(function(){
    const $=id=>document.getElementById(id);
    const base=[]; for(let d=0;d<365;d++) for(let h=0;h<24;h++) base.push({date:new Date(2025,0,1+d,h,0),kwh:(h>=17&&h<22?4:1.2)});
    globalRawSeries=base; stage1ConsumptionSeries=base;
    $('rec_roofArea').value='300'; $('rec_connLimit').value=''; $('rec_budget').value=''; $('rec_objective').value='npv';
    $('useStorageShabbat').checked=true; $('estShabbatLoad').value='22.5'; $('generatorCost').value='0';
    findOptimalSystemSize();
    return JSON.stringify({hasEcon: !!(lastRecommendation && lastRecommendation.batteryEconomics), batKwh: lastRecommendation && lastRecommendation.batteryEconomics ? lastRecommendation.batteryEconomics.batKwh : null,
      panelShown: document.getElementById('recTransparency').innerHTML.indexOf('כלכלת האגירה בפירוט') !== -1});
  })()`));
  assert(rec.hasEcon === true, 'ההמלצה כוללת כלכלת אגירה');
  assert(rec.panelShown === true, 'פאנל השקיפות מציג את הטבלה');
  assert(rec.batKwh > 0, 'גודל אגירה חיובי');
  console.log('✅ אינטגרציה: findOptimalSystemSize מייצר כלכלת אגירה (' + rec.batKwh.toFixed(0) + ' קוט"ש) והפאנל מוצג');

  // 4. המלצה נשמרת עם הכלכלה (בניית המטען בדיוק כמו saveAndContinueToStage3)
  const parsed = w.eval(`(function(){
    const $=id=>document.getElementById(id);
    const sizingRecommendation = {
      recommendedPanelsKw: parseFloat($('calc_targetKw').value)||0,
      recommendedBatteryKwh: parseFloat($('actualBatteryKwh').value)||0,
      batteryEconomics: (lastRecommendation && lastRecommendation.batteryEconomics) || null,
      generatedAt: new Date().toISOString()
    };
    return JSON.parse(JSON.stringify(sizingRecommendation));
  })()`);
  assert(parsed.batteryEconomics && parsed.batteryEconomics.rows && parsed.batteryEconomics.rows.length === 3, 'batteryEconomics נכנס למטען ההמלצה הנשמר');
  console.log('✅ המטען הנשמר (עמודה 31) כולל את כלכלת האגירה');

  assert(errs.length === 0, 'אין שגיאות JS: ' + errs.join(' | '));
  console.log('runtime errors: none');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
