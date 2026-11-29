/* בדיקת מיקום הלקוח (D22) בשלבים 1 ו-2 ב-jsdom: זיהוי מכתובת, עקיפה ידנית, השפעה על שקיעה/חלון שבת/ייצור, שמירה בשלב 1 וקליטה בשלב 2.
 * הרצה: python3 -m http.server 8788 &  ואז  node tools/tests/location_test.js   (דורש npm i jsdom@22) */
const { JSDOM, VirtualConsole } = require('jsdom'); const assert = require('assert');
const BASE = process.env.BASE || 'http://localhost:8788';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(page) {
  const errs = []; const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { const m = String(e.message); if (!/Could not load|Not implemented/.test(m)) errs.push(m.slice(0, 200)); });
  const dom = await JSDOM.fromURL(BASE + '/' + page, { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.fetch = (...a) => fetch(...a); w.alert = () => {}; w.Element.prototype.scrollIntoView = () => {}; } });
  await wait(2500); return { w: dom.window, errs };
}
const STUB = `(function(){ window.__calls=[]; window.__customer=null;
  function chain(ok,fail){ return new Proxy({},{get:(_,n)=>{ if(n==='withSuccessHandler') return f=>chain(f,fail); if(n==='withFailureHandler') return f=>chain(ok,f);
    return (...a)=>{ window.__calls.push([n,a]); if(n==='getCustomerData' && ok) ok(window.__customer); else if(ok) ok({ok:true}); }; }}); }
  window.google = Object.assign({}, window.google, { script: Object.assign({}, window.google.script, { run: chain(null, null) }) }); })()`;
