/* בדיקת טבלת השוואת מקורות באיחוד (PLAN 2.6): לכל מקור - צריכה שנתית, הפרש מהמקור שנבחר, מעמד באיחוד.
 * הרצה: python3 -m http.server 8792 &  ואז  node tools/tests/unify_compare_test.js  (דורש npm i jsdom@22) */
const { JSDOM, VirtualConsole } = require('jsdom');
const assert = require('assert');
(async () => {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { const m = String(e.message); if (!/Could not load|Not implemented/.test(m)) errs.push(m.slice(0, 200)); });
  const dom = await JSDOM.fromURL((process.env.BASE || 'http://localhost:8792') + '/consumption.html', { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc, beforeParse(w) { w.fetch = (...a) => fetch(...a); w.alert = () => {}; w.HTMLElement.prototype.scrollIntoView = function () {}; } });
  await new Promise((r) => setTimeout(r, 2500));
  const w = dom.window;

  // מזינים שני מקורות (מטריצה + שנתי) עם סכומים שונים ומריצים איחוד
  const out = w.eval(`(function(){
    const $=id=>document.getElementById(id);
    const mk=(kwh)=>{ const s=[]; for(let d=0;d<365;d++) for(let h=0;h<24;h++) s.push({date:new Date(2025,0,1+d,h,0),kwh:(h>=17&&h<22?kwh:0.5)}); return s; };
    sourceResults.matrix={rawSeries:mk(4), annualKwh:mk(4).reduce((s,p)=>s+p.kwh,0), capturedAt:'2026-01-01'};
    sourceResults.annual={rawSeries:mk(8), annualKwh:mk(8).reduce((s,p)=>s+p.kwh,0), capturedAt:'2026-01-01'};
    unifyAllSources();
    return { html: $('unifyExplain').innerHTML, color: $('unifyExplain').style.color,
      conf: window._unifiedResult.confidence, used: window._unifiedResult.sourcesUsed.join(',') };
  })()`);
  assert(out.used.split(',').sort().join(',') === 'annual,matrix', 'שני המקורות אוחדו: ' + out.used);
  assert(out.html.indexOf('מקור') !== -1 && out.html.indexOf('הפרש מהמקור שנבחר') !== -1, 'טבלת ההשוואה מוצגת');
  assert(out.html.indexOf('מעמד באיחוד') !== -1, 'עמודת מעמד קיימת');
  assert(out.html.indexOf('משקל 0.6') !== -1 && out.html.indexOf('משקל 0.4') !== -1, 'משקלי הערבוב מתועדים בטבלה');
  assert(out.html.indexOf('+') !== -1, 'הפרש אחוזי מוצג');
  assert(out.color === 'rgb(192, 57, 43)', 'אזהרת סתירה נצבעת אדום (הפרש גדול בין המקורות): ' + out.color);
  console.log('✅ 2.6: טבלת השוואת מקורות - סכום לכל מקור, הפרש מהנבחר, מעמד ומשקלים; סתירה מסומנת');

  assert(errs.length === 0, 'אין שגיאות JS: ' + errs.join(' | '));
  console.log('runtime errors: none');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
