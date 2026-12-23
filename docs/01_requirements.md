# 01 — Requirements Specification (LeadPulse)

## 1. Product Scope & Target Niche

**LeadPulse** — лёгкий multi-tenant SaaS для трекинга лидов, дедупликации контактов и сквозной маркетинговой атрибуции (`First-Touch` vs `Last-Touch`, `CPL`, `CAC`, `ROMI`) для нишевого бизнеса с офлайн-закрытием сделок (клиники, курсы/школы, автосервисы, агентства, приёмные комиссии).

### Локализация и клиентский контур
- Интерфейс работает на **русском (`ru`, по умолчанию)** и **английском (`en`)** языках с переключением через cookie `lp_lang`.
- Клиентские экраны (`/`, `/login`, `/workspaces`, `/workspace/[workspaceId]`) отделены от внутренних маршрутов фаундера (`/health`, `/admin/metrics`). Главная страница `/` содержит вход (`/login`) и запуск демо-режима, а `/workspaces` перенаправляет неавторизованных пользователей без демо-сессии на `/login`.

### Роли (RBAC)
| Роль | Область ответственности | Ограничения |
| :--- | :--- | :--- |
| **Owner** | Полное управление `Workspace`, биллинг/лимиты, участники, API-ключи, воронка, расходы на рекламу, лиды, аналитика | Единственный, кто может удалить `Workspace` |
| **Admin** | Участники (кроме удаления/понижения Owner), API-ключи, этапы воронки, CSV-импорт, расходы `ad_spends`, лиды, аналитика | Не может удалить `Workspace` |
| **Member (Manager)** | Просмотр и ведение лидов, смена этапов воронки, ввод суммы сделки, ручное добавление лида | Не может управлять API-ключами, бюджетами `ad_spends`, участниками, CSV-импортом и массовым экспортом базы |
| **Founder (Platform Admin)** | Просмотр внутренних метрик платформы `/admin/metrics` и `/api/admin/metrics` | Определяется строго через `FOUNDER_USER_IDS` (fail-closed: при пустом списке доступ закрыт) |

---

## 2. User Stories & Acceptance Criteria

### US-01: Создание Workspace и дефолтной воронки
**As an** authenticated user, **I want to** create a workspace for my business **so that** my team's leads and analytics are isolated from other organizations.
- **AC1:** При создании `Workspace` система автоматически добавляет создателя в `workspace_members` с ролью `owner` и выставляет `is_demo = false`.
- **AC2:** В одной транзакции создаются 5 дефолтных этапов `pipeline_stages`: `New` (`open`), `Qualified` (`open`), `In Progress` (`open`), `Won` (`won`), `Lost` (`lost`).
- **AC3:** Уникальный `slug` валидируется через Zod; дубликат `slug` возвращает `409 Conflict` (`SLUG_ALREADY_EXISTS`).
- **AC4:** В PostHog отправляется событие `workspace_created` без PII.

### US-02: Управление API-ключами для вебхуков
**As a** Workspace Owner/Admin, **I want to** generate and revoke API keys **so that** external forms and landing pages can securely push leads into my workspace.
- **AC1:** Сгенерированный ключ возвращается в открытом виде **ровно один раз** при создании (формат `lp_live_<40 hex chars>`).
- **AC2:** В БД сохраняются только `key_prefix` (первые 12 символов, например `lp_live_a1b2`) и SHA-256 хэш `key_hash`.
- **AC3:** Отзыв ключа выставляет `revoked_at`, после чего любые запросы с этим ключом отклоняются со статусом `401 Unauthorized`.
- **AC4:** Пользователь с ролью `member` не имеет доступа к просмотру/созданию/отзыву ключей (`403 Forbidden` + RLS).

