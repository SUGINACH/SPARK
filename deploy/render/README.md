<div dir="rtl">

# SPARK בענן בחינם: Render ו-Neon

שירות אחד ב-Render מריץ את השרת ומגיש גם את אפליקציית הרשת. בסיס הנתונים נמצא ב-Neon, והכניסה היא עם חשבון Google. כל
הקבצים (תמונות, קבצי צריכה, הצעות) נשמרים בבסיס הנתונים, ולא על הדיסק של Render.

| רכיב | מסלול חינמי | מגבלות עיקריות |
|---|---|---|
| Render, שירות רשת | Free | נרדם אחרי 15 דקות בלי פניות, והפנייה הבאה מעירה אותו תוך כדקה. ‏512MB זיכרון |
| Neon, PostgreSQL | Free | ‏1GB אחסון, ובלי תאריך תפוגה (מסד חינמי של Render נמחק אחרי 30 יום, ולכן לא משתמשים בו) |
| Google, כניסה | חינם | אפליקציה במצב "בדיקה" מוגבלת למשתמשי בדיקה שמוסיפים בעצמכם |

## 1. בסיס הנתונים (Neon)

1. נרשמים ב-neon.com (אפשר עם חשבון GitHub) ויוצרים פרויקט: ספק AWS, אזור AWS Europe Central 1 (Frankfurt), שבו
   נמצא גם השירות ב-Render. Neon Auth נשאר כבוי, כי הכניסה היא דרך Google.
2. בחלון Connect מכבים את Connection pooling ומעתיקים את ה-Connection string. הוא מתחיל ב-`postgresql://` ומסתיים
   ב-`sslmode=require`.

## 2. השירות (Render)

1. ב-dashboard.render.com: ‏New ואז Blueprint, ובוחרים את המאגר SUGINACH/SPARK ואת הענף `spark-rebuild` (שם נמצא
   `render.yaml`).
2. Render מבקש ערכים:
   - `DATABASE_URL`: המחרוזת מ-Neon.
   - `BOOTSTRAP_COMPANY_NAME`: שם החברה שלכם במערכת.
   - `BOOTSTRAP_OWNER_EMAIL`: כתובת ה-Gmail שאיתה תיכנסו.
   - `OIDC_CLIENT_ID` ו-`OIDC_CLIENT_SECRET`: בינתיים `pending`. הערכים האמיתיים בשלב 3.
3. Apply. הבנייה הראשונה לוקחת כ-10 עד 15 דקות. בסופה מופיעה כתובת השירות, למשל `https://spark-xxxx.onrender.com`.

## 3. הכניסה עם Google

1. ב-console.cloud.google.com יוצרים פרויקט, ופותחים את Google Auth Platform (בעבר OAuth consent screen): קהל External,
   שם האפליקציה SPARK והכתובת שלכם. ברשימת משתמשי הבדיקה (Test users) מוסיפים את כתובת ה-Gmail שלכם.
2. יוצרים OAuth client (ב-Clients, או ב-Credentials ואז Create credentials) מסוג Web application. ב-Authorized redirect URIs:
   `https://<כתובת השירות>/auth/callback` בדיוק.
3. מעתיקים את ה-Client ID וה-Client secret ל-Render, בשירות: Environment, ושומרים. השירות נבנה ועולה מחדש.

## 4. הכניסה הראשונה

1. ב-Render, בשירות, Logs: השורה `Owner invitation` ואחריה קישור הזמנה (בתוקף 7 ימים). הוא נכתב פעם אחת, כשהחברה
   נוצרת.
2. פותחים את הקישור, נכנסים עם Google באותה כתובת ומאשרים. מעכשיו אתם הבעלים, ומשם מזמינים אחרים בהגדרות.
3. בהגדרות, "גיליון Google": מחברים את הגיליון. אפליקציית השטח בטלפון עובדת מול אותו גיליון.

## הערות

- כל דחיפה לענף `spark-rebuild` בונה ומעלה גרסה חדשה. המיגרציות רצות בעלייה.
- הפקת PDF מריצה Chromium. ב-512MB נוצר מסמך אחד בכל פעם (`PDF_CONCURRENCY=1`). אם השירות נופל בזמן הפקה, צריך מסלול
  עם יותר זיכרון.
- במסלול החינמי של Neon אין גיבוי לנקודת זמן ישנה. כדאי לייצא את נתוני החברה מדי פעם (הגדרות, ייצוא נתונים).
- השרת מתחבר בתפקיד הבעלים של Neon ועובר בכל טרנזקציה לתפקיד `app_user`, כך שההפרדה בין חברות (RLS) חלה.

</div>
