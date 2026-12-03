/* בדיקת אינטגרציה של הארכיטקטורה החדשה (קצה-לקצה):
 * הדפדפן (jsdom) נטען מהשרת הפרטי עצמו (server.js במצב local), gas-shim מזהה אוטומטית
 * את ‎/api באותו מקור, נכנסים עם משתמש, וקוראים נתונים דרך google.script.run כרגיל.
 * הרצה: node tools/tests/server_site_test.js */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = 8941;
const STATE = path.join(__dirname, '.server_site_state.json');
for (const f of [STATE, STATE + '.props']) { try { fs.unlinkSync(f); } catch (e) {} }

let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (cond) { passed++; console.log('  ✓ ' + name); } else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // שלב א: יוצרים משתמש לפני עליית השרת (כמו בפריסה אמיתית)
  await new Promise((resolve) => {
    const cli = spawn(process.execPath, [path.join(ROOT, 'server.js'), 'add-user', 'ora', 'Long-Passw0rd-123', 'editor'], {
      env: Object.assign({}, process.env, { STATE_FILE: STATE, SITE_DIR: ROOT, CONFIG_FILE: path.join(__dirname, 'nonexistent.json') }), stdio: 'ignore'
    });
    cli.on('close', resolve);
  });

  const srv = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', STATE_FILE: STATE, SITE_DIR: ROOT, CONFIG_FILE: path.join(__dirname, 'nonexistent.json') }),
    stdio: ['ignore', 'ignore', 'ignore']
  });
  let up = false;
  for (let i = 0; i < 40 && !up; i++) { await sleep(250); try { const r = await fetch('http://127.0.0.1:' + PORT + '/api'); up = r.ok; } catch (e) {} }
  ok('השרת הפרטי עלה', up);
  if (!up) { srv.kill('SIGKILL'); process.exit(1); }

  try {
    // שלב ב: הדפדפן נטען מהשרת עצמו. ה-fetch האמיתי מוזרק ל-jsdom כדי שזיהוי ‎/api יעבוד.
    const errs = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', (e) => { const m = String(e.message); if (!/Could not load|Not implemented/.test(m)) errs.push(m.slice(0, 200)); });
    const dom = await JSDOM.fromURL('http://127.0.0.1:' + PORT + '/crm.html', {
      runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) { w.fetch = (...a) => fetch(...a); w.alert = () => {}; }
    });
    await sleep(3000);
    const w = dom.window;

    const cfg = w.eval('(window.bsDemo && window.bsDemo.config()) || null');
    ok('gas-shim זיהה אוטומטית את השרת הפרטי (מצב api, בלי הגדרה ידנית)', cfg && cfg.mode === 'api' && String(cfg.url).indexOf('/api') !== -1, JSON.stringify(cfg));
    const bar = w.eval("var b=document.getElementById('bsdemo-bar'); b ? b.textContent : ''");
    ok('סרגל המצב מציג "מחובר לשרת הפרטי"', bar.indexOf('מחובר לשרת הפרטי') !== -1, bar.slice(0, 80));

    // שלב ג: כניסה וקריאת נתונים דרך google.script.run כמו הדפים עצמם
    const login = await (await fetch('http://127.0.0.1:' + PORT + '/api', { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'login', args: ['ora', 'Long-Passw0rd-123'] }) })).json();
    ok('כניסה דרך /api', login.ok === true && login.result.token);
    const token = login.result.token;
    w.eval('(function(){ sessionStorage.setItem("bs:token", JSON.stringify({token:' + JSON.stringify(token) + ', username:"ora", role:"editor", method:"password", url: location.origin + "/api"})); })()');

    const data = await new Promise((resolve) => {
      w.google.script.run.withSuccessHandler((d) => resolve({ ok: true, d })).withFailureHandler((e) => resolve({ ok: false, e })).getInitialData();
    });
    ok('getInitialData דרך google.script.run מול השרת הפרטי', data.ok === true && data.d && Array.isArray(data.d.customers) && data.d.customers.length >= 2, JSON.stringify(data).slice(0, 120));
    const heavy = 'נתוני חישוב גולמיים (JSON)';
    const slim = data.d && data.d.customers.every((c) => String(c[heavy] || '').length <= 1);
    ok('סינון עמודות כבדות ברשימת הלקוחות (T22) גם בזרימת הדפדפן', slim === true);

    const cust = await new Promise((resolve) => {
      w.google.script.run.withSuccessHandler((d) => resolve({ ok: true, d })).withFailureHandler((e) => resolve({ ok: false, e })).getCustomerData('BS-1001');
    });
    ok('getCustomerData חוזר תקין', cust.ok === true && cust.d && cust.d['שם הלקוח']);

    // שלב ד: הגשת טופס מדף הלקוח (Form.html) — הקובץ קיים בשרת וזמין לצוות
    const form = await (await fetch('http://127.0.0.1:' + PORT + '/Form.html')).text();
    ok('Form.html מוגש מהשרת (T19)', form.indexOf('טופס איסוף') !== -1 && form.indexOf('FORM_SUBMIT_URL') !== -1);

    ok('אין שגיאות JS בטעינת ה-CRM מהשרת', errs.length === 0, errs.join(' | ').slice(0, 200));
    dom.window.close();
  } finally {
    srv.kill('SIGKILL');
  }

  for (const f of [STATE, STATE + '.props']) { try { fs.unlinkSync(f); } catch (e) {} }
  console.log('\nתוצאה: ' + passed + ' עברו, ' + failed + ' נכשלו');
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
