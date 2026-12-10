# AGENTS.md: הנחיות לעבודה במאגר SPARK

הקובץ מיועד לכל מי שכותב קוד במאגר, אדם או כלי AI. הוא מבוסס על `docs/product/03-work-plan-to-production.md` §10.

## מקורות אמת

- **מה בונים:** `docs/product/01-product-specification.md` (דרישות, מודל נתונים, CALC-00..21).
- **איך בונים:** `docs/product/02-cross-platform-build-plan.md` ו-`docs/adr/`.
- **מה נשאר:** `docs/PLAN.md`. עדכנו אותו בכל PR שמסיים או משנה משימה.
- **החלטות פתוחות וסגורות:** `docs/decisions.md`.
- **נכונות חישובית:** `docs/product/04-calculation-verification-report.md` ו-`tools/golden/`.

השיחה עם ה-AI אינה מקור אמת. כל החלטה נרשמת במאגר.

## כללי עבודה

1. **משימה קטנה עם קריטריון קבלה.** PR אחד לכל שינוי. בדיקה נכתבת לפני הקוד או יחד איתו.
2. **אין "עובד" בלי CI ירוק.** הריצו `pnpm check` לפני שאתם מדווחים שמשהו הושלם, וצטטו את התוצאה.
3. **אסור:**
   - להעתיק פונקציה בין קבצים. קוד משותף עובר לחבילה ב-`packages/`.
   - לכתוב ערך רגולטורי (תעריף, מדרגה, שיעור מס, מע"מ, תאריך תחולה) בקוד. ערכים כאלה נמצאים רק ב-`packages/regulation/packs/`, עם מקור, תאריכי תחולה ורמת ודאות.
   - לכבות בדיקה, להוסיף `skip` או להחליש assertion כדי לעבור CI.
   - לשנות תוצאה של המנוע בלי לעדכן את וקטורי הזהב, להעלות את גרסת המנוע, ולהוסיף רשומה ל-`packages/engine/INTENTIONAL_DIFFS.md`.
   - לממש כללי שעון קיץ ידנית. כל המרות הזמן עוברות דרך `Intl` ומסד אזורי הזמן (ADR-0005).
   - לייבא את `@spark/engine` מקוד לקוח (web, desktop, mobile, ui). בלקוח משתמשים ב-`@spark/engine-lite` או ב-API (ADR-0003). ESLint אוכף זאת.
   - לקבוע התאמה הלכתית. המערכת מחשבת חלונות זמן לפי הגדרות שהחברה קובעת; היא אינה פוסקת.
   - לשלב שם, מיתוג, מחירים או נתונים של חברה או לקוח מסוימים בקוד, בבדיקות או בנתוני דוגמה. נתוני דוגמה הם בדויים ומסומנים כך.
4. **שפה:** מסמכים ומחרוזות ממשק בעברית; מזהים, הודעות commit ותיעוד API באנגלית. מחרוזות ממשק עוברות דרך `packages/i18n`.
5. **שינויי חישוב** נסקרים גם על ידי אדם שמכיר את התחום (מהנדס או רו"ח, לפי העניין).
6. **ודאות:** ערך עם ודאות `low` או `unverified` מוצג למשתמש עם סימון, ולעולם לא מוצג ללקוח קצה כעובדה.

## מבנה

```text
apps/       web (ממשק יחיד), api, worker, desktop (Tauri), mobile (Capacitor)
packages/   engine (שרת בלבד), engine-lite, domain, regulation, ui, i18n, api-client, templates
tools/      golden (ערכי ייחוס מספריות בלתי תלויות), legacy-import
docs/       product (01-04), adr, decisions.md, PLAN.md, security
```

## פקודות

```bash
pnpm install
pnpm check            # lint + typecheck + test + format:check
pnpm test             # כל הבדיקות (Turborepo)
pnpm golden:generate  # יצירה מחדש של ערכי הייחוס (Python: pyluach, astral, numpy-financial)
```

## הגדרת "בוצע"

ראו `docs/product/03-work-plan-to-production.md` §5. בקצרה: בדיקות, CI ירוק, אין שגיאות טיפוסים או לינט, מחרוזות ב-i18n ונבדקו ב-RTL, תיעוד עודכן, תכונה חלקית מאחורי דגל.
