# LeadPulse — System Architecture

## 1. Tech Stack & Engineering Invariants

Aligned with [AGENTS.md](../AGENTS.md):
- **Framework:** Next.js 15 (App Router, React 19, Server Components & Route Handlers), bilingual UI (`ru` default + `en` via `lp_lang` cookie).
- **Language:** TypeScript (`strict: true`, no `any`).
- **Validation:** `zod` for all external inputs (API routes, webhooks, CSV rows, analytics query dates, environment variables) + strict RFC-4122 UUID checks (`assertValidUuid`).
- **Database & ORM:** PostgreSQL (Supabase) with **Drizzle ORM** (`drizzle-orm/postgres-js`, versioned migrations `0000_init_schema.sql`, `0001_rls_policies.sql`, `0002_demo_workspaces_and_indexes.sql` in `src/db/migrations/`).
- **Auth & Multi-tenancy:** Supabase Auth + PostgreSQL Row Level Security (RLS), isolated demo mode (`is_demo = true`), and fail-closed founder access (`FOUNDER_USER_IDS`) for `/admin/metrics` and `/api/admin/metrics`.
- **Observability:** Sentry (server & client error tracking with PII/secret scrubbing) and PostHog (`snake_case` product analytics strictly filtered via `sanitizeEventProperties`).
- **Testing & CI:** Vitest (`tests/*.test.ts`) and Playwright E2E (`tests/e2e/*.spec.ts`), enforced via [.github/workflows/ci-cd.yml](../.github/workflows/ci-cd.yml).

## 2. Multi-Tenant Data Model

All tenant-owned tables include `workspace_id` referencing `workspaces.id` with cascading deletes.

1. **`workspaces`**: `id`, `name`, `slug` (unique), `plan` (`free | pro`), `monthly_lead_limit` (`200`), `is_demo` (`boolean`, default `false`, indexed), `created_at`, `updated_at`.
2. **`workspace_members`**: `id`, `workspace_id`, `user_id` (Supabase `auth.users.id`), `role` (`owner | admin | member`), `created_at`. Unique `(workspace_id, user_id)`.
3. **`api_keys`**: `id`, `workspace_id`, `name`, `key_prefix`, `key_hash` (unique SHA-256 hex), `last_used_at`, `revoked_at`, `created_at`.
4. **`pipeline_stages`**: `id`, `workspace_id`, `name`, `position`, `stage_type` (`open | won | lost`), `created_at`.
5. **`contacts`**: `id`, `workspace_id`, `full_name`, `phone_e164`, `email_lower`, `created_at`, `updated_at`. Partial unique indexes on `(workspace_id, phone_e164)` and `(workspace_id, email_lower)`.
6. **`leads`**: `id`, `workspace_id`, `contact_id`, `stage_id`, `assigned_to`, `title`, `amount_minor` (`bigint` minor units), `currency` (ISO 4217, default `KZT`), `idempotency_key`, `closed_at` (partially indexed), `created_at`, `updated_at`.
7. **`touchpoints`**: `id`, `workspace_id`, `lead_id`, `source_type` (`webhook | form | csv | manual`), `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `referrer`, `raw_payload`, `occurred_at`.
8. **`ad_spends`**: `id`, `workspace_id`, `period_month` (`YYYY-MM-01`), `utm_source`, `utm_campaign` (`default ''`), `spend_minor` (`bigint`), `currency`, `created_at`.
9. **`import_jobs`**: `id`, `workspace_id`, `user_id`, `filename`, `status` (`pending | processing | completed | failed`), `total_rows`, `matched_rows`, `created_leads`, `errors`, `created_at`.

## 3. Security & RLS Boundaries

- **Client Access:** Any browser query via Supabase client uses `NEXT_PUBLIC_SUPABASE_ANON_KEY` and is strictly bounded by PostgreSQL RLS policies verifying membership in `workspace_members` (`auth.uid() = user_id`). Client components never import server DB or admin helpers.
- **Server-Only Privileged Access:** `SUPABASE_SERVICE_ROLE_KEY` and direct `DATABASE_URL` are server-only and validated via `src/lib/env.ts` (blocking execution when `window` is defined).
- **Demo Isolation:** `lp_demo_workspace_id` cookie is validated as a UUID and strictly restricted to workspaces with `is_demo = true`.
- **Founder Metrics Isolation:** `/admin/metrics` and `/api/admin/metrics` are hidden from client navigation and enforce fail-closed founder UUID checks via `FOUNDER_USER_IDS`.
- **Webhook Ingestion (`POST /api/v1/ingest`):**
  - Authenticates incoming requests via `Authorization: Bearer <token>` or `x-api-key` header (`lp_live_` prefix required).
  - Hashes the token with SHA-256 and matches against active (`revoked_at IS NULL`) `api_keys`.
  - Enforces fixed-window rate limits (120 req/min), `64 KB` payload cap, workspace monthly lead quotas, and idempotency before writing.
- **PII Protection:** Logs, Sentry error payloads (`scrubSentryEvent`), and PostHog events (`sanitizeEventProperties`) scrub emails, phones, names, CSV filenames, and raw webhook secrets.

## 4. Attribution & Normalization Rules

- **Phone Normalization:** Strip formatting characters; map local Kazakhstan/CIS `87...` (11 digits) and `7...` (10 digits) numbers to `+7...` E.164 format where applicable, preserving valid international `+<digits>` numbers.
- **Monetary Precision:** All deal amounts (`leads.amount_minor`) and ad budgets (`ad_spends.spend_minor`) are stored as integers in minor currency units (`1 USD = 100 cents`, `1 KZT = 100 tiyn`) to avoid floating-point rounding drift.
- **First-Touch vs Last-Touch:**
  - *First-Touch:* Attributes a lead and its `won` revenue to the earliest `touchpoints` row per `lead_id` (`ORDER BY occurred_at ASC`).
  - *Last-Touch:* Attributes a lead and its `won` revenue to the latest `touchpoints` row per `lead_id` (`ORDER BY occurred_at DESC`).
