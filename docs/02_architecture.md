# 02 — System Architecture, Contracts & Threat Model

## 1. System Overview & Trust Boundaries

Архитектура соответствует [AGENTS.md](../AGENTS.md):
- **Frontend / BFF:** Next.js 15 App Router, React 19, TypeScript (`strict: true`, `allowImportingTsExtensions: true`), Tailwind CSS v4 + локальные компоненты `shadcn/ui` (`src/components/ui/*`).
- **i18n:** Двуязычный интерфейс (`ru` по умолчанию, переключатель на `en` через cookie `lp_lang`, словари в `src/lib/i18n/`).
- **Database & ORM:** PostgreSQL (Supabase) + Drizzle ORM (`src/db/schema.ts`, миграции `0000_init_schema.sql`, `0001_rls_policies.sql`, `0002_demo_workspaces_and_indexes.sql` в `src/db/migrations/`).
- **Auth & Isolation:** Supabase Auth (HttpOnly cookies через `@supabase/ssr`) + PostgreSQL Row Level Security (RLS) + проверка UUID (`isValidUuid` / `assertValidUuid`).
- **Observability:** Sentry (`src/lib/sentry.ts` со скраббингом PII) и PostHog (`src/lib/analytics/events.ts` + `src/lib/analytics/client.ts`, только `snake_case` события с allowlist-фильтрацией без PII).
- **Testing:** Vitest (`tests/*.test.ts`, `@vitejs/plugin-react`) и Playwright E2E (`tests/e2e/*.spec.ts`, `playwright.config.ts`).

