#!/usr/bin/env node
/*
 * server.js - בראשית סולאר: השרת הפרטי (SPARK Private Server)
 * =====================================================================
 * ארכיטקטורה (החלטת הבעלים, 2026-12): התוכנה יושבת על שרת פרטי, והחיבור
 * ל-Google Sheets נעשה דרך Google Apps Script (Code.gs).
 *
 * השרת ממלא שלושה תפקידים ביחידה אחת:
 *   1. הגשת האתר (כל דפי ה-HTML/JS/קבצי העזר) - פרטית, מאחורי הכניסה למערכת.
 *      בכך נפתרת המגבלה של אירוח ב-GitHub Pages שבו קוד האתר גלוי לכל מי שמחזיק
 *      בכתובת (הכניסה הגנה על הנתונים בלבד, לא על הקוד).
 *   2. נקודת קצה /api בדיוק בפרוטוקול של Apps Script (POST‏ {action,args,token|key}
 *      ותשובה‏ {ok,...}) - כך שכל דפי האתר (דרך gas-shim.js) ואפליקציית המובייל
 *      עובדים ללא שינוי ממשק.
 *   3. שני מצבי גב מטעמו של /api:
 *        - proxy (כשמוגדר gasUrl): כל פעולה מועברת מהשרת אל נקודת הקצה האמיתית של
 *          Apps Script‏ (/exec). הדפדפן לא רואה את כתובת ה-GAS, אין בכלל CORS, ומפתח
 *          השירות/הטופס יכולים להישמר בשרת בלבד. Google Apps Script נשאר גשר ה-Sheets.
 *        - local (ברירת מחדל כשאין gasUrl): הקוד האמיתי של Code.gs רץ בתוך התהליך
 *          מול גיליון מדומה (fake-sheets.js) עם שמירה לקובץ מצב. מצב זה הוא הדמו
 *          הרב-משתמשי: כניסת משתמשים, תפקידים, כל הפעולות - הכול עובד, בלי גוגל.
 *
 * בנוסף: סינון תשובת getInitialData (עמודות ה-JSON הכבדות מוחלפות בדגל "1" -
 * אותו המידע שה-CRM באמת קורא מרשימת הלקוחות; הנתונים המלאים נטענים ב-getCustomerData),
 * הגבלת קצב לפי IP, הגבלת גודל גוף, כותרות אבטחה, ולוג.
 *
 * תלויות: Node‏ 18 ומעלה. אפס חבילות חובה. אופציונלי: npm i xlsx (מאפשר ייצוא
 * Excel במצב local; במצב proxy הייצוא רץ על Apps Script כרגיל, עם צבעים).
 *
 * הפעלה:   node server.js
 * פקודות:  node server.js add-user <שם> <סיסמה> <editor|viewer> [אימייל]
 *           node server.js remove-user <שם>
 *           node server.js list-users
 * קונפיגורציה: server.config.json (ר' server.config.example.json) + משתני סביבה.
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const VERSION = '1.0.0';
const ROOT = __dirname;

// ===================== קונפיגורציה =====================
function loadConfig() {
  const file = path.join(ROOT, process.env.CONFIG_FILE || 'server.config.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* אין קובץ = ברירות מחדל */ }
  const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
  return {
    port: parseInt(env('PORT', cfg.port !== undefined ? cfg.port : 8080), 10),
    host: env('HOST', cfg.host !== undefined ? cfg.host : '0.0.0.0'),
    siteDir: path.resolve(ROOT, env('SITE_DIR', cfg.siteDir || '.')),
    gasUrl: String(env('GAS_URL', cfg.gasUrl || '')).trim(),
    serviceKey: String(env('BS_API_KEY', cfg.serviceKey || '')).trim(),      // לשימוש השרת בלבד (מובייל/כלים)
    formKey: String(env('BS_FORM_KEY', cfg.formKey || '')).trim(),            // מפתח הגשת טפסי לקוח (בלי התחברות)
    stateFile: path.resolve(ROOT, env('STATE_FILE', cfg.stateFile || 'data/state.json')),
    bodyLimitMB: parseFloat(env('BODY_LIMIT_MB', cfg.bodyLimitMB || 8)),
    requestTimeoutSec: parseInt(env('REQUEST_TIMEOUT_SEC', cfg.requestTimeoutSec || 30), 10),
    exportTimeoutSec: parseInt(env('EXPORT_TIMEOUT_SEC', cfg.exportTimeoutSec || 420), 10),
    rateRequests: parseInt(env('RATE_REQUESTS', (cfg.rateLimit && cfg.rateLimit.requests) || 400), 10),
    rateWindowSec: parseInt(env('RATE_WINDOW_SEC', (cfg.rateLimit && cfg.rateLimit.windowSec) || 300), 10),
    slimInitialData: env('SLIM_INITIAL', cfg.slimInitialData !== undefined ? cfg.slimInitialData : true) !== 'false' && String(cfg.slimInitialData) !== 'false',
    logFile: env('LOG_FILE', cfg.logFile || '') ? path.resolve(ROOT, env('LOG_FILE', cfg.logFile)) : '',
    googleClientId: String(env('BS_GOOGLE_CLIENT_ID', cfg.googleClientId || '')).trim()
  };
}
const CFG = loadConfig();

