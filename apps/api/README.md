<div dir="rtl">

# @spark/api: שרת SPARK

מונולית מודולרי על Fastify 5, עם PostgreSQL ו-Row-Level Security לכל חברה (ADR-0006). מנוע החישוב רץ כאן בלבד (ADR-0003).

## הרצה מקומית

<div dir="ltr">

```bash
export AUTH_MODE=dev DEV_AUTH_SECRET=$(openssl rand -hex 24)
pnpm --filter @spark/api seed:dev     # fictional demo company + owner; prints company id and a dev token
pnpm --filter @spark/api dev          # http://localhost:8080 ; OpenAPI at /openapi.json
```

</div>

בלי `DATABASE_URL` השרת משתמש ב-PGlite (PostgreSQL בתוך התהליך) בתיקייה `.data/`. מצב `dev` של זהות אסור בייצור (נבדק בהפעלה).

## בנייה

`pnpm --filter @spark/api build` יוצר ב-`dist/` שלושה קבצים: `server.mjs`, `migrate.mjs` ו-`seed.mjs` (הדגמה בלבד). חבילות ה-workspace (קוד TypeScript) נארזות לתוכם, וחבילות צד שלישי נשארות ב-`node_modules` (`pnpm deploy --prod`). התמונה: `apps/api/Dockerfile`.

## PostgreSQL בייצור

1. מנהל המסד יוצר את התפקידים פעם אחת: `scripts/postgres-roles.sql` (`spark_owner` מריץ מיגרציות, `spark_app` הוא השרת, ושניהם בלי `BYPASSRLS`).
2. המיגרציות רצות בתפקיד `spark_owner`: `DATABASE_URL=postgres://spark_owner@… pnpm --filter @spark/api migrate` (או `node dist/migrate.mjs` מתוך הבנייה).
3. השרת מתחבר בתפקיד `spark_app` עם `DB_ASSUME_ROLE=false`. התפקיד אינו הבעלים של הטבלאות, ולכן RLS חל על כל שאילתה.

כל בדיקות ה-API רצות גם מול PostgreSQL אמיתי עם התפקידים האלה (ב-CI: PostgreSQL 16):

<div dir="ltr">

```bash
psql "$ADMIN_URL" -f apps/api/scripts/postgres-roles.sql
TEST_PG_ADMIN_URL="$ADMIN_URL" pnpm --filter @spark/api test   # a fresh database per test file
```

</div>

ההרצה הזו מצאה שתי תקלות שלא נראו ב-PGlite (שבו המיגרציות רצות כמשתמש-על), ושתיהן תוקנו: פונקציית `SECURITY DEFINER` לאיתור קישורי פורטל לא מצאה דבר תחת `FORCE ROW LEVEL SECURITY`, והוחלפה במדיניות שמראה לשיחה רק את הקישור שה-hash שלו הוצג (מיגרציה 0005); ושגיאה בחיבור רדום הייתה מפילה את התהליך, ועכשיו היא נרשמת והחיבור מוחלף.

## משתני סביבה

| משתנה | תפקיד |
|---|---|
| `DATABASE_URL` | חיבור PostgreSQL. בייצור: תפקיד בלי `BYPASSRLS` |
| `DB_ASSUME_ROLE` | `true` כשמתחברים בתפקיד מורשה ויש לעבור ל-`app_user` בכל טרנזקציה |
| `RUN_MIGRATIONS` | הרצת מיגרציות בהפעלה. מומלץ: `pnpm --filter @spark/api migrate` בתפקיד הבעלים |
| `AUTH_MODE` | `oidc` (ברירת מחדל) או `dev` |
| `OIDC_ISSUER`, `OIDC_AUDIENCE`, `OIDC_JWKS_URL` | אימות אסימוני ספק הזהות |
| `CORS_ORIGINS` | רשימת מקורות מורשים, מופרדת בפסיקים |
| `PDF_ENABLED` | `false` מכבה הפקת PDF (נקודות ה-PDF מחזירות 503) |
| `PDF_CHROME_PATH` | נתיב ל-Chromium להפקת PDF. ריק: הדפדפן שהותקן ב-`playwright install chromium` |
| `TRUST_PROXY` | `true` מאחורי מאזן עומסים, כדי שכתובת החותם בפורטל תילקח מ-`X-Forwarded-For` |

