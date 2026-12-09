const H = require('./harness');
const F = H.load('finance.html', ['classifyHour']);
// synthetic hourly load for 2026: base 3 kW + evening bump, weekday factor
const series = [];
for (let t = new Date(2026,0,1,0); t < new Date(2027,0,1,0); t = new Date(t.getTime() + 3600e3)) {
  const h = t.getHours(); const evening = (h>=17 && h<23) ? 4 : 0; const day = (h>=8 && h<17) ? 2 : 0;
  series.push({ date: new Date(t), kwh: 3 + evening + day });
}
const tou = H.BS_SETTINGS.calcConstants().tou;
const prep = H.BS_SELFCONS.prepare(series, F.classifyHour, tou);
const bat = { dod: 0.95, effCharge: 0.93, effDischarge: 0.94, cRate: 0.2 };
const rows = [];
for (const [pv, b] of [[10,0],[20,0],[40,0],[40,20],[40,40],[80,40],[80,80]]) {
  const r0 = H.BS_SELFCONS.simulate(prep, pv, 1600*0.95, 0, null, bat);
  const r = H.BS_SELFCONS.simulate(prep, pv, 1600*0.95, b, null, bat);
  const charged = r0.curtailedKwh - r.curtailedKwh;            // energy taken from surplus into the battery
  const maxDeliverable = charged * bat.effCharge * bat.effDischarge;
  rows.push({ pv, b, produced: Math.round(r.producedKwh), selfCons: Math.round(r.selfConsumedKwh), curtailed: Math.round(r.curtailedKwh),
              discharged: Math.round(r.dischargedKwh), maxDeliverable: Math.round(maxDeliverable), value: Math.round(r.annualValue), baseline: Math.round(r.baselineCost),
              balanceOK: Math.abs((r0.selfConsumedKwh + charged + r.curtailedKwh) - r.producedKwh) < 1e-6 * r.producedKwh + 1e-6 });
}
console.table(rows);
