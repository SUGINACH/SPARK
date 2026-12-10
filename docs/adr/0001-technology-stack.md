<div dir="rtl">

# ADR-0001: ערימת הטכנולוגיה

- **סטטוס:** מאושר (10.12.2026)
- **הקשר:** `docs/product/02-cross-platform-build-plan.md` §2-§3 (חלופה A קיבלה 470 נקודות מול 370, 345 ו-325).

## החלטה

| שכבה | בחירה |
|---|---|
| ממשק | אפליקציית Web אחת ב-React + TypeScript (Vite), RTL ועברית תחילה |
| שולחן עבודה | Tauri 2 (Windows, macOS) שטוען את בניית ה-Web |
| נייד | Capacitor 8 (iOS, Android) שטוען את בניית ה-Web; PWA לדפדפן |
| שרת | Node.js 22 LTS, מונולית מודולרי על Fastify 5 |
| נתונים | PostgreSQL עם RLS, Drizzle ORM, מיגרציות SQL בניהול גרסאות |
| רקע | Redis + BullMQ |
| קבצים | אחסון אובייקטים תואם S3 |
| מסמכים | Chromium headless ל-PDF, ExcelJS ל-Excel |
| מנוע | `@spark/engine` (TypeScript טהור, שרת בלבד), `@spark/engine-lite` ללקוח |

## למה Fastify ולא NestJS

שניהם היו בתכנית. Fastify נבחר כי הוא דק, מהיר, עם אקוסיסטם סכמות (Zod → OpenAPI) טוב, ופחות "קסם" של DI ודקורטורים. מבנה מודולרי נשמר בקונבנציות: תיקייה לכל מודול, עם `routes`, `service`, `repo` ו-`schema`.

## השלכות

- קוד ממשק אחד לכל הפלטפורמות. יכולות מקומיות (מצלמה, קבצים, Keychain) דרך שכבת התאמה (`platform adapter`).
- המנוע רץ בשרת, ולכן תוצאה שמורה ניתנת לשחזור ולביקורת.
- אם הסימולציה לא תעמוד ביעד הביצועים, אפשר לכתוב את ליבתה ב-Rust/WASM בלי לשנות את הממשק שלה.

</div>