// ===================== לוג =====================
let logStream = null;
if (CFG.logFile) {
  try { fs.mkdirSync(path.dirname(CFG.logFile), { recursive: true }); logStream = fs.createWriteStream(CFG.logFile, { flags: 'a' }); } catch (e) { /* לוג לקונסול בלבד */ }
}
function log(...args) {
  const line = new Date().toISOString() + ' ' + args.join(' ');
  console.log(line);
  if (logStream) logStream.write(line + '\n');
}

// ===================== מצב מקומי (local): Code.gs אמיתי בתוך התהליך =====================
// אותה טכניקה של tools/tests/fake_gas_server.js: הקוד של Code.gs נטען בהקשר מבודד
// עם שירותי Apps Script מדומים. ההבדל: כאן זו סביבת ייצור - עם שמירת מצב לקובץ,
// CacheService עם TTL אמיתי, Google tokeninfo אמיתי (https), ו-UrlFetchApp לייצוא xlsx
// כשחבילת xlsx זמינה.
const WRITE_ACTIONS = ['saveCustomerData', 'updateCalculatorResults', 'saveConsumptionAnalysis', 'saveSizingRecommendation', 'saveAppSettings', 'submitFormPayload'];

let localGas = null;      // { doGet, doPost, upsertUser_, deactivateUser_, readUsers_ }
let localActive = null;   // הגיליון הפעיל (FakeSpreadsheet)
let localLastCreated = null;
let localFake = null;     // מודול fake-sheets (לטעינה מחדש של המצב)
let lastStateMtime = 0;   // זמן שינוי אחרון של קובץ המצב (זיהוי שינויים מתהליכים אחרים, כמו CLI)
let xlsxModule = null;    // אופציונלי
try { xlsxModule = require('xlsx'); } catch (e) { /* אין xlsx: ייצוא במצב local יוחזר כשגיאה ברורה */ }

