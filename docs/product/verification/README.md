<div dir="rtl">

# סקריפטים לשחזור אימות החישובים

הסקריפטים מריצים את פונקציות החישוב של הפרוטוטייפ (ענף `unified-server`) ומשווים אותן לספריות ייחוס בלתי תלויות. התוצאות מתועדות ב-[`../04-calculation-verification-report.md`](../04-calculation-verification-report.md).

</div>

```bash
# 1. checkout of the legacy prototype next to this repo
git worktree add ../spark-legacy origin/unified-server
export SPARK_LEGACY_ROOT=$(pwd)/../spark-legacy
pip install numpy-financial pyluach astral        # Python 3.10+ (zoneinfo/tzdata)
cd docs/product/verification
node t_fin.js > fin_out.json && python3 fin_mirror.py          # pmt/IRR/NPV, staircase, financial model mirror + corrections
TZ=Asia/Jerusalem node t_cal.js && python3 cal_check.py        # Hebrew calendar, Yom Tov, sunset, Shabbat window, solar model
TZ=UTC node dst_check.js > /dev/null && python3 dst_check.py         # Israel DST rule vs IANA tzdata
TZ=Asia/Jerusalem node t_selfcons.js                           # self-consumption energy balance
```

<div dir="rtl">

## קובצי חח"י אמיתיים (E-17)

התוצאות: [`iec-real-files.md`](iec-real-files.md). הקבצים עצמם לא בענף (פרטים אישיים); מריצים על תיקייה מקומית:

</div>

```bash
pnpm --filter @spark/api exec tsx scripts/validate-meter-files.ts "<folder>"      # the new engine
python3 iec_independent.py "<folder>" 16:502=production                          # independent recomputation
git show origin/unified-server:consumption.html > /tmp/consumption.html
TZ=Asia/Jerusalem npx tsx iec_prototype.mjs /tmp/consumption.html "<folder>" ../../../packages/engine/src/ingest/csv.ts
```

<div dir="rtl">

## עומס וביצועים (H-02)

התוצאות: [`load-test.md`](load-test.md).

</div>

```bash
TEST_PG_ADMIN_URL=postgresql://postgres@127.0.0.1:5433/postgres \
  pnpm --filter @spark/api exec tsx scripts/load-test.ts --breakdown --out load-results.json   # the API under load
pnpm --filter @spark/web exec playwright test e2e/performance.spec.ts                         # screens in the browser
```