(async () => {
  const s1 = await open('consumption.html'); const w = s1.w;
  const ev = (code) => JSON.parse(w.eval('JSON.stringify((function(){' + code + '})())'));
  const typeAddr = (a) => `const el=document.getElementById('topClientAddress'); el.value=${JSON.stringify(a)}; el.dispatchEvent(new Event('input'));`;
  const sun = (y, m, d) => `const x=BS_SOLAR.sunriseSunsetLocalHours(new Date(${y},${m},${d})); const hh=estimateSunsetHHMM(new Date(${y},${m},${d})).split(':').map(Number);`;

  // 1. ברירת מחדל: תל אביב
  let r = ev(`return {loc: BS_LOCATION.current(), status: document.getElementById('locStatus').textContent, options: document.getElementById('bsCityList').children.length};`);
  assert.strictEqual(r.loc.source, 'default'); assert(r.options >= 100 && /תל אביב/.test(r.status));
  const base = ev(`const dec=estimateSunsetHHMM(new Date(2026,11,21)), jun=estimateSunsetHHMM(new Date(2026,5,21)); const sh=getHalachicShabbatWindow(new Date(2026,11,18,12)); return {dec,jun,shStart:sh.start.getHours()*60+sh.start.getMinutes(), shEnd:sh.end.getHours()*60+sh.end.getMinutes(), prod:BS_SOLAR.sunriseSunsetLocalHours(new Date(2026,11,21))};`);
  const mins = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  console.log('✅ ברירת מחדל: תל אביב (שקיעה 21/12: ' + base.dec + ', 21/6: ' + base.jun + '), ' + r.options + ' ישובים ברשימה');

  // 2. כתובת באילת מעדכנת את המיקום אוטומטית, והשקיעה משתנה בכיוון הפיזיקלי הנכון (דרום: חורף מאוחר, קיץ מוקדם)
  r = ev(typeAddr('רחוב התמרים 5, אילת') + `const dec=estimateSunsetHHMM(new Date(2026,11,21)), jun=estimateSunsetHHMM(new Date(2026,5,21)); const sh=getHalachicShabbatWindow(new Date(2026,11,18,12)); return {loc:BS_LOCATION.current(), status:document.getElementById('locStatus').textContent, dec, jun, shStart:sh.start.getHours()*60+sh.start.getMinutes(), shEnd:sh.end.getHours()*60+sh.end.getMinutes(), prod:BS_SOLAR.sunriseSunsetLocalHours(new Date(2026,11,21))};`);
  assert.strictEqual(r.loc.name, 'אילת'); assert.strictEqual(r.loc.source, 'address'); assert(/זוהה מהכתובת/.test(r.status));
  const dDec = mins(r.dec) - mins(base.dec), dJun = mins(r.jun) - mins(base.jun);
  // ערכי ייחוס מספרייה עצמאית (astral): אילת לעומת תל אביב: 21/12 +5.3 דק', 21/6 -7.0 דק' (שקיעה מעוגלת לדקות, לכן סבילות של 1.5)
  assert(Math.abs(dDec - 5.3) <= 1.5, 'אילת 21/12 מאוחרת מתל אביב ב-5.3 דק\' (ייחוס): ' + dDec); assert(Math.abs(dJun + 7.0) <= 1.5, 'אילת 21/6 מוקדמת ב-7.0 דק\' (ייחוס): ' + dJun);
  assert(r.shStart > base.shStart && r.shEnd > base.shEnd, 'חלון השבת בחורף זז מאוחר יותר באילת: ' + base.shStart + '→' + r.shStart);
  assert(r.prod.ss > base.prod.ss, 'שקיעה בחישוב הייצור הסולארי מושפעת גם היא');
  console.log('✅ כתובת באילת: מיקום עודכן אוטומטית; שקיעה 21/12 ' + base.dec + ' → ' + r.dec + ' (' + (dDec > 0 ? '+' : '') + dDec + ' דק\'), 21/6 ' + base.jun + ' → ' + r.jun + ' (' + dJun + ' דק\'); חלון שבת וייצור סולארי הוזזו');

  // 3. ירושלים: מזרחית לתל אביב, השקיעה מוקדמת ב-1-3 דקות
  r = ev(typeAddr('דרך חברון 5, ירושלים') + `return {loc:BS_LOCATION.current(), dec:estimateSunsetHHMM(new Date(2026,11,21)), jun:estimateSunsetHHMM(new Date(2026,5,21))};`);
  assert.strictEqual(r.loc.name, 'ירושלים'); const jd = mins(r.dec) - mins(base.dec), jj = mins(r.jun) - mins(base.jun);
  // ייחוס (astral): ירושלים לעומת תל אביב: 21/12 -1.0 דק', 21/6 -2.5 דק'
  assert(Math.abs(jd + 1.0) <= 1.5 && Math.abs(jj + 2.5) <= 1.5, 'ירושלים מוקדמת מתל אביב ב-1.0/2.5 דק\' (ייחוס): ' + jd + ',' + jj);
  console.log('✅ ירושלים: שקיעה מוקדמת מתל אביב ב-' + (-jd) + '/' + (-jj) + ' דקות (חורף/קיץ)');

  // 4. בחירה ידנית עוקפת את הכתובת ונשמרת, "זיהוי מהכתובת" מחזיר
  r = ev(`const c=document.getElementById('locCity'); c.value='חיפה'; c.dispatchEvent(new Event('input')); const a=BS_LOCATION.current();` + typeAddr('הרצל 1, אילת') + `const b=BS_LOCATION.current(); onLocationAuto(); const d=BS_LOCATION.current(); return {a,b,d};`);
  assert(r.a.name === 'חיפה' && r.a.source === 'manual'); assert(r.b.name === 'חיפה', 'כתובת חדשה לא עוקפת בחירה ידנית'); assert(r.d.name === 'אילת' && r.d.source === 'address');
  r = ev(`document.getElementById('locLat').value='31.5'; document.getElementById('locLon').value='34.8'; onLocationCoordsApply(); const ok=BS_LOCATION.current();
          document.getElementById('locLat').value='50'; document.getElementById('locLon').value='34.8'; onLocationCoordsApply(); return {ok, bad:BS_LOCATION.current(), msg:document.getElementById('locStatus').textContent};`);
  assert(r.ok.source === 'manual' && r.ok.lat === 31.5 && r.bad.lat === 31.5 && /לא תקינות/.test(r.msg));
  console.log('✅ בחירה ידנית עוקפת את הכתובת; "זיהוי מהכתובת" מחזיר; קואורדינטות מחוץ לישראל נדחות');

  // 5. שמירה בשלב 1: המיקום נכנס למטען
  const saved = ev(`${STUB}
    const s=[]; for(let d=0;d<365;d++) for(let h=0;h<24;h++) s.push({date:new Date(2025,0,1+d,h,0),kwh:2});
    window._unifiedResult={finalSeries:s,confidence:'high',sourcesUsed:['iec']}; clientIdS1='X1'; globalRawSeries=s;
    const c=document.getElementById('locCity'); c.value='באר שבע'; c.dispatchEvent(new Event('input'));
    saveAndContinueToStage2(); const call=window.__calls.find(x=>x[0]==='saveConsumptionAnalysis'); return call ? JSON.parse(call[1][0]).consumptionAnalysis.location : null;`);
  assert(saved && saved.name === 'באר שבע' && saved.source === 'manual' && Math.abs(saved.lat - 31.2518) < 1e-6, 'המטען כולל מיקום: ' + JSON.stringify(saved));
  console.log('✅ שמירה בשלב 1: המטען כולל את המיקום (' + saved.name + ', ' + saved.source + ')');
  assert.strictEqual(s1.errs.length, 0, 'שגיאות שלב 1: ' + s1.errs.join('|')); w.close();

  // 6. שלב 2 קורא את המיקום: ידני שנשמר קודם לכתובת; אחרת כתובת
  const s2 = await open('sizing.html'); const w2 = s2.w;
  const ev2 = (code) => JSON.parse(w2.eval('JSON.stringify((function(){' + code + '})())'));
  const r2 = ev2(`${STUB}
    clientIdS2='X1';
    window.__customer={'כתובת':'דרך חברון 5, ירושלים'}; bootstrapStage2(); const fromAddr=BS_LOCATION.current();
    window.__customer={'כתובת':'דרך חברון 5, ירושלים','נתוני צריכה מועשרים (JSON)':{location:${JSON.stringify(saved)}}}; bootstrapStage2(); const manual=BS_LOCATION.current();
    window.__customer={'כתובת':'רחוב ללא עיר'}; bootstrapStage2(); const dflt=BS_LOCATION.current();
    return {fromAddr, manual, dflt};`);
  assert(r2.fromAddr.name === 'ירושלים' && r2.fromAddr.source === 'address'); assert(r2.manual.name === 'באר שבע' && r2.manual.source === 'manual'); assert(r2.dflt.source === 'default');
  console.log('✅ שלב 2: מהכתובת (ירושלים), בחירה ידנית שנשמרה קודמת (באר שבע), וללא עיר: ברירת מחדל');
  assert.strictEqual(s2.errs.length, 0, 'שגיאות שלב 2: ' + s2.errs.join('|'));
  console.log('runtime errors: none'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
