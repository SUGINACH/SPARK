/**
 * בראשית סולאר - שרת נתונים (Google Apps Script) - גרסת API בלבד
 *
 * ארכיטקטורה: השרת הפרטי (server.js, Node) מגיש את האתר ומעביר את פעולות ה-API
 * אל נקודת הקצה הזו (או מריץ את הקוד הזה מקומית במצב דמו). Apps Script משמש *רק*
 * לקריאה וכתיבה של נתוני Google Sheets (וייצוא Excel), כגשר בין השרת הפרטי לגיליון:
 *   דפדפן ──► שרת פרטי (server.js) ──POST {action,args,token}──► Apps Script (doPost) ──► Google Sheets
 * פרוטוקול ה-POST זהה לקודם, כך שגם אירוח סטטי (GitHub Pages + gas-shim) ממשיך לעבוד.
 *   POST  {action, args, key}   (Content-Type: text/plain כדי למנוע preflight של CORS)
 *   GET   (בדיקת חיות) או ?api=customers|customer&apiKey=... (אפליקציית מובייל)
 * רק פעולות ב-API_ACTIONS_ ניתנות לקריאה מרחוק. כניסה: שם משתמש וסיסמה (login), או חשבון Google (loginGoogle), עם אסימון זמני
 * ותפקיד editor (מלא) / viewer (צפייה בלבד). מפתח שירות ישן (BS_API_KEY) עדיין נתמך כתפקיד editor, לאפליקציית המובייל ולכלים.
 * ניהול משתמשים: רק מעורך Apps Script (addUser_oneTime, removeUser_oneTime, listUsers_oneTime), לא דרך הרשת.
 * הגשת טפסי לקוח (Form.html): submitFormPayload - כתיבה בלבד, עם מפתח ייעודי BS_FORM_KEY (ללא התחברות),
 * וקריאת ההגשות listFormSubmissions לעורך בלבד. setFormKey_oneTime להגדרת המפתח.
 * אין הגשת HTML ואין google.script.run, ולכן פונקציות הנתונים אינן חשופות לדפדפן מלבד דרך הנתב הזה.
 *
 * פריסה: Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 * הפרויקט חייב להיות מקושר לקובץ ה-Sheets (Extensions > Apps Script מתוך הקובץ).
 */
const API_VERSION = '2.1.0';

/**
פונקציה ראשית להגשת ה-HTML עם ניתוב דינמי לעמוד ההדפסה
וגם, אם קיים פרמטר api, כ-JSON API עבור אפליקציית המובייל (Flutter) -
ר' apiCustomerList/apiCustomerDetail בהמשך הקובץ. שני ה"צרכנים" (דפי ה-HTML
ואפליקציית המובייל) עוברים תמיד דרך אותן פונקציות עסקיות (getCustomerData
וכו') כדי שהגיליון יישאר מקור-אמת יחיד, בלי כפל-מימוש בין הפלטפורמות.
*/
/** GET: בדיקת חיות; או API GET של אפליקציית המובייל (?api=...). אין הגשת דפי HTML (האתר מתארח בנפרד). */
function doGet(e) {
  if (e && e.parameter && e.parameter.api) return handleApiRequest(e);
  return jsonResponse({ ok: true, service: 'bereshit-solar-data-api', version: API_VERSION, note: 'POST {action, args, key}' });
}

// פעולות שמותר לקרוא להן מרחוק. כל הפונקציות האחרות בקובץ אינן נגישות מהרשת.
const API_ACTIONS_ = {
  ping: function () { return { service: 'bereshit-solar-data-api', version: API_VERSION, time: new Date().toISOString(), login: { password: true, google: !!PropertiesService.getScriptProperties().getProperty('BS_GOOGLE_CLIENT_ID') } }; },
  getInitialData: getInitialData,
  getCustomerData: getCustomerData,
  saveCustomerData: saveCustomerData,
  updateCalculatorResults: updateCalculatorResults,
  saveConsumptionAnalysis: saveConsumptionAnalysis,
  saveSizingRecommendation: saveSizingRecommendation,
  generateConsumptionExcelReport: generateConsumptionExcelReport,
  getAppSettings: getAppSettings,
  saveAppSettings: saveAppSettings,
  listFormSubmissions: listFormSubmissions
};
// פעולות כתיבה לגיליון הלקוחות: מבוצעות תחת נעילה כדי למנוע כתיבות מקבילות (מכשירים/משתמשים) על אותה שורה.
const WRITE_ACTIONS_ = ['saveCustomerData', 'updateCalculatorResults', 'saveConsumptionAnalysis', 'saveSizingRecommendation', 'saveAppSettings'];

/** מפתח הגישה: Script Property בשם BS_API_KEY (נפילה ל-MOBILE_API_KEY הישן, תאימות לאפליקציית המובייל). */
function getApiKey_() {
  const props = PropertiesService.getScriptProperties();
  return props.getProperty('BS_API_KEY') || props.getProperty('MOBILE_API_KEY');
}

/** POST: נתב פעולות. בקשה: {action, args:[...], key}. תשובה: {ok:true, result} או {ok:false, code, error}. HTTP תמיד 200. */
function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonResponse({ ok: false, code: 'bad_request', error: 'גוף הבקשה אינו JSON תקין' });
  }
  if (!req || typeof req.action !== 'string') return jsonResponse({ ok: false, code: 'bad_request', error: 'חסרה פעולה' });
  const args = Array.isArray(req.args) ? req.args : [];
  try {
    // פעולות ללא אימות מוקדם: בדיקת חיות וכניסה
    if (req.action === 'ping') return jsonResponse({ ok: true, result: API_ACTIONS_.ping() });
    if (req.action === 'login') return jsonResponse(authLogin_(args[0], args[1]));
    if (req.action === 'loginGoogle') return jsonResponse(authLoginGoogle_(args[0]));
    // הגשת טופס לקוח: כתיבה בלבד, אימות במפתח ייעודי (BS_FORM_KEY) - לא דורש התחברות.
    // הפעולה נקראת על ידי השרת הפרטי (server.js מזריק את המפתח מהקונפיגורציה שלו) או ישירות עם המפתח.
    if (req.action === 'submitFormPayload') return jsonResponse(formSubmit_(req));

    const auth = authenticate_(req);
    if (!auth.ok) return jsonResponse(auth);
    if (req.action === 'whoami') return jsonResponse({ ok: true, result: { username: auth.username, role: auth.role, method: auth.method || auth.via } });
    if (req.action === 'logout') { if (req.token) cache_().remove('sess:' + req.token); return jsonResponse({ ok: true, result: null }); }

    if (!Object.prototype.hasOwnProperty.call(API_ACTIONS_, req.action)) {
      return jsonResponse({ ok: false, code: 'unknown_action', error: 'פעולה לא מוכרת: ' + req.action });
    }
    if (auth.role !== 'editor' && READ_ACTIONS_.indexOf(req.action) === -1) {
      return jsonResponse({ ok: false, code: 'forbidden', error: 'למשתמש "צפייה בלבד" אין הרשאה לבצע את הפעולה: ' + req.action });
    }
  } catch (err) {
    return jsonResponse({ ok: false, code: 'server_error', error: String(err && err.message ? err.message : err) });
  }
  const lock = WRITE_ACTIONS_.indexOf(req.action) !== -1 ? LockService.getScriptLock() : null;
  try {
    if (lock) lock.waitLock(20000);
    const result = API_ACTIONS_[req.action].apply(null, args);
    return jsonResponse({ ok: true, result: result === undefined ? null : result });
  } catch (err) {
    return jsonResponse({ ok: false, code: 'server_error', error: String(err && err.message ? err.message : err) });
  } finally {
    if (lock) { try { lock.releaseLock(); } catch (ignore) {} }
  }
}

// ===================== כניסה והרשאות =====================
const AUTH_ = { SHEET: 'משתמשים', ROUNDS: 100, SESSION_TTL_S: 21600, MAX_FAILS: 5, LOCK_S: 900, MIN_PASSWORD: 10, USERS_CACHE_S: 60 };
const USER_HEADERS_ = ['שם משתמש', 'אימייל Google', 'תפקיד', 'salt', 'hash', 'פעיל', 'נוצר'];
const READ_ACTIONS_ = ['ping', 'getInitialData', 'getCustomerData', 'generateConsumptionExcelReport', 'getAppSettings', 'listFormSubmissions'];   // viewer מורשה רק לאלה (כולל ייצוא: קובץ זמני שנמחק)

function cache_() { return CacheService.getScriptCache(); }
function authFail_(code, error) { return { ok: false, code: code, error: error }; }

