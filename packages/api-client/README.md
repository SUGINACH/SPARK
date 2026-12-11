<div dir="rtl">

# @spark/api-client

שני לקוחות ל-API, מאותו מקור אמת: מסמך ה-OpenAPI של ה-API (B-09).

| לקוח | למי | מה מוקלד |
|---|---|---|
| `@spark/api-client` (כתוב ביד) | האפליקציות | הכול, כולל התשובות (DTO). בדיקה מוודאת שכל נתיב ושיטה שהוא קורא להם קיימים במסמך ה-OpenAPI |
| `@spark/api-client/typed` (נוצר) | אינטגרציות וסקריפטים | נתיבים, שיטות, פרמטרים בנתיב, שאילתה, גוף הבקשה והתשובה. קריאה שה-API ידחה לא עוברת הידור |

</div>

```ts
import { createTypedClient } from "@spark/api-client/typed";

const api = createTypedClient({ baseUrl: "https://api.example.com", token: () => getToken(), tenantId });
const { data, error } = await api.GET("/v1/projects/{id}/designs", { params: { path: { id } } });
```

<div dir="rtl">

## חוזה התשובות (E-01)

הבקשות מתוארות במסמך מסכמות ה-Zod של הנתיבים. התשובות מתוארות מהטיפוסים שהלקוח הכתוב ביד מצהיר עליהם (`request<CustomerDetail>(…)`):

1. `apps/api/scripts/response-schemas.ts` קורא את הקריאות ב-`src/index.ts` במהדר של TypeScript, והופך כל טיפוס תשובה ל-JSON Schema. התוצאה נשמרת ב-`apps/api/src/http/responses.generated.json`.
2. ה-API שם את הסכמות במסמך ה-OpenAPI שלו. נתיב שמצהיר על סכמת Zod משלו לתשובה (`response:`) קודם.
3. בכל בדיקות ה-API, כל תשובת JSON נבדקת מול הסכמה שלה במסמך. תשובה שלא מתאימה הופכת ל-500 עם הקוד `RESPONSE_CONTRACT` ועם השדה שלא מתאים, והבדיקה שקראה לה נכשלת.

שדות שהלקוח לא מכיר מותרים, כי הלקוח יכול להתעלם מהם. החריג: תשובות לאנשים מחוץ לחברה (הפורטל וטופס הנתונים, הפעולות בלי הרשאה) חייבות להכיל בדיוק את השדות שבטיפוס, כדי ששדה פנימי לא ידלוף אליהם.

## עדכון אחרי שינוי בטיפוס תשובה או בנתיב

`openapi.json`, `src/generated/paths.ts` וסכמות התשובות נשמרים בריפו. הבדיקה `apps/api/test/openapi-client.test.ts` בונה אותם מחדש ונכשלת כשהם לא מעודכנים. כדי לכתוב אותם מחדש:

</div>

```bash
UPDATE_OPENAPI=1 pnpm --filter @spark/api exec vitest run test/openapi-client.test.ts
```
