/* בדיקת טבלת הישובים וזיהוי עיר מכתובת (cities.js). הרצה מתיקיית הריפו:  node tools/tests/cities_test.js */
const assert = require('assert'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
global.window = {}; global.document = { readyState: 'complete', body: null, head: null, addEventListener() {} };
global.localStorage = { getItem: () => null, setItem() {} };
require(path.join(ROOT, 'settings.js')); global.BS_SETTINGS = window.BS_SETTINGS;
require(path.join(ROOT, 'cities.js'));
const C = window.BS_CITIES, L = window.BS_LOCATION;
const m = (a) => { const r = C.match(a); return r && r.name; };
const cases = [
  ['רחוב הרצל 12, תל אביב', 'תל אביב-יפו'], ['הרצל 12 תל-אביב-יפו', 'תל אביב-יפו'], ['דרך חברון 5 ירושלים', 'ירושלים'], ['בן גוריון 3, באר-שבע', 'באר שבע'],
  ['שדרות ירושלים 10, חולון', 'חולון'], ['רחוב ירושלים 10, חולון', 'חולון'], ['חולון, רחוב ירושלים 10', 'חולון'], ['הנשיא 4 קרית גת', 'קריית גת'], ['הנשיא 4, קריית גת', 'קריית גת'],
  ['יוסף 3, גבעת שמואל', 'גבעת שמואל'], ['הגפן 5 נצרת עילית', 'נוף הגליל'], ['הגפן 5, נצרת', 'נצרת'], ['רח׳ הגפן 5 בירושלים', 'ירושלים'], ['אלנבי 1, פתח תקוה', 'פתח תקווה'],
  ['ויצמן 7 פ"ת', 'פתח תקווה'], ['הבנים 2, מודיעין-מכבים-רעות', 'מודיעין-מכבים-רעות'], ['מודיעין עילית 3', 'מודיעין עילית'], ['הרצל 1 טירת כרמל', 'טירת כרמל'],
  ['המייסדים 4, אור יהודה', 'אור יהודה'], ['המייסדים 4, יהוד', 'יהוד-מונוסון'], ['הים 3 אילת', 'אילת'], ['ראשל"צ, הרצל 8', 'ראשון לציון'], ['כפר סבא 4430000', 'כפר סבא'],
  ['הסביונים 8, ראש העין', 'ראש העין'], ['הדקל 1, באר יעקב', 'באר יעקב'], ['הרימון 9, קריית אתא', 'קריית אתא'], ['הרימון 9 קרית אתא', 'קריית אתא']
];
for (const [addr, name] of cases) assert.strictEqual(m(addr), name, addr + ' → ' + m(addr) + ' (צפוי ' + name + ')');
for (const addr of ['רחוב ירושלים 7', 'שדרות תל אביב 3', 'Herzl 5, Tel Aviv', '', 'רחוב הגפן 5', null, undefined]) assert.strictEqual(C.match(addr), null, 'לא אמור לזהות: ' + addr);
console.log('✅ זיהוי עיר מכתובת: ' + cases.length + ' כתובות נכונות (איותים, קיצורים, אות שימוש, שם רחוב עם שם עיר) ו-7 כתובות ללא עיר נדחות');
// הטבלה: בתחומי ישראל, ללא כפילויות שם
const seen = new Set(); for (const c of C.list) { assert(L.valid(c), 'מחוץ לתחום: ' + c.name); assert(!seen.has(c.name), 'כפילות: ' + c.name); seen.add(c.name); }
console.log('✅ טבלה: ' + C.list.length + ' ישובים, כולם בתחומי ישראל, ללא כפילויות');
// מצב נוכחי
assert.strictEqual(L.current().source, 'default'); assert.strictEqual(L.lat(), 32.0853);
let r = L.initFromCustomer({ 'כתובת': 'דרך חברון 5, ירושלים' }); assert.strictEqual(r.name, 'ירושלים'); assert.strictEqual(r.source, 'address'); assert.strictEqual(L.lat(), 31.7683);
// בחירה ידנית שנשמרה בשלב 1 קודמת לכתובת
r = L.initFromCustomer({ 'כתובת': 'דרך חברון 5, ירושלים', 'נתוני צריכה מועשרים (JSON)': { location: { name: 'אילת', lat: 29.5577, lon: 34.9519, source: 'manual' } } }); assert.strictEqual(r.name, 'אילת'); assert.strictEqual(r.source, 'manual');
// מיקום שנגזר מכתובת ונשמר, והכתובת השתנתה לכזו בלי עיר: נשאר השמור. ללא כלום: ברירת מחדל
r = L.initFromCustomer({ 'כתובת': 'רחוב הגפן 5', 'נתוני צריכה מועשרים (JSON)': { location: { name: 'חיפה', lat: 32.794, lon: 34.9896, source: 'address' } } }); assert.strictEqual(r.name, 'חיפה'); assert.strictEqual(r.source, 'saved');
r = L.initFromCustomer({ 'כתובת': 'רחוב הגפן 5' }); assert.strictEqual(r.source, 'default'); assert.strictEqual(L.lat(), 32.0853);
// ערכים לא תקינים נדחים
assert.strictEqual(L.set({ lat: 'x', lon: 1 }), false); assert.strictEqual(L.set({ lat: 40, lon: 34.8 }), false); assert.strictEqual(L.set({ lat: 31.5, lon: 34.8, name: 'מותאם' }), true);
console.log('✅ מצב נוכחי: ברירת מחדל, מהכתובת, בחירה ידנית קודמת לכתובת, שמור כשאין עיר בכתובת, תחומי ישראל');
console.log('כל בדיקות הישובים עברו');
