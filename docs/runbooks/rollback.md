# Release & Rollback Runbook (LeadPulse)

## 1. Pre-Release Checklist (Phase 4)

Перед деплоем нового релиза в `main` / production убедитесь, что выполнены все шаги:

1. **CI Pipeline (`ci`) зелёный:** в Pull Request прошли `npm run lint`, `npm run typecheck`, `npm test` и `npm run build` (см. [.github/workflows/ci-cd.yml](../../.github/workflows/ci-cd.yml)).
2. **Обязательный бэкап БД до миграций:**
   ```bash
   ./scripts/backup-db.sh
   ```
   Убедитесь, что созданы файлы `backups/leadpulse_<UTC>.dump` и `backups/leadpulse_<UTC>.dump.sha256`.
3. **Проверка контейнерной изоляции:**
   - Приложение в `Dockerfile` собирается с `output: "standalone"` и запускается под непривилегированным пользователем `nextjs` (`UID 1001`, non-root).
   - В `docker-compose.yml` сервис `db` не публикует `ports` на хост и изолирован в внутренней сети `internal: true`.
4. **Применение миграций:**
   ```bash
   npm run db:migrate
   ```
5. **Post-deploy Smoke Check:**
   - `GET /api/health` → `200 OK` (`{"status":"ok","service":"leadpulse"}`)
   - `GET /api/health?deep=1` → `200 OK` (`"database":"ok"`)
   - Отсутствие новых критических ошибок в Sentry.

---

## 2. Триггеры отката (Rollback Triggers)

Немедленно инициируйте откат, если после выкладки наблюдается хотя бы один из симптомов:
- `GET /api/health?deep=1` возвращает `503` (`"database": "error"`) или контейнер `app` падает по `HEALTHCHECK`.
- Рост HTTP `5xx` на `POST /api/v1/ingest`, `/api/workspaces/*` или страницах входа в Sentry.
- Нарушение авторизации/изоляции тенантов (ошибки RLS или `401/403` для валидных сессий/ключей).
- Частично применённая или сломанная миграция PostgreSQL.

---

## 3. Откат приложения (Application Rollback)

### Вариант A: Откат контейнера Docker Compose (быстрое восстановление сервиса)

1. Определите последний стабильный тег/коммит (например, `PREV_SHA`):
   ```bash
   git log -n 5 --oneline
   ```
2. Зафиксируйте состояние и пересоберите/поднимите предыдущую версию образа (без пересоздания volume `postgres_data`):
   ```bash
   git checkout <PREV_SHA>
   docker compose up -d --build --no-deps app
   ```
3. Проверьте статус и логи контейнера:
   ```bash
   docker compose ps
   docker compose logs --tail=100 app
   ```

### Вариант B: Откат ветки `main` через Pull Request (по правилам `AGENTS.md`)

Так как прямые изменения в `main` запрещены, зафиксируйте откат в Git через PR:
```bash
git checkout main && git pull origin main
git checkout -b revert/release-<date>
git revert <BAD_COMMIT_SHA> --no-edit
git push -u origin revert/release-<date>
gh pr create --base main --head revert/release-<date> --title "revert: rollback release <date>" --body "Emergency rollback after incident."
```

---

## 4. Откат базы данных (Database Rollback & Restore)

> **Важно:** Если новая схема БД обратно совместима со старым кодом приложения, сначала выполните **только откат приложения** (Раздел 3), чтобы не потерять новые лиды и касания (`touchpoints`), поступившие после релиза. К восстановлению дампа БД переходите только при повреждении схемы или данных.

### Шаг 1: Проверка целостности резервной копии
```bash
sha256sum -c backups/leadpulse_<TIMESTAMP>.dump.sha256
pg_restore --list backups/leadpulse_<TIMESTAMP>.dump >/dev/null
```

### Шаг 2: Остановка записи в приложение (режим тишины)
При работе через Docker Compose остановите `app`, чтобы исключить конкурентные записи во время восстановления:
```bash
docker compose stop app
```

### Шаг 3: Восстановление из custom-format дампа

- **Через прямое подключение (`DIRECT_URL` / Supabase):**
  > Удалите query-параметр `?schema=public` из URL перед передачей в `pg_restore`.
  ```bash
  pg_restore \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    --dbname="${DIRECT_URL%%\?*}" \
    backups/leadpulse_<TIMESTAMP>.dump
  ```

- **Через Docker Compose (`db`):**
  ```bash
  docker compose exec -T db pg_restore \
    -U "${POSTGRES_USER:-postgres}" \
    -d "${POSTGRES_DB:-leadpulse}" \
    --clean \
    --if-exists \
    --no-owner \
    --no-privileges \
    < backups/leadpulse_<TIMESTAMP>.dump
  ```

### Шаг 4: Проверка RLS после восстановления
Убедитесь, что Row Level Security включён на всех 9 таблицах (`workspaces`, `workspace_members`, `api_keys`, `pipeline_stages`, `contacts`, `leads`, `touchpoints`, `ad_spends`, `import_jobs`):
```sql
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
```
Все 9 таблиц должны иметь `rowsecurity = true`.

### Шаг 5: Повторный запуск приложения
```bash
docker compose up -d app
```

---

## 5. Post-Rollback Verification

После завершения отката обязательно проверьте:
1. `curl -sf http://127.0.0.1:3000/api/health?deep=1` возвращает `200 OK` и `"database":"ok"`.
2. Страница `/health` открывается без ошибок.
3. Тестовый запрос на `POST /api/v1/ingest` без ключа возвращает `401 Unauthorized` (`INVALID_API_KEY`).
4. `/api/admin/metrics` для неавторизованного пользователя возвращает `401` / `403` (fail-closed).
5. В Sentry и PostHog нет новых ошибок или утечек PII.