### US-03: Приём лида через Webhook Ingestion (`POST /api/v1/ingest`) и ручное добавление (`POST /api/workspaces/[workspaceId]/leads`)
**As a** marketer / external landing page, **I want to** send lead payloads with UTM parameters to the ingestion endpoint **so that** every marketing touchpoint is captured reliably without duplicate contacts.
- **AC1:** Входящий запрос валидируется Zod-схемой (обязательно наличие хотя бы `phone` или `email`, плюс опциональные `full_name`, `title`, `amount_minor`, `currency`, `source_type`, `utm_*`, `referrer`, `idempotency_key`, `occurred_at`).
- **AC2:** Телефон нормализуется в формат E.164 (включая локальный формат РК/СНГ `8 (701)...` → `+7701...`), email приводится к lower-case.
- **AC3:** Если контакт с таким `(workspace_id, phone_e164)` или `(workspace_id, email_lower)` уже существует, новый контакт не создаётся — используется существующий `contact_id` (при необходимости дозаполняются пустые поля).
- **AC4:** Каждый приход заявки добавляет новую запись в `touchpoints` с текущим `utm_source/medium/campaign/...`, не перезатирая предыдущие касания. Если у контакта уже есть открытый лид (`stage_type = 'open'`), новое касание привязывается к нему; иначе создаётся новый лид (с проверкой месячного лимита `monthly_lead_limit`).
- **AC5:** Повторный запрос с тем же `idempotency_key` (проверяются и `leads.idempotency_key`, и `touchpoints.raw_payload._idempotency_key`) внутри `workspace_id` возвращает `200 OK` (`idempotent_replay: true`) без создания дубля.

### US-04: Ведение лидов по воронке (Mini-CRM)
**As a** sales manager (`member`/`admin`/`owner`), **I want to** view leads and move them across pipeline stages **so that** actual conversions and deal amounts feed into attribution reports.
- **AC1:** Менеджер видит список/сводку лидов только своего `Workspace` (гарантировано RLS и фильтрацией по `workspace_id`).
- **AC2:** При переводе лида на этап типа `won` или `lost` автоматически заполняется `closed_at = now()`; при возврате на этап типа `open` `closed_at` сбрасывается в `NULL`.
- **AC3:** Сумма сделки сохраняется в целых минорных единицах (`amount_minor >= 0`, `currency`).
- **AC4:** Массовый экспорт `GET /api/workspaces/[workspaceId]/leads?format=csv` доступен только ролям `owner | admin` (для `member` — `403 Forbidden`) и экранирует формулы (`EC-11`).

### US-05: CSV-импорт и сверка оплат (Reconciliation)
**As a** marketer/admin, **I want to** upload a CSV file of offline leads or paid customers **so that** offline sales from 1C/Excel/POS are matched to their original marketing channels.
- **AC1:** Перед запуском импорта пользователь видит предпросмотр первых 5 строк и маппинг колонок (`phone`, `email`, `amount`, `status`). Поддерживаются разделители `,` и `;` (до 5 МБ / 5 000 строк).
- **AC2:** Строки валидируются через Zod; невалидные строки не роняют весь импорт, а записываются в `import_jobs.errors` с номером строки и причиной.
- **AC3:** В режиме `reconcile_won` при совпадении контакта по `phone_e164` / `email_lower` и наличии статуса оплаты (`won`, `paid`, `success`, `completed`, `оплачено`, `оплачен` либо `amount_minor > 0` при пустом статусе) лид переводится в первый этап `won` с обновлением `amount_minor` и `closed_at`.
- **AC4:** В режиме `upsert_leads` при отсутствии контакта создаётся контакт, лид и `touchpoint` с `source_type = 'csv'` (внутренняя телеметрия `lead_ingested` подавляется `skipTelemetry: true`, чтобы отправлялось итоговое событие `csv_imported`).

