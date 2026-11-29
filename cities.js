/* בראשית סולאר: מיקום הלקוח לחישוב שקיעה (חלון שבת/חג, יום עברי) וייצור סולארי (זריחה/שקיעה). D22.
 * טבלת ישובים (קואורדינטות משוערות, דיוק של כמה ק"מ: שגיאה של 0.1° = כ-0.4 דקות בשעת השקיעה), זיהוי עיר מכתובת, ומצב "המיקום הנוכחי".
 * ברירת מחדל כשאין מיקום: location.lat / location.lon בלוח ההגדרות (תל אביב). נטען אחרי settings.js, לפני solar-model.js. */
(function () {
  'use strict';
  // [שם, קו רוחב, קו אורך, כינויים]
  var CITIES = [
    ['תל אביב-יפו', 32.0853, 34.7818, ['תל אביב', 'יפו', 'תא']], ['ירושלים', 31.7683, 35.2137, []], ['חיפה', 32.7940, 34.9896, []],
    ['ראשון לציון', 31.9730, 34.7925, ['ראשלצ']], ['פתח תקווה', 32.0840, 34.8878, ['פתח תקוה', 'פת']], ['אשדוד', 31.8044, 34.6553, []],
    ['נתניה', 32.3215, 34.8532, []], ['באר שבע', 31.2518, 34.7913, []], ['בני ברק', 32.0834, 34.8330, []], ['חולון', 32.0158, 34.7874, []],
    ['רמת גן', 32.0684, 34.8248, []], ['אשקלון', 31.6688, 34.5743, []], ['רחובות', 31.8928, 34.8113, []], ['בת ים', 32.0231, 34.7503, []],
    ['הרצליה', 32.1663, 34.8436, []], ['כפר סבא', 32.1750, 34.9066, []], ['חדרה', 32.4340, 34.9196, []],
    ['מודיעין-מכבים-רעות', 31.8969, 35.0104, ['מודיעין', 'מודיעין מכבים רעות']], ['לוד', 31.9467, 34.8903, []], ['רמלה', 31.9290, 34.8730, []],
    ['נצרת', 32.6996, 35.3035, []], ['עכו', 32.9281, 35.0820, []], ['רעננה', 32.1848, 34.8713, []], ['הוד השרון', 32.1500, 34.8890, []],
    ['בית שמש', 31.7470, 34.9881, []], ['אילת', 29.5577, 34.9519, []], ['טבריה', 32.7959, 35.5300, []], ['צפת', 32.9646, 35.4960, []],
    ['כרמיאל', 32.9190, 35.2900, []], ['עפולה', 32.6078, 35.2897, []], ['נתיבות', 31.4200, 34.5880, []], ['שדרות', 31.5250, 34.5960, []],
    ['דימונה', 31.0700, 35.0330, []], ['ערד', 31.2589, 35.2128, []], ['קריית שמונה', 33.2078, 35.5700, []], ['נהריה', 33.0058, 35.0942, []],
    ['קריית גת', 31.6100, 34.7640, []], ['יבנה', 31.8780, 34.7390, []], ['גבעתיים', 32.0722, 34.8120, []], ['קריית אונו', 32.0630, 34.8550, []],
    ['אור יהודה', 32.0300, 34.8510, []], ['ראש העין', 32.0956, 34.9566, []], ['נס ציונה', 31.9300, 34.7980, []], ['קריית אתא', 32.8000, 35.1000, []],
    ['קריית ביאליק', 32.8300, 35.0800, []], ['קריית מוצקין', 32.8350, 35.0770, []], ['קריית ים', 32.8500, 35.0690, []], ['נשר', 32.7700, 35.0400, []],
    ['טירת כרמל', 32.7600, 34.9700, []], ['זכרון יעקב', 32.5700, 34.9500, ['זיכרון יעקב']], ['פרדס חנה-כרכור', 32.4700, 34.9700, ['פרדס חנה', 'כרכור']],
    ['קיסריה', 32.5000, 34.9000, []], ['יקנעם', 32.6600, 35.1100, ['יקנעם עילית']], ['מגדל העמק', 32.6800, 35.2400, []], ['בית שאן', 32.5000, 35.5000, []],
    ['מעלות-תרשיחא', 33.0170, 35.2700, ['מעלות', 'תרשיחא']], ['סחנין', 32.8650, 35.3000, ['סכנין']], ['אום אל-פחם', 32.5190, 35.1530, ['אום אל פחם']],
    ['טייבה', 32.2660, 35.0100, []], ['טירה', 32.2330, 34.9500, []], ['קלנסווה', 32.2800, 34.9800, []], ['כפר קאסם', 32.1150, 34.9770, []],
    ['רהט', 31.3930, 34.7540, []], ['אופקים', 31.3150, 34.6200, []], ['ירוחם', 30.9890, 34.9300, []], ['מצפה רמון', 30.6100, 34.8000, []],
    ['מעלה אדומים', 31.7770, 35.2990, []], ['אריאל', 32.1050, 35.1700, []], ['מודיעין עילית', 31.9300, 35.0400, []], ['ביתר עילית', 31.6970, 35.1200, []],
    ['אלעד', 32.0520, 34.9510, []], ['קריית מלאכי', 31.7300, 34.7450, []], ['גדרה', 31.8100, 34.7770, []], ['כפר יונה', 32.3170, 34.9350, []],
    ['אבן יהודה', 32.2700, 34.8900, []], ['תל מונד', 32.2500, 34.9200, []], ['שוהם', 31.9970, 34.9450, []], ['סביון', 32.0500, 34.8700, []],
    ['רמת השרון', 32.1460, 34.8390, []], ['קריית טבעון', 32.7200, 35.1200, ['טבעון']], ['נוף הגליל', 32.7000, 35.3200, ['נצרת עילית']],
    ['ראש פינה', 32.9700, 35.5430, []], ['קצרין', 32.9900, 35.6900, []], ['מטולה', 33.2800, 35.5800, []], ['שלומי', 33.0750, 35.1450, []],
    ['יהוד-מונוסון', 32.0330, 34.8920, ['יהוד']], ['קריית עקרון', 31.8570, 34.8210, []], ['באר יעקב', 31.9420, 34.8350, []], ['מזכרת בתיה', 31.8530, 34.8450, []],
    ['גן יבנה', 31.7870, 34.7050, []], ['להבים', 31.3700, 34.8100, []], ['עומר', 31.2650, 34.8500, []], ['מיתר', 31.3300, 34.9300, []],
    ['קדימה-צורן', 32.2800, 34.9150, ['קדימה', 'צורן']], ['אור עקיבא', 32.5050, 34.9200, []], ['חריש', 32.4600, 35.0500, []],
    ['גבעת שמואל', 32.0780, 34.8530, []], ['אזור', 32.0230, 34.8000, []], ['גני תקווה', 32.0600, 34.8730, []], ['דליית אל-כרמל', 32.6930, 35.0500, ['דאלית אל כרמל']],
    ['עוספיא', 32.7200, 35.0700, []], ['מבשרת ציון', 31.8010, 35.1500, []], ['גבעת זאב', 31.8600, 35.1700, []]
  ];

  // נירמול: בלי ניקוד/גרשיים, מקפים ופיסוק לרווח, "קרית"="קריית", "תקוה"="תקווה"
  function norm(s) {
    return String(s === undefined || s === null ? '' : s).toLowerCase()
      .replace(/[\u0591-\u05C7]/g, '').replace(/["'׳״`´]/g, '')
      .replace(/[\-־–—_.,;:()\/\\|]/g, ' ').replace(/קרית/g, 'קריית').replace(/תקוה/g, 'תקווה')
      .replace(/\s+/g, ' ').trim();
  }
  var STREET_WORDS = { 'רחוב': 1, 'רח': 1, 'שדרות': 1, 'שד': 1, 'דרך': 1, 'סמטת': 1, 'סמטה': 1, 'כיכר': 1, 'שכונת': 1, 'צומת': 1, 'מחלף': 1 };
  var PREFIX_LETTERS = 'בלמהוכש';
  var INDEX = [];   // [{norm, city}], מהארוך לקצר
  CITIES.forEach(function (c) {
    [c[0]].concat(c[3]).forEach(function (n) { var k = norm(n); if (k) INDEX.push({ norm: k, city: c }); });
  });
  INDEX.sort(function (a, b) { return b.norm.length - a.norm.length; });

  function pub(c) { return { name: c[0], lat: c[1], lon: c[2] }; }

  /** מחזיר {name, lat, lon} של העיר שבכתובת, או null. המקטע האחרון (אחרי פסיק) קודם; שם שמופיע אחרי "רחוב/שדרות/..." נחשב רחוב ומדולג. */
  function matchAddress(address) {
    if (!address) return null;
    var segs = String(address).split(/[,\n;]/).map(norm).filter(Boolean);
    for (var s = segs.length - 1; s >= 0; s--) {
      var seg = segs[s], found = null, foundIdx = -1;
      for (var i = 0; i < INDEX.length; i++) {
        var key = INDEX[i].norm, from = 0, at;
        while ((at = seg.indexOf(key, from)) !== -1) {
          from = at + 1;
          var after = seg.charAt(at + key.length);
          if (after !== '' && after !== ' ') continue;                        // גבול מילה בסוף
          var before = at === 0 ? '' : seg.charAt(at - 1), startOk = false, nameStart = at;
          if (at === 0 || before === ' ') startOk = true;                   // תחילת מילה
          else if (PREFIX_LETTERS.indexOf(before) !== -1 && (at === 1 || seg.charAt(at - 2) === ' ')) { startOk = true; nameStart = at - 1; }   // אות שימוש: "בירושלים"
          if (!startOk) continue;
          var prevTok = seg.slice(0, nameStart).trim().split(' ').pop();      // המילה שלפני: אם "רחוב" וכו', זה שם רחוב
          if (prevTok && STREET_WORDS[prevTok]) continue;
          // "שדרות" היא גם עיר וגם מילה לשדרה: כשאחריה מילים נוספות ("שדרות תל אביב 3") היא שדרה, ולא העיר שדרות
          if (STREET_WORDS[key] && /[^\d\s]/.test(seg.slice(at + key.length))) continue;
          if (!found || key.length > found.norm.length || (key.length === found.norm.length && at > foundIdx)) { found = INDEX[i]; foundIdx = at; }
        }
      }
      if (found) return pub(found.city);
    }
    return null;
  }

  function byName(name) {
    var k = norm(name);
    for (var i = 0; i < CITIES.length; i++) if (norm(CITIES[i][0]) === k) return pub(CITIES[i]);
    for (var j = 0; j < INDEX.length; j++) if (INDEX[j].norm === k) return pub(INDEX[j].city);
    return null;
  }

  // ---- המיקום הנוכחי של העמוד ----
  var current = null;   // {name, lat, lon, source: 'address'|'manual'|'saved'}
  function finite(x) { return typeof x === 'number' && isFinite(x); }
  function validLoc(l) { return l && finite(l.lat) && finite(l.lon) && l.lat > 29 && l.lat < 34 && l.lon > 34 && l.lon < 36.5; }   // בתחומי ישראל
  function lat() { return current ? current.lat : BS_SETTINGS.get('location.lat'); }
  function lon() { return current ? current.lon : BS_SETTINGS.get('location.lon'); }
  function set(loc) {
    if (!validLoc(loc)) return false;
    current = { name: loc.name || 'מותאם אישית', lat: +loc.lat, lon: +loc.lon, source: loc.source || 'manual' };
    return true;
  }
  function reset() { current = null; }
  function getCurrent() {
    return current ? { name: current.name, lat: current.lat, lon: current.lon, source: current.source }
                   : { name: 'תל אביב-יפו', lat: BS_SETTINGS.get('location.lat'), lon: BS_SETTINGS.get('location.lon'), source: 'default' };
  }
  function label() {
    var c = getCurrent(), how = { address: 'זוהה מהכתובת', manual: 'נבחר ידנית', saved: 'נשמר בשלב 1', 'default': 'ברירת מחדל: לא זוהה מיקום, נעשה שימוש בתל אביב' }[c.source];
    return c.name + ' (' + how + ')';
  }
  /** קובע את המיקום לפי הלקוח: בחירה ידנית שנשמרה בשלב 1 קודמת; אחרת עיר מהכתובת; אחרת מה שנשמר; אחרת ברירת מחדל. מחזיר את המיקום. */
  function initFromCustomer(customer) {
    var c1 = customer && customer['נתוני צריכה מועשרים (JSON)'], saved = c1 && c1.location;
    if (saved && saved.source === 'manual' && validLoc(saved)) { set({ name: saved.name, lat: saved.lat, lon: saved.lon, source: 'manual' }); return getCurrent(); }
    var m = matchAddress(customer && customer['כתובת']);
    if (m) { set({ name: m.name, lat: m.lat, lon: m.lon, source: 'address' }); return getCurrent(); }
    if (validLoc(saved)) { set({ name: saved.name, lat: saved.lat, lon: saved.lon, source: 'saved' }); return getCurrent(); }
    reset(); return getCurrent();
  }

  window.BS_CITIES = { list: CITIES.map(pub), match: matchAddress, byName: byName, norm: norm };
  window.BS_LOCATION = { lat: lat, lon: lon, set: set, reset: reset, current: getCurrent, label: label, initFromCustomer: initFromCustomer, valid: validLoc };
})();
