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
4. חברה חדשה נוצרת בתפקיד `spark_owner`: `node dist/create-company.mjs --name "…" --owner-email …` (או `pnpm --filter @spark/api create-company …`). הפקודה מדפיסה קישור הזמנה לבעלים הראשון (`docs/guide/admin.md`).

כל בדיקות ה-API רצות גם מול PostgreSQL אמיתי עם התפקידים האלה (ב-CI: PostgreSQL 16):

<div dir="ltr">

```bash
psql "$ADMIN_URL" -f apps/api/scripts/postgres-roles.sql
TEST_PG_ADMIN_URL="$ADMIN_URL" pnpm --filter @spark/api test   # a fresh database per test file
```

</div>

ההרצה הזו מצאה שתי תקלות שלא נראו ב-PGlite (שבו המיגרציות רצות כמשתמש-על), ושתיהן תוקנו: פונקציית `SECURITY DEFINER` לאיתור קישורי פורטל לא מצאה דבר תחת `FORCE ROW LEVEL SECURITY`, והוחלפה במדיניות שמראה לשיחה רק את הקישור שה-hash שלו הוצג (מיגרציה 0005); ושגיאה בחיבור רדום הייתה מפילה את התהליך, ועכשיו היא נרשמת והחיבור מוחלף.

### בדיקת עומס (H-02)

`scripts/load-test.ts` ממלא מסד חדש ב-20 חברות בדויות (11,500 לקוחות ופרויקטים), מפעיל את השרת על פורט אמיתי ומודד מסכים, תכנון, קובץ מונה, חיפוש גודל ו-PDF מול התקציבים של NFR-01. התוצאות והממצאים: [`docs/product/verification/load-test.md`](../../docs/product/verification/load-test.md).

<div dir="ltr">

```bash
TEST_PG_ADMIN_URL="$ADMIN_URL" pnpm --filter @spark/api exec tsx scripts/load-test.ts --breakdown --out load-results.json
# --quick: less data and shorter runs; --no-pdf: without Chromium; --seed-only: keep the database to look at query plans
```

</div>

## משתני סביבה

| משתנה | תפקיד |
|---|---|
| `DATABASE_URL` | חיבור PostgreSQL. בייצור: תפקיד בלי `BYPASSRLS` |
| `DB_ASSUME_ROLE` | `true` כשמתחברים בתפקיד מורשה ויש לעבור ל-`app_user` בכל טרנזקציה |
| `RUN_MIGRATIONS` | הרצת מיגרציות בהפעלה. מומלץ: `pnpm --filter @spark/api migrate` בתפקיד הבעלים |
| `AUTH_MODE` | `oidc` (ברירת מחדל) או `dev` |
| `OIDC_ISSUER`, `OIDC_JWKS_URL` | ספק הזהות: המנפיק והמפתחות שבהם השרת מאמת אסימונים |
| `OIDC_CLIENT_ID` | הלקוח של אפליקציית הרשת אצל הספק (קוד הרשאה עם PKCE). חובה ב-`AUTH_MODE=oidc` |
| `OIDC_AUDIENCE` | קהלים שהשרת מקבל, מופרדים בפסיקים. ברירת מחדל: `OIDC_CLIENT_ID`, כלומר אסימוני הזהות של אפליקציית הרשת. אפשר להוסיף קהל של API, לאינטגרציות |
| `OIDC_CLIENT_SECRET` | רק לספק שדורש לקוח חסוי גם לאפליקציה בדפדפן |
| `OIDC_SCOPES` | ברירת מחדל `openid email profile`. בספקים שנותנים אסימון רענון רק כשמבקשים, מוסיפים `offline_access` |
| `CORS_ORIGINS` | רשימת מקורות מורשים, מופרדת בפסיקים |
| `PDF_ENABLED` | `false` מכבה הפקת PDF (נקודות ה-PDF מחזירות 503) |
| `SHEETS_TOKEN_KEY` | 32 בתים אקראיים ב-base64 (`openssl rand -base64 32`) שמצפינים את אסימון המכשיר של גיליון Google במסד. ריק: אי אפשר לחבר גיליון (ADR-0009) |
| `PDF_CHROME_PATH` | נתיב ל-Chromium להפקת PDF. ריק: הדפדפן שהותקן ב-`playwright install chromium` |
| `TRUST_PROXY` | `true` מאחורי מאזן עומסים, כדי שכתובת החותם בפורטל תילקח מ-`X-Forwarded-For` |
| `MAIL_MODE` | `off` (ברירת מחדל: המסכים מציעים להעתיק קישור), `log` (ההודעות נרשמות ביומן ולא נשלחות, לבדיקה) או `smtp` |
| `SMTP_URL` | שרת הדואר היוצא, למשל `smtps://user:pass@smtp.example.com:465`. חובה כש-`MAIL_MODE=smtp` |
| `MAIL_FROM` | כתובת השולח, בדומיין שאומת אצל ספק הדואר (SPF/DKIM). שם החברה מופיע כשם השולח, ותשובות מגיעות לכתובת הדוא"ל שבפרטי החברה |
| `PUBLIC_APP_URL` | הכתובת הציבורית של האפליקציה, לבניית הקישורים בהודעות. חובה כשהדוא"ל פעיל |
| `JOBS_MODE` | `inline` (ברירת מחדל): עבודות רקע, דוא"ל יוצא ומדיניות שמירה רצים בתהליך השרת. `worker`: השרת רק מוסיף עבודות לתור, ותהליכי `node dist/worker.mjs` מריצים אותן |
| `JOB_CONCURRENCY` | עבודות שתהליך אחד מריץ במקביל, כל אחת ב-thread משלה (בערך אחת לליבה). ברירת מחדל: 1 |
| `PDF_CONCURRENCY` | מסמכי PDF שתהליך אחד מפיק במקביל; השאר ממתינים. ברירת מחדל: 2 |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | אוסף OpenTelemetry בפרוטוקול OTLP/HTTP, למשל `http://localhost:4318`. ריק: אין מעקב |
| `OTEL_SERVICE_NAME` | שם השירות בעקבות. ברירת מחדל: `spark-api`, ובתהליך עבודות `spark-worker` |
| `OTEL_TRACES_SAMPLER_ARG` | החלק מהעקבות החדשות שנשמר, בין 0 ל-1. בקשה שהגיעה עם עקבה נשמרת לפי החלטת השולח. ברירת מחדל: 1 |

