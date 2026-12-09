# Compares legacy Hebrew dates / Yom Tov / sunset (cal_out.json from t_cal.js) with pyluach and astral.
import json, datetime
from pyluach import dates, hebrewcal
from astral import LocationInfo
from astral.sun import sun
from zoneinfo import ZoneInfo
o = json.load(open('cal_out.json'))
mism = 0
for y,m,d,hy,hm,hd in o['heb']:
    h = dates.GregorianDate(y,m,d).to_heb(); leap = hebrewcal.Year(h.year).leap
    order = [7,8,9,10,11,12] + ([13] if leap else []) + [1,2,3,4,5,6]
    mism += (hy,hm,hd) != (h.year, order.index(h.month)+1, h.day)
print('Hebrew date mismatches 2020-2035:', mism, 'of', len(o['heb']))
ref = set()
for y in range(2020, 2036):
    d = datetime.date(y,1,1)
    while d.year == y:
        hd = dates.GregorianDate(d.year,d.month,d.day).to_heb(); f = hd.festival(israel=True, include_working_days=False)
        if f in ('Rosh Hashana','Yom Kippur','Shavuos','Shmini Atzeres') or (f=='Succos' and hd.day==15) or (f=='Pesach' and hd.day in (15,21)):
            ref.add((d.year,d.month,d.day))
        d += datetime.timedelta(days=1)
code = set(tuple(x) for x in o['yomtov'])
print('Yom Tov: legacy', len(code), 'reference', len(ref), 'diff', sorted(code ^ ref))
tz = ZoneInfo('Asia/Jerusalem'); loc = LocationInfo('TA','IL','Asia/Jerusalem',32.0853,34.7818); errs = {}
for m,d,mins in o['sunset']:
    s = sun(loc.observer, date=datetime.date(2026,m,d), tzinfo=tz)['sunset']
    errs.setdefault(m, []).append(mins - (s.hour*60 + s.minute + s.second/60))
print('Sunset error legacy-minus-astral (min) by month, 2026:', {m: (round(min(v),1), round(max(v),1)) for m,v in errs.items()})
L = [(24*60 - s) + e for m,d,s,e in o['shabbat']]
print('Shabbat window length (h): min %.2f max %.2f' % (min(L)/60, max(L)/60))
print('Solar model:', o['solar'])
