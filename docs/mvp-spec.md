# LeadPulse — MVP Specification

## 1. Product Goal

LeadPulse is a lightweight, multi-tenant **Lead Attribution & Mini-CRM SaaS** built for niche B2C and service businesses whose sales close offline or over long cycles (private clinics, courses/bootcamps, auto services, agencies, admissions offices). The UI defaults to Russian (`ru`) with a runtime `RU / EN` toggle.

Instead of duplicating heavy general-purpose CRMs (Bitrix24 / amoCRM), LeadPulse focuses strictly on one core loop:
**Capture leads with UTM attribution → Deduplicate & track touchpoints → Move deals across a simple pipeline (or reconcile via CSV) → Measure CPL, CAC, and ROMI.**

## 2. Target Roles & Permissions (RBAC)

- **Owner:** Full access to workspace settings, billing/plan limits, member management, API keys, pipeline stages, ad spend, leads, CSV import/export, and analytics; sole role permitted to delete a workspace.
- **Admin:** Manage members (except owner), API keys, pipeline stages, ad spend, CSV imports/exports, leads, and analytics.
- **Member (Manager):** View/manage workspace leads, create manual leads, move pipeline stages, log deal amounts; cannot manage API keys, ad spends, CSV imports, or bulk-export CSV contact lists.
- **Founder (Internal Admin):** Restricted access to `/admin/metrics` and `/api/admin/metrics` via `FOUNDER_USER_IDS` (fail-closed).

## 3. Core User Loop

1. **Workspace Setup:** User signs up/in via Supabase Auth (`/login`), lands on `/workspaces`, creates a workspace, and gets 5 default pipeline stages (`New`, `Qualified`, `In Progress`, `Won`, `Lost`). Unauthenticated `/workspaces` visits without a demo cookie redirect to `/login`.
2. **Source Integration:** Admin generates a workspace API key (`lp_live_...`) and connects website forms / landing pages to `POST /api/v1/ingest` (supporting `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, and `referrer`).
3. **Ingestion & Deduplication:** Incoming leads are validated, phones are normalized to E.164 (e.g. KZ `8701...` → `+7701...`), matched against existing `contacts` in the same workspace, attached to an existing open lead when present (or creating a new lead), and logged as immutable `touchpoints`.
4. **Pipeline & CSV Reconciliation:** Managers progress leads across pipeline stages and record deal values (in integer minor units). Admins can upload CSV files (up to 5 MB / 5,000 rows, `,` or `;` delimited) to reconcile paid deals (`reconcile_won`) or upsert missing leads (`upsert_leads`).
5. **Attribution Analytics:** Dashboard aggregates leads, won deals, revenue, ad spend, `CPL`, `CAC`, and `ROMI` by `utm_source` / `utm_campaign` with a toggle between **First-Touch** and **Last-Touch** attribution (`—` displayed whenever denominator is zero).

## 4. MVP Scope & Non-Goals

### In Scope (Implemented)
- Multi-tenant workspaces with PostgreSQL Row Level Security (RLS) and `is_demo` isolation.
- API key management (SHA-256 hashed storage, prefix display, one-time reveal, revocation).
- Idempotent webhook ingestion (`POST /api/v1/ingest`) with rate limiting, quota enforcement, phone/email normalization, and touchpoint history.
- Mini-CRM lead pipeline with stage transitions (`closed_at` lifecycle), manual lead entry, and formula-safe CSV export (`owner`/`admin` only).
- CSV import & payment reconciliation with row-level Zod error reporting.
- Ad spend input & SQL Attribution Dashboard (`First-Touch` vs `Last-Touch`, `CPL`, `CAC`, `ROMI`).
- One-click isolated Demo Workspace mode (`POST /api/demo`) + idempotent `scripts/seed.ts` (`npm run db:seed`).
- Product analytics (`PostHog` with strict zero-PII allowlist) and error monitoring (`Sentry` with PII scrubbing).
- Founder-only `/admin/metrics` & `/health` diagnostics separated from client UI navigation.

### Explicitly Out of Scope (Non-Goals for MVP)
- Built-in IP telephony, call recording, or WhatsApp/Telegram messenger inbox.
- Drag-and-drop website/landing-page builder or custom BPMN workflow/robot builder.
- Invoicing, contract document generation, inventory/warehouse, or native mobile apps.
- Live two-way ERP integrations (1C, Platonus, etc. — replaced by CSV reconciliation in MVP).

## 5. Product Analytics Taxonomy (PostHog)

All product events follow `snake_case` naming, are filtered through `EVENT_ALLOWED_PROPERTIES`, and never include raw PII (phones, emails, names, CSV filenames, API secrets):
- `workspace_created` (`distinct_id`: `user_id`)
- `demo_session_started` (`distinct_id`: `anon_session_id`)
- `api_key_created` (`distinct_id`: `user_id`)
- `api_key_revoked` (`distinct_id`: `user_id`)
- `lead_ingested` (`distinct_id`: `workspace_id`, suppressed on bulk CSV upsert)
- `lead_stage_changed` (`distinct_id`: `user_id`)
- `csv_imported` (`distinct_id`: `user_id`)
- `ad_spend_recorded` (`distinct_id`: `user_id`)

## 6. Verification & Tooling

- Unit, security, and business-contract tests via Vitest (`npm test`, `tests/*.test.ts`).
- End-to-end smoke & security tests via Playwright (`npm run test:e2e`, `tests/e2e/app.spec.ts`).
- CI checks (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`) in [.github/workflows/ci-cd.yml](../.github/workflows/ci-cd.yml).