### Границы доверия (Trust Boundaries)
1. **Browser (Untrusted Client):** Работает только с `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Все операции идут через серверные Route Handlers / Server Components с валидацией сессии/доступа и Zod-валидацией. В client-компонентах (`"use client"`) запрещены импорты `getDb`, `parseServerEnv`, `createSupabaseAdminClient` и любых серверных секретов.
2. **Next.js Server / Route Handlers (Trusted Backend):** Валидирует входные данные (UUID параметров маршрутов, JSON, Zod-схемы). Привилегированный доступ (`SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`) изолирован на сервере (`typeof window !== "undefined"` в `parseServerEnv` и `createSupabaseAdminClient`).
3. **Demo Isolation Boundary:** Анонимный пользователь может работать только с воркспейсами, у которых `workspaces.is_demo = true`, и только при совпадении UUID в HttpOnly cookie `lp_demo_workspace_id`. Доступ демо-cookie к реальным тенантам (`is_demo = false`) невозможен.
4. **Founder / Internal Boundary (`/health`, `/admin/metrics`, `/api/admin/metrics`):** Не отображаются в клиентской навигации. Доступ к `/admin/metrics` и `/api/admin/metrics` закрыт по умолчанию (**fail-closed**): `isFounderAuthorized()` / `requireFounderAccess()` разрешают доступ только при заданном `FOUNDER_USER_IDS` и совпадении аутентифицированного `auth.uid()`.
5. **External Webhook Clients (Untrusted Internet):** Авторизуются в `POST /api/v1/ingest` только по API-ключу формата `lp_live_...`; не имеют доступа к чтению данных.

---

## 2. Database Schema & ER-модель

Все 9 таблиц описаны в [src/db/schema.ts](../src/db/schema.ts) и версионированы миграциями:
- `0000_init_schema.sql` — ENUM-типы (`import_status`, `stage_type`, `touchpoint_source`, `workspace_plan`, `workspace_role`), таблицы, внешние ключи и базовые индексы.
- `0001_rls_policies.sql` — `SECURITY DEFINER` функции и политики RLS на всех 9 таблицах.
- `0002_demo_workspaces_and_indexes.sql` — колонка `workspaces.is_demo` (`boolean DEFAULT false NOT NULL`), индекс `workspaces_is_demo_idx` и частичный индекс `leads_workspace_closed_idx`.

```mermaid
erDiagram
    workspaces ||--o{ workspace_members : "has"
    workspaces ||--o{ api_keys : "owns"
    workspaces ||--o{ pipeline_stages : "defines"
    workspaces ||--o{ contacts : "stores"
    workspaces ||--o{ leads : "tracks"
    workspaces ||--o{ touchpoints : "records"
    workspaces ||--o{ ad_spends : "budgets"
    workspaces ||--o{ import_jobs : "audits"
    contacts ||--o{ leads : "opens"
    pipeline_stages ||--o{ leads : "categorizes"
    leads ||--o{ touchpoints : "attributed_by"
```

### Таблицы, колонки и индексы (`src/db/schema.ts`)
| Таблица | Назначение и ключевые поля | Ключевые ограничения и индексы |
| :--- | :--- | :--- |
| `workspaces` | Тенант: `id`, `name`, `slug`, `plan` (`free`\|`pro`), `monthly_lead_limit` (`200`), `is_demo` (`false`), `created_at`, `updated_at` | `UNIQUE(slug)` (`workspaces_slug_idx`), `INDEX(is_demo)` (`workspaces_is_demo_idx`) |
| `workspace_members` | Связь `user_id` ↔ `workspace_id`, `role` (`owner`\|`admin`\|`member`), `created_at` | `UNIQUE(workspace_id, user_id)`, `INDEX(user_id)` |
| `api_keys` | Ключи интеграций: `name`, `key_prefix`, `key_hash`, `last_used_at`, `revoked_at`, `created_at` | `UNIQUE(key_hash)` (`api_keys_key_hash_idx`), `INDEX(workspace_id)` |
| `pipeline_stages` | Этапы воронки: `name`, `position`, `stage_type` (`open`\|`won`\|`lost`), `created_at` | `INDEX(workspace_id, position)` |
| `contacts` | Дедуплицированные контакты: `full_name`, `phone_e164`, `email_lower`, `created_at`, `updated_at` | Частичные `UNIQUE(workspace_id, phone_e164)` и `UNIQUE(workspace_id, email_lower)` (`WHERE ... IS NOT NULL`), `INDEX(workspace_id)` |
| `leads` | Сделки: `contact_id`, `stage_id`, `assigned_to`, `title`, `amount_minor` (`bigint`), `currency` (`KZT`), `idempotency_key`, `closed_at`, `created_at`, `updated_at` | Частичный `UNIQUE(workspace_id, idempotency_key)`, `INDEX(workspace_id, stage_id)`, `INDEX(workspace_id, created_at)`, частичный `INDEX(workspace_id, closed_at)` (`WHERE closed_at IS NOT NULL`) |
| `touchpoints` | Неизменяемая история касаний: `lead_id`, `source_type` (`webhook`\|`form`\|`csv`\|`manual`), `utm_*`, `referrer`, `raw_payload` (`jsonb`), `occurred_at` | `INDEX(lead_id, occurred_at)`, `INDEX(workspace_id, utm_source, utm_campaign)` |
| `ad_spends` | Расходы на рекламу: `period_month` (`YYYY-MM-01`), `utm_source`, `utm_campaign` (`default ''`), `spend_minor` (`bigint`), `currency` (`KZT`), `created_at` | `UNIQUE(workspace_id, period_month, utm_source, utm_campaign)` |
| `import_jobs` | Аудит CSV-задач: `user_id`, `filename`, `status` (`pending`\|`processing`\|`completed`\|`failed`), `total_rows`, `matched_rows`, `created_leads`, `errors` (`jsonb`), `created_at` | `INDEX(workspace_id, created_at)` |

### Модель RLS (`0001_rls_policies.sql`)
- Используются `SECURITY DEFINER` SQL-функции `public.is_workspace_member(target_workspace_id)` и `public.has_workspace_role(target_workspace_id, allowed_roles)`, исключающие бесконечную рекурсию при проверке прав в `workspace_members`.
- RLS включён (`ENABLE ROW LEVEL SECURITY`) на **всех 9 таблицах**.
- Доступ к `api_keys` на чтение и запись разрешён только ролям `owner` и `admin`.
- Удаление `contacts`, `leads`, `touchpoints` и управление `ad_spends` / `pipeline_stages` / `import_jobs` ограничено ролями `owner` и `admin`.

---

## 3. API & App Routes Contracts

Все входные тела и query-параметры валидируются через **Zod**; ошибки возвращаются в едином формате:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable message",
    "details": []
  }
}
```
Основные коды ошибок: `UNAUTHORIZED` (`401`), `INVALID_API_KEY` (`401`), `FORBIDDEN` (`403`), `WORKSPACE_NOT_FOUND` / `LEAD_NOT_FOUND` / `API_KEY_NOT_FOUND` (`404`), `INVALID_ID` / `INVALID_JSON` / `INVALID_STAGE` / `REFERENCE_ERROR` (`400`), `CONFLICT` / `SLUG_ALREADY_EXISTS` (`409`), `PAYLOAD_TOO_LARGE` / `FILE_TOO_LARGE` (`413`), `VALIDATION_ERROR` / `MISSING_CONTACT_IDENTIFIER` / `CSV_ROW_LIMIT_EXCEEDED` / `MISSING_CSV_FILE` / `EMPTY_IMPORT` (`422`), `QUOTA_EXCEEDED` / `RATE_LIMIT_EXCEEDED` (`429`), `INTERNAL_ERROR` (`500`).

### 3.1. `GET /api/health` и `/health`
- **Auth:** Public.
- **Response `200` (default):** `{ "status": "ok", "service": "leadpulse", "timestamp": "ISO-8601" }`.
- **Query `?deep=1`:** пингует PostgreSQL (`SELECT 1`), возвращает `200` (`status: "ok"`, `database: "ok" | "unconfigured"`, `latency_ms`) или `503` (`status: "degraded"`, `database: "error"`).
- **UI `/health`:** страница диагностики состояния сервиса и булевых флагов конфигурации (без секретов).

### 3.2. `POST /api/v1/ingest` *(Webhook Ingestion)*
- **Auth:** `Authorization: Bearer lp_live_...` или заголовок `x-api-key` (проверка префикса `lp_live_` и SHA-256 `key_hash` с `revoked_at IS NULL`).
- **Rate limit & Payload:** 120 запросов / 60 сек на `(api_key_id, IP)` (`429 RATE_LIMIT_EXCEEDED`), максимальный размер тела `64 KB` (`413 PAYLOAD_TOO_LARGE`).
- **Headers (optional):** `Idempotency-Key: <string>` (приоритетнее поля `idempotency_key` в body).
- **Validation Rules:** минимум одно из полей `phone` или `email` должно пройти нормализацию (`422 MISSING_CONTACT_IDENTIFIER`); `amount_minor >= 0`.
- **Responses:**
  - `201 Created`: `{ "lead_id": "uuid", "contact_id": "uuid", "touchpoint_id": "uuid", "deduplicated_contact": boolean, "idempotent_replay": false }`
  - `200 OK`: идемпотентный повтор (`"idempotent_replay": true`).
  - `401 Unauthorized`: отсутствует, неверного формата или отозван API-ключ (`INVALID_API_KEY`).
  - `422 Unprocessable Entity`: ошибка Zod-валидации или отсутствие валидного контакта.
  - `429 Too Many Requests`: превышен rate limit или месячный лимит лидов воркспейса (`QUOTA_EXCEEDED`).

### 3.3. `GET /api/workspaces` и `POST /api/workspaces`
- **GET Auth:** Опциональная сессия / demo cookie (`lp_demo_workspace_id` проверяется через `isValidUuid` и `isDemo === true`). Возвращает `{ "workspaces": [...] }`.
- **POST Auth:** Supabase Session (`auth.uid()`).
- **POST Request Body:** `{ "name": "MedClinic Almaty", "slug": "medclinic-almaty" }`.
- **POST Response `201`:** `{ "workspace": ..., "stages": [...] }` (создаёт `workspace`, `workspace_members` с ролью `owner` и 5 дефолтных этапов); `409 SLUG_ALREADY_EXISTS` при дубликате `slug`.

### 3.4. `GET /api/workspaces/[workspaceId]` и `DELETE /api/workspaces/[workspaceId]`
- **GET Auth:** Session + Member of workspace (или Demo session для `is_demo = true`). Возвращает `{ "workspace", "role", "is_demo_session", "stages" }`.
- **DELETE Auth:** Session + Role `owner`. Возвращает `{ "deleted": true, "id": "uuid" }`.

### 3.5. `GET, POST /api/workspaces/[workspaceId]/api-keys` и `DELETE /api/workspaces/[workspaceId]/api-keys/[keyId]`
- **Auth:** Session + Role `owner | admin`.
- **GET Response `200`:** `{ "api_keys": [{ id, name, key_prefix, last_used_at, revoked_at, created_at }] }` (`key_hash` никогда не возвращается).
- **POST Request:** `{ "name": "Tilda Landing" }`.
- **POST Response `201`:** `{ "id": "uuid", "name": "Tilda Landing", "key_prefix": "lp_live_9f2a", "created_at": "...", "plaintext_key": "lp_live_9f2a..." }` *(ключ отдаётся однократно)*.
- **DELETE Response `200`:** `{ "id": "uuid", "revoked_at": "ISO-8601" }` (`404 API_KEY_NOT_FOUND`, если ключ не найден в этом воркспейсе).

### 3.6. `GET, POST /api/workspaces/[workspaceId]/leads` и `PATCH /api/workspaces/[workspaceId]/leads/[leadId]`
- **Auth:** Session + Member of workspace (или Demo session). Экспорт `?format=csv` запрещён для роли `member` (`403 FORBIDDEN`).
- **GET Query:** `?stage_id=uuid&utm_source=instagram&q=search&page=1&limit=50&format=json|csv`.
- **POST Body:** ручное добавление лида (`ingestLeadSchema`, `source_type` по умолчанию `"manual"`), возвращает `201` или `200` при идемпотентном повторе.
- **PATCH Body:** `{ "stage_id"?: "uuid", "amount_minor"?: 25000000, "title"?: "string", "assigned_to"?: "uuid|null" }`.
- **Side Effect:** смена на этап `won`/`lost` обновляет `closed_at`, возврат в `open` обнуляет `closed_at`; проверка принадлежности `stage_id` к текущему `workspaceId` (`400 INVALID_STAGE` при IDOR).

### 3.7. `GET /api/workspaces/[workspaceId]/imports` и `POST /api/workspaces/[workspaceId]/imports`
- **GET Auth:** Session + Member of workspace. Возвращает последние 20 записей `import_jobs`.
- **POST Auth:** Session + Role `owner | admin`.
- **POST Body:** `multipart/form-data` (`file` до 5 МБ / 5 000 строк, `mode`, `mapping`) или JSON `{ filename, mode: "reconcile_won" | "upsert_leads", csv_text | rows, mapping }`.
- **POST Response `200`:** `{ "import_job_id": "uuid", "status": "completed", "total_rows": 120, "matched_rows": 84, "created_leads": 12, "errors": [{ "row": 15, "message": "Invalid phone" }] }`.

### 3.8. `GET, PUT /api/workspaces/[workspaceId]/ad-spends`
- **GET Auth:** Session + Member of workspace.
- **PUT Auth:** Session + Role `owner | admin`.
- **PUT Request Body:** `{ "period_month": "2026-12-01", "utm_source": "instagram", "utm_campaign": "almaty_winter_2026", "spend_minor": 45000000, "currency": "KZT" }`.
- **PUT Response `200`:** `{ "ad_spend": ... }` (upsert по `(workspace_id, period_month, utm_source, utm_campaign)`).

### 3.9. `GET /api/workspaces/[workspaceId]/analytics`
- **Auth:** Session + Member of workspace.
- **Query:** `?attribution=first|last&from=YYYY-MM-DD&to=YYYY-MM-DD` (строгая календарная проверка дат).
- **SQL Attribution:** `ROW_NUMBER() OVER (PARTITION BY t.lead_id ORDER BY t.occurred_at ASC)` для `first` и `ORDER BY t.occurred_at DESC` для `last` в границах `workspace_id`.
- **Response `200`:** `{ "attribution_model": "first" | "last", "summary": { ... }, "by_channel": [ ... ] }`.

### 3.10. `POST /api/demo`
- **Auth:** Public.
- **Response `201`:** создаёт/возвращает изолированный демо-воркспейс (`is_demo = true`), выставляет HttpOnly cookies `lp_demo_workspace_id` и `lp_demo_anon_id`, отправляет `demo_session_started` и возвращает `{ "workspace_id", "slug", "redirect_to": "/workspace/<id>" }`.

### 3.11. `GET /api/admin/metrics` и `/admin/metrics` *(Founder-Only)*
- **Auth:** `requireFounderAccess()` (API) и `isFounderAuthorized()` (SSR). Fail-closed: требует аутентифицированного пользователя Supabase Auth, чей `user.id` входит в `FOUNDER_USER_IDS`. При отсутствии/несовпадении: `401`/`403` в API и экран `"Founder Access Required"` на `/admin/metrics` без утечки метрик и имён env-переменных.
- **Response `200`:** агрегированные метрики платформы без PII (`databaseConnected`, `dbLatencyMs`, `telemetry`, `totals`, `touchpointsBySource`, `topChannels`, `monthlyLeads`).

---

## 4. Threat Model (STRIDE)

| Угроза | Вектор атаки | Влияние (Impact) | Реализованная митигация |
| :--- | :--- | :--- | :--- |
| **Cross-Tenant Data Leak / IDOR (Information Disclosure)** | Подмена `workspaceId`, `leadId`, `keyId`, `stage_id` или подмена cookie `lp_demo_workspace_id` | Утечка контактов/выручки или изменение данных чужого тенанта | 1) RLS на всех 9 таблицах; 2) `assertValidUuid` + проверка `eq(table.workspaceId, workspaceId)` во всех запросах; 3) Демо-cookie работает только для `is_demo = true`; 4) Проверка принадлежности `stage_id` к воркспейсу при `PATCH`; 5) Интеграционные тесты `tests/security-idor-rbac.test.ts` |
| **Unauthorized Founder Metrics Access (Information Disclosure)** | Прямой запрос к `/admin/metrics` или `/api/admin/metrics` без прав или при пустом `FOUNDER_USER_IDS` | Раскрытие агрегированных бизнес-метрик платформы | 1) Fail-closed `isFounderAuthorized()` / `requireFounderAccess()` по `FOUNDER_USER_IDS`; 2) Скрытие ссылок из клиентского UI; 3) Тесты `tests/security-admin.test.ts` |
| **Service Role Key Exposure (Elevation of Privilege)** | Импорт `admin.ts`, `db` или `parseServerEnv` в Client Component | Полный обход RLS | 1) Нет префикса `NEXT_PUBLIC_`; 2) Runtime-проверка `typeof window !== "undefined"`; 3) Статический тест `tests/security-secrets.test.ts` по всем `"use client"` файлам |
| **API Key Compromise (Spoofing)** | Утечка БД или перехват ключа в логах | Отправка фейковых лидов в чужой воркспейс | 1) Только SHA-256 `key_hash`; 2) Однократный показ при создании; 3) Отзыв через `revoked_at`; 4) Скраббинг заголовков в `scrubSentryEvent` |
| **Webhook Flooding / Quota Bypass (DoS)** | Спам запросами на `POST /api/v1/ingest` | Исчерпание лимитов БД и искажение аналитики | 1) Проверка `monthly_lead_limit`; 2) Rate limit 120 req/min на `(api_key_id, IP)`; 3) Лимит JSON `64 KB` и CSV `5 MB / 5 000 rows` |
| **Privilege Escalation (RBAC)** | Пользователь с ролью `member` пытается создать/посмотреть API-ключ, сменить бюджет, импортировать/экспортировать CSV или удалить workspace | Несанкционированное управление интеграциями и слив базы | Проверка `allowedRoles` в `requireWorkspaceAccess` и политиках RLS + тесты RBAC в `tests/security-idor-rbac.test.ts` |
| **PII Leakage in Telemetry (Privacy)** | Попадание телефонов/email/имён файлов в Sentry или PostHog | Нарушение конфиденциальности | 1) `sendDefaultPii: false` + `scrubSentryEvent`; 2) Runtime allowlist `sanitizeEventProperties()` для всех 8 событий PostHog + тесты в `tests/security-secrets.test.ts` |
| **CSV Formula Injection (Tampering)** | Загрузка формулы (`=cmd|...`, `+`, `-`, `@`, `\t`, `\r`) в поля контакта с последующим экспортом | Выполнение кода в Excel при открытии выгрузки | `escapeCsvCell()` экранирует опасные префиксы лидирующим апострофом `'` (проверено в `tests/business-contracts.test.ts`) |