/** "פלפל" סודי בצד שרת (Script Property BS_AUTH_PEPPER, נוצר אוטומטית): גם מי שרואה את גיליון המשתמשים לא יכול לנחש סיסמאות בלי הפלפל. */
function pepper_() {
  const props = PropertiesService.getScriptProperties();
  let p = props.getProperty('BS_AUTH_PEPPER');
  if (!p) { p = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('BS_AUTH_PEPPER', p); }
  return p;
}
/** HMAC-SHA256 עם salt ופלפל, ROUNDS איטרציות (ל-Apps Script אין bcrypt/PBKDF2). עובד על מחרוזות בלבד (העמסות מתועדות). */
function hashPassword_(password, salt) {
  const key = pepper_() + ':' + salt;
  let d = Utilities.base64Encode(Utilities.computeHmacSha256Signature(String(password), key));
  for (let i = 1; i < AUTH_.ROUNDS; i++) d = Utilities.base64Encode(Utilities.computeHmacSha256Signature(d, key));
  return d;
}
function safeEqual_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function usersSheet_(create) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(AUTH_.SHEET);
  if (!sh && create) { sh = ss.insertSheet(AUTH_.SHEET); sh.getRange(1, 1, 1, USER_HEADERS_.length).setValues([USER_HEADERS_]); }
  return sh;
}
function readUsers_() {
  const sh = usersSheet_(false);
  if (!sh || sh.getLastRow() < 2) return [];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, USER_HEADERS_.length).getValues();
  return rows.map(function (r, i) {
    return { row: i + 2, username: String(r[0] || '').trim(), email: String(r[1] || '').trim().toLowerCase(), role: String(r[2] || 'viewer').trim(),
             salt: String(r[3] || ''), hash: String(r[4] || ''), active: String(r[5] || '').trim() !== 'לא' };
  }).filter(function (u) { return u.username; });
}
/** תקציר משתמשים (שם -> תפקיד ופעיל) במטמון של דקה: כך ביטול משתמש נכנס לתוקף תוך דקה בלי קריאת גיליון בכל בקשה. */
function usersSummary_() {
  const raw = cache_().get('users:v1');
  if (raw) return JSON.parse(raw);
  const out = {};
  readUsers_().forEach(function (u) { out[u.username.toLowerCase()] = { role: u.role, active: u.active }; });
  cache_().put('users:v1', JSON.stringify(out), AUTH_.USERS_CACHE_S);
  return out;
}
function findUser_(username, email) {
  const u = String(username || '').trim().toLowerCase(), e = String(email || '').trim().toLowerCase();
  return readUsers_().filter(function (x) { return (u && x.username.toLowerCase() === u) || (e && x.email && x.email === e); })[0] || null;
}

/** יצירה/עדכון משתמש (פונקציה פנימית; נקראת מ-addUser_oneTime). סיסמה ריקה + אימייל = משתמש "כניסה עם Google" בלבד. */
function upsertUser_(username, password, email, role) {
  username = String(username || '').trim(); email = String(email || '').trim().toLowerCase(); password = String(password || '');
  if (!/^[A-Za-z0-9\u0590-\u05FF._@-]{3,40}$/.test(username)) throw new Error('שם משתמש: 3-40 תווים (אותיות, ספרות, נקודה, קו תחתון, מקף), בלי רווחים');
  if (['editor', 'viewer'].indexOf(role) === -1) throw new Error("תפקיד חייב להיות 'editor' או 'viewer'");
  if (!password && !email) throw new Error('יש להזין סיסמה, אימייל Google, או שניהם');
  if (password && password.length < AUTH_.MIN_PASSWORD) throw new Error('סיסמה: לפחות ' + AUTH_.MIN_PASSWORD + ' תווים');
  const existing = findUser_(username, '');
  const sh = usersSheet_(true);
  const salt = password ? Utilities.getUuid() : (existing ? existing.salt : '');
  const hash = password ? hashPassword_(password, salt) : (existing ? existing.hash : '');
  const rowVals = [username, email || (existing ? existing.email : ''), role, salt, hash, 'כן', existing ? '' : new Date().toISOString()];
  if (existing) { rowVals[6] = sh.getRange(existing.row, 7).getValue(); sh.getRange(existing.row, 1, 1, USER_HEADERS_.length).setValues([rowVals]); }
  else sh.appendRow(rowVals);
  cache_().remove('users:v1');
  return { username: username, role: role, created: !existing };
}
function deactivateUser_(username) {
  const u = findUser_(username, '');
  if (!u) throw new Error('משתמש לא נמצא: ' + username);
  usersSheet_(false).getRange(u.row, 6).setValue('לא');
  cache_().remove('users:v1');
}

// --- ניסיונות כושלים ---
function failKey_(u) { return 'fail:' + String(u).toLowerCase(); }
function isLocked_(u) { return parseInt(cache_().get(failKey_(u)) || '0', 10) >= AUTH_.MAX_FAILS; }
function recordFail_(u) { const n = parseInt(cache_().get(failKey_(u)) || '0', 10) + 1; cache_().put(failKey_(u), String(n), AUTH_.LOCK_S); }
function clearFails_(u) { cache_().remove(failKey_(u)); }

// --- אסימונים ---
function newSession_(user, method) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  cache_().put('sess:' + token, JSON.stringify({ u: user.username, r: user.role, m: method }), AUTH_.SESSION_TTL_S);
  return token;
}
function getSession_(token) {
  if (typeof token !== 'string' || token.length < 32) return null;
  const raw = cache_().get('sess:' + token);
  if (!raw) return null;
  const s = JSON.parse(raw);
  const live = usersSummary_()[String(s.u).toLowerCase()];
  if (!live || !live.active) return null;                       // משתמש שבוטל: האסימון חדל לעבוד
  return { username: s.u, role: live.role, method: s.m };       // התפקיד תמיד מהגיליון (שינוי תפקיד נכנס לתוקף תוך דקה)
}
function sessionResult_(user, method) {
  return { token: newSession_(user, method), username: user.username, role: user.role, method: method, expiresInSec: AUTH_.SESSION_TTL_S };
}

/** כניסה בשם משתמש וסיסמה. זמן התגובה וההודעה זהים למשתמש לא קיים ולסיסמה שגויה (מניעת זליגת שמות). */
function authLogin_(username, password) {
  username = String(username || '').trim(); password = String(password || '');
  if (!username || !password) return authFail_('bad_credentials', 'יש להזין שם משתמש וסיסמה');
  if (isLocked_(username)) return authFail_('locked', 'יותר מדי ניסיונות כושלים. נסו שוב בעוד כ-15 דקות.');
  const user = findUser_(username, '');
  const computed = hashPassword_(password, user && user.salt ? user.salt : 'no-such-user-salt');
  const ok = !!(user && user.active && user.hash && safeEqual_(computed, user.hash));
  if (!ok) { recordFail_(username); return authFail_('bad_credentials', 'שם משתמש או סיסמה שגויים'); }
  clearFails_(username);
  return { ok: true, result: sessionResult_(user, 'password') };
}
/** כניסה עם Google: אימות ה-ID token מול Google (tokeninfo), בדיקת הלקוח (aud), תוקף ואימייל מאומת, והתאמה לאימייל ברשימת המשתמשים. */
function authLoginGoogle_(idToken) {
  const clientId = PropertiesService.getScriptProperties().getProperty('BS_GOOGLE_CLIENT_ID');
  if (!clientId) return authFail_('google_not_configured', 'כניסה עם Google לא הוגדרה בשרת (setGoogleClientId_oneTime)');
  if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 4000) return authFail_('bad_credentials', 'אסימון Google לא תקין');
  let info;
  try {
    const resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return authFail_('bad_credentials', 'אסימון Google לא תקף');
    info = JSON.parse(resp.getContentText());
  } catch (err) {
    return authFail_('bad_credentials', 'אימות מול Google נכשל');
  }
  if (info.aud !== clientId) return authFail_('bad_credentials', 'האסימון אינו מיועד לאתר זה');
  if (['accounts.google.com', 'https://accounts.google.com'].indexOf(info.iss) === -1) return authFail_('bad_credentials', 'מנפיק האסימון לא תקין');
  if (String(info.email_verified) !== 'true') return authFail_('bad_credentials', 'האימייל בחשבון Google לא מאומת');
  if (Number(info.exp) * 1000 < Date.now()) return authFail_('bad_credentials', 'פג תוקף האסימון');
  const user = findUser_('', info.email);
  if (!user || !user.active) return authFail_('not_authorized', 'החשבון ' + info.email + ' אינו מורשה במערכת');
  return { ok: true, result: sessionResult_(user, 'google') };
}
/** זיהוי הקורא: אסימון משתמש, או מפתח שירות ישן (BS_API_KEY) כ-editor. */
function authenticate_(req) {
  if (req.token) {
    const s = getSession_(req.token);
    return s ? { ok: true, role: s.role, username: s.username, via: 'session', method: s.method } : authFail_('session_expired', 'פג תוקף ההתחברות. יש להיכנס מחדש.');
  }
  const key = getApiKey_();
  if (req.key && key && safeEqual_(req.key, key)) return { ok: true, role: 'editor', username: 'service-key', via: 'key' };
  if (req.key) return authFail_('unauthorized', 'מפתח גישה שגוי');
  return authFail_('unauthorized', 'נדרשת התחברות');
}

