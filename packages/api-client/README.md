<div dir="rtl">

# @spark/api-client

שני לקוחות ל-API, מאותו מקור אמת: מסמך ה-OpenAPI שנבנה מסכמות ה-Zod של כל נתיב (B-09).

| לקוח | למי | מה מוקלד |
|---|---|---|
| `@spark/api-client` (כתוב ביד) | האפליקציות | הכול, כולל התשובות (DTO). בדיקה מוודאת שכל נתיב ושיטה שהוא קורא להם קיימים במסמך ה-OpenAPI |
| `@spark/api-client/typed` (נוצר) | אינטגרציות וסקריפטים | נתיבים, שיטות, פרמטרים בנתיב, שאילתה וגוף הבקשה, ישירות מהסכמות של הנתיבים. קריאה שה-API ידחה לא עוברת הידור. רוב התשובות עוד לא מתוארות במסמך, ולכן הן לא מוקלדות |

</div>

```ts
import { createTypedClient } from "@spark/api-client/typed";

const api = createTypedClient({ baseUrl: "https://api.example.com", token: () => getToken(), tenantId });
const { data, error } = await api.GET("/v1/projects/{id}/designs", { params: { path: { id } } });
```

<div dir="rtl">

## עדכון אחרי שינוי בנתיבים

`openapi.json` ו-`src/generated/paths.ts` נשמרים בריפו. הבדיקה `apps/api/test/openapi-client.test.ts` בונה אותם מחדש מהנתיבים ונכשלת כשהם לא מעודכנים. כדי לכתוב אותם מחדש:

</div>

```bash
UPDATE_OPENAPI=1 pnpm --filter @spark/api exec vitest run test/openapi-client.test.ts
```
