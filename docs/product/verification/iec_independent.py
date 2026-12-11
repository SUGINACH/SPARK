"""Independent recomputation of each IEC file's load total (different code, naive local hours), for E-17.

usage: python3 iec_independent.py <folder> [N:CODE=production ...]
  N:CODE=production  counts meter code prefix CODE in file N as production (the answer given to the reader)
Prints "<file number> <kWh>" per file, files numbered by name order as in validate-meter-files.ts.
"""
import csv, sys, os, re, collections
d = sys.argv[1]
fs = sorted((f for f in os.listdir(d) if f.lower().endswith('.csv')), key=lambda s: s.encode('utf-16-be'))
num = lambda s: float(s) if s.strip() else 0.0
answers = collections.defaultdict(dict)
for a in sys.argv[2:]:
    m = re.fullmatch(r'(\d+):(\w+)=production', a)
    if m: answers[int(m.group(1))][m.group(2)] = 'P'
out = {}
for n, f in enumerate(fs, 1):
    rows = list(csv.reader(open(os.path.join(d, f), 'rb').read().decode('utf-8-sig').splitlines()))
    h = next((i for i, r in enumerate(rows) if r and 'קוד ומספר מונה' in r[0]), None)
    meters = collections.defaultdict(lambda: {'in': collections.defaultdict(float), 'out': collections.defaultdict(float), 'n': collections.Counter()})
    role = {}
    if h is None:
        h = next(i for i, r in enumerate(rows) if r and r[0].strip() == 'תאריך')
        recs = [('m', 'C', r[0].strip(), r[1].strip(), num(r[2]), 0.0) for r in rows[h + 1:] if len(r) >= 3 and re.match(r'\d', r[0].strip())]
    else:
        recs = []
        for r in rows[h + 1:]:
            if len(r) < 5 or not r[0].strip(): continue
            lab = 'B' if 'כיוונ' in r[1] else 'P' if 'ייצור' in r[1] else 'C'
            recs.append((r[0].strip(), lab, r[2].strip(), r[3].strip(), num(r[4]), num(r[5]) if len(r) > 5 else 0.0))
    for m, lab, day, t, v, fe in recs:
        role[m] = answers.get(n, {}).get(m.split('-')[0], lab)
        k = (day, t[:2]); meters[m]['in'][k] += v; meters[m]['out'][k] += fe; meters[m]['n'][k] += 1
    def copies(a, b):
        ks = [k for k in a['in'] if a['n'][k] == 4 and b['n'].get(k) == 4]
        tot = sum(a['in'][k] for k in ks)
        return tot > 0 and sum(abs(a['in'][k] - b['in'][k]) for k in ks) / tot < 0.01
    def groups(ms):
        gs = []
        for m in ms:
            g = next((g for g in gs if copies(meters[g[0]], meters[m])), None)
            (g.append(m) if g else gs.append([m]))
        return gs
    def avg(g, ch, k):
        vals = [meters[m][ch][k] for m in g if meters[m]['n'].get(k)]
        return sum(vals) / len(vals) if vals else None
    B = groups([m for m in meters if role[m] == 'B']); P = groups([m for m in meters if role[m] == 'P'])
    C = groups([m for m in meters if role[m] == 'C'])
    if B:  # a consumption group that copies the bidirectional import is a check meter
        C = [g for g in C if not copies(meters[B[0][0]], meters[g[0]])]
        imp_groups = B + C
    else:
        imp_groups = C
    hours = set().union(*(set(meters[m]['in']) for m in meters))
    total = 0.0
    for k in hours:
        vals = [avg(g, 'in', k) for g in imp_groups]
        if any(v is None for v in vals): continue
        if not all(all(meters[m]['n'].get(k, 0) >= 4 for m in g if meters[m]['n'].get(k)) for g in imp_groups): continue
        imp = sum(vals)
        e = sum(avg(g, 'out', k) or 0 for g in B)
        p = sum(avg(g, 'in', k) or 0 for g in P)
        total += imp + (max(0.0, p - e) if B or P else 0)
    out[n] = total
for n in sorted(out): print(n, round(out[n]))
