# בדיקות דפדפן ושרת (לא חובה לפריסה)

מריצות את כל הזרימה בדפדפן (Playwright/jsdom) מול **שרת בדיקה מקומי** — וכעת גם את **השרת הפרטי עצמו** (`server.js`):

| קבוצה | נגד מה | קבצים |
|---|---|---|
| שרת פרטי (local) | `server.js` כתהליך בן | `server_test.js` (29 בדיקות), `server_site_test.js` (9, קצה-לקצה עם jsdom) |
| שרת בדיקה שמחקה Apps Script | `fake_gas_server.js`‏ (POST ל-‎/exec, הפניה 302, בלי preflight, HMAC ו-tokeninfo של Google מדומים, Code.gs האמיתי על גיליון מדומה) | `auth_server_test.js`, `api_p*.py`, `api_auth.py`, `api_google.py`, `api_conn.py`, `api_selftest.py`, `api_demo.py`, `api_sim.py` |
| דפים ב-jsdom | ‎`python -m http.server <port>` | שאר קבצי ה-‎*_test.js (כל קובץ מצפה לפורט משלו, ר' בראש הקובץ) |

הבדיקות לא מוכיחות התנהגות של Google עצמו (CORS, מכסות, זמני ריצה, Google Sign-In אמיתי) או את מצב ה-proxy מול Apps Script אמיתי: את זה בודקים בפריסה אמיתית, ובדף `selftest.html` שבאתר.

דרישות: `pip install playwright && playwright install chromium`, ו-Node. בתיקייה שמכילה את תיקיית האתר: `npm i papaparse@5.4.1 xlsx@0.18.5 chart.js@4.4.1 eslint@8` (תיקיית `node_deps`). הספריות מ-CDN מוחלפות בקבצים מקומיים בזמן הבדיקה.
משתני סביבה: `BS_WORK` (התיקייה שמכילה את האתר ואת `node_deps`, ברירת מחדל `/home/claude/work`), `BS_SITE` (שם תיקיית האתר, ברירת מחדל `site`).

| קובץ | מה בודק |
|---|---|
| `auth_server_test.js` | כניסה בשרת (41 בדיקות): סיסמה, תפקידים, נעילה, פקיעה, ביטול משתמש, Google, אחסון סיסמאות |
| `api_p1.py` ← `api_p2.py` ← `api_p3.py` | זרימה מלאה עם מפתח שירות: CRM, שלבים 1-3, שמירת עמודות, ייצוא, הצעה. `api_p1` מאפס מצב |
| `api_auth.py` | מסך כניסה בדפדפן: סיסמה שגויה/נכונה, לשונית שנייה, יציאה, צפייה בלבד, פקיעה באמצע שימוש, נעילה |
| `api_google.py` | כניסה עם Google (סקריפט Google מדומה) |
| `api_conn.py` | חלון החיבור, מצב דמו, הודעות שגיאה, ניתוק |
| `api_selftest.py` | דף הבדיקה העצמית כעורך וכצפייה בלבד |
| `api_demo.py` | דף הבדיקה העצמית במצב דמו |
| `api_sim.py` | סימולציית האגירה בשלב 2, "קבע כבסיס", דוח שלב 3, ולקוח בלי נתוני שלב 1 |

חשוב: לוודא ש-`BS_SITE` מצביע על הבנייה העדכנית (בבדיקה ראשונה בטעות רצה בנייה ישנה).
בנוסף, `tools/lint_undefined.py` סורק זיהוי משתנים/פונקציות לא מוגדרים בכל הדפים (תפס את `detectStepHours` ו-`fmtDateInput`).