function loadLocalBackend() {
  if (localGas) return localGas;
  const FAKE = localFake = require(path.join(CFG.siteDir, 'fake-sheets.js'));
  const SEED = require(path.join(CFG.siteDir, 'seed-data.js'));
  const codeGs = fs.readFileSync(path.join(CFG.siteDir, 'apps-script', 'Code.gs'), 'utf8');

  // שחזור/יצירת מצב
  fs.mkdirSync(path.dirname(CFG.stateFile), { recursive: true });
  if (fs.existsSync(CFG.stateFile)) {
    localActive = FAKE.FakeSpreadsheet.fromJSON(JSON.parse(fs.readFileSync(CFG.stateFile, 'utf8')));
    lastStateMtime = fs.statSync(CFG.stateFile).mtimeMs;
    log('[local] state restored from', CFG.stateFile);
  } else {
    localActive = FAKE.FakeSpreadsheet.fromJSON(SEED.makeSeed());
    log('[local] fresh seed state created');
    persistLocalState();
  }

  // Properties (Script Properties מדומים): נשמרים בקובץ לצד קובץ המצב ונקראים מהדיסק
  // בכל גישה - כך תהליכים מקבילים (השרת + פקודות CLI) חולקים את אותם ערכים, ובפרט
  // את "הפלפל" של הסיסמאות (BS_AUTH_PEPPER) - אחרת גרירה בין תהליכים תפסיק כל כניסה.
  const propsFile = CFG.stateFile + '.props';
  function readProps() { try { return JSON.parse(fs.readFileSync(propsFile, 'utf8')) || {}; } catch (e) { return {}; } }
  function writeProps(p) { fs.writeFileSync(propsFile, JSON.stringify(p)); }
  // ערכי קונפיגורציה של השרת גוברים על הקובץ (מוזרקים בכל טעינה)
  const cfgProps = {};
  if (CFG.serviceKey) cfgProps.BS_API_KEY = CFG.serviceKey;
  if (CFG.googleClientId) cfgProps.BS_GOOGLE_CLIENT_ID = CFG.googleClientId;
  if (CFG.formKey) cfgProps.BS_FORM_KEY = CFG.formKey;
  if (Object.keys(cfgProps).length) writeProps(Object.assign(readProps(), cfgProps));
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => { const p = readProps(); return (k in p ? p[k] : (k in cfgProps ? cfgProps[k] : null)); },
      setProperty: (k, v) => { const p = readProps(); p[k] = String(v); writeProps(p); }
    })
  };

  // CacheService עם TTL אמיתי (אסימוני כניסה, נעילות, מטמון משתמשים)
  const cacheMap = new Map();
  const CacheService = {
    getScriptCache: () => ({
      get: (k) => { const e = cacheMap.get(k); if (!e) return null; if (e.exp < Date.now()) { cacheMap.delete(k); return null; } return e.v; },
      put: (k, v, ttl) => cacheMap.set(k, { v: String(v), exp: Date.now() + (ttl || 600) * 1000 }),
      remove: (k) => cacheMap.delete(k)
    })
  };
  const toBuf = (x) => (typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(Array.from(x, (b) => b & 255)));
  const Utilities = {
    getUuid: () => crypto.randomUUID(),
    base64Encode: (x) => toBuf(x).toString('base64'),
    // בתים חתומים כמו ב-Apps Script (ערכים 0-255 לפני ההמרה של base64Encode)
    computeHmacSha256Signature: (value, key) => { const buf = crypto.createHmac('sha256', toBuf(key)).update(toBuf(value)).digest(); return Array.from(buf, (b) => (b > 127 ? b - 256 : b)); }
  };

  // UrlFetchApp: Google tokeninfo אמיתי (לכניסה עם Google במצב local), וייצוא xlsx
  // של הגיליון הזמני האחרון שנוצר (כמו ש-Apps Script עושה עם טוקן OAuth).
  const UrlFetchApp = {
    fetch: (url, opt) => {
      if (String(url).indexOf('https://oauth2.googleapis.com/tokeninfo') === 0) {
        return realFetchSync(url);   // { getResponseCode, getContentText } - סינכרוני מבחינת Code.gs
      }
      if (String(url).indexOf('https://docs.google.com/spreadsheets/d/') === 0) {
        if (!xlsxModule) throw new Error('ייצוא Excel במצב המקומי דורש את חבילת xlsx. הריצו: npm install xlsx. או עברו לייצוא בדפדפן (ייצוא "client" בחלון החיבור), או הגדירו GAS_URL לייצוא בשרת.');
        const bytes = FAKE.toXlsxBytes(localLastCreated, xlsxModule);
        return { getBlob: () => ({ getBytes: () => bytes }), getResponseCode: () => 200 };
      }
      throw new Error('UrlFetchApp זמין בשרת רק ל-Google tokeninfo ולייצוא xlsx: ' + String(url));
    }
  };

  const services = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => localActive,
      create: (n) => { localLastCreated = new FAKE.FakeSpreadsheet(n); return localLastCreated; },
      BorderStyle: { SOLID: 'SOLID' },
      newConditionalFormatRule: () => { const b = { setGradientMinpoint() { return b; }, setGradientMaxpoint() { return b; }, setRanges() { return b; }, build() { return {}; } }; return b; },
      getUi: () => ({ alert(m) { log('[local] alert:', m); } })
    },
    PropertiesService, CacheService, Utilities, UrlFetchApp,
    ScriptApp: { getService: () => ({ getUrl: () => 'http://' + (CFG.host === '0.0.0.0' ? 'localhost' : CFG.host) + ':' + CFG.port + '/' }), getOAuthToken: () => '' },
    HtmlService: {},
    ContentService: { createTextOutput: (s) => ({ _s: s, setMimeType() { return this; } }), MimeType: { JSON: 'JSON' } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },   // Node חד-תהליך: אין כתיבות מקבילות
    DriveApp: { getFileById: () => ({ setTrashed() {} }), searchFiles: () => ({ hasNext: () => false }) },
    Logger: { log: (...a) => log('[gas]', ...a) },
    Session: { getActiveUser: () => ({ getEmail: () => 'server@localhost' }) }
  };

  localGas = new Function(
    Object.keys(services).join(','),
    codeGs + '\n;return { doGet: doGet, doPost: doPost, upsertUser_: upsertUser_, deactivateUser_: deactivateUser_, readUsers_: readUsers_ };'
  )(...Object.values(services));
  return localGas;
}

