# AGENTS.md

Project instructions and architectural conventions for AI coding agents and contributors.

## Tech Stack

- **Framework:** Next.js (App Router)
- **Language:** TypeScript (`strict: true`)
- **Backend / Auth / Storage:** Supabase
- **Database & ORM:** PostgreSQL via Supabase with Prisma or Drizzle ORM
- **Product Analytics:** PostHog
- **Error Tracking & Monitoring:** Sentry

## Repository Structure

```text
.
├── .github/workflows/ci-cd.yml   # CI/CD pipeline (PR checks & main deployment)
├── docs/                         # Architecture decisions, specs, runbooks
├── tests/                        # Unit, integration, and E2E tests
├── .env.example                  # Required environment variable template
├── .gitignore                    # Git ignore rules
└── AGENTS.md                     # Agent and engineering guidelines
```

## Engineering Conventions

1. **TypeScript First:**
   - Avoid `any`; use explicit types or Zod/schema-derived types.
   - Validate all external inputs (API routes, server actions, webhooks, env vars).
2. **Database & Supabase:**
   - Keep schema definitions and migrations versioned in the repository (Prisma or Drizzle).
   - Never expose `SUPABASE_SERVICE_ROLE_KEY` to client components or `NEXT_PUBLIC_*` variables.
   - Enforce Row Level Security (RLS) policies on Supabase tables accessed from the client.
3. **Observability & Analytics:**
   - Capture unhandled server/client errors with Sentry; avoid logging PII or secrets.
   - Track product events via PostHog using consistent `snake_case` event names.
4. **Environment & Secrets:**
   - Never commit `.env` or secret keys.
   - Update `.env.example` whenever a new environment variable is introduced.
5. **Testing & CI/CD:**
   - Add or update tests in `tests/` for new features and bug fixes.
   - All changes to `main` must go through a Pull Request with green CI checks (`ci`).