/**
משיכת נתונים ראשונית (מחירון, לקוחות קיימים והגדרות)
כולל המרה אוטומטית של תמונות שהוכנסו לתא (CellImage) לקוד Base64
*/
function getInitialData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // מחירון
  const catalogSheet = ss.getSheetByName("מחירון");
  const catalogValues = catalogSheet.getDataRange().getValues(); // שימוש ב-getValues לשמירה על אובייקטי תמונה
  const catalogHeaders = catalogValues.shift().map(h => String(h).trim());
  
  // זיהוי דינמי של עמודת התמונה (תומך ב"תמונה", "תמונות", "תמונת מוצר" וכו')
  const imgColIdx = catalogHeaders.findIndex(h => h.includes('תמונ') || h.includes('לוגו') || h.toLowerCase().includes('image'));

  const catalog = catalogValues.map(row => {
    let obj = {};
    catalogHeaders.forEach((h, i) => {
      let val = row[i];
      // המרה אוטומטית ובטוחה של CellImage לקוד Base64
      if (i === imgColIdx && val) {
        val = convertCellImageToBase64(val);
        obj['image'] = val; // מפתח קבוע ואחיד לכל התמונות באפליקציה
      }
      obj[h] = val;
    });
    return obj;
  });

  // לקוחות ופרוייקטים
  const customerSheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const customerData = customerSheet.getDataRange().getDisplayValues();
  const customerHeaders = customerData.shift().map(h => String(h).trim());
  const customers = customerData.map(row => {
    let obj = {};
    customerHeaders.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });

  // הגדרות
  const settingsSheet = ss.getSheetByName("הגדרות");
  const settingsData = settingsSheet.getDataRange().getDisplayValues();
  const settingsHeaders = settingsData.shift().map(h => String(h).trim());
  const settings = { powerSources: [], consumers: [] };
  
  if (settingsHeaders.includes('מקורות חשמל')) {
    settings.powerSources = settingsData.map(r => r[settingsHeaders.indexOf('מקורות חשמל')]).filter(v => v && v.toString().trim() !== '');
  } else {
    settings.powerSources = ['חברת החשמל', 'חשמל מתחדש', 'אחר'];
  }
  
  if (settingsHeaders.includes('צרכנים')) {
    settings.consumers = settingsData.map(r => r[settingsHeaders.indexOf('צרכנים')]).filter(v => v && v.toString().trim() !== '');
  } else {
    settings.consumers = ['מזגן', 'תנור', 'כביסה', 'קומפרסור', 'אחר'];
  }

  return { catalog, customers, settings };
}

/**
המרת אובייקט CellImage של גוגל לקוד Base64 הניתן להצגה ב-HTML
*/
function convertCellImageToBase64(cellImageValue) {
  if (!cellImageValue) return "";
  try {
    if (typeof cellImageValue === 'object' && typeof cellImageValue.getBlob === 'function') {
      const blob = cellImageValue.getBlob();
      if (blob) {
        const bytes = blob.getBytes();
        const base64 = Utilities.base64Encode(bytes);
        return "data:" + blob.getContentType() + ";base64," + base64;
      }
    }
  } catch (e) {
    // אם התא כבר מכיל מחרוזת Base64 או URL, נחזיר אותו כפי שהוא
    return cellImageValue;
  }
  return cellImageValue;
}

/**
טעינת פרטי לקוח ספציפי (משמש גם את ה-Index וגם את הטופס המותאם אישית)
*/
function getCustomerData(clientId) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const data = sheet.getDataRange().getDisplayValues();
  const headers = data.shift().map(h => String(h).trim());

  for (let i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === String(clientId).trim()) {
      let obj = {};
      headers.forEach((h, idx) => obj[h] = data[i][idx]);
      
      const jsonFields = ['מקורות חשמל (JSON)', 'צרכנים (JSON)', 'מצברים', 'ממירים', 'פאנלים', 'התקנה', 'תוספות', 'רכיבי מערכת (JSON)', 'נתוני חישוב גולמיים (JSON)', 'נתוני צריכה מועשרים (JSON)', 'המלצת גודל מערכת (JSON)', 'נתוני ייצור מועשרים (JSON)'];
      jsonFields.forEach(field => {
        if (obj[field] && (obj[field].toString().startsWith('{') || obj[field].toString().startsWith('['))) {
          try { obj[field] = JSON.parse(obj[field]); } catch(e) { obj[field] = []; }
        } else {
          obj[field] = [];
        }
      });

      // תאימות לאחור (שיפור 1): אם 'רכיבי מערכת (JSON)' ריק (שורות שנוצרו לפני הכרטיסיות),
      // בונים "כרטיסייה 1" באופן שקוף מתוך חמשת העמודות הישנות — בלי צורך במיגרציה חד-פעמית על הנתונים.
      if (!obj['רכיבי מערכת (JSON)'] || !obj['רכיבי מערכת (JSON)'].length) {
        obj['רכיבי מערכת (JSON)'] = [{
          name: 'רכיבי מערכת 1',
          batteries: obj['מצברים'],
          inverters: obj['ממירים'],
          panels: obj['פאנלים'],
          installation: obj['התקנה'],
          addons: obj['תוספות']
        }];
      }

      return obj;
    }
  }
  return null;
}

/**
שמירה או עדכון של נתוני לקוח ופרויקט
*/
function saveCustomerData(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const data = JSON.parse(payload);
  const rows = sheet.getDataRange().getValues();
  let rowIndex = -1;

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(data.clientId).trim()) {
      rowIndex = i + 1;
      break;
    }
  }

  const rowData = [
    data.clientId || "",
    data.clientName || "",
    data.clientAddress || "",
    data.clientContact || "",
    data.clientPhone || "",
    data.projectTitle || "",
    data.quoteDate || "",
    data.roofArea || "",
    data.form4 || "",
    data.gridQuota || "",
    JSON.stringify(data.powerSources) || "[]",
    JSON.stringify(data.consumers) || "[]",
    data.panelPower || "",
    data.storageCapacity || "",
    JSON.stringify(data.batteries) || "[]",       // עמודה 15: כפילות של הכרטיסייה הפעילה (תאימות לאחור, החלטה סופית)
    JSON.stringify(data.inverters) || "[]",        // עמודה 16: כנ"ל
    JSON.stringify(data.panels) || "[]",           // עמודה 17: כנ"ל
    JSON.stringify(data.installation) || "[]",     // עמודה 18: כנ"ל
    JSON.stringify(data.extras) || "[]",           // עמודה 19: כנ"ל
    data.totalPrice || "",
    data.annualSavings || "",
    data.roi || "",
    data.profit25 || "",
    data.analysisNotes || "",                      // עמודה 24: כותרת בגיליון חייבת להיות "הערות ניתוח" (ר' הערת מיגרציה בראש הקובץ)
    JSON.stringify(data.clientImages) || "[]",     // עמודה 25: כותרת בגיליון חייבת להיות "תמונות לקוח (JSON)" (ר' הערת מיגרציה בראש הקובץ)
    JSON.stringify(data.systemCards) || "[]",      // עמודה 26 (חדשה): מערך כל כרטיסיות רכיבי המערכת
    data.activeCardIndex != null ? data.activeCardIndex : 0, // עמודה 27 (חדשה): איזו כרטיסייה תיפתח כברירת מחדל בפעם הבאה
    data.inverterPowerTarget || "",                // עמודה 28 (חדשה): עוצמת ממיר נדרשת (kW), לסקשן הצעת השילובים
    data.rawCalculatorData ? JSON.stringify(data.rawCalculatorData) : "" // עמודה 29 (חדשה): תוצאות גולמיות מהמחשבון (IRR/NPV/הנחות-יסוד), לשימוש עמוד ההדפסה
  ].map(val => val === null || val === undefined ? "" : String(val));

  // תוקן (D1): כשהבקשה אינה כוללת rawCalculatorData (למשל שמירה מ-Index אחרי בחירת לקוח קיים,
  // שם lastCalculatorRawData מאופס) משמרים את הערך הקיים בעמודה 29, ולא דורסים אותו ב-"".
  // אחרת כל שמירה מ-Index הייתה מוחקת את תוצאות שלב 3 שנשמרו ב-updateCalculatorResults.
  if (rowIndex > 0 && !data.rawCalculatorData) {
    const existingRaw = rows[rowIndex - 1][28];
    if (existingRaw !== undefined && existingRaw !== null && existingRaw !== "") rowData[28] = String(existingRaw);
  }

  if (rowIndex > 0) {
    sheet.getRange(rowIndex, 1, 1, 29).setValues([rowData]);
    return "הנתונים עודכנו בהצלחה!";
  } else {
    sheet.appendRow(rowData);
    return "לקוח חדש נשמר בהצלחה!";
  }
}