// tokeninfo של Google - בקשת https אמיתית, חוסמת את ה-thread עד לתשובה (פשוט וזמין
// כי Code.gs סינכרוני). בכשל רשת מוחזרת "תשובה" עם קוד 400 שתידחה כאסימון שגוי.
function realFetchSync(url) {
  const u = new URL(url);
  let done = false, code = 400, text = '';
  const req = https.get({ hostname: u.hostname, path: u.pathname + u.search, timeout: 6000 }, (res) => {
    code = res.statusCode; let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => { text = body; done = true; });
  });
  req.on('timeout', () => { req.destroy(); done = true; });
  req.on('error', () => { done = true; });
  // המתנה סינכרונית (עד 7 שניות): הקוד של Code.gs אינו async
  const start = Date.now();
  while (!done && Date.now() - start < 7000) { require('child_process').execSync('true', { stdio: 'ignore' }); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25); }
  return { getResponseCode: () => code, getContentText: () => text };
}

function persistLocalState() {
  if (!localActive) return;
  const json = JSON.stringify(localActive.toJSON());
  const tmp = CFG.stateFile + '.tmp';
  fs.writeFileSync(tmp, json);
  fs.renameSync(tmp, CFG.stateFile);   // כתיבה אטומית: קריסה באמצע לא משחיתה את המצב
  try { lastStateMtime = fs.statSync(CFG.stateFile).mtimeMs; } catch (e) {}
}

// טעינה מחדש של המצב כשקובץ המצב שונה מבחוץ (למשל פקודות CLI בתהליך נפרד:
// add-user/remove-user). המטמון (אסימוני כניסה, נעילות) אינו נפגע - הוא בזיכרון נפרד.
function reloadLocalStateIfChanged() {
  if (!localGas || !localFake) return;
  try {
    const st = fs.statSync(CFG.stateFile);
    if (st.mtimeMs !== lastStateMtime) {
      localActive = localFake.FakeSpreadsheet.fromJSON(JSON.parse(fs.readFileSync(CFG.stateFile, 'utf8')));
      lastStateMtime = st.mtimeMs;
      log('[local] state reloaded (changed externally)');
    }
  } catch (e) { /* קובץ חסר - ניווצר בכתיבה הבאה */ }
}

// ===================== מצב proxy: העברה ל-Apps Script האמיתי =====================
// Apps Script מחזיר 302 (נקודת קצה חד-פעמית) ואז את התשובה. fetch עם redirect follow
// מטפל בזה בדיוק כמו הדפדפן (כולל המרת POST->GET ב-302 וקבלת התשובה מהנקודה החד-פעמית).
function gasFetch(bodyObj, timeoutSec) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutSec * 1000);
  return fetch(CFG.gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // כמו gas-shim: בלי preflight
    body: JSON.stringify(bodyObj),
    redirect: 'follow',
    signal: ctrl.signal
  }).then((r) => r.text()).finally(() => clearTimeout(t));
}

// ===================== עזרי API =====================
const HEAVY_COLS = ['נתוני חישוב גולמיים (JSON)', 'נתוני צריכה מועשרים (JSON)', 'המלצת גודל מערכת (JSON)', 'נתוני ייצור מועשרים (JSON)'];