### US-06: Ввод рекламных расходов и сквозная аналитика
**As an** Owner/Admin, **I want to** record monthly ad spend by UTM channel and switch between First-Touch and Last-Touch attribution **so that** I can calculate CPL, CAC, and ROMI.
- **AC1:** Расходы в `ad_spends` задаются за месяц (`YYYY-MM-01`), `utm_source` и опционально `utm_campaign` в минорных единицах (`spend_minor >= 0`).
- **AC2:** Дашборд агрегирует метрики в SQL по выбранному периоду (`from` / `to`, валидные календарные даты `YYYY-MM-DD`) и модели атрибуции (`first` | `last`):
  - `leads_count`, `won_count`, `conversion_rate`, `revenue_minor`, `spend_minor`
  - `cpl_minor = Math.round(spend_minor / leads_count)` (или `null`, если `leads_count = 0`)
  - `cac_minor = Math.round(spend_minor / won_count)` (или `null`, если `won_count = 0`)
  - `romi_percent = Number((((revenue_minor - spend_minor) / spend_minor) * 100).toFixed(1))` (или `null`, если `spend_minor = 0`)

### US-07: Live Demo Mode
**As a** visitor / recruiter, **I want to** launch a pre-seeded demo workspace in one click **so that** I can inspect the pipeline, ingestion snippet, and attribution dashboard without signing up.
- **AC1:** `POST /api/demo` создаёт или переиспользует изолированный воркспейс с флагом `is_demo = true`, предзаполненный контактами, сделками по этапам, многоканальными касаниями за октябрь–декабрь 2026, расходами `ad_spends`, ключом и историей импорта; устанавливает HttpOnly cookies `lp_demo_workspace_id` и `lp_demo_anon_id`.
- **AC2:** Cookie `lp_demo_workspace_id` проверяется как валидный UUID и предоставляет доступ **строго** к воркспейсу с `is_demo = true`; любые попытки доступа к реальным воркспейсам (`is_demo = false`) отклоняются (`401`/`403`).

---

## 3. Edge-Cases & Failure Modes

| ID | Сценарий / Edge-Case | Реализованное поведение системы |
| :--- | :--- | :--- |
| **EC-01** | **Сетевой ретрай вебхука** с тем же `Idempotency-Key` | Транзакция проверяет `(workspace_id, leads.idempotency_key)` и `touchpoints.raw_payload->>'_idempotency_key'`, возвращая `200 OK` (`idempotent_replay: true`) без создания дубля |
| **EC-02** | **Повторное обращение клиента с другого канала** (сначала Instagram, через неделю Google Ads) | Контакт склеивается по `phone_e164` / `email_lower`. Если есть открытый лид, 2-е касание добавляется в `touchpoints` этого лида. При `First-Touch` сделка засчитывается Instagram, при `Last-Touch` — Google Ads |
| **EC-03** | **Разные форматы номера в РК/СНГ** (`87011234567`, `+7 (701) 123-45-67`, `7771234567`) | `normalizePhone()` приводит все варианты к единому формату E.164 (`+77011234567`, `+77771234567`) |
| **EC-04** | **Вебхук без телефона и без email** | Zod `.superRefine()` отклоняет запрос с `422 Unprocessable Entity` (`MISSING_CONTACT_IDENTIFIER`) |
| **EC-05** | **Превышен месячный лимит лидов** (`monthly_lead_limit`, например `200` на тарифе `free`) | При создании нового лида Ingestion API возвращает `429 Too Many Requests` (`QUOTA_EXCEEDED`); в UI отображается баннер лимита |
| **EC-06** | **Использование отозванного, неверного или чужого API-ключа** | Единый ответ `401 Unauthorized` (`INVALID_API_KEY`) без раскрытия деталей существования воркспейса |
| **EC-07** | **Откат сделки из `Won` обратно в `Qualified`** | `closed_at` сбрасывается в `NULL`, сделка сразу исключается из `won_count` и `revenue_minor` на дашборде |
| **EC-08** | **Деление на ноль в аналитике** (`spend = 0`, `leads = 0`, `won = 0`) | API возвращает `null` для `cpl_minor`, `cac_minor`, `romi_percent`; UI (`formatMinorCurrency` / рендер ROMI) отображает `—`, никогда `NaN` или `Infinity` |
| **EC-09** | **Частично битый CSV-файл** (часть строк без телефона/email или с отрицательной суммой) | Валидные строки обрабатываются, ошибочные записываются в `import_jobs.errors` с номером строки и причиной |
| **EC-10** | **Гонка при одновременной вставке двух одинаковых контактов** | Частичные уникальные индексы `contacts_workspace_phone_idx` и `contacts_workspace_email_idx` + `ON CONFLICT DO NOTHING` с повторным чтением гарантируют целостность |
| **EC-11** | **Попытка CSV Injection** (`=CMD|...`, `+1+1`, `@SUM(...)`, `-1+1`, tab, CR) | При импорте строки хранятся как обычный текст без исполнения; при CSV-экспорте `escapeCsvCell()` экранирует значения с префиксом `=`, `+`, `-`, `@`, `\t`, `\r` лидирующим апострофом `'` |
| **EC-12** | **Некорректный UUID в параметрах URL или невалидный JSON** | `assertValidUuid()` / `SyntaxError` / PG `22P02` возвращают `400` (`INVALID_ID` / `INVALID_JSON`), а не `500` |

