<div dir="rtl">

# SPARK

מערכת לחברות סולאר ואגירה: ניהול לקוחות ופרויקטים, ניתוח צריכה מקובצי חח"י, תכנון ומידוד מערכות, כלכלה, הצעות מחיר ופורטל לקוח. המוצר כללי ומתאים לכל חברה; כל חברה מגדירה את המיתוג, המחירונים, התבניות וההגדרות שלה.

> **מצב:** בנייה מחדש לפי מסמכי המוצר. הפרוטוטייפ הקודם (Google Sheets + Apps Script) נשאר בענפים האחרים לצורך השוואה בלבד.

## מסמכים

| מסמך | תוכן |
|---|---|
| [`docs/product/`](docs/product/README.md) | אפיון, תכנית בנייה, תכנית עבודה, ודוח אימות חישובים |
| [`docs/PLAN.md`](docs/PLAN.md) | מצב התכנית |
| [`docs/decisions.md`](docs/decisions.md) | החלטות המוצר D-01..D-15 |
| [`docs/adr/`](docs/adr) | החלטות ארכיטקטורה |
| [`AGENTS.md`](AGENTS.md) | כללי עבודה במאגר, לאנשים ולכלי AI |

## מבנה

<div dir="ltr">

```text
apps/       web, api, worker, desktop (Tauri), mobile (Capacitor)
packages/   engine, engine-lite, domain, regulation, ui, i18n, api-client, templates
tools/      golden (reference values), legacy-import
docs/       product, adr, security, external
```

</div>

## הרצה

דרישות: Node.js 22, pnpm 10. ל-`tools/golden` גם Python 3 עם pyluach, astral ו-numpy-financial.

<div dir="ltr">

```bash
pnpm install
pnpm check                      # lint, types, unit tests, formatting
```

</div>

הרצה מקומית של השרת והאפליקציה, עם מסד PGlite בתוך התהליך וחברת הדגמה בדויה:

<div dir="ltr">

```bash
export DEV_AUTH_SECRET="$(openssl rand -hex 32)"
pnpm --filter @spark/api seed:dev          # prints a company id and a dev token
AUTH_MODE=dev pnpm --filter @spark/api dev  # API on :8080
pnpm --filter @spark/web dev                # web on :5173, proxies /api
```

</div>

או הכול בקונטיינרים, עם PostgreSQL אמיתי (פירוט ב-`deploy/README.md`):

<div dir="ltr">

```bash
cp deploy/compose/.env.example .env && docker compose up --build -d
docker compose run --rm seed
```

</div>

בדיקות דפדפן ונגישות (Playwright ו-axe), ובדיקה שקוד השרת לא נכנס לחבילת הלקוח:

<div dir="ltr">

```bash
pnpm --filter @spark/web exec playwright install chromium
pnpm --filter @spark/web e2e
pnpm --filter @spark/web build && pnpm bundle:check
```

</div>

## רישוי

קוד קנייני. כל הזכויות שמורות לבעלי המאגר.

</div>