/**
עדכון חלקי ובטוח של תוצאות המחשבון בלבד (עמודות 20-23 ו-29), ללא נגיעה בשאר
שדות הלקוח. נועד להיקרא ישירות מ-Calculator.html ברגע לחיצת "העבר תוצאות",
כערוץ שמירה עצמאי ואמין שאינו תלוי בהעברת localStorage בין חלונות (ר' תיעוד
הארכיטקטורה - החוק השלישי: תקשורת בין-חלונית חייבת להיות stateless דרך
ה-Backend, לא localStorage). בכוונה אינו משתמש ב-rowData/setValues מלא כמו
saveCustomerData, כדי לא לדרוס שדות אחרים (שם לקוח, כתובת, ציוד וכו') בטעות
אם המחשבון נפתח לפני שהלקוח נשמר במלואו ב-CRM.
*/
function updateCalculatorResults(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const data = JSON.parse(payload);

  if (!data.clientId) {
    return { ok: false, message: "לא התקבל מזהה לקוח מהמחשבון - יש לפתוח את המחשבון מתוך כרטיס לקוח קיים." };
  }

  const rows = sheet.getDataRange().getValues();
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(data.clientId).trim()) {
      rowIndex = i + 1;
      break;
    }
  }

  if (rowIndex < 1) {
    return { ok: false, message: "לא נמצא לקוח קיים עם מזהה " + data.clientId + " בגיליון. יש לשמור את פרטי הלקוח במערכת ההצעות (Index) לפני שליחת תוצאות מהמחשבון." };
  }

  // עמודות 20-23: מחיר/חיסכון/תשואה/רווח מצטבר (רק אם נשלחו בפועל)
  if (data.totalPrice !== undefined) sheet.getRange(rowIndex, 20).setValue(data.totalPrice || "");
  if (data.annualSavings !== undefined) sheet.getRange(rowIndex, 21).setValue(data.annualSavings || "");
  if (data.roi !== undefined) sheet.getRange(rowIndex, 22).setValue(data.roi || "");
  if (data.profit25 !== undefined) sheet.getRange(rowIndex, 23).setValue(data.profit25 || "");
  // עמודה 29: מארז הנתונים הגולמיים המלא (IRR/NPV/הנחות-יסוד) לשימוש עמוד ההדפסה
  if (data.rawCalculatorData !== undefined) sheet.getRange(rowIndex, 29).setValue(JSON.stringify(data.rawCalculatorData));

  return { ok: true, message: "תוצאות המחשבון נשמרו בהצלחה לתיק הלקוח " + data.clientId + "." };
}

/**
עדכון חלקי ובטוח של תוצרי שלב 1 (ניתוח והעשרת נתוני צריכה) - עמודות 30 ו-32 בלבד.
נקרא מ-ConsumptionAnalysis.html בסוף השלב, לפני מעבר לשלב 2.
חשוב: payload.consumptionAnalysis חייב להיות המבנה ה"רזה" (סדרה שעתית ארוזה ב-base64,
לא הדו"ח המועשר המלא) - לתא ב-Sheets יש תקרה של 50,000 תווים; סדרה שעתית מלאה לשנה
שלמה בפורמט JSON מילולי (~8,760 נקודות) חורגת ממנה. ר' הערת התקרה גם ב-oneTimeSetup_v4.
נתוני ייצור (אם קיימים) נשמרים בנפרד בעמודה 32, מאותה סיבה בדיוק.
*/
function saveConsumptionAnalysis(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const data = JSON.parse(payload);
  if (!data.clientId) return { ok: false, message: "לא התקבל מזהה לקוח." };

  const rows = sheet.getDataRange().getValues();
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(data.clientId).trim()) { rowIndex = i + 1; break; }
  }
  if (rowIndex < 1) {
    return { ok: false, message: "לא נמצא לקוח קיים עם מזהה " + data.clientId + ". יש לשמור את פרטי הלקוח במערכת ההצעות (Index) לפני תחילת ניתוח הצריכה." };
  }
  const consumptionJson = JSON.stringify(data.consumptionAnalysis || {});
  if (consumptionJson.length > 49000) {
    return { ok: false, message: "ניתוח הצריכה ארוך מדי לשמירה (" + consumptionJson.length + " תווים, תקרה 50,000). ודאו שנשמרת שנה אחרונה בלבד, ברזולוציה שעתית, ובקידוד base64 (ולא כמערך JSON מילולי או כסדרה רב-שנתית/רבע-שעתית)." };
  }
  sheet.getRange(rowIndex, 30).setValue(consumptionJson);
  if (data.productionSeries) {
    sheet.getRange(rowIndex, 32).setValue(JSON.stringify(data.productionSeries));
  }
  return { ok: true, message: "ניתוח הצריכה נשמר בהצלחה לתיק הלקוח " + data.clientId + "." };
}

/**
עדכון חלקי ובטוח של תוצרי שלב 2 (המלצת גודל מערכת) - עמודה 31 בלבד.
נקרא מ-SystemSizing.html בסוף השלב, לפני מעבר לשלב 3.
*/
function saveSizingRecommendation(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const data = JSON.parse(payload);
  if (!data.clientId) return { ok: false, message: "לא התקבל מזהה לקוח." };

  const rows = sheet.getDataRange().getValues();
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(data.clientId).trim()) { rowIndex = i + 1; break; }
  }
  if (rowIndex < 1) {
    return { ok: false, message: "לא נמצא לקוח קיים עם מזהה " + data.clientId + "." };
  }
  sheet.getRange(rowIndex, 31).setValue(JSON.stringify(data.sizingRecommendation || {}));
  return { ok: true, message: "המלצת גודל המערכת נשמרה בהצלחה לתיק הלקוח " + data.clientId + "." };
}

/**
=====================================================================
 יצירת קובץ Excel עשיר (שלב 1 - ניתוח צריכה) בצד השרת.
 הסיבה שזה בצד שרת ולא בדפדפן: נבדק באופן אמפירי שספריית ה-JS החינמית
 (SheetJS/xlsx.js) אינה כותבת צבעי מילוי תא בפועל (למרות שהיא "מקבלת" את
 ההגדרה בשקט) - כלומר גרדיאנט צבעים לא ניתן להשגה בצד לקוח. Apps Script,
 לעומת זאת, תומך באופן מלא וטבעי בעיצוב מותנה (כולל גרדיאנט), טבלאות עם
 מסננים, וגבולות - ולכן כל בניית הקובץ עברה לכאן.

 payloadJson מבנה (הלוגיקה העסקית/ההיררכיה מחושבת כולה בצד לקוח, ששם כבר
 קיימים כל חישובי לוח השנה העברי/עונות/תעריפים - כאן רק כותבים ומעצבים):
 {
   clientName, monsterTable: {yearLabel, annualCons, annualPay, seasons:[...]},
   hourlyRows: [[dateStr, dayName, kwh, productionKwh|null], ...],
   dailyRows: [[dateStr, dayName, totalKwh, offpeakKwh, peakKwh, productionKwh|null], ...],
   peakDays: [[dateStr, dayName, kwh, cost], ...],
   stats: {combined:{...}, winter:{...}, summer:{...}},
   sources: [{type, label, annualKwh, capturedAt}], propertyType, propertyTypeLabel,
   tariffStructure: [{season, dayType, hourRange, rate, tariffType}],
   shabbat: {estLoadKwh, upliftPct}
 }
=====================================================================
*/
function generateConsumptionExcelReport(payloadJson) {
  const data = JSON.parse(payloadJson);
  const tempSS = SpreadsheetApp.create('_temp_export_' + Utilities.getUuid());
  const defaultSheet = tempSS.getSheets()[0];

  try {
    const monsterInfo = _buildMonsterSheet(tempSS, data.monsterTable);
    _buildGradientDataSheet(tempSS, 'דו"ח שעתי',
      data.hasProduction ? ['תאריך ושעה', 'יום בשבוע', 'צריכה בפועל (kwh)', 'ייצור (kwh)'] : ['תאריך ושעה', 'יום בשבוע', 'צריכה בפועל (kwh)'],
      data.hourlyRows, data.hasProduction ? [2, 3] : [2], [0]);
    _buildGradientDataSheet(tempSS, 'דו"ח יומי מרוכז',
      data.hasProduction ? ['תאריך', 'יום בשבוע', 'סה"כ (kwh)', 'שפל', 'פסגה', 'ייצור (kwh)'] : ['תאריך', 'יום בשבוע', 'סה"כ (kwh)', 'שפל', 'פסגה'],
      data.dailyRows, data.hasProduction ? [2, 3, 4, 5] : [2, 3, 4], [0]);
    _buildGradientDataSheet(tempSS, 'ימי פסגה בלבד', ['תאריך', 'יום בשבוע', 'צריכה (kwh)', 'עלות (₪)'], data.peakDays, [2, 3], [0]);
    _buildStatsSheet(tempSS, data.stats);
    _buildSourcesSheet(tempSS, data.sources, data.propertyType, data.propertyTypeLabel, data.shabbat);
    _buildTariffStructureSheet(tempSS, data.tariffStructure);

    tempSS.deleteSheet(defaultSheet);

    const token = ScriptApp.getOAuthToken();
    const url = 'https://docs.google.com/spreadsheets/d/' + tempSS.getId() + '/export?format=xlsx';
    const response = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    const base64 = Utilities.base64Encode(response.getBlob().getBytes());
    const warning = monsterInfo && monsterInfo.skippedMerges > 0
      ? 'הקובץ נוצר, אך מיזוג התאים בגיליון "פירוט שנתי מלא" חלקי (' + monsterInfo.skippedMerges + ' קבוצות לא מוזגו) בגלל מגבלת זמן. להפעלת מיזוג מלא ומהיר: בעורך Apps Script, Services, הוספת Google Sheets API.'
      : null;
    return { ok: true, base64, filename: 'דוחות_צריכה_חחי_' + (data.clientName || 'לקוח_כללי') + '.xlsx', warning };
  } finally {
    DriveApp.getFileById(tempSS.getId()).setTrashed(true);
  }
}

function _styleHeaderRow(range) {
  range.setBackground('#D9E1F2').setFontWeight('bold').setBorder(true, true, true, true, true, true);
}

function _applyRedYellowGradient(sheet, range) {
  const rule = SpreadsheetApp.newConditionalFormatRule()
    .setGradientMinpoint('#FFFF99')
    .setGradientMaxpoint('#FF6666')
    .setRanges([range])
    .build();
  const rules = sheet.getConditionalFormatRules();
  rules.push(rule);
  sheet.setConditionalFormatRules(rules);
}