// T22: בתשובת getInitialData מוחלפות עמודות ה-JSON הכבדות (עשרות KB לכל לקוח) בדגל "1".
// ה-CRM קורא מהרשימה רק קיום/אי-קיום שלהן; הנתונים המלאים נטענים ב-getCustomerData.
function slimInitialData(out) {
  try {
    const j = typeof out === 'string' ? JSON.parse(out) : out;
    if (!j || j.ok !== true || !j.result || !Array.isArray(j.result.customers)) return typeof out === 'string' ? out : JSON.stringify(j);
    j.result.customers.forEach((c) => {
      HEAVY_COLS.forEach((k) => { if (c && c[k] && String(c[k]).length > 1) c[k] = '1'; });
    });
    return JSON.stringify(j);
  } catch (e) {
    return typeof out === 'string' ? out : JSON.stringify(out);
  }
}

const EXPORT_ACTIONS = ['generateConsumptionExcelReport'];

function runApiAction(bodyText, ip) {
  let req;
  try { req = JSON.parse(bodyText); } catch (e) { return Promise.resolve(JSON.stringify({ ok: false, code: 'bad_request', error: 'גוף הבקשה אינו JSON תקין' })); }
  if (!req || typeof req.action !== 'string') return Promise.resolve(JSON.stringify({ ok: false, code: 'bad_request', error: 'חסרה פעולה' }));
  const timeout = EXPORT_ACTIONS.indexOf(req.action) !== -1 ? CFG.exportTimeoutSec : CFG.requestTimeoutSec;

  if (CFG.gasUrl) {
    // ---- מצב proxy: העברה כמות שהיא ----
    return gasFetch(req, timeout).then((txt) => {
      let out = txt;
      try {
        const j = JSON.parse(txt);
        if (j && j.ok && req.action === 'getInitialData' && CFG.slimInitialData) out = slimInitialData(j);
      } catch (e) { /* תשובה שאינה JSON תועבר כמו שהיא; השכבה למעלה תטפל */ }
      return out;
    }).catch((e) => {
      const msg = e && e.name === 'AbortError' ? 'פג הזמן המוקצב לפעולה מול Apps Script (' + timeout + ' שניות)' : 'לא ניתן להגיע ל-Apps Script. בדקו את GAS_URL בקונפיגורציה ושהפריסה פעילה.';
      log('[proxy] error', req.action, String(e && e.message || e), 'ip=' + ip);
      return JSON.stringify({ ok: false, code: 'bad_gateway', error: msg });
    });
  }

  // ---- מצב local: Code.gs בתהליך ----
  return new Promise((resolve) => {
    try {
      const gas = loadLocalBackend();
      reloadLocalStateIfChanged();
      const out = gas.doPost({ postData: { contents: bodyText } });
      let text = out._s !== undefined ? out._s : (typeof out === 'string' ? out : JSON.stringify(out));
      if (WRITE_ACTIONS.indexOf(req.action) !== -1) persistLocalState();
      if (req.action === 'getInitialData' && CFG.slimInitialData) text = slimInitialData(text);
      resolve(text);
    } catch (e) {
      log('[local] error', req.action, String(e && e.stack || e), 'ip=' + ip);
      resolve(JSON.stringify({ ok: false, code: 'server_error', error: String(e && e.message || e) }));
    }
  });
}

// הגשת טופס לקוח (Form.html) - נקודת כניסה ייחודית בלי התחברות: המפתח נשמר בשרת
// ומוזרק לפעולה. ב-proxy זה עובר ל-GAS (submitFormPayload), ב-local זה רץ מקומית.
function submitForm(bodyText, ip) {
  let body;
  try { body = JSON.parse(bodyText); } catch (e) { return Promise.resolve({ ok: false, code: 'bad_request', error: 'גוף הבקשה איני JSON תקין' }); }
  const payload = body && body.payload, fileName = String((body && body.fileName) || 'form.json.enc'), clientId = String((body && body.clientId) || '');
  if (typeof payload !== 'string' || !payload.length) return Promise.resolve({ ok: false, code: 'bad_request', error: 'חסוי תוכן הטופס' });
  if (payload.length > 200000) return Promise.resolve({ ok: false, code: 'too_large', error: 'הטופס גדול מדי (' + payload.length + ' תווים)' });
  const inner = { action: 'submitFormPayload', args: [payload, fileName, clientId], key: CFG.formKey };
  if (!CFG.formKey) return Promise.resolve({ ok: false, code: 'not_configured', error: 'קבלת טפסים לא הוגדרה בשרת (BS_FORM_KEY). אפשר להוריד את הקובץ המוצפן ולשלוח ידנית.' });
  if (CFG.gasUrl) {
    return gasFetch(inner, CFG.requestTimeoutSec).then((txt) => { try { return JSON.parse(txt); } catch (e) { return { ok: false, code: 'bad_gateway', error: 'תשובה שאינה JSON מ-Apps Script' }; } })
      .catch((e) => ({ ok: false, code: 'bad_gateway', error: 'לא ניתן להגיע ל-Apps Script לשמירת הטופס.' }));
  }
  return new Promise((resolve) => {
    try {
      const gas = loadLocalBackend();
      reloadLocalStateIfChanged();
      const out = gas.doPost({ postData: { contents: JSON.stringify(inner) } });
      persistLocalState();
      let j; try { j = JSON.parse(out._s); } catch (e) { j = { ok: false, code: 'server_error', error: 'שגיאת פורמט' }; }
      log('[form] submitted', fileName, 'bytes=' + payload.length, 'ip=' + ip);
      resolve(j);
    } catch (e) { resolve({ ok: false, code: 'server_error', error: String(e && e.message || e) }); }
  });
}

