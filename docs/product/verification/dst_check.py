# Compares the legacy DST intervals (code_dst.json) with the IANA tz database (Asia/Jerusalem).
import json, datetime
from zoneinfo import ZoneInfo
code = json.load(open('code_dst.json')); tz = ZoneInfo('Asia/Jerusalem'); bad = 0
for y in range(2022, 2036):
    s = e = None; prev = False; d = datetime.date(y, 1, 1)
    while d.year == y:
        dst = bool(datetime.datetime(y, d.month, d.day, 12, tzinfo=tz).dst())
        if dst and not prev: s = d.isoformat()
        if (not dst) and prev: e = d.isoformat()
        prev = dst; d += datetime.timedelta(days=1)
    cs, ce = code[str(y)]; ok = (cs, ce) == (s, e); bad += (not ok)
    print(y, 'code', cs, ce, '| tzdata', s, e, '' if ok else '<-- MISMATCH')
print('mismatching years:', bad)
