/**
 * SPARK - שרת נתונים בגיליון Google (Google Apps Script), גרסה 3
 *
 * הגיליון הוא מאגר נתונים משותף לאפליקציות SPARK (המחשב והטלפון), דרך נקודת קצה אחת:
 *   POST {action, args, token}   (Content-Type: text/plain, כדי שהדפדפן לא ישלח בקשת preflight)
 *   GET  בדיקת חיות בלבד
 * תשובה: {ok:true, result} או {ok:false, code, error}. קוד ה-HTTP תמיד 200.
 *
 * כל לשונית נתונים מתחילה בשורת כותרות קבועה, ועמודה נמצאת לפי שם הכותרת שלה, לא לפי מיקומה.
 * עמודות שמישהו מוסיף בגיליון נשמרות כמו שהן. לכל שורה יש מזהה, נוצר, עודכן, עודכן על ידי, גרסה ונמחק.
 * עדכון כותב רק את השדות שנשלחו (השדה האחרון שנכתב גובר), ומדווח כשהגרסה שהלקוח ראה כבר לא עדכנית.
 * מחיקה מסמנת "נמחק" ולא מוחקת את השורה. ערך טקסט נכתב עם גרש מוביל, ולכן הגיליון לא הופך אותו
 * לנוסחה, למספר או לתאריך (טלפון 050... נשאר עם האפס).
 *
 * כניסה: שם משתמש וסיסמה (login) או חשבון Google (loginGoogle). הכניסה נותנת אסימון לשש שעות, ואם
 * ביקשו "לזכור את המכשיר" גם אסימון מכשיר ל-90 יום (refresh), שנשמר בגיליון רק כ-hash ואפשר לבטל.
 * תפקיד editor כותב, viewer קורא בלבד. אין מפתח שירות ואין API ב-GET.
 *
 * פריסה: Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 * הסקריפט חייב להיות מקושר לגיליון (Extensions > Apps Script מתוך הגיליון).
 * הקמה בגיליון חדש: setupV3_oneTime. מעבר מהמבנה הקודם: migrateFromV2_oneTime. ר' README.md.
 */
const API_VERSION = "3.0.0";
const SCHEMA_VERSION = 1;
const SERVICE_ = "spark-sheet-api";

// ===================== מבנה הנתונים =====================

function field_(key, header, type, opts) {
  const f = { key: key, header: header, type: type };
  if (opts)
    Object.keys(opts).forEach(function (k) {
      f[k] = opts[k];
    });
  return f;
}
const ID_RE_ = /^[A-Za-z0-9._-]{1,64}$/;
const ID_FIELD_ = field_("id", "מזהה", "id");
const META_FIELDS_ = [
  field_("createdAt", "נוצר", "meta"),
  field_("updatedAt", "עודכן", "meta"),
  field_("updatedBy", "עודכן על ידי", "meta"),
  field_("version", "גרסה", "meta"),
  field_("deleted", "נמחק", "meta"),
];
const STAGES_ = {
  lead: "ליד",
  survey: "סקר אתר",
  analysis: "ניתוח",
  design: "תכנון",
  proposal: "הצעה",
  negotiation: "משא ומתן",
  won: "נסגר",
  lost: "לא נסגר",
  installation: "התקנה",
  operation: "תפעול",
};
const JSON_MAX_ = 45000; // תא בגיליון מחזיק עד 50,000 תווים

/** הטבלאות לפי סדר התלות (לקוח לפני פרויקט, פרויקט לפני מה ששייך לו). */
const TABLES_ = {
  customers: {
    tab: "לקוחות",
    fields: [
      field_("kind", "סוג", "enum", {
        values: { individual: "פרטי", business: "עסק", nonProfit: 'מלכ"ר / מוסד' },
      }),
      field_("name", "שם", "text", { max: 200, required: true }),
      field_("contactName", "איש קשר", "text", { max: 200 }),
      field_("phone", "טלפון", "text", { max: 40 }),
      field_("email", 'דוא"ל', "text", { max: 200 }),
      field_("taxId", 'ת"ז או ח"פ', "text", { max: 20 }),
      field_("address", "כתובת", "text", { max: 300 }),
      field_("locality", "יישוב", "text", { max: 100 }),
      field_("vatReclaim", 'מקזז מע"מ', "bool"),
      field_("notes", "הערות", "text", { max: 5000 }),
      field_("legacyId", "מזהה במערכת הקודמת", "text", { max: 40 }),
    ],
  },
  projects: {
    tab: "פרויקטים",
    fields: [
      field_("customerId", "מזהה לקוח", "ref", { table: "customers", required: true }),
      field_("title", "כותרת", "text", { max: 200, required: true }),
      field_("stage", "שלב", "enum", { values: STAGES_ }),
      field_("siteName", "שם האתר", "text", { max: 200 }),
      field_("siteAddress", "כתובת האתר", "text", { max: 300 }),
      field_("siteLocality", "יישוב האתר", "text", { max: 100 }),
      field_("roofAreaM2", 'שטח גג (מ"ר)', "number", { min: 0, max: 1000000 }),
      field_("annualKwh", 'צריכה שנתית (קוט"ש)', "number", { min: 0, max: 1000000000 }),
      field_("expectedValueIls", "שווי צפוי (₪)", "number", { min: 0, max: 1000000000 }),
      field_("notes", "הערות", "text", { max: 5000 }),
      field_("legacyId", "מזהה במערכת הקודמת", "text", { max: 40 }),
    ],
  },
  designs: {
    tab: "חלופות",
    fields: [
      field_("projectId", "מזהה פרויקט", "ref", { table: "projects", required: true }),
      field_("name", "שם", "text", { max: 200, required: true }),
      field_("kind", "סוג", "enum", { values: { design: "תכנון", estimate: "הערכה" } }),
      field_("pvKwp", 'הספק סולארי (קוו"ט)', "number", { min: 0, max: 100000 }),
      field_("batteryKwh", 'אגירה (קוט"ש)', "number", { min: 0, max: 1000000 }),
      field_("annualPvKwh", 'ייצור שנתי (קוט"ש)', "number", { min: 0, max: 1000000000 }),
      field_("capexExVatIls", 'עלות לפני מע"מ (₪)', "number", { min: 0, max: 10000000000 }),
      field_("firstYearValueIls", "ערך בשנה הראשונה (₪)", "number", { min: -10000000000, max: 10000000000 }),
      field_("paybackYears", "החזר (שנים)", "number", { min: 0, max: 1000 }),
      field_("irrPct", "תשואה פנימית (%)", "number", { min: -100, max: 10000 }),
      field_("npvIls", "ערך נוכחי נקי (₪)", "number", { min: -10000000000, max: 10000000000 }),
      field_("profitIls", "רווח מצטבר (₪)", "number", { min: -10000000000, max: 10000000000 }),
      field_("horizonYears", "אופק (שנים)", "int", { min: 1, max: 100 }),
      field_("details", "פרטים (JSON)", "json"),
    ],
  },
  proposals: {
    tab: "הצעות",
    fields: [
      field_("projectId", "מזהה פרויקט", "ref", { table: "projects", required: true }),
      field_("designId", "מזהה חלופה", "ref", { table: "designs" }),
      field_("number", "מספר", "text", { max: 40 }),
      field_("revision", "גרסת הצעה", "int", { min: 1, max: 10000 }),
      field_("status", "מצב", "enum", {
        values: {
          draft: "טיוטה",
          pendingApproval: "ממתינה לאישור",
          approved: "מאושרת לשליחה",
          sent: "נשלחה",
          viewed: "נצפתה",
          signed: "נחתמה",
          declined: "נדחתה",
          superseded: "הוחלפה",
        },
      }),
      field_("netExVatIls", 'סה"כ לפני מע"מ (₪)', "number", { min: 0, max: 10000000000 }),
      field_("vatIls", 'מע"מ (₪)', "number", { min: 0, max: 10000000000 }),
      field_("totalInclVatIls", 'סה"כ כולל מע"מ (₪)', "number", { min: 0, max: 10000000000 }),
      field_("validUntil", "בתוקף עד", "date"),
      field_("signedBy", "נחתמה על ידי", "text", { max: 200 }),
      field_("signedAt", "נחתמה ב", "datetime"),
    ],
  },
  activities: {
    tab: "פעילות",
    fields: [
      field_("projectId", "מזהה פרויקט", "ref", { table: "projects", required: true }),
      field_("kind", "סוג", "enum", {
        values: { note: "הערה", call: "שיחה", meeting: "פגישה", task: "משימה", stageChange: "שינוי שלב" },
        required: true,
      }),
      field_("text", "תוכן", "text", { max: 5000, required: true }),
      field_("dueAt", "מועד", "datetime"),
      field_("doneAt", "בוצע", "datetime"),
    ],
  },
  items: {
    tab: "פריטים",
    fields: [
      field_("category", "קטגוריה", "enum", {
        required: true,
        values: {
          panel: "פאנלים",
          inverter: "ממירים",
          battery: "סוללות",
          mounting: "קונסטרוקציה",
          installation: "התקנה",
          protection: "הגנות ולוחות",
          addon: "תוספות",
          service: "שירותים",
        },
      }),
      field_("manufacturer", "יצרן", "text", { max: 200 }),
      field_("model", "דגם", "text", { max: 200, required: true }),
      field_("sku", 'מק"ט', "text", { max: 60 }),
      field_("unit", "יחידה", "enum", {
        values: {
          unit: "יחידה",
          kwp: 'קוו"ט',
          kwh: 'קוט"ש',
          m2: 'מ"ר',
          meter: "מטר",
          hour: "שעה",
          lumpSum: "סכום כולל",
        },
      }),
      field_("priceExVatIls", 'מחיר לפני מע"מ (₪)', "number", { min: 0, max: 100000000 }),
      field_("description", "תיאור", "text", { max: 2000 }),
      field_("specs", "מפרט (JSON)", "json"),
      field_("active", "פעיל", "bool"),
    ],
  },
  settings: {
    tab: "הגדרות",
    fields: [field_("value", "ערך (JSON)", "json", { required: true })],
  },
};
const TABLE_ORDER_ = ["customers", "projects", "designs", "proposals", "activities", "items", "settings"];

