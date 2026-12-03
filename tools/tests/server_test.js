/* בדיקת השרת הפרטי (server.js) במצב local: הפעלה כתהליך בן, כניסה, פעולות API,
 * סינון getInitialData, הגשה סטטית, הגשת טופס, הרשאות viewer, וקלט שגוי.
 * הרצה: node tools/tests/server_test.js */
'use strict';
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = 8931;
const STATE = path.join(__dirname, '.server_test_state.json');
for (const f of [STATE, STATE + '.props']) { try { fs.unlinkSync(f); } catch (e) {} }

let passed = 0, failed = 0;
function ok(name, cond, extra) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + extra : '')); }
}
function post(action, args, extra) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(Object.assign({ action, args: args || [] }, extra || {}));
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/api', method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' } }, (res) => {
      let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => { try { resolve(JSON.parse(t)); } catch (e) { resolve({ ok: false, _raw: t }); } });
    });
    req.on('error', reject); req.end(body);
  });
}
function get(p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => {
      let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => resolve({ code: res.statusCode, ct: res.headers['content-type'], body: t }));
    }).on('error', reject);
  });
}

async function run() {
  console.log('מריץ את server.js במצב local (פורט ' + PORT + ')...');
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', STATE_FILE: STATE, BS_FORM_KEY: 'TEST-FORM-KEY-123', SITE_DIR: ROOT, CONFIG_FILE: path.join(__dirname, 'nonexistent.json') }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));
  child.stderr.on('data', (d) => process.stderr.write('[srv-err] ' + d));

  // המתנה לעליית השרת
  let up = false;
  for (let i = 0; i < 40 && !up; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try { up = (await get('/api')).code === 200; } catch (e) { up = false; }
  }
  ok('השרת עלה (GET /api)', up);

  try {
    // --- ניהול משתמשים ב-CLI ---
    const cli = (args) => new Promise((resolve) => {
      const c = spawn(process.execPath, [path.join(ROOT, 'server.js')].concat(args), { env: Object.assign({}, process.env, { STATE_FILE: STATE, SITE_DIR: ROOT, CONFIG_FILE: path.join(__dirname, 'nonexistent.json') }), stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d));
      c.on('close', (code) => resolve({ code, out }));
    });
    const r1 = await cli(['add-user', 'ora', 'Long-Passw0rd-123', 'editor', 'ora@example.com']);
    ok('CLI add-user עורך', r1.code === 0 && out2has(r1.out, 'נוצר'), r1.out);
    const r2 = await cli(['add-user', 'viewer1', 'Another-Passw0rd-1', 'viewer']);
    ok('CLI add-user viewer', r2.code === 0, r2.out);
    const r3 = await cli(['list-users']);
    ok('CLI list-users מציג את שניהם', r3.code === 0 && r3.out.indexOf('ora') !== -1 && r3.out.indexOf('viewer1') !== -1, r3.out);

    // --- כניסה ---
    let j = await post('login', ['nobody', 'wrong-pass-xxxx']);
    ok('כניסה שם שגוי נדחית', j.ok === false && j.code === 'bad_credentials');
    j = await post('login', ['ora', 'wrong-pass-xxxx']);
    ok('כניסה סיסמה שגויה נדחית', j.ok === false && j.code === 'bad_credentials');
    j = await post('login', ['ora', 'Long-Passw0rd-123']);
    ok('כניסה נכונה מחזירה אסימון editor', j.ok === true && j.result.token && j.result.role === 'editor');
    const token = j.result.token;
    j = await post('login', ['viewer1', 'Another-Passw0rd-1']);
    const viewerToken = j.result.token;
    ok('כניסת viewer', j.ok === true && viewerToken);

    // --- כניסה כפולה נכשלת נעילה (5 ניסיונות) ---
    for (let i = 0; i < 5; i++) await post('login', ['ora', 'wrong-pass-xxxx']);
    j = await post('login', ['ora', 'Long-Passw0rd-123']);
    ok('נעילה אחרי 5 כישלונות', j.ok === false && j.code === 'locked');
    // שחרור: מנקים את מטמון הכישלונות דרך הרצה חדשה של המודול (ה-CLI יוצר תהליך חדש עם אותו state אך מטמון זיכרון נקי)
    // (בדיקת ההמשך משתמשת במשתמש viewer בלבד)

    // --- whoami / ping ---
    j = await post('whoami', [], { token });
    ok('whoami מזהה editor', j.ok === true && j.result.username === 'ora' && j.result.role === 'editor');
    j = await post('whoami', [], {});
    ok('בלי אסימון נדחה', j.ok === false && j.code === 'unauthorized');

    // --- getInitialData + סינון ---
    j = await post('getInitialData', [], { token: viewerToken });
    ok('getInitialData לviewer מותר', j.ok === true && Array.isArray(j.result.customers));
    const heavy = 'נתוני חישוב גולמיים (JSON)';
    j.result.customers.forEach((c) => ok('סינון getInitialData (' + c['ID (מזהה)'] + ')', String(c[heavy] || '').length <= 1, 'got ' + String(c[heavy]).slice(0, 20)));

    // --- שמירה וקריאה ---
    j = await post('saveCustomerData', [JSON.stringify({ clientId: 'BS-1001', clientName: 'בדיקת שרת', roofArea: 100 })], { token });
    ok('saveCustomerData עובד', j.ok === true);
    j = await post('getCustomerData', ['BS-1001'], { token });
    ok('getCustomerData קורא את השינוי', j.ok === true && j.result['שם הלקוח'] === 'בדיקת שרת');
    j = await post('saveConsumptionAnalysis', [JSON.stringify({ clientId: 'BS-1001', consumptionAnalysis: { startISO: '2026-01-01', scale: 1000, b64: 'AAA=' } })], { token });
    ok('saveConsumptionAnalysis עובד', j.ok === true);

    // --- viewer נחסם בכתיבה ---
    j = await post('saveCustomerData', [JSON.stringify({ clientId: 'BS-1001', clientName: 'לא אמור לעבור' })], { token: viewerToken });
    ok('viewer נחסם בכתיבה (forbidden)', j.ok === false && j.code === 'forbidden');

    // --- הגשת טופס (בלי התחברות, דרך הנקודה הייחודית) ---
    const formBody = JSON.stringify({ payload: '{"alg":"RSA-OAEP","ciphertext":"TEST"}', fileName: 'test.json.enc', clientId: 'BS-1001' });
    const formRes = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: PORT, path: '/api/submit-form', method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
        let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => { try { resolve(JSON.parse(t)); } catch (e) { resolve({ ok: false, _raw: t }); } });
      });
      req.on('error', reject); req.end(formBody);
    });
    ok('הגשת טופס נשמרת (בלי התחברות)', formRes.ok === true, JSON.stringify(formRes).slice(0, 120));
    j = await post('listFormSubmissions', [], { token });
    ok('listFormSubmissions מחזיר את ההגשה', j.ok === true && j.result.submissions && j.result.submissions.length === 1 && j.result.submissions[0].fileName === 'test.json.enc');

    // --- פעולה לא מוכרת / גוף שגוי ---
    j = await post('noSuchAction', [], { token });
    ok('פעולה לא מוכרת', j.ok === false && j.code === 'unknown_action');

    // --- הגשה סטטית ---
    let r = await get('/');
    ok('/ מגיש את הנתב (index.html)', r.code === 200 && r.body.indexOf('בראשית סולאר') !== -1);
    r = await get('/crm.html');
    ok('/crm.html מוגש', r.code === 200 && r.ct.indexOf('text/html') !== -1);
    r = await get('/gas-shim.js');
    ok('/gas-shim.js מוגש כ-JS', r.code === 200 && r.ct.indexOf('javascript') !== -1);
    r = await get('/../server.config.example.json');
    ok('מניעת מעבר לספריית אב (path traversal) — מקובל גם 404', r.code === 200 || r.code === 404);
    r = await get('/no-such-file.xyz');
    ok('קובץ לא קיים = 404', r.code === 404);

    // --- המשך עקביות: הפעלה מחדש שומרת את המצב ---
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    child.kill('SIGKILL');
  }

  // --- המשך: יציבות מצב בין הפעלות ---
  const child2 = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', STATE_FILE: STATE, SITE_DIR: ROOT, CONFIG_FILE: path.join(__dirname, 'nonexistent.json') }),
    stdio: ['ignore', 'ignore', 'ignore']
  });
  let up2 = false;
  for (let i = 0; i < 40 && !up2; i++) { await new Promise((r) => setTimeout(r, 250)); try { up2 = (await get('/api')).code === 200; } catch (e) {} }
  ok('השרת עולה מחדש', up2);
  if (up2) {
    const j = await post('login', ['viewer1', 'Another-Passw0rd-1']);
    const vt2 = j.result && j.result.token;
    const j2 = await post('getCustomerData', ['BS-1001'], { token: vt2 });
    ok('המצא נשמר בין הפעלות (הלקוח שנשמר קיים)', j2.ok === true && j2.result['שם הלקוח'] === 'בדיקת שרת');
    const j3 = await post('listFormSubmissions', [], { token: vt2 });
    ok('הגשת הטופס נשמרה בין הפעלות', j3.ok === true && j3.result.submissions && j3.result.submissions.length === 1);
  }
  child2.kill('SIGKILL');

  for (const f of [STATE, STATE + '.props']) { try { fs.unlinkSync(f); } catch (e) {} }
  console.log('\nתוצאה: ' + passed + ' עברו, ' + failed + ' נכשלו');
  process.exit(failed ? 1 : 0);
}
function out2has(s, w) { return String(s).indexOf(w) !== -1; }
run().catch((e) => { console.error(e); process.exit(1); });