### מעקב (OpenTelemetry)

כשמוגדר אוסף, כל בקשה לנתיב של ה-API נרשמת כ-span מסוג שרת בשם `METHOD /route`, עם קוד התשובה. בתוכו נרשמים span לכל טרנזקציה במסד (`db.transaction`) ולכל חישוב תכנון (`engine.evaluate_design`). בנוסף נרשמים הפקת PDF (`pdf.render`), שליחת דוא"ל (`email.send`) והרצת עבודה (`job.run`). כותרת `traceparent` (W3C) של הקורא נשמרת, ושורות יומן שנכתבות בתוך בקשה כוללות `trace_id` ו-`span_id`. ה-span כוללים מזהים, נתיבים, גדלים וקודי תשובה בלבד, בלי נתוני לקוחות (NFR-10).

### דוא"ל יוצא

הודעות (הזמנה לצוות, קישור להצעה, הודעה על חתימה) נכתבות לטבלת `email_outbox` באותה טרנזקציה של הפעולה, ונשלחות ברקע כל 15 שניות. כשל זמני מנוסה שוב בהשהיה גדלה (1, 4, 9, 16 דקות), ואחרי 5 ניסיונות ההודעה מסומנת כנכשלה. מסך ההגדרות מציג למנהלים את 50 ההודעות האחרונות ואת מצבן, בלי תוכן ההודעה.

## מודל האבטחה

1. **זהות:** אסימון Bearer (OIDC). התפקידים לא נלקחים מהאסימון: הם נקראים מטבלת החברויות לפי המשתמש והחברה (`X-Tenant-Id`), דרך פונקציה מוגבלת (`app_resolve_membership`).
2. **הרשאות:** לפי תפקיד (`owner`, `admin`, `sales`, `engineer`, `viewer`), מטבלה אחת ב-`@spark/domain`. כל נתיב מוגדר דרך `defineRoute`, כך שאי אפשר לדלג על אימות, הרשאה ובדיקת קלט.
3. **בידוד:** כל טבלה עם נתוני חברה מוגנת ב-RLS (מופעל ומאולץ). מזהה החברה נקבע לטרנזקציה בלבד, מהזהות המאומתת. בלי חברה מוגדרת, שאילתות מחזירות אפס שורות. מפתחות זרים מורכבים (`tenant_id`, `id`) מונעים קישור לרשומה של חברה אחרת.
4. **ביקורת:** כל שינוי נרשם באותה טרנזקציה ב-`audit_log`, עם המשתמש, מזהה הבקשה והשדות שהשתנו. האפליקציה יכולה רק להוסיף ולקרוא. טקסט חופשי (הערות) לא מועתק ליומן.
5. **בקשה ללא הרשאה לרשומה של חברה אחרת** מקבלת 404, כדי לא לחשוף שהרשומה קיימת.

