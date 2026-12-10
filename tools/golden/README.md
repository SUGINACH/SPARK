<div dir="rtl">

# ערכי ייחוס (Golden Fixtures)

ערכים צפויים שנוצרו מספריות **בלתי תלויות** במנוע, לבדיקת `@spark/engine` (מסמך 02 §5.5, מסמך 04 §9). הספריות האלה הן כלי בדיקה בלבד ואינן חלק מהמוצר.

| קובץ | תוכן | מקור |
|---|---|---|
| `fixtures/hebrew-dates.json` | תאריך עברי לכל יום 2020-2035 (5,844 ימים) | pyluach |
| `fixtures/holidays-israel.json` | חגים וצומות (מנהג ארץ ישראל), ו-128 ימים טובים 2020-2035 | pyluach |
| `fixtures/sun-2026.json` | זריחה ושקיעה לכל יום ב-2026: תל אביב, ירושלים, אילת | astral |
| `fixtures/dst-asia-jerusalem.json` | מעברי שעון 2020-2040 | Python zoneinfo (tzdata) |
| `fixtures/finance.json` | PMT, IPMT, PPMT, NPV, IRR, MIRR: 40+40 מקרים אקראיים קבועים, וערכי מסמך 04 | numpy-financial |

## יצירה מחדש

<div dir="ltr">

```bash
pip install pyluach astral numpy numpy-financial    # test-only
pnpm golden:generate
git diff tools/golden/fixtures                      # review like code
```

</div>

ה-CI מריץ את היוצר ומוודא שאין הבדל מהקבצים במאגר. שינוי בערכי הייחוס (למשל אחרי עדכון tzdata) נסקר כמו קוד.

## מה עוד יגיע לכאן (P0-04)

10-20 קובצי חח"י אמיתיים, **אנונימיים**, עם תוצאה ידועה, מחברת הפיילוט. אין להכניס למאגר קובץ שלא עבר הסרת פרטים מזהים.

</div>