---

## 4. Матрица событий PostHog (строго без PII)

**Инвариант приватности (`src/lib/analytics/events.ts`):** в PostHog **запрещено** передавать ФИО, телефоны, email, IP-адреса, имена CSV-файлов, содержимое `raw_payload` или секреты/хэши API-ключей. Все свойства проходят runtime-фильтрацию по строгому белому списку `EVENT_ALLOWED_PROPERTIES` в `sanitizeEventProperties()` (используется и в `captureServerEvent` / `captureTypedServerEvent`, и в браузерном `captureClientEvent`).

| Event Name (`snake_case`) | Когда срабатывает | `distinct_id` | Разрешённые `properties` (`EVENT_ALLOWED_PROPERTIES`) | Запрещённые данные (PII) |
| :--- | :--- | :--- | :--- | :--- |
| `workspace_created` | Успешное создание воркспейса (`POST /api/workspaces`) | `user_id` (UUID) | `workspace_id`, `plan` | `name` воркспейса, email владельца |
| `demo_session_started` | Запуск демо-сессии (`POST /api/demo`) | `anon_session_id` (UUID из cookie `lp_demo_anon_id`) | `workspace_id` | IP, user-agent fingerprint |
| `api_key_created` | Генерация нового API-ключа (`POST .../api-keys`) | `user_id` (UUID или `anon_session_id` в демо) | `workspace_id`, `key_prefix` | Полный ключ (`plaintext_key`), `key_hash` |
| `api_key_revoked` | Отзыв API-ключа (`DELETE .../api-keys/[keyId]`) | `user_id` (UUID или `anon_session_id` в демо) | `workspace_id`, `key_prefix` | Полный ключ, `key_hash` |
| `lead_ingested` | Успешный приём нового касания через `POST /api/v1/ingest` или `POST .../leads` (без `idempotent_replay`; при CSV-импорте подавляется флагом `skipTelemetry`) | `workspace_id` | `workspace_id`, `source_type` (`webhook`\|`form`\|`csv`\|`manual`), `is_new_contact` (bool), `has_utm` (bool), `utm_source` (`string\|null`) | `phone`, `email`, `full_name`, `raw_payload` |
| `lead_stage_changed` | Перемещение лида на другой этап (`PATCH .../leads/[leadId]`, когда `stage_id` изменился) | `user_id` (UUID или `anon_session_id` в демо) | `workspace_id`, `lead_id`, `from_stage_type` (`open`\|`won`\|`lost`), `to_stage_type` (`open`\|`won`\|`lost`), `has_amount` (bool) | Имя клиента, контакты, текст заметок |
| `csv_imported` | Завершение задачи CSV-импорта (`POST .../imports`) | `user_id` (UUID или `anon_session_id` в демо) | `workspace_id`, `total_rows`, `matched_rows`, `created_leads`, `error_count` | Имя файла (`filename`), строки CSV |
| `ad_spend_recorded` | Сохранение/обновление рекламного бюджета (`PUT .../ad-spends`) | `user_id` (UUID или `anon_session_id` в демо) | `workspace_id`, `period_month`, `utm_source`, `currency` | — |
