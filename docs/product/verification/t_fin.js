const H = require('./harness');
const F = H.load('finance.html', ['pmt','npvCalc','npvAt','irrCalc','calcStaircaseTariff','classifyHour','computeSeasonalPeakDayCounts','calcBatteryArbitrageRevenue','runFinancialModel']);
const out = {};
out.pmt = [F.pmt(0.07, 10, 100000), F.pmt(0, 10, 100000)];
const cf1 = [-100000, 15000, 15000, 15000, 15000, 15000, 15000, 15000, 15000, 15000, 15000];
const cf2 = [-50000, 3000, 3000, 3000, 3000, 3000];   // never pays back -> IRR negative
out.irr = [F.irrCalc(cf1), F.irrCalc(cf2)];
out.npv = [F.npvCalc(0.035, cf1)];
out.stair = [[0,10],[0,15],[0,39],[0,100],[0,250],[0,630],[10,50],[50,150],[200,400],[0,631]].map(([a,b]) => [a,b,F.calcStaircaseTariff(a,b,false), F.calcStaircaseTariff(a,b,true)]);
out.peakDays = {2025: F.computeSeasonalPeakDayCounts(2025), 2026: F.computeSeasonalPeakDayCounts(2026), 2027: F.computeSeasonalPeakDayCounts(2027)};
out.batArb = F.calcBatteryArbitrageRevenue(100, out.peakDays[2026], 50, F.calcStaircaseTariff(0,50,true));
const base = { azimuth:1, shading:0.95, zeroExport:false, isUrban:true, useStorageShabbat:false, useStorageHoliday:false, estShabbatLoad:0, genCost:0,
  capexPV:2400, capexBattery:510, hybridInverterCost:52330, vatRate:0.18, loanPct:0, loanInt:0.07, loanYrs:10, opexPvOnly:80, opexWithStorage:250 };
const scen = {
  privPV: [15, 0, Object.assign({}, base, {taxStatus:'private'})],
  privPVloan: [15, 0, Object.assign({}, base, {taxStatus:'private', loanPct:0.8})],
  bizPV: [100, 0, Object.assign({}, base, {taxStatus:'business', loanPct:0.8})],
  privBig: [100, 0, Object.assign({}, base, {taxStatus:'private'})],
  bizPVbat: [100, 200, Object.assign({}, base, {taxStatus:'business', useStorageShabbat:true, estShabbatLoad:120, genCost:2.5})],
};
out.fin = {};
for (const [k, [kw, bat, inp]] of Object.entries(scen)) {
  const tar = F.calcStaircaseTariff(0, kw, bat > 0);
  const r = F.runFinancialModel(kw, bat, tar, inp, out.peakDays[2026]);
  out.fin[k] = { tariff: tar, capex: r.capex, equity: r.equity, npv: r.npv, irrEquity: r.irrEquity, irrProject: r.irrProject, payback: r.paybackYear, totalProfit: r.totalProfit, cfEq: r.cashFlowsEquity, batArb: r.batteryArbRevenue };
}
console.log(JSON.stringify(out));
