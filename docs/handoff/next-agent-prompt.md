# Prompt for the next agent: finish, verify and extend SPARK

You are continuing work on SPARK, a generic CRM + quoting + solar/storage energy-analysis product for any solar
company. Repository: `github.com/SUGINACH/SPARK`, branch **`spark-rebuild`** (never `main`). The owner is a
Hebrew speaker: **write every message to him in Hebrew**, short and plain, and open each message with one line of
status: what is done, what is left, and your estimate of the share of the work done (in %).

Your job, in order: (A) get a verified baseline, (B) make CI green, (C) build the sizing wizard (spec below),
(D) finish the remaining company-independent items, (E) final verification and hand-off. Do **not** do anything
that adapts the product to one company (list in section F).

---

## 1. Read before touching anything

1. `AGENTS.md`, `CLAUDE.md`, `README.md`, `docs/PLAN.md` (status of every item), `docs/decisions.md`
   (D-01..D-15), `docs/adr/*` (0001..0009), `docs/product/*` (spec, build plan, work plan, calculation audit),
   `docs/methods/calculation-methods.md`, `docs/guide/{user,admin,api}.md`.
2. The code map:
   - `apps/api` Fastify 5 + Drizzle + PostgreSQL with **forced row-level security** (ADR-0006); tests run on
     PGlite, and a PostgreSQL suite runs when `TEST_PG_ADMIN_URL` is set. Migrations: `src/db/migrations.ts`,
     tables: `src/db/schema.ts`. Background jobs in-process (`src/background.ts`).
   - `apps/web` React 19, TanStack Query, react-router, Vite; Playwright e2e with axe in `apps/web/e2e`.
   - `apps/desktop` Electron Windows app: the API + PGlite + the web app on 127.0.0.1.
   - `apps/mobile` Capacitor 8 field app that talks **only** to the Google Sheet script.
   - `apps/sheet-script` the Sheet's Apps Script (`Code.gs`, protocol v3) + a Node harness that runs it in tests.
   - `packages/engine` (hourly simulation, sizing, economics), `engine-lite` (annual quick estimate),
     `regulation` (Israeli regulation pack: tariffs, staircase, VAT, dated values with sources), `domain` (zod
     schemas), `ui` (RTL design system), `i18n` (`he.ts` is the source of truth; keys are typed),
     `api-client`, `templates`.
   - Deploy: `deploy/` (compose), `deploy/render/` + `render.yaml` (Render + Neon + Google sign-in).
   - CI: `.github/workflows/{ci,apps,pages,codeql}.yml`.
3. Find the existing pattern before writing a new one. For a new API module copy the shape of a recent one
   (`src/modules/images`, `src/modules/sheets`); for a web page, a recent page and its test.

## 2. Hard rules (breaking any of these is a failed task)

- **No secrets in git.** Never commit tokens, passwords, connection strings, the Sheet's deployment URL or
  `.env` files. Before every commit: `git diff --cached | grep -ciE "github_pat[_]|gh[p]_|password=|neon[.]tech"` must
  print 0. If the owner gives you a GitHub token, use it only per command:
  `git -c http.extraHeader="Authorization: Basic <base64 of x-access-token:TOKEN>" push origin spark-rebuild`.
  Never write it to git config, files, or messages. Do not use any GitHub plugin or `gh`.
- **No real customer data** in code, tests, fixtures, screenshots or docs. `main` has real IEC consumption files
  (folder `דוחות_צריכה_חחי`) with personal data: you may read them locally for a manual check, never copy them,
  never commit them, never quote names, addresses, phone or meter numbers. Tests use invented data only.
- **Never invent numbers.** Tariffs, regulation tiers, VAT, yields, prices: from `packages/regulation` (with its
  sources) or from user input. If a value you need is missing, add it to the pack **with a cited official source**
  or stop and ask. A "reasonable default" without a source must be labelled as an assumption in the UI and in
  `docs/methods/calculation-methods.md`.