// ===================== הגבלת קצב לפי IP =====================
const rateMap = new Map();   // ip -> { count, resetAt }
function rateAllow(ip) {
  const now = Date.now();
  let e = rateMap.get(ip);
  if (!e || now > e.resetAt) { e = { count: 0, resetAt: now + CFG.rateWindowSec * 1000 }; rateMap.set(ip, e); }
  e.count++;
  if (rateMap.size > 10000) rateMap.clear();   // הגנת זיכרון מפני זיוף כתובות
  return e.count <= CFG.rateRequests;
}

// ===================== הגשת קבצים סטטיים =====================
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.gs': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};
function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  return p.startsWith(base + path.sep) || p === base ? p : null;
}
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  // ניתוב דפים וירטואליים בלי סיומת (למשל /crm) -> הנתב index.html
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(rel);
  const file = safeJoin(CFG.siteDir, hasExt ? rel : '/index.html');
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    // קובץ לא נמצא: אם זה נראה כדף - הנתב, אחרת 404
    if (!hasExt) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404'); }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404 Not Found');
  }
  const ext = path.extname(file).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';
  const cache = (ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json') ? 'no-cache' : 'public, max-age=3600';
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(500); return res.end('500'); }
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': cache, 'Content-Length': data.length });
    res.end(data);
  });
}

// ===================== שרת HTTP =====================
function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || req.socket.remoteAddress || '?';
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const ip = clientIp(req);
  securityHeaders(res);

  // ---- נקודת ה-API ----
  if (u.pathname === '/api' || u.pathname === '/api/') {
    if (!rateAllow('api:' + ip)) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: false, code: 'rate_limited', error: 'יותר מדי בקשות. נסו שוב בעוד מספר דקות.' }));
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      // בדיקת חיות (כמו doGet של Apps Script) או API המובייל הישן (?api=customers&apiKey=)
      if (CFG.gasUrl) {
        const q = u.search || '';
        gasFetch({ action: 'ping', args: [] }, 15).then((txt) => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(txt); })
          .catch(() => { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, code: 'bad_gateway', error: 'Apps Script לא זמין' })); });
        return;
      }
      try {
        const gas = loadLocalBackend();
        reloadLocalStateIfChanged();
        const out = gas.doGet({ parameter: Object.fromEntries(u.searchParams) });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(out._s !== undefined ? out._s : JSON.stringify(out));
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: false, code: 'server_error', error: String(e && e.message || e) }));
      }
    }
    if (req.method === 'POST') {
      const chunks = []; let size = 0; let aborted = false;
      req.on('data', (d) => { size += d.length; if (size > CFG.bodyLimitMB * 1024 * 1024) { aborted = true; res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, code: 'too_large', error: 'גוף הבקשה חורג מהמגבלה (' + CFG.bodyLimitMB + 'MB)' })); req.destroy(); } else chunks.push(d); });
      req.on('end', () => {
        if (aborted) return;
        const body = Buffer.concat(chunks).toString('utf8');
        log('[api]', req.method, 'action=' + (function () { try { return JSON.parse(body).action; } catch (e) { return '?'; } })(), 'bytes=' + size, 'ip=' + ip);
        runApiAction(body, ip).then((out) => {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(out);
        });
      });
      return;
    }
    res.writeHead(405); return res.end();
  }

  // ---- הגשת טופס לקוח (בלי התחברות, מפתח ייעודי) ----
  if (u.pathname === '/api/submit-form' && req.method === 'POST') {
    if (!rateAllow('form:' + ip)) { res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end(JSON.stringify({ ok: false, code: 'rate_limited', error: 'יותר מדי בקשות' })); }
    const chunks = []; let size = 0;
    req.on('data', (d) => { size += d.length; if (size > 1024 * 1024) { res.writeHead(413); res.end('{}'); req.destroy(); return; } chunks.push(d); });
    req.on('end', () => {
      submitForm(Buffer.concat(chunks).toString('utf8'), ip).then((j) => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(j));
      });
    });
    return;
  }

  // ---- קבצים סטטיים ----
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, u.pathname);
  res.writeHead(405); res.end();
});