function allFields_(name) {
  return [ID_FIELD_].concat(TABLES_[name].fields, META_FIELDS_);
}
function tableByTab_(tab) {
  for (let i = 0; i < TABLE_ORDER_.length; i++)
    if (TABLES_[TABLE_ORDER_[i]].tab === tab) return TABLE_ORDER_[i];
  return null;
}

// ===================== תאים: כתיבה וקריאה =====================

/** גרש מוביל שומר את הערך כטקסט: לא נוסחה, לא מספר ולא תאריך. Sheets לא מחזיר את הגרש בקריאה. */
function text_(s) {
  s = String(s);
  return s === "" ? "" : "'" + s;
}

function toCell_(f, v) {
  if (v === null || v === undefined || v === "") return "";
  switch (f.type) {
    case "number":
    case "int":
      return v;
    case "bool":
      return v ? "כן" : "לא";
    case "enum":
      return text_(f.values[v]);
    case "json":
      return text_(JSON.stringify(v));
    case "meta":
      if (f.key === "version") return v;
      if (f.key === "deleted") return v ? "כן" : "";
      return text_(v);
    default:
      return text_(v); // text, id, ref, date, datetime
  }
}

function isoDate_(d) {
  return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd");
}

/** ערך מהגיליון, גם כשאדם הקליד אותו ביד (מספר עם פסיקים וסימן ₪, "כן", תאריך כתאריך). */
function fromCell_(f, raw) {
  if (raw === "" || raw === null || raw === undefined) return null;
  switch (f.type) {
    case "number":
    case "int": {
      if (typeof raw === "number") return isFinite(raw) ? raw : null;
      const s = String(raw).replace(/[^\d.\-]/g, "");
      if (!s || s === "-" || s === ".") return null;
      const n = Number(s);
      return isFinite(n) ? n : null;
    }
    case "bool": {
      if (raw === true || raw === false) return raw;
      const s = String(raw).trim().toLowerCase();
      if (["כן", "true", "yes", "1", "v", "✓"].indexOf(s) !== -1) return true;
      if (["לא", "false", "no", "0"].indexOf(s) !== -1) return false;
      return null;
    }
    case "enum": {
      const s = String(raw).trim();
      if (Object.prototype.hasOwnProperty.call(f.values, s)) return s;
      const keys = Object.keys(f.values);
      for (let i = 0; i < keys.length; i++) if (f.values[keys[i]] === s) return keys[i];
      return null;
    }
    case "json":
      try {
        return JSON.parse(String(raw));
      } catch (e) {
        return null;
      }
    case "date":
      return raw instanceof Date ? isoDate_(raw) : String(raw).trim();
    case "meta":
      if (f.key === "version") return typeof raw === "number" ? raw : Number(raw) || 0;
      if (f.key === "deleted") return String(raw).trim() === "כן" || raw === true;
      return raw instanceof Date ? raw.toISOString() : String(raw).trim();
    default:
      return raw instanceof Date ? raw.toISOString() : String(raw).trim();
  }
}

function apiError_(code, message, details) {
  const e = new Error(message);
  e.apiCode = code;
  if (details) e.details = details;
  return e;
}

/** בודק ערך שהגיע מלקוח ומחזיר אותו מנורמל, או זורק שגיאה עם הקוד. */
function checkValue_(f, v) {
  if (v === null || v === undefined || v === "") return null;
  const bad = function (code) {
    throw apiError_(code || "invalid_value", "ערך לא תקין בשדה " + f.key, { field: f.key });
  };
  switch (f.type) {
    case "text": {
      if (typeof v !== "string") bad();
      const s = v.trim();
      if (s.length > (f.max || 1000)) bad("too_long");
      return s || null;
    }
    case "id":
    case "ref":
      if (typeof v !== "string" || !ID_RE_.test(v)) bad();
      return v;
    case "number":
    case "int":
      if (typeof v !== "number" || !isFinite(v)) bad();
      if (f.type === "int" && Math.floor(v) !== v) bad();
      if ((f.min !== undefined && v < f.min) || (f.max !== undefined && v > f.max)) bad("out_of_range");
      return v;
    case "bool":
      if (typeof v !== "boolean") bad();
      return v;
    case "enum":
      if (typeof v !== "string" || !Object.prototype.hasOwnProperty.call(f.values, v)) bad();
      return v;
    case "date":
      if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) bad();
      return v;
    case "datetime": {
      if (typeof v !== "string" || isNaN(Date.parse(v))) bad();
      return new Date(v).toISOString();
    }
    case "json": {
      if (typeof v !== "object") bad();
      if (JSON.stringify(v).length > JSON_MAX_) bad("too_long");
      return v;
    }
    default:
      return bad();
  }
}

// ===================== לשוניות =====================

function spreadsheet_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

/** הלשונית של הטבלה, עם כל הכותרות שלה. כותרת חסרה נוספת בסוף; עמודות אחרות לא זזות. */
function ensureTab_(name) {
  const ss = spreadsheet_();
  const t = TABLES_[name];
  let sh = ss.getSheetByName(t.tab);
  const headers = allFields_(name).map(function (f) {
    return f.header;
  });
  if (!sh) {
    sh = ss.insertSheet(t.tab);
    sh.getRange(1, 1, 1, headers.length).setValues([headers.map(text_)]);
    sh.setFrozenRows(1);
    return sh;
  }
  const existing =
    sh.getLastColumn() > 0
      ? sh
          .getRange(1, 1, 1, sh.getLastColumn())
          .getValues()[0]
          .map(function (h) {
            return String(h).trim();
          })
      : [];
  const missing = headers.filter(function (h) {
    return existing.indexOf(h) === -1;
  });
  if (missing.length) sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing.map(text_)]);
  return sh;
}

/** מיקום כל שדה (מבוסס 0) לפי שורת הכותרות; שדה בלי עמודה מקבל -1. */
function layout_(sh, name) {
  const width = sh.getLastColumn();
  const headers =
    width > 0
      ? sh
          .getRange(1, 1, 1, width)
          .getValues()[0]
          .map(function (h) {
            return String(h).trim();
          })
      : [];
  const col = {};
  allFields_(name).forEach(function (f) {
    col[f.key] = headers.indexOf(f.header);
  });
  return { col: col, width: width };
}