הבדיקות (`test/security.test.ts`) מוודאות את כל אלה, כולל בדיקה שכל טבלה עם `tenant_id` מוגנת, כך שטבלה חדשה בלי RLS תכשיל את ה-CI.

## נתיבים

ר' `/openapi.json`. עותק שלו נשמר ב-`packages/api-client/openapi.json`, יחד עם טיפוסי TypeScript שנוצרים ממנו, ובדיקה נכשלת כשהם לא מעודכנים (ר' `packages/api-client/README.md`). המסמך מתאר את הבקשות ואת התשובות, וכל תשובה בבדיקות ה-API נבדקת מול הסכמה שלה במסמך (E-01, `test/contract.ts`). בקצרה: `/v1/me` (כולל ההרשאות לפי התפקיד), לקוחות, אנשי קשר ואתרים, פרויקטים, שלבים ופעילויות, יומן ביקורת, ערכת הרגולציה ויישובים, ניתוח קובץ מונה, הערכה מהירה, הערכת תכנון מלאה, הנחות החברה (`/v1/settings/company`) תכנונים של פרויקט (`/v1/projects/:id/designs`, `/v1/designs/:id`), עם כתב כמויות שמתומחר מהמחירון ונשמר בתכנון, וקטלוג ומחירונים (`/v1/catalog/...`). עלות ומרווח מוחזרים רק לתפקידים עם `catalog:cost`, בקטלוג, בכתב הכמויות ובייצוא.

### הצעות מחיר ופורטל

גרסת הצעה שומרת את כל הנתונים שהלקוח רואה, את המסמך עצמו ואת ה-SHA-256 שלו. המחירים נגזרים מההשקעה בתכנון, ולכן המחיר והכלכלה תמיד תואמים; הנחה מחשבת מחדש את התכנון במחיר המוזל (ההחלפות העתידיות נשארות לפי המחיר המלא). הפורטל (`/v1/portal/:token`) לא דורש כניסה: האסימון נשמר רק כ-hash. הפונקציה `app_resolve_portal_link` מציגה לשיחה את הקישור שה-hash שלו הוצג ותו לא (מדיניות `portal_lookup`), ומשם כל פעולה רצה בהקשר ה-RLS של החברה. יומן ההצעה (`proposal_events`) פתוח להוספה ולקריאה בלבד.

### תכנונים

תכנון נשמר עם הקלט, התוצאה המלאה של המנוע, גרסת המנוע וגרסת ערכת הרגולציה, ואינו משתנה אחרי השמירה: שינוי הוא תכנון חדש, כך שהצעת מחיר שתיבנה עליו תמיד תצביע על אותם מספרים. השרת מחליט על חלק מהנתונים ומפרט אותם ב-`result.assumptions`: מיקום (קואורדינטות האתר, היישוב מהאתר או מהכתובת, או מיקום ברירת המחדל של החברה), תעריף (של האתר או תעו"ז מתח נמוך), פרופיל צריכה טיפוסי, ושנת הבסיס של לוח השנה.

</div>

### עבודות רקע (B-07)

התור הוא הטבלה `jobs`. כל שרת או worker לוקח עבודות בתורן בפונקציה `app_jobs_claim` (`FOR UPDATE SKIP LOCKED`), כך שכל עבודה רצה פעם אחת גם כשיש כמה תהליכים. העבודה רצה ב-worker thread, והתהליך מעדכן את ההתקדמות ושולח "דופק" כל 15 שניות. עבודה שאין לה דופק שתי דקות, או שחיכתה בתור עשר דקות בלי שתהליך לקח אותה, מוצגת כקטועה ואפשר להריץ אותה שוב. בכיבוי מסודר (SIGTERM), עבודות שרצו בתהליך חוזרות לתור. מה שנדרש להרצה (`payload`, כולל נתוני הצריכה) נמחק כשהעבודה מסתיימת.

<div dir="ltr">

```bash
JOBS_MODE=worker node dist/server.mjs        # servers: only queue jobs
JOB_CONCURRENCY=4 node dist/worker.mjs       # one or more workers
```

</div>