// ===================== ניהול משתמשים משורת הפקודה (מצב local) =====================
function cli() {
  const cmd = process.argv[2];
  if (!cmd || cmd === 'help' || cmd === '--help') {
    console.log('שימוש:\n  node server.js                          (הרצת השרת)\n' +
      '  node server.js add-user <שם> <סיסמה> <editor|viewer> [אימייל Google]\n' +
      '  node server.js remove-user <שם>\n  node server.js list-users\n' +
      'ניהול המשתמשים במצב proxy נעשה בעורך Apps Script (addUser_oneTime), כמו קודם.');
    process.exit(cmd ? 0 : 1);
  }
  if (CFG.gasUrl) { console.error('הפקודות לניהול משתמשים זמינות במצב המקומי בלבד (בלי GAS_URL). במצב proxy נהלו משתמשים מעורך Apps Script.'); process.exit(1); }
  const gas = loadLocalBackend();
  const name = process.argv[3];
  try {
    if (cmd === 'add-user') {
      const pass = process.argv[4] || '', role = process.argv[5] || 'editor', email = process.argv[6] || '';
      const r = gas.upsertUser_(name, pass, email, role);
      persistLocalState();
      console.log((r.created ? 'נוצר' : 'עודכן') + ' משתמש ' + r.username + ' (' + r.role + ')');
    } else if (cmd === 'remove-user') {
      gas.deactivateUser_(name);
      persistLocalState();
      console.log('בוטל משתמש ' + name);
    } else if (cmd === 'list-users') {
      gas.readUsers_().forEach((usr) => console.log(usr.username + ' | ' + usr.role + ' | ' + (usr.active ? 'פעיל' : 'מבוטל') + ' | ' + (usr.email || '-')));
    } else { console.error('פקודה לא מוכרת: ' + cmd); process.exit(1); }
    process.exit(0);
  } catch (e) { console.error(String(e && e.message || e)); process.exit(1); }
}

// ===================== הפעלה =====================
if (process.argv.length > 2 && !/^\d+$/.test(process.argv[2]) && process.argv[2] !== 'serve') cli();

server.listen(CFG.port, CFG.host, () => {
  const mode = CFG.gasUrl ? 'proxy ← Apps Script (' + CFG.gasUrl.slice(0, 60) + '...)' : 'local (Code.gs בתהליך, מצב: ' + (CFG.gasUrl ? '' : 'דמו רב-משתמשי') + ')';
  log('בראשית סולאר - שרת פרטי v' + VERSION + ' | http://' + (CFG.host === '0.0.0.0' ? 'localhost' : CFG.host) + ':' + CFG.port + ' | מצב: ' + mode);
  if (!CFG.gasUrl) {
    loadLocalBackend();
    log('מצב local: המצב נשמר ב-' + CFG.stateFile + '. משתמשים: node server.js add-user <שם> <סיסמה> <editor|viewer>');
  } else {
    log('מצב proxy: כל פעולות /api מועברות אל Apps Script. GAS נשאר גשר ה-Sheets.');
  }
  if (CFG.formKey) log('קבלת טפסי לקוח פעילה: POST /api/submit-form');
});

process.on('SIGTERM', () => { log('SIGTERM - יוצא'); server.close(() => process.exit(0)); });
process.on('SIGINT', () => { log('SIGINT - יוצא'); server.close(() => process.exit(0)); });