## מודל האבטחה

1. **זהות:** אסימון Bearer (OIDC). התפקידים לא נלקחים מהאסימון: הם נקראים מטבלת החברויות לפי המשתמש והחברה (`X-Tenant-Id`), דרך פונקציה מוגבלת (`app_resolve_membership`).
2. **הרשאות:** לפי תפקיד (`owner`, `admin`, `sales`, `engineer`, `viewer`), מטבלה אחת ב-`@spark/domain`. כל נתיב מוגדר דרך `defineRoute`, כך שאי אפשר לדלג על אימות, הרשאה ובדיקת קלט.
3. **בידוד:** כל טבלה עם נתוני חברה מוגנת ב-RLS (מופעל ומאולץ). מזהה החברה נקבע לטרנזקציה בלבד, מהזהות המאומתת. בלי חברה מוגדרת, שאילתות מחזירות אפס שורות. מפתחות זרים מורכבים (`tenant_id`, `id`) מונעים קישור לרשומה של חברה אחרת.
4. **ביקורת:** כל שינוי נרשם באותה טרנזקציה ב-`audit_log`, עם המשתמש, מזהה הבקשה והשדות שהשתנו. האפליקציה יכולה רק להוסיף ולקרוא. טקסט חופשי (הערות) לא מועתק ליומן.
5. **בקשה ללא הרשאה לרשומה של חברה אחרת** מקבלת 404, כדי לא לחשוף שהרשומה קיימת.

הבדיקות (`test/security.test.ts`) מוודאות את כל אלה, כולל בדיקה שכל טבלה עם `tenant_id` מוגנת, כך שטבלה חדשה בלי RLS תכשיל את ה-CI.

## נתיבים

ר' `/openapi.json`. בקצרה: `/v1/me` (כולל ההרשאות לפי התפקיד), לקוחות, אנשי קשר ואתרים, פרויקטים, שלבים ופעילויות, יומן ביקורת, ערכת הרגולציה ויישובים, ניתוח קובץ מונה, הערכה מהירה, הערכת תכנון מלאה, הנחות החברה (`/v1/settings/company`) תכנונים של פרויקט (`/v1/projects/:id/designs`, `/v1/designs/:id`), עם כתב כמויות שמתומחר מהמחירון ונשמר בתכנון, וקטלוג ומחירונים (`/v1/catalog/...`). עלות ומרווח מוחזרים רק לתפקידים עם `catalog:cost`, בקטלוג, בכתב הכמויות ובייצוא.

### הצעות מחיר ופורטל

גרסת הצעה שומרת את כל הנתונים שהלקוח רואה, את המסמך עצמו ואת ה-SHA-256 שלו. המחירים נגזרים מההשקעה בתכנון, ולכן המחיר והכלכלה תמיד תואמים; הנחה מחשבת מחדש את התכנון במחיר המוזל (ההחלפות העתידיות נשארות לפי המחיר המלא). הפורטל (`/v1/portal/:token`) לא דורש כניסה: האסימון נשמר רק כ-hash. הפונקציה `app_resolve_portal_link` מציגה לשיחה את הקישור שה-hash שלו הוצג ותו לא (מדיניות `portal_lookup`), ומשם כל פעולה רצה בהקשר ה-RLS של החברה. יומן ההצעה (`proposal_events`) פתוח להוספה ולקריאה בלבד.

### תכנונים

תכנון נשמר עם הקלט, התוצאה המלאה של המנוע, גרסת המנוע וגרסת ערכת הרגולציה, ואינו משתנה אחרי השמירה: שינוי הוא תכנון חדש, כך שהצעת מחיר שתיבנה עליו תמיד תצביע על אותם מספרים. השרת מחליט על חלק מהנתונים ומפרט אותם ב-`result.assumptions`: מיקום (קואורדינטות האתר, היישוב מהאתר או מהכתובת, או מיקום ברירת המחדל של החברה), תעריף (של האתר או תעו"ז מתח נמוך), פרופיל צריכה טיפוסי, ושנת הבסיס של לוח השנה.

</div>
