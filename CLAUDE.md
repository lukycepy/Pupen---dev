# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Pupen (pupen.org): one Next.js 16 / React 19 app that serves the public website, the member area (`/[lang]/clen`) and the admin panel "Pupen Control" (`/[lang]/admin`). The backend is Supabase (Auth, Postgres, Storage). UI text, docs, comments and commit messages are mostly in Czech. Production runs on an Ubuntu VPS (systemd + Caddy/Nginx). `README.md` covers env vars, VPS deploy, cron and the pre-release checklist.

## Commands

```bash
npm run dev                 # dev server on :3000
npm run build               # clears .next (keeps .next/cache), then next build with worker threads off
npm run lint                # eslint
npx tsc --noEmit            # type check (CI runs it before lint)
npm run test:e2e            # build + all Playwright tests (starts `next start` on :3000)
npx playwright test Ostatní/tests/smoke.spec.ts              # one spec file (needs an existing build)
npx playwright test -g "test name" --project=chromium        # one test, one browser project
npm run env:check           # validate env vars
npm run db:migrate          # apply SQL migrations via DATABASE_URL (:staging / :prod variants)
npm run db:drift-check      # schema drift diagnostics
npm run db:rls-check        # RLS policy diagnostics
```

CI (`.github/workflows/ci.yml`) runs `tsc`, then lint, then build, then Playwright. It uses placeholder Supabase env vars, so the build and smoke tests must not require a live DB.

## Layout notes

- Tests, scripts, docs and deploy material live in `Ostatní/` (with a diacritic: quote the path in shells). Playwright specs are in `Ostatní/tests` (also unit-style specs such as `unit-email-templates.spec.ts` and `i18n-parity.spec.ts`).
- Path alias: `@/*` points to the repo root.
- `.trae/specs` and `.trae/documents` hold earlier design/PRD specs for larger features. They are useful background for the admin redesign, billing and the CMS editor.

## Architecture

**Routing & proxy.** `proxy.ts` is the Next 16 middleware. It (1) checks IP/JWT bans through the Supabase RPC `security_is_banned` (30 s in-memory cache), (2) redirects locale-less paths to `/cs` or `/en` based on the `NEXT_LOCALE` cookie, and (3) enforces the site "public mode" (`maintenance` → `/[lang]/odstavka`, `onepage` → `/[lang]/info`) by calling `/api/site-config`. `/admin`, `/clen`, `/login` and the auth pages are always exempt. `/api`, `/apps` and static files skip the locale and mode logic. All pages live under `app/[lang]/`.

**i18n.** Locales are `cs` (default) and `en`. Dictionaries are `dictionaries/{cs,en}.json`, deep-merged with `*.admin-dashboard.json` and `*.member-components.json` in `*.merged.ts`, and loaded through `lib/get-dictionary.ts` (cached; TTL 0 in dev). Add every key to both locales: `i18n-parity.spec.ts` checks parity.

**Auth & permissions (API routes).** Clients send the Supabase access token as `Authorization: Bearer <token>`. Route handlers call guards from `lib/server-auth.ts` (`requireUser`, `requireMember`, `requireAdmin`, `requireSuperadmin`, `requireTrustBoxAdmin`). The guards throw `'Unauthorized'` / `'Forbidden'`, and routes map those messages to 401/403. The effective profile merges `profiles` flags with permissions from assigned `app_roles`. Permission keys come from `lib/rbac/registry.ts` as `can_view_<module>` / `can_edit_<module>`: to add a module, add it to `RBAC_MODULE_IDS` (plus the matching profile columns and migration).

**Supabase clients.**
- `lib/supabase.ts`: browser client using the anon key.
- `lib/supabase-server.ts` (`getServerSupabase`): service role, bypasses RLS. Use it only after a guard.
- `lib/supabase-rls.ts` (`getRlsSupabase(token)`): runs as the user, so RLS applies.

Wrap queries that may hit stale PostgREST schema cache with `withSchemaCacheRetry` (`lib/schema-cache-retry.ts`). Errors like "Could not find … in the schema cache" usually mean a migration is missing or the cache needs a reload (`POST /api/admin/schema-cache/reload`).

**Database migrations.** SQL migrations live in `supabase/migrations/` as timestamped files. `Ostatní/scripts/db/migrate.js` applies them, plus any files in an optional `migrace/` folder. It tracks them in `public.schema_migrations` (with a checksum) and in `supabase_migrations.schema_migrations`. Schema changes need a new migration file. Do not edit applied ones, because the checksum is tracked.

**Background work.** `/api/cron/*` endpoints (email queue, digest, membership expiry) are guarded by `requireCronRequest` (`lib/cron-auth.ts`, `CRON_SECRET`). System cron on the VPS triggers them. Outgoing email is queued and sent via `lib/email/*` (nodemailer). SMTP settings come from the DB table `email_settings` first, with env vars as the fallback.

**Domain code** sits in `lib/<domain>/`: billing/invoices, membership-applications (PDF generation with pdf-lib), newsletter, trustbox, rsvp, tickets, promo, documents, site CMS (`lib/site/*`: page registry, page blocks, public mode), and so on. Rich text goes through `lib/richtext-*` (sanitize-html). Rate limiting is in `lib/rate-limit.ts`, admin audit logging in `lib/admin-audit.ts`.

**Admin impersonation.** Admins can impersonate users. Client state is kept in localStorage (`lib/impersonation-client.ts`) and server endpoints are under `app/api/admin/impersonation`.

**File-backed apps.** `lib/apps-linka/storage.ts` and `/apps/*` store JSON data (e.g. `kontakty.json`) in `APPS_DATA_DIR` / `APP_DATA_DIR`. In production that must be an existing, writable directory.

**Observability.** Sentry is configured in `instrumentation*.ts` and `sentry.*.config.ts`, and is disabled when no DSN is set. `GET /api/health` returns `ok` (200), `degraded` (200, env vars missing) or 503 (DB unreachable). CSP is report-only unless `CSP_ENFORCE=1` (`next.config.mjs`).

## Deploy

On the VPS, `Ostatní/scripts/ops/deploy-from-git.sh` pulls from git, builds and restarts the app. `Ostatní/deploy/README.md` describes the upload-package alternative. Before a release, follow the checklist in `README.md` (env vars, `db:migrate:prod`, drift/RLS checks, smoke test).
