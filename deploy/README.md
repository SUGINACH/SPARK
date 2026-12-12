<div dir="rtl">

# הרצה ופריסה

## הרצה על מחשב אחד (הערכה והדגמה)

כל מה שצריך הוא Docker עם Compose. הפקודות יוצרות שלושה קונטיינרים: PostgreSQL 16, שרת ה-API (כולל Chromium להפקת PDF) ואפליקציית הרשת מאחורי Caddy, וזמינות בכתובת `http://localhost:8080`.

<div dir="ltr">

```bash
cp deploy/compose/.env.example .env        # then replace every value
docker compose up --build -d
docker compose run --rm seed               # prints a company id and a dev token
```

</div>

נכנסים עם מזהה החברה והאסימון שהודפסו. החברה שנוצרת בדויה ("חברת הדגמה (בדויה)"), וכל הנתונים שמוזנים נשמרים בכרך `db` של Compose.

מה קורה בהפעלה:

1. בפעם הראשונה ש-PostgreSQL עולה, `deploy/compose/10-roles.sh` יוצר את התפקידים (`spark_owner`, `app_user`, `spark_app`), קובע להם סיסמאות ויוצר את המסד `spark`.
2. השירות `migrate` מריץ את המיגרציות בתפקיד `spark_owner` ויוצא.
3. ה-API עולה בתפקיד `spark_app`, שאינו הבעלים של הטבלאות ואין לו `BYPASSRLS`, כך ש-RLS חל על כל שאילתה.
4. Caddy מגיש את האפליקציה, מעביר את `/api/*` לשרת, מוסיף כותרות אבטחה (כולל CSP), ואינו מגיש מפות מקור.

הכניסה בהרכב הזה היא מצב הפיתוח (`AUTH_MODE=dev`). שרת שרץ עם `NODE_ENV=production` מסרב למצב הזה, וגם מסרב לעלות בלי `DATABASE_URL`.

## ייצור

לפני ייצור חסרים שלושה דברים שתלויים בהחלטות ובחשבונות של הלקוח (D-11):

| נושא | מצב |
|---|---|
| כניסה | ספק זהות (OIDC) של החברה, ADR-0008. הכניסה מוכנה לכל ספק תקני (`AUTH_MODE=oidc`). חסרים הספק עצמו והרישום של האפליקציה בו (`docs/guide/admin.md`) |
| תשתית | חשבון ענן ואזור (ברירת מחדל מומלצת: AWS il-central-1), PostgreSQL מנוהל עם גיבויים, TLS, וניהול סודות |
| תפעול | ניטור, התראות ויעדי שירות (H-06), ונוהל שחזור (H-05) |

חברה נוצרת בפקודה `create-company`, שמזמינה את הבעלים הראשון (`docs/guide/admin.md`).

התמונות עצמן מוכנות לייצור: `apps/api/Dockerfile` (רץ כמשתמש לא מורשה, עם בדיקת בריאות) ו-`apps/web/Dockerfile`. משתני הסביבה של השרת מפורטים ב-`apps/api/README.md`.

## בדיקה ב-CI

המשימה `containers` בונה את שתי התמונות, מעלה את כל ההרכב, בודקת שהאפליקציה עונה ושה-API נגיש דרכה, ומריצה את `seed`.

</div>
