import json, numpy_financial as npf
o = json.load(open('fin_out.json'))
C = dict(yieldBase=1600, degradation=0.0025, urbanPremium=0.06, urbanYears=17, invYear=14, invPct=0.15, batYear=15, batPct=0.60,
         dod=0.95, exempt=27900, rate10=0.10, flatCap=120000, corp=0.23, depRate=0.25, depYears=4, disc=0.035)
def model(kw, bat, tariff, inp, batArb, fix=None):
    fix = fix or {}
    y_kw = C['yieldBase']*inp['azimuth']*inp['shading']
    pv = kw*inp['capexPV']; nom = bat/C['dod'] if bat>0 else 0; cells = nom*inp['capexBattery']; inv = inp['hybridInverterCost'] if nom>0 else 0
    capex = pv+cells+inv
    vatm = (1+inp['vatRate']) if inp['taxStatus']=='private' else 1
    capex *= vatm
    loan = capex*inp['loanPct']; equity = capex-loan
    pmt = abs(npf.pmt(inp['loanInt'], inp['loanYrs'], loan)) if loan>0 else 0
    opex = kw*(inp['opexWithStorage'] if bat>0 else inp['opexPvOnly'])
    if fix.get('opexStoragePerKwh') and bat>0: opex = kw*inp['opexPvOnly'] + fix['opexStoragePerKwh']*nom
    shab = 60 if inp['useStorageHoliday'] else (50 if inp['useStorageShabbat'] else 0)
    shabSav = inp['estShabbatLoad']*inp['genCost']*shab if bat>0 else 0
    cfP=[-capex]; cfE=[-equity]; bal = loan
    for y in range(1,26):
        deg = 1 if y==1 else max(0, 1-C['degradation']*(y-1))
        e = y_kw*kw*deg
        prem = C['urbanPremium'] if (inp['isUrban'] and y<=C['urbanYears']) else 0
        sales = e*(tariff+prem)
        rev = sales + batArb + shabSav
        fin = pmt if y<=inp['loanYrs'] else 0
        interest = bal*inp['loanInt'] if y<=inp['loanYrs'] else 0
        bal = max(0, bal - (fin - interest))
        rep = 0
        if y==C['invYear']: rep += pv*C['invPct']*(vatm if fix.get('vatOnReplacement') else 1)
        if bat>0 and y==C['batYear']: rep += cells*C['batPct']*(vatm if fix.get('vatOnReplacement') else 1)
        if inp['taxStatus']=='private':
            base = (sales if fix.get('taxOnSalesOnly') else rev) - (0 if fix.get('taxOnSalesOnly') else opex)
            taxable = base
            trA = (taxable-C['exempt'])*C['rate10'] if taxable > C['exempt'] else 0
            trB = min(max(taxable,0), C['flatCap'])*C['rate10'] if taxable>0 else 0
            tax = min(trA,trB) if taxable>0 else 0
        else:
            dep = capex*C['depRate'] if y<=C['depYears'] else 0
            ded = interest if fix.get('interestOnly') else fin
            taxable = rev - opex - dep - ded
            tax = taxable*C['corp'] if taxable>0 else 0
        cfP.append(rev-opex-rep); cfE.append(rev-opex-rep-tax-fin)
    return dict(capex=capex, npv=npf.npv(C['disc'], cfE), irr=npf.irr(cfE)*100, profit=sum(cfE[1:]))
inp_base = dict(azimuth=1, shading=0.95, zeroExport=False, isUrban=True, useStorageShabbat=False, useStorageHoliday=False, estShabbatLoad=0, genCost=0,
  capexPV=2400, capexBattery=510, hybridInverterCost=52330, vatRate=0.18, loanPct=0, loanInt=0.07, loanYrs=10, opexPvOnly=80, opexWithStorage=250)
S = {'privPV':(15,0,dict(inp_base,taxStatus='private')), 'privPVloan':(15,0,dict(inp_base,taxStatus='private',loanPct=0.8)),
     'bizPV':(100,0,dict(inp_base,taxStatus='business',loanPct=0.8)), 'privBig':(100,0,dict(inp_base,taxStatus='private')),
     'bizPVbat':(100,200,dict(inp_base,taxStatus='business',useStorageShabbat=True,estShabbatLoad=120,genCost=2.5))}
print('Mirror check (python mirror vs code):')
for k,(kw,bat,inp) in S.items():
    code = o['fin'][k]; m = model(kw,bat,code['tariff'],inp,code['batArb'])
    print(f"  {k}: NPV code {code['npv']:.0f} mirror {m['npv']:.0f} | IRR code {code['irrEquity']:.3f} mirror {m['irr']:.3f}")
print('Impact of corrections:')
k='bizPV'; kw,bat,inp=S[k]; c=o['fin'][k]
a=model(kw,bat,c['tariff'],inp,c['batArb']); b=model(kw,bat,c['tariff'],inp,c['batArb'],{'interestOnly':True})
print(f"  {k} interest-only deduction: NPV {a['npv']:.0f} -> {b['npv']:.0f} ({(b['npv']-a['npv'])/a['npv']*100:+.1f}%), IRR {a['irr']:.2f} -> {b['irr']:.2f}")
k='privBig'; kw,bat,inp=S[k]; c=o['fin'][k]
a=model(kw,bat,c['tariff'],inp,c['batArb']); b=model(kw,bat,c['tariff'],inp,c['batArb'],{'vatOnReplacement':True})
print(f"  {k} VAT on replacement (private): NPV {a['npv']:.0f} -> {b['npv']:.0f} ({(b['npv']-a['npv'])/a['npv']*100:+.1f}%)")
k='bizPVbat'; kw,bat,inp=S[k]; c=o['fin'][k]
a=model(kw,bat,c['tariff'],inp,c['batArb']); b=model(kw,bat,c['tariff'],inp,c['batArb'],{'opexStoragePerKwh':10})
print(f"  {k} storage O&M 250/kWp(PV) -> 80/kWp + 10/kWh(nominal): NPV {a['npv']:.0f} -> {b['npv']:.0f} ({(b['npv']-a['npv'])/a['npv']*100:+.1f}%)")
# urban premium: 17y vs until 2042 for a 2026 connection mid-year (16.5y) -> show for completeness
# t100 2026
t_old = (15*0.48+85*0.3936)/100; t_new = (15*0.48+85*0.3731)/100
print(f"  tariff 100kW P0=0: t100 39.36 -> {t_old:.5f}; t100 37.31 (2026) -> {t_new:.5f} ({(t_new/t_old-1)*100:+.2f}%)")
