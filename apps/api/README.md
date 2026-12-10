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

## משתני סביבה

| משתנה | תפקיד |
|---|---|
| `DATABASE_URL` | חיבור PostgreSQL. בייצור: תפקיד בלי `BYPASSRLS` |
| `DB_ASSUME_ROLE` | `true` כשמתחברים בתפקיד מורשה ויש לעבור ל-`app_user` בכל טרנזקציה |
| `RUN_MIGRATIONS` | הרצת מיגרציות בהפעלה. מומלץ: `pnpm --filter @spark/api migrate` בתפקיד הבעלים |
| `AUTH_MODE` | `oidc` (ברירת מחדל) או `dev` |
| `OIDC_ISSUER`, `OIDC_AUDIENCE`, `OIDC_JWKS_URL` | אימות אסימוני ספק הזהות |
| `CORS_ORIGINS` | רשימת מקורות מורשים, מופרדת בפסיקים |

## מודל האבטחה

1. **זהות:** אסימון Bearer (OIDC). התפקידים לא נלקחים מהאסימון: הם נקראים מטבלת החברויות לפי המשתמש והחברה (`X-Tenant-Id`), דרך פונקציה מוגבלת (`app_resolve_membership`).
2. **הרשאות:** לפי תפקיד (`owner`, `admin`, `sales`, `engineer`, `viewer`), מטבלה אחת ב-`@spark/domain`. כל נתיב מוגדר דרך `defineRoute`, כך שאי אפשר לדלג על אימות, הרשאה ובדיקת קלט.
3. **בידוד:** כל טבלה עם נתוני חברה מוגנת ב-RLS (מופעל ומאולץ). מזהה החברה נקבע לטרנזקציה בלבד, מהזהות המאומתת. בלי חברה מוגדרת, שאילתות מחזירות אפס שורות. מפתחות זרים מורכבים (`tenant_id`, `id`) מונעים קישור לרשומה של חברה אחרת.
4. **ביקורת:** כל שינוי נרשם באותה טרנזקציה ב-`audit_log`, עם המשתמש, מזהה הבקשה והשדות שהשתנו. האפליקציה יכולה רק להוסיף ולקרוא. טקסט חופשי (הערות) לא מועתק ליומן.
5. **בקשה ללא הרשאה לרשומה של חברה אחרת** מקבלת 404, כדי לא לחשוף שהרשומה קיימת.

הבדיקות (`test/security.test.ts`) מוודאות את כל אלה, כולל בדיקה שכל טבלה עם `tenant_id` מוגנת, כך שטבלה חדשה בלי RLS תכשיל את ה-CI.

## נתיבים

ר' `/openapi.json`. בקצרה: `/v1/me`, לקוחות, אנשי קשר ואתרים, פרויקטים, שלבים ופעילויות, יומן ביקורת, ערכת הרגולציה ויישובים, ניתוח קובץ מונה, הערכה מהירה, והערכת תכנון מלאה.

</div>