// גיליון גנרי עם כותרת מעוצבת, טבלה עם מסנן (Filter), גבולות, וגרדיאנט צהוב-אדום
// על העמודות המספריות שצוינו (gradientColIdxs, אינדקס 0 מבוסס, כולל הכותרת בעמודה 0).
function _buildGradientDataSheet(ss, name, headers, rows, gradientColIdxs, textColIdxs) {
  const sheet = ss.insertSheet(name);
  if (!rows || !rows.length) { sheet.getRange(1, 1).setValue('אין נתונים'); return sheet; }
  _ensureGrid(sheet, rows.length + 1, headers.length);
  // עמודות תאריך כטקסט: אחרת Sheets מפרש 'DD/MM/YYYY' לפי הגדרות האזור של החשבון (סיכון להיפוך יום/חודש)
  (textColIdxs || []).forEach(idx => sheet.getRange(2, idx + 1, rows.length, 1).setNumberFormat('@'));
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  _styleHeaderRow(sheet.getRange(1, 1, 1, headers.length));
  sheet.getRange(1, 1, rows.length + 1, headers.length).setBorder(true, true, true, true, true, true, '#cccccc', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange(1, 1, rows.length + 1, headers.length).createFilter();
  gradientColIdxs.forEach(idx => _applyRedYellowGradient(sheet, sheet.getRange(2, idx + 1, rows.length, 1)));
  sheet.setFrozenRows(1);
  for (let c = 1; c <= headers.length; c++) sheet.autoResizeColumn(c);
  return sheet;
}

function _buildStatsSheet(ss, stats) {
  if (!stats) return;
  const sheet = ss.insertSheet('ניתוח סטטיסטי פסגות');
  const rows = [
    ['מדד אנליטי (ימי פסגה בלבד)', 'כללי (קיץ+חורף)', 'פסגות חורף', 'פסגות קיץ'],
    ['חציון צריכה בפסגה (קוט"ש)', stats.combined.medianKwh, stats.winter.medianKwh, stats.summer.medianKwh],
    ['חציון תשלום בפסגה (₪)', stats.combined.medianCost, stats.winter.medianCost, stats.summer.medianCost],
    ['ממוצע צריכה יומי מנוכה (חיתוך 15%)', stats.combined.trimmedKwh, stats.winter.trimmedKwh, stats.summer.trimmedKwh],
    ['ממוצע תשלום יומי מנוכה (חיתוך 15%)', stats.combined.trimmedCost, stats.winter.trimmedCost, stats.summer.trimmedCost],
    ['ממוצע צריכה של ה-15% הגבוהים', stats.combined.top15Kwh, stats.winter.top15Kwh, stats.summer.top15Kwh],
    ['ממוצע צריכה של ה-15% הנמוכים', stats.combined.bottom15Kwh, stats.winter.bottom15Kwh, stats.summer.bottom15Kwh]
  ];
  sheet.getRange(1, 1, rows.length, 4).setValues(rows);
  _styleHeaderRow(sheet.getRange(1, 1, 1, 4));
  sheet.getRange(1, 1, rows.length, 4).setBorder(true, true, true, true, true, true, '#cccccc', SpreadsheetApp.BorderStyle.SOLID);
  for (let c = 1; c <= 4; c++) sheet.autoResizeColumn(c);
}

// גיליון חדש: פרטי מקורות נתוני הצריכה שהוזנו (ר' דרישת "גיליון עם פרטי מקורות")
function _buildSourcesSheet(ss, sources, propertyType, propertyTypeLabel, shabbat) {
  const sheet = ss.insertSheet('מקורות נתונים');
  const headers = ['מקור', 'סה"כ קוט"ש שנתי לפי מקור זה', 'זמן עיבוד'];
  const rows = (sources || []).map(s => [s.label, s.annualKwh, s.capturedAt]);
  sheet.getRange(1, 1, 1, 3).setValues([headers]);
  if (rows.length) sheet.getRange(2, 1, rows.length, 3).setValues(rows);
  _styleHeaderRow(sheet.getRange(1, 1, 1, 3));
  sheet.getRange(1, 1, Math.max(rows.length, 1) + 1, 3).setBorder(true, true, true, true, true, true, '#cccccc', SpreadsheetApp.BorderStyle.SOLID);

  let r = rows.length + 3;
  sheet.getRange(r, 1).setValue('סוג נכס:').setFontWeight('bold');
  sheet.getRange(r, 2).setValue(propertyTypeLabel || propertyType || '-');
  r++;
  if (shabbat) {
    sheet.getRange(r, 1).setValue('צריכה משוערת לשבת (קוט"ש):').setFontWeight('bold');
    sheet.getRange(r, 2).setValue(shabbat.estLoadKwh || '-');
    r++;
    sheet.getRange(r, 1).setValue('% תוספת צריכה בשבת לעומת יום חול:').setFontWeight('bold');
    sheet.getRange(r, 2).setValue(shabbat.upliftPct ? shabbat.upliftPct + '%' : '-');
  }
  for (let c = 1; c <= 3; c++) sheet.autoResizeColumn(c);
}

// גיליון חדש: מבנה התעריפים (עונות/ימים/שעות) שלפיו חושבו הנתונים
function _buildTariffStructureSheet(ss, tariffStructure) {
  const sheet = ss.insertSheet('מבנה תעריפים');
  const headers = ['עונה', 'סוג יום', 'טווח שעות', 'סוג תעריף', 'תעריף (₪/קוט"ש)'];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  const rows = (tariffStructure || []).map(t => [t.season, t.dayType, t.hourRange, t.tariffType, t.rate]);
  if (rows.length) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  _styleHeaderRow(sheet.getRange(1, 1, 1, headers.length));
  sheet.getRange(1, 1, Math.max(rows.length, 1) + 1, headers.length).setBorder(true, true, true, true, true, true, '#cccccc', SpreadsheetApp.BorderStyle.SOLID);
  if (rows.length) sheet.getRange(1, 1, rows.length + 1, headers.length).createFilter();
  for (let c = 1; c <= headers.length; c++) sheet.autoResizeColumn(c);
}

// גיליון "פירוט שנתי מלא" - הטבלה ההיררכית עם מיזוגי תאים (שנה/עונה/יום/יום עברי),
// בדיוק לפי המבנה שהיה קיים בעבר (14 עמודות + ייצור אם קיים), עכשיו מייצג נתוני עבר.
// גיליון "פירוט שנתי מלא" - הטבלה ההיררכית עם מיזוגי תאים (שנה/עונה/יום/יום עברי), לפי המבנה של דוח הייחוס.
// תוקן (D10): כל השורות נבנות בזיכרון ונכתבות בקריאה אחת (setValues + setBackgrounds); המיזוגים נשלחים בקבוצות.
// קודם: 3 קריאות שירות לכל שורת שעה (~26,000 לשנה) - חריגה סבירה מ-6 דקות הריצה של Apps Script.
// תוקן (D17): תמיד גיליון חדש. קודם נעשה שימוש חוזר בגיליון ברירת המחדל, ואז generateConsumptionExcelReport מחק אותו.
function _buildMonsterSheet(ss, mt) {
  if (!mt) return { sheet: null, skippedMerges: 0 };
  const sheet = ss.insertSheet('פירוט שנתי מלא');
  const hasProduction = !!mt.hasProduction;
  const headers = ['שנה', 'צריכה שנתית (קוט"ש)', 'תשלום שנתי (₪)', 'עונה', 'צריכת עונה (קוט"ש)', 'תשלום עונתי (₪)',
    'תאריך', 'יום בשבוע', 'צריכה יומית (קוט"ש)', 'תשלום יומי (₪)', 'תאריך עברי', 'צריכת יום עברי (קוט"ש)', 'תשלום יום עברי (₪)',
    'שעה', 'צריכה שעתית (קוט"ש)', 'תשלום שעתי (₪)'];
  if (hasProduction) headers.push('ייצור שעתי (קוט"ש)');
  const ncols = headers.length;

  // 1) בניית כל השורות בזיכרון. שום קריאת שירות בתוך הלולאות.
  const rows = [], isOffpeak = [], merges = [];
  mt.seasons.forEach(season => {
    const seasonStart = rows.length;
    season.days.forEach(day => {
      const dayStart = rows.length;
      let hIdx = 0;
      while (hIdx < day.hours.length) {
        const hebLabel = day.hours[hIdx].hebrewDate;
        const hebStart = rows.length;
        while (hIdx < day.hours.length && day.hours[hIdx].hebrewDate === hebLabel) {
          const h = day.hours[hIdx];
          const r = new Array(ncols).fill('');
          r[13] = h.hourLabel; r[14] = h.kwh; r[15] = h.payment;
          if (hasProduction) r[16] = h.productionKwh != null ? h.productionKwh : '';
          rows.push(r);
          isOffpeak.push(h.tariffType === 'שפל');
          hIdx++;
        }
        const grp = day.hebrewGroups && day.hebrewGroups[hebLabel];
        const first = rows[hebStart];
        first[10] = hebLabel;
        if (grp) { first[11] = _fmtTariffSplit(grp.kwh); first[12] = _fmtTariffSplit(grp.payment); }
        const n = rows.length - hebStart;
        if (n > 1) merges.push({ row: hebStart + 2, col: 11, numRows: n, numCols: 3 });
      }
      const d0 = rows[dayStart];
      d0[6] = day.date; d0[7] = day.dayOfWeek; d0[8] = _fmtTariffSplit(day.kwh); d0[9] = _fmtTariffSplit(day.payment);
      const nd = rows.length - dayStart;
      if (nd > 1) merges.push({ row: dayStart + 2, col: 7, numRows: nd, numCols: 4 });
    });
    const s0 = rows[seasonStart];
    s0[3] = season.name; s0[4] = _fmtTariffSplit(season.kwh); s0[5] = _fmtTariffSplit(season.payment);
    const ns = rows.length - seasonStart;
    if (ns > 1) merges.push({ row: seasonStart + 2, col: 4, numRows: ns, numCols: 3 });
  });
  if (rows.length) {
    rows[0][0] = mt.yearLabel; rows[0][1] = _fmtTariffSplit(mt.annualCons); rows[0][2] = _fmtTariffSplit(mt.annualPay);
    if (rows.length > 1) merges.push({ row: 2, col: 1, numRows: rows.length, numCols: 3 });
  }

  // 2) כתיבה מקובצת
  _ensureGrid(sheet, rows.length + 1, ncols);
  sheet.getRange(1, 1, 1, ncols).setValues([headers]);
  _styleHeaderRow(sheet.getRange(1, 1, 1, ncols));
  if (!rows.length) return { sheet: sheet, skippedMerges: 0 };
  sheet.getRange(2, 7, rows.length, 1).setNumberFormat('@');               // תאריך (DD/MM/YYYY) כטקסט
  sheet.getRange(2, 1, rows.length, ncols).setValues(rows);
  const bgCols = ncols - 13;                                              // עמודות 14.. : שעה, צריכה, תשלום, [ייצור]
  sheet.getRange(2, 14, rows.length, bgCols).setBackgrounds(isOffpeak.map(off => new Array(bgCols).fill(off ? '#CCFFCC' : '#FFCCCC')));
  sheet.getRange(2, 1, rows.length, 13).setVerticalAlignment('middle').setWrap(true);
  const skippedMerges = _applyMerges(sheet, merges, Date.now() + 150000);
  if (skippedMerges > 0) sheet.getRange(1, 1).setNote('מיזוג תאים חלקי: חריגה מתקציב הזמן. ' + skippedMerges + ' קבוצות לא מוזגו. להפעלת מיזוג מלא ומהיר: Services > Google Sheets API.');
  sheet.getRange(1, 1, rows.length + 1, ncols).setBorder(true, true, true, true, true, true, '#dddddd', SpreadsheetApp.BorderStyle.SOLID);
  sheet.setFrozenRows(1);
  return { sheet: sheet, skippedMerges: skippedMerges };
}

// מפרק אובייקט {offpeak, peak} לטקסט תצוגה "שפל: X\nפסגה: Y" (בדיוק כמו בדוח ההיסטורי)
// מבטיח שהגיליון גדול מספיק לכתיבה (גיליון חדש מגיע בגודל ברירת מחדל 1000x26; כתיבה מעבר לכך עלולה להיכשל).
function _ensureGrid(sheet, rows, cols) {
  const mr = sheet.getMaxRows();
  if (mr < rows) sheet.insertRowsAfter(mr, rows - mr);
  const mc = sheet.getMaxColumns();
  if (mc < cols) sheet.insertColumnsAfter(mc, cols - mc);
}

// מיזוגים. מסלול מהיר: Advanced Sheets Service (Services > Google Sheets API) - בקשת batchUpdate אחת
// לכל 400 מיזוגים במקום קריאת שירות לכל מיזוג. אם השירות לא הופעל בפרויקט: Range.mergeVertically()
// לכל קבוצה (ממזג כל עמודה בטווח בנפרד) - איטי יותר אך תקין.
function _applyMerges(sheet, merges, deadlineMs) {
  if (!merges.length) return 0;
  if (typeof Sheets !== 'undefined' && Sheets.Spreadsheets && Sheets.Spreadsheets.batchUpdate) {
    const ssId = sheet.getParent().getId();
    const sheetId = sheet.getSheetId();
    for (let i = 0; i < merges.length; i += 400) {
      const requests = merges.slice(i, i + 400).map(m => ({
        mergeCells: {
          range: { sheetId: sheetId, startRowIndex: m.row - 1, endRowIndex: m.row - 1 + m.numRows,
                   startColumnIndex: m.col - 1, endColumnIndex: m.col - 1 + m.numCols },
          mergeType: 'MERGE_COLUMNS'
        }
      }));
      Sheets.Spreadsheets.batchUpdate({ requests: requests }, ssId);
    }
    return 0;
  }
  // מסלול איטי: אם עבר תקציב הזמן, מפסיקים למזג (הקובץ עדיין נוצר, בלי המיזוגים הנותרים) במקום לחצות את 6 הדקות של Apps Script.
  for (let i = 0; i < merges.length; i++) {
    if (deadlineMs && Date.now() > deadlineMs) return merges.length - i;
    const m = merges[i];
    sheet.getRange(m.row, m.col, m.numRows, m.numCols).mergeVertically();
  }
  return 0;
}

// עיצוב מספר ידני (תוקן D11: toLocaleString('he-IL', {...}) לא אומת בסביבת V8 של Apps Script): עד 2 ספרות
// אחרי הנקודה, בלי אפסים עודפים, עם פסיק לאלפים.
function _fmtNum2(n) {
  const r = Math.round(Number(n) * 100) / 100;
  let t = r.toFixed(2);
  t = t.replace(/0+$/, '').replace(/\.$/, '');
  const parts = t.split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return parts.join('.');
}

// מפרק אובייקט {offpeak, peak} לטקסט תצוגה "שפל:\nX\nפסגה:\nY" (בדיוק כמו בדוח ההיסטורי)
function _fmtTariffSplit(obj) {
  if (obj == null) return '';
  if (typeof obj === 'number') return obj;
  const parts = [];
  if (obj.offpeak != null) parts.push('שפל:\n' + _fmtNum2(obj.offpeak));
  if (obj.peak != null) parts.push('פסגה:\n' + _fmtNum2(obj.peak));
  return parts.join('\n');
}

// ניקוי קבצי ייצוא זמניים שנשארו (למשל כשהריצה נקטעה בחריגת זמן לפני ה-finally). להריץ ידנית או מ-Trigger שעתי.
function cleanupTempExports() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  const it = DriveApp.searchFiles("title contains '_temp_export_' and trashed = false");
  let n = 0;
  while (it.hasNext()) {
    const f = it.next();
    if (f.getDateCreated().getTime() < cutoff) { f.setTrashed(true); n++; }
  }
  return n;
}