function rowToObject_(name, L, values) {
  const o = {};
  allFields_(name).forEach(function (f) {
    const c = L.col[f.key];
    o[f.key] = c === -1 ? null : fromCell_(f, values[c]);
  });
  if (!o.version) o.version = 0;
  o.deleted = !!o.deleted;
  return o;
}

/** כל השורות של טבלה, כאובייקטים (שורה בלי מזהה לא נכללת: עוד לא נשמרה דרך האפליקציה או onEdit). */
function readTable_(name) {
  const sh = spreadsheet_().getSheetByName(TABLES_[name].tab);
  if (!sh || sh.getLastRow() < 2) return [];
  const L = layout_(sh, name);
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, L.width).getValues();
  return values
    .map(function (v) {
      return rowToObject_(name, L, v);
    })
    .filter(function (o) {
      return !!o.id;
    });
}

/** רצפים של עמודות שלנו (מבוסס 0), כדי לכתוב רק אותן ולא לגעת בעמודות שמשתמש הוסיף. */
function runs_(name, L) {
  const cols = allFields_(name)
    .map(function (f) {
      return L.col[f.key];
    })
    .filter(function (c) {
      return c >= 0;
    })
    .sort(function (a, b) {
      return a - b;
    });
  const out = [];
  cols.forEach(function (c) {
    const last = out[out.length - 1];
    if (last && last.end === c - 1) last.end = c;
    else out.push({ start: c, end: c });
  });
  return out;
}

function cellsOf_(name, L, obj) {
  const byCol = {};
  allFields_(name).forEach(function (f) {
    const c = L.col[f.key];
    if (c >= 0) byCol[c] = toCell_(f, obj[f.key]);
  });
  return byCol;
}

/** כותב שורות (מבוסס 2 = השורה הראשונה אחרי הכותרות) בקבוצות רציפות, רק בעמודות שלנו. */
function writeRows_(sh, name, L, rowsByNumber) {
  const numbers = Object.keys(rowsByNumber)
    .map(Number)
    .sort(function (a, b) {
      return a - b;
    });
  if (!numbers.length) return;
  const runs = runs_(name, L);
  const groups = [];
  numbers.forEach(function (n) {
    const g = groups[groups.length - 1];
    if (g && g.last === n - 1) {
      g.rows.push(n);
      g.last = n;
    } else groups.push({ first: n, last: n, rows: [n] });
  });
  groups.forEach(function (g) {
    const cells = g.rows.map(function (n) {
      return cellsOf_(name, L, rowsByNumber[n]);
    });
    runs.forEach(function (r) {
      const block = cells.map(function (byCol) {
        const row = [];
        for (let c = r.start; c <= r.end; c++) row.push(byCol[c] === undefined ? "" : byCol[c]);
        return row;
      });
      sh.getRange(g.first, r.start + 1, block.length, r.end - r.start + 1).setValues(block);
    });
  });
}

// ===================== פעולות נתונים =====================

function schema_() {
  const tables = {};
  TABLE_ORDER_.forEach(function (n) {
    tables[n] = {
      tab: TABLES_[n].tab,
      fields: allFields_(n).map(function (f) {
        const o = { key: f.key, header: f.header, type: f.type };
        if (f.values) o.values = f.values;
        if (f.required) o.required = true;
        if (f.table) o.table = f.table;
        return o;
      }),
    };
  });
  return { api: API_VERSION, schema: SCHEMA_VERSION, tables: tables };
}

/** שורות שהשתנו מאז `since` (כולל שורות שנמחקו), וזמן השרת לבקשה הבאה. בלי since: הכל. */
function pull_(auth, req) {
  req = req || {};
  const since =
    typeof req.since === "string" && !isNaN(Date.parse(req.since)) ? new Date(req.since).toISOString() : null;
  const names = Array.isArray(req.tables) && req.tables.length ? req.tables : TABLE_ORDER_;
  const serverTime = new Date().toISOString();
  const tables = {};
  names.forEach(function (n) {
    if (!TABLES_[n]) throw apiError_("unknown_table", "טבלה לא מוכרת: " + n);
    tables[n] = readTable_(n).filter(function (r) {
      return !since || (r.updatedAt && r.updatedAt >= since);
    });
  });
  return { serverTime: serverTime, tables: tables };
}

/** מזהים קיימים (שלא נמחקו) בטבלה, לבדיקת הפניות. */
function liveIds_(name) {
  const out = {};
  readTable_(name).forEach(function (r) {
    if (!r.deleted) out[r.id] = true;
  });
  return out;
}

/**
 * יצירה ועדכון: {table, rows:[{id?, baseVersion?, ...שדות}]}. שורה חדשה צריכה את כל שדות החובה;
 * עדכון כותב רק את השדות שנשלחו. baseVersion הוא הגרסה שהלקוח ראה: כשהשורה השתנתה מאז, השינוי
 * עדיין נכתב (השדה האחרון גובר) והתוצאה מסומנת stale, כדי שהלקוח יקרא את השורה מחדש.
 */
function upsert_(auth, req) {
  req = req || {};
  const name = req.table;
  if (!TABLES_[name]) throw apiError_("unknown_table", "טבלה לא מוכרת: " + name);
  const rows = req.rows;
  if (!Array.isArray(rows) || !rows.length) throw apiError_("bad_request", "אין שורות לשמירה");
  if (rows.length > 500) throw apiError_("too_many_rows", "עד 500 שורות בבקשה");
  const fields = TABLES_[name].fields;
  const known = {};
  fields.forEach(function (f) {
    known[f.key] = f;
  });

  const sh = ensureTab_(name);
  const L = layout_(sh, name);
  const lastRow = sh.getLastRow();
  const values = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, L.width).getValues() : [];
  const rowOf = {};
  values.forEach(function (v, i) {
    const id = L.col.id >= 0 ? String(v[L.col.id] || "").trim() : "";
    if (id) rowOf[id] = i + 2;
  });
  const refs = {};
  const refIds = function (table) {
    if (!refs[table]) refs[table] = liveIds_(table);
    return refs[table];
  };

  const now = new Date().toISOString();
  const results = [];
  const writes = {};
  let next = Math.max(lastRow, 1) + 1;
  rows.forEach(function (input) {
    try {
      if (!input || typeof input !== "object") throw apiError_("bad_request", "שורה לא תקינה");
      const id =
        input.id === undefined || input.id === null ? Utilities.getUuid() : checkValue_(ID_FIELD_, input.id);
      Object.keys(input).forEach(function (k) {
        if (k !== "id" && k !== "baseVersion" && !known[k])
          throw apiError_("unknown_field", "שדה לא מוכר: " + k, { field: k });
      });
      const changes = {};
      fields.forEach(function (f) {
        if (!Object.prototype.hasOwnProperty.call(input, f.key)) return;
        const v = checkValue_(f, input[f.key]);
        if (f.type === "ref" && v !== null && !refIds(f.table)[v])
          throw apiError_("ref_not_found", "לא נמצא " + f.table + " עם המזהה " + v, { field: f.key });
        changes[f.key] = v;
      });
      const at = rowOf[id];
      if (at) {
        // the same id twice in one request: the second change builds on the first
        const current = writes[at] || rowToObject_(name, L, values[at - 2]);
        if (current.deleted) throw apiError_("deleted", "השורה נמחקה");
        fields.forEach(function (f) {
          if (f.required && Object.prototype.hasOwnProperty.call(changes, f.key) && changes[f.key] === null)
            throw apiError_("required", "שדה חובה: " + f.key, { field: f.key });
        });
        const stale = typeof input.baseVersion === "number" && input.baseVersion !== current.version;
        Object.keys(changes).forEach(function (k) {
          current[k] = changes[k];
        });
        current.version = (current.version || 0) + 1;
        current.updatedAt = now;
        current.updatedBy = auth.username;
        if (!current.createdAt) current.createdAt = now;
        writes[at] = current;
        results.push({ id: id, status: "updated", version: current.version, stale: stale });
      } else {
        if (typeof input.baseVersion === "number" && input.baseVersion > 0)
          throw apiError_("not_found", "השורה לא נמצאה בגיליון");
        fields.forEach(function (f) {
          if (f.required && (changes[f.key] === null || changes[f.key] === undefined))
            throw apiError_("required", "שדה חובה: " + f.key, { field: f.key });
        });
        const row = {
          id: id,
          createdAt: now,
          updatedAt: now,
          updatedBy: auth.username,
          version: 1,
          deleted: false,
        };
        fields.forEach(function (f) {
          row[f.key] = Object.prototype.hasOwnProperty.call(changes, f.key) ? changes[f.key] : null;
        });
        rowOf[id] = next;
        writes[next] = row;
        next++;
        results.push({ id: id, status: "created", version: 1, stale: false });
      }
    } catch (err) {
      if (!err.apiCode) throw err;
      results.push({
        id: input && typeof input.id === "string" ? input.id : null,
        status: "error",
        code: err.apiCode,
        error: err.message,
        field: err.details ? err.details.field : undefined,
      });
    }
  });
  writeRows_(sh, name, L, writes);
  log_(auth.username, name, results);
  return { serverTime: now, results: results };
}

