<div dir="rtl">

# ADR-0002: Monorepo וכלי פיתוח

- **סטטוס:** מאושר (10.12.2026)

## החלטה

- **pnpm 10** עם workspaces, ו-**Turborepo** להרצת משימות ומטמון.
- **TypeScript 6.0** במצב strict, כולל `noUncheckedIndexedAccess`. TypeScript 7 לא נבחר כרגע: `typescript-eslint` 8.75 תומך עד `<6.1.0`. נשדרג כשהתמיכה תתפרסם.
- **חבילות פנימיות מייצאות קוד TypeScript** (`"exports": "./src/index.ts"`). Vite, Vitest ו-tsx מתרגמים אותן. השרת נארז לייצור ב-esbuild.
- **ESLint** (flat config) עם `typescript-eslint`, ו-**Prettier**. `no-undef` פעיל בקובצי JavaScript (לקח מהפרוטוטייפ). כלל `no-restricted-imports` חוסם את המנוע המלא בקוד לקוח.
- **Vitest** לבדיקות יחידה, **fast-check** לבדיקות תכונות, **Playwright** לקצה-לקצה.
- **Python** משמש רק ב-`tools/golden` ליצירת ערכי ייחוס מספריות בלתי תלויות (pyluach, astral, numpy-financial). הוא אינו תלות של המוצר.
- גרסאות התלויות מקובעות (בלי `^`) כדי שבנייה תהיה ניתנת לשחזור; Renovate יציע שדרוגים.

## השלכות

- פקודה אחת לכל הבדיקות: `pnpm check`.
- כל חבילה ניתנת לבדיקה בנפרד (`pnpm --filter @spark/engine test`).

</div>
