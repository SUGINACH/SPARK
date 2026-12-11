<div dir="rtl">

# מדריך ל-API

ה-API של SPARK משמש את האפליקציות של המוצר, ואפשר לחבר אליו מערכות של החברה: CRM, אתר, דוחות. כל מה שהאפליקציה עושה עובר בו.

## המסמך

`GET /openapi.json` הוא מסמך OpenAPI 3.1 של כל הפעולות. הבקשות מתוארות בו מסכמות ה-Zod שהשרת בודק בהן, והתשובות מסכמות שבדיקות ה-API בודקות מולן כל תשובה (E-01). עותק של המסמך נשמר ב-`packages/api-client/openapi.json`.

ב-TypeScript, הלקוח המחולל מקליד כל נתיב, פרמטר, גוף ותשובה:

</div>

```ts
import { createTypedClient } from "@spark/api-client/typed";

const api = createTypedClient({ baseUrl: "https://app.example.com/api", token: () => getToken(), tenantId });
const { data, error } = await api.GET("/v1/customers", { params: { query: { q: "כהן", limit: 20 } } });
```

<div dir="rtl">

## כניסה וחברה

כל בקשה נושאת שתי כותרות:

| כותרת | תוכן |
|---|---|
| `Authorization: Bearer <token>` | אסימון מספק הזהות של החברה (OIDC) |
| `X-Tenant-Id: <uuid>` | החברה. משתמש יכול להיות חבר בכמה חברות; `GET /v1/me/companies` מחזיר את החברות שלו, בלי הכותרת הזאת |

השרת בודק שהמשתמש חבר פעיל בחברה, ושהתפקיד שלו נותן את ההרשאה שהפעולה דורשת. ההרשאה של כל פעולה מופיעה במסמך בשדה `x-permission`, והטבלה של התפקידים וההרשאות נמצאת ב-`packages/domain` (`ROLE_PERMISSIONS`). `GET /v1/me` מחזיר את התפקידים ואת ההרשאות של המשתמש.

הפורטל וטופס הנתונים ללקוח (`/v1/portal/…`, `/v1/intake/…`, `/v1/public/…`) לא דורשים כניסה: האסימון שבקישור הוא ההרשאה.

## שגיאות

כל שגיאה באותו מבנה:

</div>

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Invalid request body.", "details": [{ "path": "email", "code": "invalid_format", "message": "Invalid email address" }] } }
```

<div dir="rtl">

| קוד מצב | מתי |
|---|---|
| 400 | קלט לא תקין (`VALIDATION_ERROR`, עם הפרטים לכל שדה), או בקשה שסותרת את הכללים |
| 401 | אין אסימון, או שהוא לא תקף |
| 403 | אין חברות בחברה, או אין הרשאה |
| 404 | לא קיים, או שייך לחברה אחרת. השרת לא מבדיל בין השניים |
| 409 | התנגשות: כפילות, או פעולה שהמצב לא מאפשר (תכנון שמשמש בהצעה, הזמנה שכבר נוצלה, שליחת דוא"ל בהתקנה שלא שולחת) |
| 410 | הצעה שתוקפה פג |
| 422 | המנוע לא יכול לחשב עם הקלט הזה, ומסביר למה. למשל `MISSING_PARAMETER` עם `details.needs`, כשקובץ מונה דורש תשובה |
| 429 | יותר מדי בקשות |
| 503 | הפקת PDF כבויה בהתקנה הזו |

ה-`code` יציב ומיועד לקוד. ה-`message` מיועד לאדם, באנגלית.

## מוסכמות

- **גרסה:** כל הנתיבים תחת `/v1`. שינוי שובר יקבל `/v2`.
- **רשימות:** `limit` (עד 200, ברירת מחדל 50) ו-`offset`.
- **מזהים:** uuid. **זמנים:** ISO 8601 ב-UTC. **תאריכים:** `YYYY-MM-DD`.
- **יחידות ומחירים:** kWh, kW, kWp. ש"ח לפני מע"מ, אלא אם השם אומר אחרת (`InclVat`). ערכים מחבילת הרגולציה באגורות, כמו במקור.
- **חישובים:** כל תוצאה של המנוע נושאת את גרסת המנוע, את גרסת חבילת הרגולציה, את רשימת הערכים שעליהם נשענה (`provenance`) ואזהרות. איך כל חישוב נעשה: `docs/methods/calculation-methods.md`.
- **עבודות ארוכות:** חיפוש גודל מחזיר עבודה (`202`), ובודקים אותה ב-`GET /v1/jobs/{id}` עד `done` או `failed`.
- **מעקב:** `X-Request-Id` בבקשה (8 עד 64 תווים) חוזר בתשובה וביומנים; בלעדיו השרת יוצר מזהה. כותרות `traceparent` של W3C ממשיכות את המעקב של הקורא.
- **מגבלת קצב:** 600 בקשות לדקה לכתובת, ופחות בנתיבים של קישורים ללקוח.

## דוגמה: לקוח, פרויקט ותכנון

</div>

```bash
API=https://app.example.com/api
H=(-H "Authorization: Bearer $TOKEN" -H "X-Tenant-Id: $TENANT" -H "Content-Type: application/json")

customer=$(curl -s "${H[@]}" -X POST "$API/v1/customers" \
  -d '{"kind":"business","name":"מפעל לדוגמה בע\"מ","vatReclaim":true}' | jq -r .id)
project=$(curl -s "${H[@]}" -X POST "$API/v1/projects" \
  -d "{\"customerId\":\"$customer\",\"title\":\"גג המפעל\"}" | jq -r .id)
curl -s "${H[@]}" -X POST "$API/v1/projects/$project/designs" -d '{
  "name": "60 קוו\"ט ו-100 קוט\"ש",
  "load": { "kind": "annual", "annualKwh": 120000, "propertyType": "office" },
  "system": { "kwp": 60, "batteryKwh": 100 },
  "metering": "selfConsumptionSurplus",
  "capexExVat": { "pv": 150000, "storage": 180000, "other": 0 }
}' | jq '{id, summary}'
```

<div dir="rtl">

הנתונים בדוגמה בדויים. התכנון משתמש בהנחות החברה ובחבילת הרגולציה שבתוקף, ורושם ב-`result.assumptions` כל מה שהשרת הניח בעצמו (מיקום, תעריף, פרופיל צריכה).

</div>