- **Row-level security.** Every new tenant table: `tenant_id` column, `ENABLE` + `FORCE ROW LEVEL SECURITY`,
  policy `tenant_isolation` using `app_current_tenant()`, grants to `app_user`, added to the `TENANT_TABLES`
  list, and an isolation test (tenant B cannot read or change tenant A's rows). Never query with the owner role
  in request code.
- **Do not make tests pass by weakening them.** No `.skip`, no deleting assertions, no `eslint-disable` to hide
  a problem, no lowering coverage or axe rules, no huge timeouts. Fix the cause. If a test is genuinely wrong,
  explain why in the commit message.
- **Hebrew UI, RTL.** Every user-facing string goes through `packages/i18n/src/he.ts` (typed keys); no Hebrew
  literals in components. Use logical CSS properties (`inline-start`, not `left`). The translator wraps numbers in
  FSI/PDI marks (U+2068/U+2069): in tests strip `[⁦-⁩]` before comparing text.
- **Units and money.** Keep kW, kWh, kWp, kVA distinct in names, types and labels. Every price says whether it
  includes VAT. Currency ₪.
- **No halachic determinations.** "Supply on Shabbat and holidays without the grid" may be a user goal; the
  product never states that a setup is halachically suitable; it shows that this needs rabbinic approval.
- **API response contract.** After changing any API response shape, regenerate and commit:
  `cd apps/api && pnpm -s exec tsx scripts/response-schemas.ts && UPDATE_OPENAPI=1 pnpm -s exec vitest run test/openapi-client.test.ts`.
- **Sheet protocol v3 stays compatible** (field app, API sync, `Code.gs`). If you change `Code.gs`, extend
  `apps/sheet-script/test/*`, update its README, and tell the owner he must redeploy a *New version* in Apps
  Script.
- **Versions.** Node 22 (`.nvmrc`, `engine-strict=true`): do not move to packages that need Node 24 (e.g.
  Capacitor 9). Pin exact versions as the repo does. Check that a version or GitHub Action tag exists (npm
  registry / GitHub API) before using it; do not trust memory.
- **Git.** Small commits, one per finished step, on `spark-rebuild`. Never force-push, never rewrite history,
  never commit generated folders (`dist/`, `apps/mobile/android/`, `apps/desktop/app/`, `release/`).

## 3. Mistakes you are likely to make (read twice)

1. Marking an item ✅ in `docs/PLAN.md` without tests and docs. Done = code + tests + Hebrew docs + gates green.
2. Writing a stub ("TODO: implement") and moving on. Finish each item or leave it explicitly open in PLAN.md.
3. Creating a parallel implementation (a second optimizer, a second HTTP client, a second form kit) instead of
   extending the existing one. Search first: `grep -rn "<concept>" apps packages`.
4. Forgetting the tenant context: a query that works in a PGlite unit test but fails on real PostgreSQL with
   `app_user`. Always run the PostgreSQL suite before committing API changes.
5. Using `left/right`, `margin-left`, or icons that point the wrong way in RTL.
6. Adding a string to `he.ts` but referencing a dynamic key that does not exist (`t.t(\`x.${v}\`)` must have a
   key for every value of `v`).
7. Hard-coding a regulation number "temporarily".
8. Letting property-based tests grow unbounded, so they time out on GitHub's 2-core runners.
9. Changing a workflow without checking the action tag exists.
10. Asking the owner technical questions you can answer yourself. Ask only for decisions that are his (money,
    policy, legal, visibility, accounts). When you ask, give 2-4 options and your recommendation.

## 4. Gates (run all before each commit that touches code)

```sh
pnpm install --frozen-lockfile
pnpm -s check            # lint, types, unit tests, formatting
pnpm -s build && pnpm -s bundle:check
pnpm -s licenses:check && pnpm audit --prod
# PostgreSQL suite (local PostgreSQL 16 on port 5433, see apps/api/package.json for the script):
TEST_PG_ADMIN_URL="postgresql://postgres@127.0.0.1:5433/postgres" pnpm --filter @spark/api test
# Browser + accessibility:
cd apps/web && pnpm -s exec playwright install chromium && pnpm -s e2e
```

Also: `pnpm --filter @spark/mobile test`, `pnpm --filter @spark/sheet-script test`. Record the baseline result of
every gate **before** your first change, so you know which failures are old.

## 5. Work items

### A. Baseline
Clone, install, run every gate, write the results (pass/fail per gate) to the owner.

### B. Make CI green (`.github/workflows/ci.yml`; it has failed for many runs)
1. `packages/engine/test/simulate.test.ts` (energy balance invariants, ~line 105) times out at 30 s on CI.
   Bound the generated sizes / `numRuns` so it runs in a few seconds; keep the invariants.
2. `aquasecurity/trivy-action@0.28.0` no longer resolves. Find an existing release via the GitHub API, pin it
   **by commit SHA** with the tag in a comment, and make sure the scan still fails on HIGH/CRITICAL.
3. Job "Containers build and run together", step "The web app serves the app and reaches the API" fails. Read
   that job's "Logs" step output, reproduce with `docker compose up --build` if you can, fix the cause.
4. Actions warn that Node 20 actions are deprecated: move `actions/checkout`, `setup-node`, `setup-java`,
   `upload-artifact`, Pages actions, `pnpm/action-setup` to current majors that exist (verify each tag).
5. `render.yaml`: add a build filter so only changes under `apps/api`, `apps/web`, `packages`, `deploy/render`,
   `pnpm-lock.yaml`, `render.yaml` rebuild on Render. In `deploy/render/Dockerfile` copy the manifests and
   install before `COPY . .` so dependency layers are cached.
6. Green = `CI`, `Apps` (Windows installer + Android APK) and `Pages` all pass on the branch. (Pages needs the
   owner to allow branch `spark-rebuild` in Settings → Environments → github-pages; tell him if it is not done.)

### C. New feature: sizing wizard ("אשף מידוד")
A question-and-answer path that finds the best system size for a project. Every question has a visible
**"לא יודע / דלג"** action. A skipped answer never blocks: it falls back to a documented default or to a wider
search, and the result lists it as an assumption and lowers the confidence level.

**Reuse, do not rebuild:** the optimization runs on the existing engine (`packages/engine` sizing + simulation,
and the existing sizing job route `/v1/projects/:id/sizing`). The wizard is a front end + input normalization +
defaults layer. If the engine lacks a joint PV + battery search over the constraints below, extend the engine
(with golden fixtures), not the UI.

**Questions** (ids for code; Hebrew text for `he.ts`; show only the ones that apply):

| id | Question (he) | Answers | If skipped |
|---|---|---|---|
| `state` | מה מצב הנכס כיום? | 1. ללא מערכת סולארית וללא אגירה 2. מערכת סולארית ללא אגירה 3. אגירה ללא מערכת סולארית 4. מערכת סולארית ואגירה | treat as 1, warn that an existing system changes the regulation tier |
| `existingPv` (2,4) | פרטי המערכת הקיימת | DC kWp; inverter AC kVA; year; arrangement (net metering / self-consumption + surplus / full sale); helper: panels × watt | unknown kWp → result marked "לאימות" |
| `existingStorage` (3,4) | פרטי האגירה הקיימת | usable kWh; power kW; year | ignore existing storage, warn |
| `goals` (multi) | מה המטרות? | הפחתת החשבון; הכנסה ממכירת חשמל; גיבוי בהפסקות חשמל; אספקה בשבת ובחג בלי הרשת; עצמאות מהרשת | bill reduction + sale |
| `propertyType` | סוג הנכס | מגורים; עסק; מוסד או מלכ"ר; חקלאי; תעשייה | from the customer's kind |
| `consumption` | נתוני צריכה | קובץ חח"י (מומלץ); צריכה שנתית בקוט"ש; חשבון חודשי ממוצע ב-₪; לא יודע | estimate from property type and size (ask floor area / residents), confidence "נמוכה" |
| `timing` (no IEC file) | מתי עיקר הצריכה? | יום; ערב ולילה; מסביב לשעון; בעיקר בשבת ובחג | typical profile of the property type |
| `site` | שטח ומיקום | usable roof/land m²; roof type; shading none/partial/heavy | no area limit, flag "נדרש סקר באתר" |
| `connection` | גודל החיבור לרשת | 3×25A; 3×40A; 3×63A; other (A); unknown | no connection limit, flag |
| `backup` (backup/Shabbat goals) | צרכנים חיוניים | critical load kW; hours to cover | skip storage-for-backup sizing, flag |
| `budget` | תקציב ומימון | max budget ₪ (say incl./excl. VAT); cash / loan (rate %, years) | no budget limit |
| `vat` | הלקוח מקזז מע"מ? | yes / no | from the customer |

For the Shabbat goal show the note: "התאמה הלכתית של הפתרון דורשת אישור רב; התוכנה לא קובעת אותה."

**Result screen:** up to three options (e.g. חסכוני / מאוזן / מרבי): PV kWp, battery kWh + kW, inverter kVA;
annual production, self-consumption %, first-year savings/income, investment (excl. and incl. VAT), payback,
IRR/NPV where the engine provides them; which constraint bound each option (roof, regulation, connection,
budget); the list of assumptions and skipped answers; confidence (גבוהה: IEC file + area + connection known;
בינונית; נמוכה). Each option can be saved to the project as a design alternative (marked "הערכה" when
confidence is low). Answers persist and the wizard can be reopened and changed.

**Implementation:** zod schema for answers (versioned, `v: 1`) in `packages/domain`; pure functions
`nextQuestion(answers)` and `normalize(answers, project, regulation)` with unit + property tests (results never
exceed roof, regulation or connection limits; a skipped answer always appears in assumptions); tenant table
`sizing_wizards` (project_id, answers jsonb, updated_at, updated_by) with RLS as in section 2; API
`GET/PUT /v1/projects/:id/sizing-wizard`, `POST .../run` (background job, like the existing sizing job);
web route `/projects/:id/wizard`: one question per screen on a phone, progress, back/next, skip, focus moves to
the question heading on each step, errors announced (`aria-live`), works with keyboard only; Hebrew strings;
tests: domain, engine, API (incl. cross-tenant), web (testing-library), one Playwright flow with skips + axe.
Docs: user guide section, calculation methods (every default and its source or "assumption"), PLAN.md item.

### D. Remaining company-independent items
Go through `docs/PLAN.md`; finish every open item that does not depend on a company decision. Update its status
with evidence (commit, test names). Optional, ask the owner first: let SPARK connect to the Sheet with the
signed-in Google account instead of a Sheet password (`Code.gs` already has Google sign-in support).

### E. Final verification and hand-off
All gates green locally; `CI`, `Apps`, `Pages` green on GitHub; PLAN.md updated; a Hebrew summary to the owner:
what changed, how to update Render (automatic on push), the Apps Script redeploy if `Code.gs` changed, and the
list of open company-dependent items.

### F. Do not do (company-dependent, leave open and list them)
P0-01, P0-02, P0-04, P0-05, P0-07, P0-09, P0-10, B-02 (MFA), B-06 (cloud file storage + malware scan),
F-13 (manual screen-reader pass), F-14, Q-08, H-01 (penetration test), H-03, H-04 (legal), H-05, H-06, H-08,
and anything about one company's branding, prices, templates or accounts.
