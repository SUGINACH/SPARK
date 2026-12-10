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
pnpm check
```

</div>

## רישוי

קוד קנייני. כל הזכויות שמורות לבעלי המאגר.

</div>