/**
שליפת תעריף מחברת החשמל
*/
function getTariffFromCompany() {
  try {
    return { fixed: 70.15, toz: "44.8-123.3" };
  } catch (e) {
    Logger.log("שגיאה בשליפת תעריף: " + e.toString());
    return { fixed: 70.15, toz: "44.8-123.3" };
  }
}

/**
=====================================================================
 הרצה חד-פעמית בלבד! להריץ ידנית פעם אחת מתוך עורך ה-Apps Script
 (בחירת הפונקציה מהתפריט למעלה ← Run), ולא לקרוא לה משום קוד אחר.
 לאחר הרצה מוצלחת אחת אפשר למחוק את הפונקציה הזו.

 מבצעת:
 1. תיקון כותרות עמודות 24-25 בגיליון "לקוחות ופרוייקטים" — התוכן שכבר
    שמור בעמודות האלה תקין ולא זז ממקומו; רק הכותרות היו שגויות/חסרות,
    מה שגרם לטופס לקרוא הערות-ניתוח ותמונות-לקוח מהמקום ההפוך.
 2. הוספת כותרות לעמודות 26-28 החדשות (כרטיסיות/אינדקס פעיל/עוצמת ממיר).
 3. הוספת כותרות (בלבד — לא ערכים) לעמודות החדשות הדרושות ב"מחירון".
    את הערכים בפועל (מידות/הספק/קיבולת/וכו') יש למלא ידנית לפי המפרט
    האמיתי של כל מוצר — זה לא ניתן לגזור אוטומטית משם הדגם.
=====================================================================
*/
function oneTimeSetup_v2() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const custSheet = ss.getSheetByName("לקוחות ופרוייקטים");
  custSheet.getRange(1, 24).setValue("הערות ניתוח");
  custSheet.getRange(1, 25).setValue("תמונות לקוח (JSON)");
  custSheet.getRange(1, 26).setValue("רכיבי מערכת (JSON)");
  custSheet.getRange(1, 27).setValue("כרטיסייה פעילה (אינדקס)");
  custSheet.getRange(1, 28).setValue("עוצמת ממיר נדרשת");

  const catSheet = ss.getSheetByName("מחירון");
  const lastCol = catSheet.getLastColumn();
  const existingHeaders = catSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  // הסדר כאן הוא רק לצורך הוספה נוחה; לכל עמודה יש משמעות רק בקטגוריה הרלוונטית לה (ר' הודעת הליווי)
  const newCatalogHeaders = [
    "מידות", "הספק",                                              // פאנלים
    "קיבולת", "מגבלת הכפלה", "מגבלת שרשור", "BMS כלול",           // מצברים
    "עוצמה", "היברידי", "התאמה למערכת",                           // ממירים
    "קבוצת התאמה"                                                  // חוצה-קטגוריות (מצברים/ממירים/פאנלים/תוספות)
  ];
  let nextCol = lastCol + 1;
  newCatalogHeaders.forEach(h => {
    if (existingHeaders.indexOf(h) === -1) {
      catSheet.getRange(1, nextCol).setValue(h);
      nextCol++;
    }
  });

  SpreadsheetApp.getUi().alert(
    "המיגרציה הושלמה.\n\n" +
    "נותר למלא ידנית בגיליון 'מחירון': מידות+הספק לכל פאנל, קיבולת+מגבלת הכפלה+מגבלת שרשור+BMS כלול לכל מצבר, " +
    "עוצמה+היברידי+התאמה למערכת לכל ממיר, וקבוצת התאמה איפה שרלוונטי."
  );
}

