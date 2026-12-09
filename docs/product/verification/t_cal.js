const H = require('./harness');
const names = ['hc_g2j','hc_j2h','hc_isLeap','hc_numMonths','hc_elapsed','hc_delay','hc_newYear','hc_daysInYear','hc_longCheshvan','hc_shortKislev','hc_daysInMonth','hc_monthIdx','toHebrewDate','hc_noaa','hc_sunEvent','hc_israelDst','estimateSunsetHHMM','getSunsetMinutesOfDay','getHalachicShabbatWindow'];
// estimateSunsetHHMM may reference BS_LOCATION
global.BS_LOCATION = H.BS_LOCATION;
const C = H.load('consumption.html', names, 'const _HC_EPOCH = 347998;');
const res = { heb: [], sunset: [], yomtov: [], shabbat: [] };
for (let t = new Date(2020, 0, 1); t < new Date(2036, 0, 1); t.setDate(t.getDate() + 1)) {
  const hd = C.toHebrewDate(new Date(t));
  res.heb.push([t.getFullYear(), t.getMonth() + 1, t.getDate(), hd.year, hd.month, hd.day]);
  if (H.BS_HOLIDAYS.isYomTov(new Date(t))) res.yomtov.push([t.getFullYear(), t.getMonth() + 1, t.getDate()]);
}
for (let t = new Date(2026, 0, 1); t < new Date(2027, 0, 1); t.setDate(t.getDate() + 1)) {
  res.sunset.push([t.getMonth() + 1, t.getDate(), C.getSunsetMinutesOfDay(new Date(t))]);
  if (t.getDay() === 5) { const w = C.getHalachicShabbatWindow(new Date(t)); res.shabbat.push([t.getMonth()+1, t.getDate(), w.start.getHours()*60+w.start.getMinutes(), w.end.getHours()*60+w.end.getMinutes()]); }
}
// solar model normalization + DST effect (Tel Aviv default)
const S = H.BS_SOLAR;
const g = S.hourlyProductionGrid(new Date(2026, 0, 1), 365, 1600);
const sum = g.reduce((a, b) => a + b, 0);
const noonPeakHour = (m, d) => { const i = (Math.round((new Date(2026, m - 1, d) - new Date(2026, 0, 1)) / 864e5)) * 24; let best = 0; for (let h = 1; h < 24; h++) if (g[i + h] > g[i + best]) best = h; return best; };
res.solar = { annualSum: sum, peakHour: { 'Jan15': noonPeakHour(1, 15), 'Jul15': noonPeakHour(7, 15), 'Oct15': noonPeakHour(10, 15), 'Nov15': noonPeakHour(11, 15) } };
require('fs').writeFileSync('cal_out.json', JSON.stringify(res));
console.log('yomtov days', res.yomtov.length, 'solar', JSON.stringify(res.solar));
