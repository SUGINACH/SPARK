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
