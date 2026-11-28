/* בראשית סולאר: מודל צריכה עצמית ללא הזרמה (שלבים 2 ו-3).
 * ייצור מוערך (solar-model.js) מכסה צריכה קודם; עודף נטען לסוללה (אם יש) ואחרת הולך לאיבוד (אין הזרמה); הסוללה נפרקת לצריכה
 * בשעות פסגה בלבד (שם קוט"ש אגור שווה הכי הרבה). ערך = עלות רכישה בלי מערכת פחות עלות רכישה איתה, בתעריפי התעו"ז, מנורמל לשנה.
 * נטען אחרי solar-model.js. */
(function () {
  'use strict';

  // הכנה חד-פעמית: צריכה שעתית, פרופיל ייצור ליחידת ייצור שנתי, תעריף ושעת-פסגה לכל שעה.
  // classifyHour(date) -> {season, isPeak}; tou = CALC_CONSTANTS.tou
  function prepare(series, classifyHour, tou) {
    if (!series || !series.length) return null;
    var mn = null, mx = null;
    for (var q = 0; q < series.length; q++) { var d0 = series[q].date; if (!mn || d0 < mn) mn = d0; if (!mx || d0 > mx) mx = d0; }
    var start = new Date(mn.getFullYear(), mn.getMonth(), mn.getDate());
    var lastDay = new Date(mx.getFullYear(), mx.getMonth(), mx.getDate());
    var nDays = Math.round((lastDay - start) / 86400000) + 1, n = nDays * 24;
    var load = new Float64Array(n), seen = new Uint8Array(n);
    for (var k = 0; k < series.length; k++) {
      var p = series[k], dayStart = new Date(p.date.getFullYear(), p.date.getMonth(), p.date.getDate());
      var idx = Math.round((dayStart - start) / 86400000) * 24 + p.date.getHours();
      if (idx >= 0 && idx < n) { load[idx] += Math.max(0, p.kwh); seen[idx] = 1; }
    }
    var unit = BS_SOLAR.hourlyProductionGrid(start, nDays, 1);   // ייצור שעתי לכל 1 קוט"ש של ייצור שנתי
    var tariff = new Float64Array(n), peak = new Uint8Array(n);
    var covered = 0, totalLoad = 0;
    for (var i = 0; i < n; i++) {
      if (!seen[i]) continue;
      covered++; totalLoad += load[i];
      var dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + Math.floor(i / 24), i % 24, 30);
      var c = classifyHour(dt);
      peak[i] = c.isPeak ? 1 : 0;
      tariff[i] = c.isPeak ? tou[c.season + '_peak'] : tou[c.season + '_low'];
    }
    if (covered < 24) return null;
    return { n: n, load: load, seen: seen, unit: unit, tariff: tariff, peak: peak, annualFactor: 8760 / covered, dailyAvgLoad: totalLoad / (covered / 24) };
  }

  // bat = {dod, effCharge, effDischarge, cRate}
  function simulate(prep, pvKw, annualYieldPerKw, batUsable, maxRateKw, bat) {
    var dod = bat.dod, effC = bat.effCharge, effD = bat.effDischarge;
    var nominal = batUsable > 0 ? batUsable / dod : 0, reserve = nominal - batUsable;
    var rate = (maxRateKw && maxRateKw > 0) ? maxRateKw : Math.max(nominal * bat.cRate, 0.1);
    var scale = pvKw * annualYieldPerKw;
    var soc = reserve, base = 0, cost = 0, selfKwh = 0, curtailed = 0, produced = 0, dischargedKwh = 0;
    for (var i = 0; i < prep.n; i++) {
      if (!prep.seen[i]) continue;
      var load = prep.load[i], prod = prep.unit[i] * scale, tar = prep.tariff[i];
      base += load * tar;
      var direct = Math.min(load, prod), surplus = prod - direct, imported = load - direct;
      selfKwh += direct;
      if (batUsable > 0) {
        if (surplus > 0) {
          var room = nominal - soc, inEnergy = Math.min(surplus, rate, room / effC);
          soc += inEnergy * effC; surplus -= inEnergy;
        }
        if (prep.peak[i] && imported > 0) {
          var deliver = Math.min(imported, rate, Math.max(0, soc - reserve) * effD);
          soc -= deliver / effD; imported -= deliver; selfKwh += deliver; dischargedKwh += deliver;
        }
      }
      curtailed += surplus; produced += prod;
      cost += imported * tar;
    }
    var f = prep.annualFactor;
    return { annualValue: (base - cost) * f, selfConsumedKwh: selfKwh * f, curtailedKwh: curtailed * f, producedKwh: produced * f, baselineCost: base * f, dischargedKwh: dischargedKwh * f };
  }

  window.BS_SELFCONS = { prepare: prepare, simulate: simulate };
})();