/** מחיקה רכה: {table, ids:[...]}; השורה נשארת עם "נמחק" כדי שמכשירים אחרים יידעו. */
function remove_(auth, req) {
  req = req || {};
  const name = req.table;
  if (!TABLES_[name]) throw apiError_("unknown_table", "טבלה לא מוכרת: " + name);
  if (!Array.isArray(req.ids) || !req.ids.length || req.ids.length > 500)
    throw apiError_("bad_request", "מזהים לא תקינים");
  const sh = ensureTab_(name);
  const L = layout_(sh, name);
  const lastRow = sh.getLastRow();
  const values = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, L.width).getValues() : [];
  const now = new Date().toISOString();
  const results = [];
  const writes = {};
  req.ids.forEach(function (id) {
    let at = -1;
    for (let i = 0; i < values.length; i++)
      if (L.col.id >= 0 && String(values[i][L.col.id]).trim() === String(id)) {
        at = i + 2;
        break;
      }
    if (at === -1) {
      results.push({ id: id, status: "error", code: "not_found", error: "השורה לא נמצאה" });
      return;
    }
    const row = rowToObject_(name, L, values[at - 2]);
    if (row.deleted) {
      results.push({ id: id, status: "deleted", version: row.version });
      return;
    }
    row.deleted = true;
    row.version = (row.version || 0) + 1;
    row.updatedAt = now;
    row.updatedBy = auth.username;
    writes[at] = row;
    results.push({ id: id, status: "deleted", version: row.version });
  });
  writeRows_(sh, name, L, writes);
  log_(auth.username, name, results);
  return { serverTime: now, results: results };
}