/**
=====================================================================
 הרצה חד-פעמית בלבד! להריץ ידנית פעם אחת מתוך עורך ה-Apps Script
 (בחירת הפונקציה מהתפריט למעלה ← Run), ולא לקרוא לה משום קוד אחר.
 לאחר הרצה מוצלחת אחת אפשר למחוק את הפונקציה הזו.

 מוסיפה כותרת לעמודה 29 החדשה ("נתוני חישוב גולמיים (JSON)") בגיליון
 "לקוחות ופרוייקטים" - עמודה שנועדה לאחסן את מארז ה-IRR/NPV/הנחות-היסוד
 המלא שהמחשבון מפיק, כדי שעמוד ההדפסה יוכל לשלוף אותו דרך getCustomerData
 גם אם ה-localStorage שביניהם לא הועבר בהצלחה (ר' updateCalculatorResults).
 אינה נוגעת בשום נתון קיים - רק מוסיפה כותרת לעמודה ריקה.
=====================================================================
*/
function oneTimeSetup_v3() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const custSheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const existingHeader = custSheet.getRange(1, 29).getValue();
  if (!existingHeader) {
    custSheet.getRange(1, 29).setValue("נתוני חישוב גולמיים (JSON)");
  }
  SpreadsheetApp.getUi().alert("עמודה 29 (נתוני חישוב גולמיים) מוכנה בגיליון 'לקוחות ופרוייקטים'.");
}

/**
=====================================================================
 הרצה חד-פעמית בלבד! (ר' הנחיות בראש oneTimeSetup_v2/v3 לעיל)

 מוסיפה כותרות לעמודות 30-32 החדשות, תוצרי פיצול המחשבון לשלושה שלבים:
 30 = "נתוני צריכה מועשרים (JSON)" - תוצר שלב 1, סדרה שעתית ארוזה (base64) + מטא-דאטה קליל בלבד
 31 = "המלצת גודל מערכת (JSON)" - תוצר שלב 2 (SystemSizing.html)
 32 = "נתוני ייצור מועשרים (JSON)" - סדרה שעתית של ייצור (אם קיים), אותו פורמט ארוז כמו 30
 (עמודה 29, תוצר שלב 3, כבר קיימת מ-oneTimeSetup_v3).

 חשוב לגבי 30/32: לתא ב-Google Sheets יש תקרה של 50,000 תווים. סדרה שעתית לשנה שלמה
 (8,760 נקודות) בפורמט JSON מילולי חורגת ממנה בקלות. לכן הסדרה נשמרת ארוזה כמערך
 Uint16 (וואט-שעה שלמים) שעבר Base64 - כ-23,360 תווים לשנה מלאה, ~47% מהתקרה, במקום
 לשמור טבלאות/פירוטים מיועדים ל-Excel (אלה מיוצאים ישירות בדפדפן, לא נשמרים בגיליון).
 אינה נוגעת בשום נתון קיים - רק מוסיפה כותרות לעמודות ריקות.
=====================================================================
*/
function oneTimeSetup_v4() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const custSheet = ss.getSheetByName("לקוחות ופרוייקטים");
  if (!custSheet.getRange(1, 30).getValue()) custSheet.getRange(1, 30).setValue("נתוני צריכה מועשרים (JSON)");
  if (!custSheet.getRange(1, 31).getValue()) custSheet.getRange(1, 31).setValue("המלצת גודל מערכת (JSON)");
  if (!custSheet.getRange(1, 32).getValue()) custSheet.getRange(1, 32).setValue("נתוני ייצור מועשרים (JSON)");
  SpreadsheetApp.getUi().alert("עמודות 30-32 (ניתוח צריכה + המלצת גודל + ניתוח ייצור) מוכנות בגיליון 'לקוחות ופרוייקטים'.");
}

