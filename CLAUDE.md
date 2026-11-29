# Zongo

Dating app: React 19 + Vite + TypeScript front end, Supabase back end (Postgres with RLS, Edge Functions in `supabase/functions`, migrations in `supabase/migrations`). Token wallet with gifts, cash-outs, Stripe (web) and RevenueCat (native) purchases, Gemini-powered AI companions, and an admin panel under `/admin`.

## Standing instructions from the owner

- **Launch checklist:** https://claude.ai/artifact/V8gWv9eEDmaqnwZ12Cf85F
  - Whenever a checklist step is done (or its status changes), update the checklist and republish it.
  - Always show the owner the checklist link and the app preview link when reporting progress.
- **App preview:** https://bakorsah08.github.io/Zongo-Dating-App/ (built by `.github/workflows/preview.yml` from the latest push to `main` or a `claude/*` branch).
- Work through checklist items in order. Build what doesn't need the owner's input; list the rest as questions.
- One pull request per task, on a `claude/*` branch. Let CI (`.github/workflows/ci.yml`) confirm typecheck, lint, build and migration validation before calling a task done.

## Rules

- Never put `SUPABASE_SERVICE_ROLE_KEY`, Gemini keys or other secrets in `VITE_*` variables: they ship to the browser.
- Wallet changes go through `wallet_apply_delta` from Edge Functions only (service role). Never let the client set balances.
- Every new SECURITY DEFINER function must `revoke execute ... from public, anon` and grant only the roles that need it. Supabase grants `anon` by default.
- Migrations: `YYYYMMDDHHmmss_snake_case.sql`, strictly increasing, with a `-- Rollback:` note. Run `npm run validate:migrations`.
- Supabase project: `afvjxgvokqjagunljvgi` (eu-west-1).

## Commands

- `npm run dev` (port 3000), `npm run ci:checks` (typecheck, lint, build, migrations)
- `npm run supabase:migrate` applies migrations to the linked project