const LOG_TAB_ = "יומן";
const LOG_MAX_ROWS_ = 20000;
function log_(username, table, results) {
  const done = results.filter(function (r) {
    return r.status !== "error";
  });
  if (!done.length) return;
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(LOG_TAB_);
  if (!sh) {
    sh = ss.insertSheet(LOG_TAB_);
    sh.getRange(1, 1, 1, 6).setValues([["זמן", "משתמש", "טבלה", "מזהה", "פעולה", "גרסה"].map(text_)]);
    sh.setFrozenRows(1);
  }
  const now = new Date().toISOString();
  const rows = done.map(function (r) {
    return [text_(now), text_(username), text_(table), text_(r.id), text_(r.status), r.version || ""];
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 6).setValues(rows);
  if (sh.getLastRow() > LOG_MAX_ROWS_) sh.deleteRows(2, sh.getLastRow() - LOG_MAX_ROWS_);
}

// ===================== נתב הבקשות =====================

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** GET: בדיקת חיות בלבד. */
function doGet() {
  return jsonResponse_({
    ok: true,
    result: { service: SERVICE_, version: API_VERSION, schema: SCHEMA_VERSION },
  });
}

const WRITE_ACTIONS_ = { upsert: upsert_, remove: remove_ };
const MAX_REQUEST_CHARS_ = 5 * 1024 * 1024;

/** POST: {action, args:[...], token}. */
function doPost(e) {
  let req;
  try {
    const body = e && e.postData ? String(e.postData.contents || "") : "";
    if (body.length > MAX_REQUEST_CHARS_)
      return jsonResponse_({ ok: false, code: "too_large", error: "הבקשה גדולה מדי" });
    req = JSON.parse(body);
  } catch (err) {
    return jsonResponse_({ ok: false, code: "bad_request", error: "גוף הבקשה אינו JSON תקין" });
  }
  if (!req || typeof req.action !== "string")
    return jsonResponse_({ ok: false, code: "bad_request", error: "חסרה פעולה" });
  const args = Array.isArray(req.args) ? req.args : [];
  try {
    switch (req.action) {
      case "ping":
        return jsonResponse_({
          ok: true,
          result: {
            service: SERVICE_,
            version: API_VERSION,
            schema: SCHEMA_VERSION,
            time: new Date().toISOString(),
            login: { password: true, google: !!googleClientId_() },
          },
        });
      case "login":
        return jsonResponse_(authLogin_(args[0], args[1], args[2]));
      case "loginGoogle":
        return jsonResponse_(authLoginGoogle_(args[0], args[1]));
      case "refresh":
        return jsonResponse_(authRefresh_(args[0]));
    }
    const auth = authenticate_(req);
    if (!auth.ok) return jsonResponse_(auth);
    if (req.action === "logout") {
      if (req.token) cache_().remove("sess:" + req.token);
      if (typeof args[0] === "string") revokeDevice_(args[0], auth.username);
      return jsonResponse_({ ok: true, result: null });
    }
    if (req.action === "whoami")
      return jsonResponse_({
        ok: true,
        result: { username: auth.username, role: auth.role, method: auth.method },
      });
    if (req.action === "schema") return jsonResponse_({ ok: true, result: schema_() });
    if (req.action === "pull") return jsonResponse_({ ok: true, result: pull_(auth, args[0]) });
    const write = WRITE_ACTIONS_[req.action];
    if (!write)
      return jsonResponse_({ ok: false, code: "unknown_action", error: "פעולה לא מוכרת: " + req.action });
    if (auth.role !== "editor")
      return jsonResponse_({
        ok: false,
        code: "forbidden",
        error: 'למשתמש "צפייה בלבד" אין הרשאה לשנות נתונים',
      });
    const lock = LockService.getScriptLock();
    try {
      lock.waitLock(20000);
    } catch (err) {
      return jsonResponse_({
        ok: false,
        code: "busy",
        error: "הגיליון עסוק בכתיבה אחרת. אפשר לנסות שוב בעוד רגע.",
      });
    }
    try {
      return jsonResponse_({ ok: true, result: write(auth, args[0]) });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    if (err && err.apiCode)
      return jsonResponse_({
        ok: false,
        code: err.apiCode,
        error: err.message,
        details: err.details || null,
      });
    return jsonResponse_({
      ok: false,
      code: "server_error",
      error: String(err && err.message ? err.message : err),
    });
  }
}

// ===================== כניסה והרשאות =====================

const AUTH_ = {
  SHEET: "משתמשים",
  ROUNDS: 100,
  SESSION_TTL_S: 21600,
  MAX_FAILS: 5,
  LOCK_S: 900,
  MIN_PASSWORD: 10,
  USERS_CACHE_S: 60,
  DEVICE_DAYS: 90,
};
const USER_HEADERS_ = ["שם משתמש", "אימייל Google", "תפקיד", "salt", "hash", "פעיל", "נוצר"];
const DEVICE_TAB_ = "מכשירים";
const DEVICE_HEADERS_ = ["מזהה", "שם משתמש", "מכשיר", "hash", "נוצר", "נראה לאחרונה", "בתוקף עד", "בוטל"];

function cache_() {
  return CacheService.getScriptCache();
}
function authFail_(code, error) {
  return { ok: false, code: code, error: error };
}
function props_() {
  return PropertiesService.getScriptProperties();
}

/**
 * "פלפל" סודי בצד השרת: גם מי שרואה את גיליון המשתמשים לא מנחש סיסמאות בלעדיו. נשמר ב-Script Properties.
 * SPARK_AUTH_PEPPER, ואם הגיליון הגיע מהגרסה הקודמת: BS_AUTH_PEPPER, כדי שהסיסמאות הקיימות ימשיכו לעבוד.
 */
function pepper_() {
  const props = props_();
  let p = props.getProperty("SPARK_AUTH_PEPPER") || props.getProperty("BS_AUTH_PEPPER");
  if (!p) {
    p = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty("SPARK_AUTH_PEPPER", p);
  }
  return p;
}
function googleClientId_() {
  const props = props_();
  return props.getProperty("SPARK_GOOGLE_CLIENT_ID") || props.getProperty("BS_GOOGLE_CLIENT_ID");
}

/** HMAC-SHA256 עם salt ופלפל, ROUNDS סבבים (ל-Apps Script אין bcrypt או PBKDF2). זהה לגרסה הקודמת. */
function hashPassword_(password, salt) {
  const key = pepper_() + ":" + salt;
  let d = Utilities.base64Encode(Utilities.computeHmacSha256Signature(String(password), key));
  for (let i = 1; i < AUTH_.ROUNDS; i++)
    d = Utilities.base64Encode(Utilities.computeHmacSha256Signature(d, key));
  return d;
}
function safeEqual_(a, b) {
  a = String(a);
  b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function usersSheet_(create) {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(AUTH_.SHEET);
  if (!sh && create) {
    sh = ss.insertSheet(AUTH_.SHEET);
    sh.getRange(1, 1, 1, USER_HEADERS_.length).setValues([USER_HEADERS_.map(text_)]);
  }
  return sh;
}
function readUsers_() {
  const sh = usersSheet_(false);
  if (!sh || sh.getLastRow() < 2) return [];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, USER_HEADERS_.length).getValues();
  return rows
    .map(function (r, i) {
      return {
        row: i + 2,
        username: String(r[0] || "").trim(),
        email: String(r[1] || "")
          .trim()
          .toLowerCase(),
        role: String(r[2] || "viewer").trim(),
        salt: String(r[3] || ""),
        hash: String(r[4] || ""),
        active: String(r[5] || "").trim() !== "לא",
      };
    })
    .filter(function (u) {
      return u.username;
    });
}
/** תקציר משתמשים במטמון של דקה: ביטול משתמש או שינוי תפקיד נכנסים לתוקף תוך דקה. */
function usersSummary_() {
  const raw = cache_().get("users:v1");
  if (raw) return JSON.parse(raw);
  const out = {};
  readUsers_().forEach(function (u) {
    out[u.username.toLowerCase()] = { role: u.role, active: u.active };
  });
  cache_().put("users:v1", JSON.stringify(out), AUTH_.USERS_CACHE_S);
  return out;
}
function findUser_(username, email) {
  const u = String(username || "")
      .trim()
      .toLowerCase(),
    e = String(email || "")
      .trim()
      .toLowerCase();
  return (
    readUsers_().filter(function (x) {
      return (u && x.username.toLowerCase() === u) || (e && x.email && x.email === e);
    })[0] || null
  );
}

/** יצירה או עדכון משתמש (נקראת מ-addUser_oneTime). סיסמה ריקה ואימייל: כניסה עם Google בלבד. */
function upsertUser_(username, password, email, role) {
  username = String(username || "").trim();
  email = String(email || "")
    .trim()
    .toLowerCase();
  password = String(password || "");
  if (!/^[A-Za-z0-9֐-׿._@-]{3,40}$/.test(username))
    throw new Error("שם משתמש: 3-40 תווים (אותיות, ספרות, נקודה, קו תחתון, מקף), בלי רווחים");
  if (["editor", "viewer"].indexOf(role) === -1) throw new Error("תפקיד חייב להיות 'editor' או 'viewer'");
  if (!password && !email) throw new Error("יש להזין סיסמה, אימייל Google, או שניהם");
  if (password && password.length < AUTH_.MIN_PASSWORD)
    throw new Error("סיסמה: לפחות " + AUTH_.MIN_PASSWORD + " תווים");
  const existing = findUser_(username, "");
  const sh = usersSheet_(true);
  const salt = password ? Utilities.getUuid() : existing ? existing.salt : "";
  const hash = password ? hashPassword_(password, salt) : existing ? existing.hash : "";
  const rowVals = [
    text_(username),
    text_(email || (existing ? existing.email : "")),
    text_(role),
    text_(salt),
    text_(hash),
    "כן",
    existing ? "" : text_(new Date().toISOString()),
  ];
  if (existing) {
    rowVals[6] = text_(String(sh.getRange(existing.row, 7).getValue() || ""));
    sh.getRange(existing.row, 1, 1, USER_HEADERS_.length).setValues([rowVals]);
  } else sh.getRange(sh.getLastRow() + 1, 1, 1, USER_HEADERS_.length).setValues([rowVals]);
  cache_().remove("users:v1");
  return { username: username, role: role, created: !existing };
}
function deactivateUser_(username) {
  const u = findUser_(username, "");
  if (!u) throw new Error("משתמש לא נמצא: " + username);
  usersSheet_(false).getRange(u.row, 6).setValue("לא");
  cache_().remove("users:v1");
}

// --- ניסיונות כושלים ---
function failKey_(u) {
  return "fail:" + String(u).toLowerCase();
}
function isLocked_(u) {
  return parseInt(cache_().get(failKey_(u)) || "0", 10) >= AUTH_.MAX_FAILS;
}
function recordFail_(u) {
  const n = parseInt(cache_().get(failKey_(u)) || "0", 10) + 1;
  cache_().put(failKey_(u), String(n), AUTH_.LOCK_S);
}
function clearFails_(u) {
  cache_().remove(failKey_(u));
}

// --- אסימונים ---
function newSession_(user, method) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  cache_().put(
    "sess:" + token,
    JSON.stringify({ u: user.username, r: user.role, m: method }),
    AUTH_.SESSION_TTL_S,
  );
  return token;
}
function getSession_(token) {
  if (typeof token !== "string" || token.length < 32) return null;
  const raw = cache_().get("sess:" + token);
  if (!raw) return null;
  const s = JSON.parse(raw);
  const live = usersSummary_()[String(s.u).toLowerCase()];
  if (!live || !live.active) return null; // משתמש שבוטל: האסימון חדל לעבוד
  return { username: s.u, role: live.role, method: s.m }; // התפקיד תמיד מהגיליון
}
function sessionResult_(user, method) {
  return {
    token: newSession_(user, method),
    username: user.username,
    role: user.role,
    method: method,
    expiresInSec: AUTH_.SESSION_TTL_S,
  };
}
function authenticate_(req) {
  const s = getSession_(req.token);
  return s
    ? { ok: true, role: s.role, username: s.username, method: s.method }
    : authFail_(
        req.token ? "session_expired" : "unauthorized",
        req.token ? "פג תוקף ההתחברות. יש להיכנס מחדש." : "נדרשת התחברות",
      );
}

// --- מכשירים שזוכרים את הכניסה ---
function devicesSheet_(create) {
  const ss = spreadsheet_();
  let sh = ss.getSheetByName(DEVICE_TAB_);
  if (!sh && create) {
    sh = ss.insertSheet(DEVICE_TAB_);
    sh.getRange(1, 1, 1, DEVICE_HEADERS_.length).setValues([DEVICE_HEADERS_.map(text_)]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function deviceHash_(id, secret) {
  return Utilities.base64Encode(
    Utilities.computeHmacSha256Signature(String(secret), pepper_() + ":device:" + id),
  );
}
function readDevices_() {
  const sh = devicesSheet_(false);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh
    .getRange(2, 1, sh.getLastRow() - 1, DEVICE_HEADERS_.length)
    .getValues()
    .map(function (r, i) {
      return {
        row: i + 2,
        id: String(r[0] || "").trim(),
        username: String(r[1] || "").trim(),
        hash: String(r[3] || ""),
        until: r[6] instanceof Date ? r[6].toISOString() : String(r[6] || ""),
        revoked: String(r[7] || "").trim() === "כן",
      };
    });
}
function newDevice_(username, name) {
  const sh = devicesSheet_(true);
  const id = Utilities.getUuid();
  const secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  const now = new Date();
  const until = new Date(now.getTime() + AUTH_.DEVICE_DAYS * 86400000);
  const label =
    String(name || "")
      .trim()
      .slice(0, 100) || "מכשיר";
  sh.getRange(sh.getLastRow() + 1, 1, 1, DEVICE_HEADERS_.length).setValues([
    [
      text_(id),
      text_(username),
      text_(label),
      text_(deviceHash_(id, secret)),
      text_(now.toISOString()),
      text_(now.toISOString()),
      text_(until.toISOString()),
      "",
    ],
  ]);
  return id + "." + secret;
}
function revokeDevice_(deviceToken, username) {
  const id = String(deviceToken).split(".")[0];
  readDevices_().forEach(function (d) {
    if (d.id === id && d.username.toLowerCase() === String(username).toLowerCase())
      devicesSheet_(false).getRange(d.row, 8).setValue("כן");
  });
}

/** כניסה בשם משתמש וסיסמה. זמן התגובה וההודעה זהים למשתמש לא קיים ולסיסמה שגויה. */
function authLogin_(username, password, device) {
  username = String(username || "").trim();
  password = String(password || "");
  if (!username || !password) return authFail_("bad_credentials", "יש להזין שם משתמש וסיסמה");
  if (isLocked_(username)) return authFail_("locked", "יותר מדי ניסיונות כושלים. נסו שוב בעוד כ-15 דקות.");
  const user = findUser_(username, "");
  const computed = hashPassword_(password, user && user.salt ? user.salt : "no-such-user-salt");
  const ok = !!(user && user.active && user.hash && safeEqual_(computed, user.hash));
  if (!ok) {
    recordFail_(username);
    return authFail_("bad_credentials", "שם משתמש או סיסמה שגויים");
  }
  clearFails_(username);
  const result = sessionResult_(user, "password");
  if (device && device.remember === true) result.deviceToken = newDevice_(user.username, device.name);
  return { ok: true, result: result };
}
/** כניסה עם Google: אימות ה-ID token מול Google, הלקוח (aud), התוקף והאימייל, והתאמה לרשימת המשתמשים. */
function authLoginGoogle_(idToken, device) {
  const clientId = googleClientId_();
  if (!clientId)
    return authFail_("google_not_configured", "כניסה עם Google לא הוגדרה בשרת (setGoogleClientId_oneTime)");
  if (typeof idToken !== "string" || idToken.length < 20 || idToken.length > 4000)
    return authFail_("bad_credentials", "אסימון Google לא תקין");
  let info;
  try {
    const resp = UrlFetchApp.fetch(
      "https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken),
      { muteHttpExceptions: true },
    );
    if (resp.getResponseCode() !== 200) return authFail_("bad_credentials", "אסימון Google לא תקף");
    info = JSON.parse(resp.getContentText());
  } catch (err) {
    return authFail_("bad_credentials", "אימות מול Google נכשל");
  }
  if (info.aud !== clientId) return authFail_("bad_credentials", "האסימון אינו מיועד לאפליקציה הזו");
  if (["accounts.google.com", "https://accounts.google.com"].indexOf(info.iss) === -1)
    return authFail_("bad_credentials", "מנפיק האסימון לא תקין");
  if (String(info.email_verified) !== "true")
    return authFail_("bad_credentials", "האימייל בחשבון Google לא מאומת");
  if (Number(info.exp) * 1000 < Date.now()) return authFail_("bad_credentials", "פג תוקף האסימון");
  const user = findUser_("", info.email);
  if (!user || !user.active)
    return authFail_("not_authorized", "החשבון " + info.email + " אינו מורשה במערכת");
  const result = sessionResult_(user, "google");
  if (device && device.remember === true) result.deviceToken = newDevice_(user.username, device.name);
  return { ok: true, result: result };
}
/** אסימון חדש לשש שעות, ממכשיר שזוכר את הכניסה. */
function authRefresh_(deviceToken) {
  const fail = function () {
    return authFail_("device_expired", "יש להיכנס שוב עם שם משתמש וסיסמה.");
  };
  if (typeof deviceToken !== "string" || deviceToken.length > 200) return fail();
  const parts = deviceToken.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return fail();
  if (isLocked_("device:" + parts[0]))
    return authFail_("locked", "יותר מדי ניסיונות כושלים. נסו שוב בעוד כ-15 דקות.");
  const d = readDevices_().filter(function (x) {
    return x.id === parts[0];
  })[0];
  const valid = !!(
    d &&
    !d.revoked &&
    Date.parse(d.until) > Date.now() &&
    safeEqual_(deviceHash_(parts[0], parts[1]), d.hash)
  );
  if (!valid) {
    recordFail_("device:" + parts[0]);
    return fail();
  }
  const live = usersSummary_()[d.username.toLowerCase()];
  if (!live || !live.active) return fail();
  devicesSheet_(false).getRange(d.row, 6).setValue(text_(new Date().toISOString()));
  return { ok: true, result: sessionResult_({ username: d.username, role: live.role }, "device") };
}

// ===================== עריכה ידנית בגיליון =====================

/**
 * טריגר פשוט: עריכה ביד בלשונית נתונים מעדכנת את "עודכן" ואת "גרסה", כדי שהאפליקציות יראו אותה בסנכרון.
 * שורה חדשה שהוקלדה ביד מקבלת מזהה. עריכה של עמודות המערכת עצמן לא נחשבת שינוי.
 */
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    const sh = e.range.getSheet();
    const name = tableByTab_(sh.getName());
    if (!name) return;
    const first = Math.max(2, e.range.getRow());
    const last = e.range.getRow() + e.range.getNumRows() - 1;
    if (last < 2) return;
    const L = layout_(sh, name);
    const metaCols = [
      L.col.id,
      L.col.createdAt,
      L.col.updatedAt,
      L.col.updatedBy,
      L.col.version,
      L.col.deleted,
    ];
    let dataEdited = false;
    for (let c = e.range.getColumn(); c < e.range.getColumn() + e.range.getNumColumns(); c++)
      if (metaCols.indexOf(c - 1) === -1) dataEdited = true;
    if (!dataEdited || L.col.id < 0 || L.col.version < 0 || L.col.updatedAt < 0) return;
    const now = new Date().toISOString();
    const values = sh.getRange(first, 1, last - first + 1, L.width).getValues();
    values.forEach(function (v, i) {
      if (
        v.every(function (x) {
          return x === "" || x === null;
        })
      )
        return;
      const r = first + i;
      if (!String(v[L.col.id] || "").trim()) {
        sh.getRange(r, L.col.id + 1).setValue(text_(Utilities.getUuid()));
        if (L.col.createdAt >= 0) sh.getRange(r, L.col.createdAt + 1).setValue(text_(now));
      }
      sh.getRange(r, L.col.version + 1).setValue((Number(v[L.col.version]) || 0) + 1);
      sh.getRange(r, L.col.updatedAt + 1).setValue(text_(now));
      if (L.col.updatedBy >= 0) sh.getRange(r, L.col.updatedBy + 1).setValue(text_("עריכה בגיליון"));
    });
  } catch (err) {
    // עריכה ידנית לא נכשלת בגלל הטריגר
  }
}

// ===================== הקמה, מעבר וניהול (מריצים מעורך ה-Apps Script) =====================

/** יוצר את כל הלשוניות עם הכותרות, ומוחק את מפתחות השירות של הגרסה הקודמת. בטוח להריץ שוב. */
function setupV3_oneTime() {
  TABLE_ORDER_.forEach(function (n) {
    ensureTab_(n).setFrozenRows(1);
  });
  usersSheet_(true);
  devicesSheet_(true);
  const props = props_();
  ["BS_API_KEY", "MOBILE_API_KEY"].forEach(function (k) {
    if (props.getProperty(k)) props.deleteProperty(k);
  });
  Logger.log("המבנה מוכן (גרסה " + API_VERSION + "). מפתחות שירות ישנים, אם היו, נמחקו.");
}

const OLD_TABS_ = ["לקוחות ופרוייקטים", "מחירון", "הגדרות", "הגדרות מערכת", "פירוט הצעת מחיר"];
const OLD_PREFIX_ = "ישן - ";
const REPORT_TAB_ = "דוח מעבר";

/** טלפון ישראלי שהגיליון הישן הפך למספר ואיבד את האפס המוביל (505333115 → 0505333115). */
function fixPhone_(raw) {
  let s = String(raw === null || raw === undefined ? "" : raw).trim();
  if (!s) return null;
  const digits = s.replace(/\D/g, "");
  if (
    digits === s &&
    ((digits.length === 9 && digits.charAt(0) === "5") ||
      (digits.length === 8 && "234689".indexOf(digits.charAt(0)) !== -1))
  )
    s = "0" + digits;
  return s.slice(0, 40);
}
function num_(raw) {
  return fromCell_({ type: "number" }, raw);
}
function str_(raw, max) {
  const s = raw === null || raw === undefined ? "" : raw instanceof Date ? isoDate_(raw) : String(raw).trim();
  return s ? s.slice(0, max || 200) : null;
}
function jsonCell_(raw) {
  if (!raw) return null;
  try {
    return JSON.parse(String(raw));
  } catch (e) {
    return null;
  }
}
function oldTable_(ss, tab) {
  const sh = ss.getSheetByName(tab);
  if (!sh || sh.getLastRow() < 1 || sh.getLastColumn() < 1) return [];
  const values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  const headers = values.shift().map(function (h) {
    return String(h).trim();
  });
  return values.map(function (r) {
    const o = {};
    headers.forEach(function (h, i) {
      if (h) o[h] = r[i];
    });
    return o;
  });
}

const OLD_CATEGORIES_ = {
  פאנלים: "panel",
  פאנל: "panel",
  ממירים: "inverter",
  ממיר: "inverter",
  מצברים: "battery",
  מצבר: "battery",
  סוללות: "battery",
  סוללה: "battery",
  התקנה: "installation",
  קונסטרוקציה: "mounting",
  הגנות: "protection",
  "הגנות ולוחות": "protection",
  תוספות: "addon",
  תוספת: "addon",
  שירות: "service",
  שירותים: "service",
};

/** מפרט מהעמודות של המחירון הישן; את מה שלא ברור משאירים כמו שהוא תחת legacy. */
function oldSpecs_(category, o) {
  const specs = {};
  const legacy = {};
  [
    "מידות",
    "הספק",
    "קיבולת",
    "מגבלת הכפלה",
    "מגבלת שרשור",
    "BMS כלול",
    "עוצמה",
    "היברידי",
    "התאמה למערכת",
    "קבוצת התאמה",
    "אחריות תפוקה",
  ].forEach(function (h) {
    if (o[h] !== "" && o[h] !== null && o[h] !== undefined) legacy[h] = String(o[h]);
  });
  const groups = String(o["קבוצת התאמה"] || "")
    .split(/[,;\s]+/)
    .filter(function (x) {
      return x;
    });
  if (category === "panel") {
    if (num_(o["הספק"])) specs.powerW = num_(o["הספק"]);
    const dims = String(o["מידות"] || "").match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
    if (dims) {
      specs.lengthMm = Number(dims[1]);
      specs.widthMm = Number(dims[2]);
    }
  } else if (category === "inverter") {
    if (num_(o["עוצמה"])) specs.acKw = num_(o["עוצמה"]);
    const hybrid = fromCell_({ type: "bool" }, o["היברידי"]);
    if (hybrid !== null) specs.type = hybrid ? "hybrid" : "grid";
    if (groups.length) specs.batteryGroups = groups;
  } else if (category === "battery") {
    if (num_(o["קיבולת"])) specs.nominalKwh = num_(o["קיבולת"]);
    if (num_(o["מגבלת הכפלה"])) specs.maxParallel = num_(o["מגבלת הכפלה"]);
    const bms = fromCell_({ type: "bool" }, o["BMS כלול"]);
    if (bms !== null) specs.bmsIncluded = bms;
    if (groups.length) specs.compatGroup = groups[0];
  }
  if (Object.keys(legacy).length) specs.legacy = legacy;
  return specs;
}

/**
 * מעבר מהמבנה הקודם (גרסה 2): הלשוניות הישנות מקבלות את התחילית "ישן - " ונשארות בגיליון כגיבוי,
 * והנתונים מועתקים ללשוניות החדשות. לא מוחק דבר. עוצר אם המעבר כבר בוצע.
 * לפני ההרצה: File > Make a copy, לגיבוי נוסף. התוצאה בלשונית "דוח מעבר".
 */
function migrateFromV2_oneTime() {
  const ss = spreadsheet_();
  if (ss.getSheetByName(OLD_PREFIX_ + OLD_TABS_[0]))
    throw new Error('המעבר כבר בוצע: הלשונית "' + OLD_PREFIX_ + OLD_TABS_[0] + '" קיימת.');
  if (!ss.getSheetByName(OLD_TABS_[0]))
    throw new Error(
      'לא נמצאה הלשונית "' + OLD_TABS_[0] + '": אין ממה לעבור. לגיליון חדש מריצים את setupV3_oneTime.',
    );
  const report = [];
  const note = function (s) {
    report.push(s);
  };
  OLD_TABS_.forEach(function (t) {
    const sh = ss.getSheetByName(t);
    if (sh) {
      sh.setName(OLD_PREFIX_ + t);
      note('הלשונית "' + t + '" נשמרה בשם "' + OLD_PREFIX_ + t + '".');
    }
  });
  setupV3_oneTime();
  const now = new Date().toISOString();
  const by = "מעבר מגרסה 2";
  const meta = function (o) {
    o.createdAt = now;
    o.updatedAt = now;
    o.updatedBy = by;
    o.version = 1;
    o.deleted = false;
    return o;
  };

  // לקוחות, פרויקטים וחלופות: שורה ישנה היא לקוח ופרויקט יחד. לקוח עם אותו שם ואותו טלפון מתאחד.
  const customers = [],
    projects = [],
    designs = [];
  const byKey = {};
  let fixedPhones = 0,
    merged = 0,
    skipped = 0;
  oldTable_(ss, OLD_PREFIX_ + "לקוחות ופרוייקטים").forEach(function (o) {
    const legacyId = str_(o["ID (מזהה)"], 40);
    const name = str_(o["שם הלקוח"], 200);
    if (!legacyId && !name) {
      skipped++;
      return;
    }
    const phone = fixPhone_(o["טלפון"]);
    if (phone && String(o["טלפון"]).trim() !== phone) fixedPhones++;
    const digits = phone ? phone.replace(/\D/g, "") : "";
    const key = name && digits ? name + "|" + digits : null;
    let customer = key ? byKey[key] : null;
    if (customer) merged++;
    else {
      customer = meta({
        id: Utilities.getUuid(),
        kind: null,
        name: name || "ללא שם (" + legacyId + ")",
        contactName: str_(o["איש קשר"]),
        phone: phone,
        email: null,
        taxId: null,
        address: str_(o["כתובת"], 300),
        locality: null,
        vatReclaim: null,
        notes: null,
        legacyId: legacyId,
      });
      customers.push(customer);
      if (key) byKey[key] = customer;
    }
    const notes = [];
    if (str_(o["הערות ניתוח"], 5000)) notes.push(str_(o["הערות ניתוח"], 5000));
    const form4 = fromCell_({ type: "bool" }, o["טופס 4"]);
    if (form4 !== null) notes.push("טופס 4: " + (form4 ? "כן" : "לא"));
    if (str_(o['מכסה מחח"י'])) notes.push('מכסה מחח"י: ' + str_(o['מכסה מחח"י']));
    if (str_(o["תאריך הצעה"])) notes.push("תאריך הצעה במערכת הקודמת: " + str_(o["תאריך הצעה"]));
    const cost = num_(o["עלות מערכת"]);
    const project = meta({
      id: Utilities.getUuid(),
      customerId: customer.id,
      title: str_(o["כותרת הפרויקט"], 200) || "פרויקט " + customer.name,
      stage: cost ? "proposal" : "lead",
      siteName: null,
      siteAddress: str_(o["כתובת"], 300),
      siteLocality: null,
      roofAreaM2: num_(o["שטח גג"]),
      annualKwh: null,
      expectedValueIls: null,
      notes: notes.join("\n").slice(0, 5000) || null,
      legacyId: legacyId,
    });
    projects.push(project);
    const kwp = num_(o["הספק פאנלים"]);
    if (cost || kwp) {
      const cards = jsonCell_(o["רכיבי מערכת (JSON)"]);
      const active =
        Array.isArray(cards) && cards.length
          ? cards[Math.min(Number(o["כרטיסייה פעילה (אינדקס)"]) || 0, cards.length - 1)]
          : null;
      let details = { source: "מערכת קודמת", legacyReturn: str_(o["תשואה"]), equipment: active };
      if (JSON.stringify(details).length > JSON_MAX_)
        details = { source: "מערכת קודמת", legacyReturn: str_(o["תשואה"]) };
      designs.push(
        meta({
          id: Utilities.getUuid(),
          projectId: project.id,
          name: "חלופה מהמערכת הקודמת",
          kind: "estimate",
          pvKwp: kwp,
          batteryKwh: num_(o["קיבולת אגירה"]),
          annualPvKwh: null,
          capexExVatIls: cost,
          firstYearValueIls: num_(o["חיסכון שנתי"]),
          paybackYears: null,
          irrPct: null,
          npvIls: null,
          profitIls: num_(o["רווח מצטבר"]),
          horizonYears: null,
          details: details,
        }),
      );
    }
  });

  // מחירון: מחירים לפני מע"מ, כמו בגיליון הישן. תמונות שבתוך תאים לא עוברות.
  const items = [];
  let unknownCategories = 0,
    images = 0;
  oldTable_(ss, OLD_PREFIX_ + "מחירון").forEach(function (o) {
    const model = str_(o["דגם"], 200);
    if (!model) return;
    const oldCategory = String(o["קטגוריה"] || "").trim();
    let category = OLD_CATEGORIES_[oldCategory];
    if (!category) {
      category = "addon";
      unknownCategories++;
    }
    if (o["תמונות"] || o["תמונה"]) images++;
    items.push(
      meta({
        id: Utilities.getUuid(),
        category: category,
        manufacturer: str_(o["חברה"], 200),
        model: model,
        sku: null,
        unit: category === "installation" || category === "service" ? "lumpSum" : "unit",
        priceExVatIls: num_(o["מחיר יחידה (₪)"]),
        description: str_(o["תיאור טכני"], 2000),
        specs: oldSpecs_(category, o),
        active: true,
      }),
    );
  });

  const write = function (name, rows) {
    if (!rows.length) return;
    const sh = ss.getSheetByName(TABLES_[name].tab);
    const L = layout_(sh, name);
    const byNumber = {};
    const first = sh.getLastRow() + 1;
    rows.forEach(function (r, i) {
      byNumber[first + i] = r;
    });
    writeRows_(sh, name, L, byNumber);
  };
  write("customers", customers);
  write("projects", projects);
  write("designs", designs);
  write("items", items);

  note(
    "לקוחות: " +
      customers.length +
      (merged ? " (" + merged + " שורות אוחדו ללקוח קיים עם אותו שם וטלפון)" : "") +
      ".",
  );
  note("פרויקטים: " + projects.length + '. שלב "הצעה" כשהייתה עלות מערכת, אחרת "ליד".');
  note(
    "חלופות מהמערכת הקודמת (סיכום בלבד): " +
      designs.length +
      '. העלות נרשמה כלפני מע"מ. "תשואה" הישנה נשמרה בפרטים ולא כתשואה פנימית, כי במערכת הקודמת היו לה שתי הגדרות.',
  );
  note(
    "פריטי מחירון: " +
      items.length +
      (unknownCategories ? " (" + unknownCategories + ' בקטגוריה לא מוכרת נרשמו כ"תוספות")' : "") +
      (images ? ". " + images + " תמונות לא הועברו" : "") +
      ".",
  );
  if (fixedPhones) note("מספרי טלפון שאיבדו אפס מוביל ותוקנו: " + fixedPhones + ".");
  if (skipped) note("שורות ריקות שדולגו: " + skipped + ".");
  note(
    "לא הועברו (נשארו בלשוניות הישנות): ניתוחי צריכה, המלצות גודל, נתוני חישוב גולמיים, תמונות לקוח ומקורות החשמל.",
  );
  note('סוג הלקוח ומקזז מע"מ לא היו במבנה הקודם: הם ריקים, ונקבעים בייבוא ל-SPARK או ביד.');
  let rsh = ss.getSheetByName(REPORT_TAB_);
  if (!rsh) rsh = ss.insertSheet(REPORT_TAB_);
  rsh.getRange(1, 1, report.length + 1, 1).setValues(
    [[text_("דוח מעבר לגרסה 3, " + now)]].concat(
      report.map(function (s) {
        return [text_(s)];
      }),
    ),
  );
  report.forEach(function (s) {
    Logger.log(s);
  });
  return {
    customers: customers.length,
    projects: projects.length,
    designs: designs.length,
    items: items.length,
    merged: merged,
    fixedPhones: fixedPhones,
  };
}

/** הוספה או עדכון משתמש. מחליפים את הערכים, מריצים, ואז מחזירים את הקוד ל-CHANGE-ME כדי שהסיסמה לא תישאר כתובה. */
function addUser_oneTime() {
  const username = "CHANGE-ME"; // שם המשתמש (3-40 תווים, בלי רווחים)
  const password = ""; // סיסמה (10 תווים ומעלה). ריק = כניסה עם Google בלבד
  const email = ""; // אימייל חשבון Google (נדרש לכניסה עם Google)
  const role = "editor"; // 'editor' = גישה מלאה, 'viewer' = צפייה בלבד
  if (username === "CHANGE-ME") throw new Error("ערכו את הערכים בפונקציה addUser_oneTime לפני ההרצה.");
  const r = upsertUser_(username, password, email, role);
  Logger.log((r.created ? "נוצר" : "עודכן") + " משתמש " + r.username + " (" + r.role + ")");
}
/** ביטול משתמש (השורה נשארת עם "פעיל = לא"; נכנס לתוקף תוך דקה, גם לאסימונים קיימים ולמכשירים). */
function removeUser_oneTime() {
  const username = "CHANGE-ME";
  if (username === "CHANGE-ME") throw new Error("ערכו את שם המשתמש בפונקציה removeUser_oneTime לפני ההרצה.");
  deactivateUser_(username);
  Logger.log("בוטל משתמש " + username);
}
/** הצגת המשתמשים והמכשירים ביומן (בלי סיסמאות ובלי אסימונים). */
function listUsers_oneTime() {
  readUsers_().forEach(function (u) {
    Logger.log(
      u.username +
        " | " +
        u.role +
        " | " +
        (u.active ? "פעיל" : "מבוטל") +
        " | " +
        (u.email || "-") +
        " | " +
        (u.hash ? "סיסמה" : "ללא סיסמה"),
    );
  });
  readDevices_().forEach(function (d) {
    Logger.log("מכשיר " + d.id + " | " + d.username + " | " + (d.revoked ? "בוטל" : "בתוקף עד " + d.until));
  });
}
/** ביטול כל המכשירים שזוכרים את הכניסה של משתמש אחד (למשל טלפון שאבד). */
function revokeDevices_oneTime() {
  const username = "CHANGE-ME";
  if (username === "CHANGE-ME")
    throw new Error("ערכו את שם המשתמש בפונקציה revokeDevices_oneTime לפני ההרצה.");
  let n = 0;
  readDevices_().forEach(function (d) {
    if (d.username.toLowerCase() === username.toLowerCase() && !d.revoked) {
      devicesSheet_(false).getRange(d.row, 8).setValue("כן");
      n++;
    }
  });
  Logger.log("בוטלו " + n + " מכשירים של " + username);
}
/** כניסה עם Google: מזהה הלקוח (OAuth Client ID מסוג Web application, מ-Google Cloud Console). */
function setGoogleClientId_oneTime() {
  const id = "CHANGE-ME";
  if (id === "CHANGE-ME")
    throw new Error("הדביקו את ה-Client ID בפונקציה setGoogleClientId_oneTime לפני ההרצה.");
  props_().setProperty("SPARK_GOOGLE_CLIENT_ID", id);
  Logger.log("SPARK_GOOGLE_CLIENT_ID הוגדר");
}