/**
=====================================================================
 API JSON עבור אפליקציית המובייל (Flutter) - איש המכירות בשטח.
 לא משנה את דפי ה-HTML הקיימים כלל; זהו נתיב-כניסה מקביל שמחזיר JSON
 במקום HTML, ותמיד עובר דרך אותן פונקציות עסקיות (getCustomerData) כדי
 שהגיליון יישאר מקור-אמת יחיד גם כששני הצרכנים (דפדפן ומובייל) פעילים יחד.

 אבטחה: נדרש apiKey תואם למחרוזת שנשמרת ב-Script Properties (לא בקוד
 עצמו) - כי דף Apps Script שמוגש כ-Web App לכולם, בלי בדיקה כלשהי, היה
 חושף את כל נתוני הלקוחות לכל מי שמנחש את כתובת ה-URL. הרצה חד-פעמית:
 setApiKey_oneTime() (למטה) עם מפתח לבחירתכם, ואז את אותו המפתח מזינים
 באפליקציית ה-Flutter (ר' lib/services/api_service.dart).
=====================================================================
*/
function handleApiRequest(e) {
  const provided = e.parameter.apiKey || '';
  const expected = getApiKey_();
  if (!expected) {
    return jsonResponse({ ok: false, error: 'לא הוגדר מפתח גישה בשרת (BS_API_KEY) - יש להריץ setApiKey_oneTime() פעם אחת מעורך ה-Apps Script.' });
  }
  if (provided !== expected) {
    return jsonResponse({ ok: false, error: 'apiKey שגוי או חסר.' });
  }

  try {
    if (e.parameter.api === 'customers') return jsonResponse({ ok: true, customers: apiCustomerList() });
    if (e.parameter.api === 'customer') {
      const id = e.parameter.id;
      if (!id) return jsonResponse({ ok: false, error: 'חסר פרמטר id.' });
      const data = apiCustomerDetail(id);
      if (!data) return jsonResponse({ ok: false, error: 'לקוח לא נמצא.' });
      return jsonResponse({ ok: true, customer: data });
    }
    return jsonResponse({ ok: false, error: 'api לא מוכר: ' + e.parameter.api });
  } catch (err) {
    return jsonResponse({ ok: false, error: 'שגיאת שרת: ' + err.toString() });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// רשימה קלילה לתצוגת חיפוש/גלילה באפליקציה - לא כוללת JSON כבדים (עמודות 11/12/26/29/30/32),
// רק דגלי has-stage-X (בוליאני) כדי שהאפליקציה תדע אילו כפתורי-המשך להציג, בדיוק כמו ב-Index.html.
function apiCustomerList() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("לקוחות ופרוייקטים");
  const data = sheet.getDataRange().getDisplayValues();
  const headers = data.shift().map(h => String(h).trim());
  const idx = {};
  headers.forEach((h, i) => idx[h] = i);

  return data.filter(row => row[idx['ID (מזהה)']]).map(row => ({
    clientId: row[idx['ID (מזהה)']] || '',
    clientName: row[idx['שם הלקוח']] || '',
    clientAddress: row[idx['כתובת']] || '',
    clientPhone: row[idx['טלפון']] || '',
    projectTitle: row[idx['כותרת הפרויקט']] || '',
    hasStage1: !!row[idx['נתוני צריכה מועשרים (JSON)']],
    hasStage2: !!row[idx['המלצת גודל מערכת (JSON)']],
    hasStage3: !!row[idx['נתוני חישוב גולמיים (JSON)']]
  }));
}

// פרטי לקוח מלאים - עוטף את getCustomerData הקיימת (אותה פונקציה ש-Index.html/
// PrintQuote.html/שלושת קבצי השלבים כבר משתמשים בה), כדי לא לשמר שני מימושים.
function apiCustomerDetail(clientId) {
  return getCustomerData(clientId);
}

/**
=====================================================================
 הרצה חד-פעמית בלבד! להריץ ידנית מעורך ה-Apps Script לפני שימוש ראשון
 באפליקציית המובייל. בוחרים מחרוזת אקראית משלכם (למשל 32 תווים) במקום
 'CHANGE-ME...', מריצים פעם אחת, ואז אפשר למחוק/לשנות את הפונקציה.
 את אותו המפתח מזינים גם בהגדרות אפליקציית ה-Flutter.
=====================================================================
*/
function setApiKey_oneTime() {
  // החליפו את המחרוזת למפתח אקראי ארוך (32 תווים ומעלה) לפני ההרצה. את אותו מפתח מזינים באתר (כפתור "חיבור") ובאפליקציית המובייל.
  const key = 'CHANGE-ME-to-a-random-32-char-string';
  if (key.indexOf('CHANGE-ME') === 0) throw new Error('יש להחליף את המפתח בפונקציה setApiKey_oneTime למחרוזת אקראית לפני ההרצה.');
  PropertiesService.getScriptProperties().setProperty('BS_API_KEY', key);
  SpreadsheetApp.getUi().alert('מפתח הגישה (BS_API_KEY) הוגדר. הזינו אותו באתר (חיבור) ובאפליקציית המובייל.');
}


/** הוספה/עדכון משתמש. ערכו את הערכים והריצו מהעורך (פעם אחת לכל משתמש). */
function addUser_oneTime() {
  const username = 'CHANGE-ME';   // שם המשתמש (3-40 תווים, בלי רווחים)
  const password = '';            // סיסמה (10 תווים ומעלה). ריק = משתמש "כניסה עם Google" בלבד
  const email = '';               // אימייל חשבון Google (נדרש לכניסה עם Google)
  const role = 'editor';          // 'editor' = גישה מלאה, 'viewer' = צפייה בלבד
  if (username === 'CHANGE-ME') throw new Error('ערכו את הערכים בפונקציה addUser_oneTime לפני ההרצה.');
  const r = upsertUser_(username, password, email, role);
  Logger.log((r.created ? 'נוצר' : 'עודכן') + ' משתמש ' + r.username + ' (' + r.role + ')');
}
/** ביטול משתמש (הרשומה נשארת עם "פעיל = לא"; הביטול נכנס לתוקף תוך דקה, גם לאסימונים קיימים). */
function removeUser_oneTime() {
  const username = 'CHANGE-ME';
  if (username === 'CHANGE-ME') throw new Error('ערכו את שם המשתמש בפונקציה removeUser_oneTime לפני ההרצה.');
  deactivateUser_(username);
  Logger.log('בוטל משתמש ' + username);
}
/** הצגת המשתמשים ביומן (בלי סיסמאות). */
function listUsers_oneTime() {
  readUsers_().forEach(function (u) { Logger.log(u.username + ' | ' + u.role + ' | ' + (u.active ? 'פעיל' : 'מבוטל') + ' | ' + (u.email || '-') + ' | ' + (u.hash ? 'סיסמה' : 'ללא סיסמה')); });
}
/** כניסה עם Google: מזהה הלקוח (OAuth Client ID מסוג Web application, מ-Google Cloud Console). חייב להיות זהה ל-GOOGLE_CLIENT_ID ב-config.js. */
function setGoogleClientId_oneTime() {
  const id = 'CHANGE-ME';
  if (id === 'CHANGE-ME') throw new Error('הדביקו את ה-Client ID בפונקציה setGoogleClientId_oneTime לפני ההרצה.');
  PropertiesService.getScriptProperties().setProperty('BS_GOOGLE_CLIENT_ID', id);
  Logger.log('BS_GOOGLE_CLIENT_ID הוגדר');
}

// ===================== הגשת טופס לקוח (Form.html) =====================
// הטופס מצפין בצד הלקוח (RSA-OAEP + AES-GCM) והקובץ המוצפן מגיע לחברה. עד עכשיו: הורדה ידנית
// ושליחה. כעת יש גם ערוץ הגשה: הפעולה הזו היא כתיבה בלבד (אין קריאת נתונים לציבור), ומאומתת
// במפתח ייעודי BS_FORM_KEY (לא המפתח של המשתמשים). השרת הפרטי מזריק את המפתח מהקונפיגורציה שלו.
const FORM_SHEET_ = 'הגשות טופס';
const FORM_HEADERS_ = ['התקבל', 'מזהה לקוח', 'שם קובץ', 'תוכן מוצפן'];
const FORM_MAX_CHARS_ = 200000;

/** פעולת submitFormPayload: args=[payload, fileName, clientId] + req.key=BS_FORM_KEY. */
function formSubmit_(req) {
  const expected = PropertiesService.getScriptProperties().getProperty('BS_FORM_KEY');
  if (!expected) return { ok: false, code: 'not_configured', error: 'קבלת טפסים לא הוגדרה בשרת (setFormKey_oneTime / BS_FORM_KEY). אפשר להוריד את הקובץ המוצפן ולשלוח ידנית.' };
  if (!req.key || !safeEqual_(String(req.key), expected)) return { ok: false, code: 'unauthorized', error: 'מפתח הגשת טפסים שגוי.' };
  const payload = String((req.args && req.args[0]) || '');
  const fileName = String((req.args && req.args[1]) || 'form.json.enc');
  const clientId = String((req.args && req.args[2]) || '');
  if (!payload) return { ok: false, code: 'bad_request', error: 'חסר תוכן הטופס.' };
  if (payload.length > FORM_MAX_CHARS_) return { ok: false, code: 'too_large', error: 'הטופס גדול מדי (' + payload.length + ' תווים).' };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(FORM_SHEET_);
  if (!sh) { sh = ss.insertSheet(FORM_SHEET_); sh.getRange(1, 1, 1, FORM_HEADERS_.length).setValues([FORM_HEADERS_]); sh.getRange(1, 1, 1, FORM_HEADERS_.length).setFontWeight('bold'); }
  sh.appendRow([new Date().toISOString(), clientId, fileName, payload]);
  return { ok: true, result: { received: true, savedAt: new Date().toISOString() } };
}

/** קריאת ההגשות (editor/viewer בלבד, דרך API_ACTIONS_): מחזיר את רשימת ההגשות בלי התוכן המוצפן המלא. */
function listFormSubmissions() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(FORM_SHEET_);
  if (!sh || sh.getLastRow() < 2) return { submissions: [] };
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, FORM_HEADERS_.length).getValues();
  return {
    submissions: rows.filter(function (r) { return r[0] !== ''; }).map(function (r) {
      return { receivedAt: String(r[0]), clientId: String(r[1] || ''), fileName: String(r[2] || ''), sizeChars: String(r[3] || '').length };
    })
  };
}

/** שליפת תוכן הגשה אחת לפענוח (עורך בלבד): מחזיר את הטקסט המוצפן של שורה לפי מספרה (1 = הראשונה). */
function getFormSubmissionRow(rowNumber) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(FORM_SHEET_);
  if (!sh) throw new Error('אין גיליון הגשות טופס');
  const last = sh.getLastRow();
  if (rowNumber < 1 || rowNumber > last - 1) throw new Error('מספר שורה לא תקין (1 עד ' + Math.max(0, last - 1) + ')');
  const r = sh.getRange(rowNumber + 1, 1, 1, FORM_HEADERS_.length).getValues()[0];
  return { receivedAt: String(r[0]), clientId: String(r[1] || ''), fileName: String(r[2] || ''), payload: String(r[3] || '') };
}

/** הרצה חד-פעמית: קביעת מפתח הגשת טפסים (BS_FORM_KEY). השרת הפרטי יכול להחזיק את אותו מפתח בקונפיגורציה. */
function setFormKey_oneTime() {
  const key = 'CHANGE-ME-to-a-random-32-char-string';
  if (key.indexOf('CHANGE-ME') === 0) throw new Error('החליפו את המפתח בפונקציה setFormKey_oneTime למחרוזת אקראית לפני ההרצה. הזינו אותו גם בקונפיגורציית השרת הפרטי (formKey).');
  PropertiesService.getScriptProperties().setProperty('BS_FORM_KEY', key);
  Logger.log('BS_FORM_KEY הוגדר');
}

// ===================== הגדרות מערכת (לוח ההגדרות באתר) =====================
// ערכי החישוב המשוערים/הממוצעים שניתנים לשינוי. נשמרים כ-JSON בתא יחיד בגיליון "הגדרות מערכת" (שורה 2, עמודה A),
// כך שכל המשתמשים והמכשירים רואים אותם. קריאה: כל משתמש. כתיבה: editor בלבד (נאכף ב-doPost).
const SETTINGS_SHEET_ = 'הגדרות מערכת';
const SETTINGS_MAX_CHARS_ = 45000;   // תקרת תא בגיליון: 50,000 תווים

/** מחזיר את מחרוזת ה-JSON של ההגדרות, או מחרוזת ריקה כשטרם נשמרו הגדרות. */
function getAppSettings() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS_SHEET_);
  if (!sh || sh.getLastRow() < 2) return '';
  return String(sh.getRange(2, 1).getValue() || '');
}

/** שומר את ההגדרות (מחרוזת JSON של אובייקט). מאמת מבנה וגודל לפני כתיבה. */
function saveAppSettings(json) {
  const text = String(json || '');
  if (text.length > SETTINGS_MAX_CHARS_) throw new Error('ההגדרות גדולות מדי לשמירה בתא (' + text.length + ' תווים)');
  let obj;
  try { obj = JSON.parse(text); } catch (e) { throw new Error('ההגדרות אינן JSON תקין'); }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('מבנה ההגדרות אינו תקין');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SETTINGS_SHEET_);
  if (!sh) sh = ss.insertSheet(SETTINGS_SHEET_);
  const savedAt = new Date().toISOString();
  sh.getRange(1, 1, 1, 2).setValues([['הגדרות (JSON)', 'עודכן']]);
  sh.getRange(2, 1).setValue(text);
  sh.getRange(2, 2).setValue(savedAt);
  return { ok: true, savedAt: savedAt };
}
