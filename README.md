# oauth2-gateway

OAuth2-сервер выпуска токенов **+ API-шлюз** на TypeScript, Express и
[`oauth2orize`](https://github.com/jaredhanson/oauth2orize) с хранением в
PostgreSQL (MikroORM), декларативной маршрутизацией и аудит-логированием в БД.

Сервис выдаёт **opaque-токены** (не JWT) доверенным клиентам (machine-to-machine),
маршрутизирует запросы к downstream-микросервисам и ведёт аудит «кто / когда / куда».

> 📄 Подробное описание архитектуры и алгоритмов — [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Возможности

- **OAuth2 grant**: `client_credentials` (machine-to-machine) с проверкой, что
  grant разрешён клиенту.
- **Opaque-токены** с хранением **хэша** (SHA-256) — сами токены в БД не лежат.
- **Introspection** (RFC 7662) и **Revocation** (RFC 7009). Клиент может
  интроспектировать **только свои** токены.
- **Reverse-proxy** к микросервисам по декларативному `config/routes.json`;
  подделываемые заголовки клиента вычищаются перед отправкой в upstream.
- **Admin API** для управления клиентами (CRUD + ротация секрета).
- **Аудит в БД**: успешные и неуспешные события (кто, когда, куда, результат),
  запись батчами с повторной попыткой при ошибке БД.
- **Логи приложения** через `pino` (structured JSON → stdout).
- **Ошибки** в формате RFC 7807 (Problem Details).
- **Автоочистка истёкших токенов** по расписанию.
- Health/readiness-пробы, graceful shutdown, rate-limit на `/oauth` и `/admin`,
  CORS, Helmet, timing-safe аутентификация клиента.
- Docker/Compose, CI (GitHub Actions), интеграционные тесты (jest + ts-jest + supertest).

## Архитектура

```
client ──► requestId ──► pino-http ──► auditLogger
        ├─ /oauth/*    → clientAuth → oauth2orize (token/introspect/revoke)
        ├─ /admin/*    → bearerAuth(admin) → Admin API
        ├─ /api/*      → bearerAuth(scopes) → http-proxy → микросервис
        └─ /health,/ready
        errors ──► errorHandler (RFC 7807) + audit
```

```
src/
├─ index.ts                # bootstrap: ORM, миграции/схема, seed, listen, shutdown
├─ app.ts                  # сборка middleware и маршрутов
├─ config/
│  ├─ env.ts               # валидация окружения (ручная, fail-fast)
│  └─ routes.ts            # загрузка config/routes.json + подстановка env
├─ logger/index.ts         # pino (redaction секретов)
├─ errors/AppError.ts      # типизированные ошибки
├─ db/
│  ├─ entities/            # Client, Token, AuditLog
│  ├─ orm.ts               # singleton MikroORM
│  ├─ mikro-orm.config.ts  # конфиг ORM/миграций
│  └─ seed.ts              # bootstrap admin-клиента
├─ services/               # clientService, tokenService, auditService
├─ oauth/                  # oauth2orize server, clientAuth, bearerAuth
├─ middleware/             # requestId, requestLogger, errorHandler, notFound
└─ routes/                 # oauth, admin, proxy, system
```

## Быстрый старт (локально)

```bash
cp .env.example .env
docker compose up -d db        # поднять PostgreSQL
npm install
npm run dev                    # DB_SYNC=true создаст схему автоматически
```

Сервис слушает `http://localhost:3000`. При первом запуске создаётся
bootstrap-клиент из `ADMIN_CLIENT_ID` / `ADMIN_CLIENT_SECRET`.

## Быстрый старт (Docker)

```bash
docker compose up --build
```

## API

### Получить токен (client_credentials)

```bash
curl -X POST http://localhost:3000/oauth/token \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  -d 'grant_type=client_credentials' \
  -d 'client_id=admin' \
  -d 'client_secret=change-me-admin-secret'
```

Ответ:

```json
{
  "access_token": "…",
  "token_type": "Bearer",
  "expires_in": 900,
  "scope": "admin"
}
```

> RFC 6749 §4.4.3: refresh-токен в `client_credentials` не выдаётся. Для обновления
> access-токена клиент повторяет тот же запрос с `grant_type=client_credentials`.

### Introspection (RFC 7662)

```bash
curl -X POST http://localhost:3000/oauth/introspect \
  -d 'token=<ACCESS>' -d 'client_id=admin' -d 'client_secret=change-me-admin-secret'
# => { "active": true, "scope": "admin", "client_id": "admin", "exp": …, "iat": … }
```

> Клиент может интроспектировать **только собственные** токены: чужой токен
> вернётся как `{ "active": false }`.

### Revocation (RFC 7009)

```bash
curl -X POST http://localhost:3000/oauth/revoke \
  -d 'token=<ACCESS>' -d 'client_id=admin' -d 'client_secret=change-me-admin-secret'
```

### Admin API

Требует Bearer-токен со scope `admin`.

```bash
curl -X POST http://localhost:3000/admin/clients \
  -H "Authorization: Bearer <ACCESS>" -H 'Content-Type: application/json' \
  -d '{"clientId":"orders-service","name":"Orders","scopes":["orders.write"]}'
# => { …client, "clientSecret": "…" }  (секрет показывается один раз)
```

| Метод | Путь | Описание |
|-------|------|----------|
| POST | `/admin/clients` | создать клиента |
| GET | `/admin/clients` | список клиентов |
| GET | `/admin/clients/:clientId` | клиент по id |
| PATCH | `/admin/clients/:clientId` | изменить (name/scopes/grants/enabled) |
| DELETE | `/admin/clients/:clientId` | удалить |
| POST | `/admin/clients/:clientId/rotate-secret` | ротировать секрет |

### Шлюз

Запрос с Bearer-токеном проксируется к нужному микросервису:

```bash
curl http://localhost:3000/api/users/42 -H "Authorization: Bearer <ACCESS>"
```

В upstream прокидываются заголовки: `x-request-id`, `x-client-id`, `x-scopes`.
Эти же заголовки, пришедшие от клиента, удаляются перед проксированием, чтобы их
нельзя было подделать.

### Системные

| Путь | Описание |
|------|----------|
| `GET /health` | liveness |
| `GET /ready` | readiness (проверка БД) |

## Маршрутизация (`config/routes.json`)

```json
{
  "routes": [
    {
      "id": "users",
      "prefix": "/api/users",
      "upstream": "${USERS_SERVICE_URL}",
      "stripPrefix": true,
      "auth": true,
      "scopes": ["users.read"]
    }
  ]
}
```

- `${VAR}` подставляется из окружения на старте (ошибка при отсутствии).
- `auth` — требовать ли Bearer-токен; `scopes` — необходимые scope.
- `stripPrefix` — убирать ли префикс перед отправкой в upstream.

## Переменные окружения

См. [`.env.example`](.env.example). Ключевые:

| Переменная | Назначение |
|------------|-----------|
| `DATABASE_URL` | строка подключения PostgreSQL |
| `DB_SYNC` | автосоздание схемы на старте (dev) |
| `MIGRATE_ON_START` | прогон миграций на старте (prod) |
| `ACCESS_TOKEN_TTL` | TTL access-токена (сек) |
| `TOKEN_CLEANUP_INTERVAL_MS` | интервал очистки истёкших токенов (мс) |
| `ADMIN_CLIENT_ID` / `ADMIN_CLIENT_SECRET` / `ADMIN_CLIENT_SCOPES` | bootstrap admin-клиент |
| `ROUTES_CONFIG_PATH` | путь к таблице маршрутов |
| `CORS_ORIGINS` | разрешённые origin (через запятую) |

## Миграции

```bash
npm run db:migrate:create   # создать миграцию из изменений сущностей
npm run db:migrate          # применить
npm run db:recreate         # drop + apply
npm run db:seed             # создать bootstrap-клиента
```

В production: `DB_SYNC=false`, `MIGRATE_ON_START=true` (или прогон `db:migrate` в CI/CD).

## Тесты

Интеграционные тесты требуют PostgreSQL (см. `docker compose up -d db`).

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/oauth2_gateway_test npm test
```

Покрыты: выпуск/интроспекция/отзыв access-токенов, аутентификация клиента,
неподдержка grant `refresh_token`, системные эндпоинты, защита прокси-маршрутов,
формат ошибок.

## Аудит (БД)

Таблица `audit_logs` хранит: `occurred_at`, `client_id`, `subject`, `event_type`,
`grant_type`, `scope`, `method`, `path`, `status_code`, `ip`, `user_agent`,
`request_id`, `outcome`, `error_code`, `duration_ms`.

Запись асинхронная и батчевая — не блокирует выдачу токенов. При ошибке записи
батч возвращается в буфер и повторяется; размер буфера ограничен (`MAX_BUFFER_ENTRIES`),
чтобы при недоступной БД не исчерпать память.

## Безопасность

- Секреты клиентов — **bcrypt**; токены — **SHA-256** хэши.
- **Timing-safe** аутентификация клиента: bcrypt-сравнение выполняется всегда
  (с хэшем-заглушкой для неизвестного клиента), сообщения об ошибке унифицированы.
- Заголовки `x-client-id`, `x-scopes`, `x-request-id` от клиента вычищаются перед
  проксированием — защита от спуфинга.
- Интроспекция ограничена собственными токенами клиента.
- Проверка разрешённых grants при выпуске токена.
- **Fail-fast**: в `NODE_ENV=production` дефолтный `ADMIN_CLIENT_SECRET` запрещён.
- Redaction секретов/токенов в логах (`authorization`, `cookie`, `password`, `token`).
- Rate-limit на `/oauth/*` и `/admin/*`, Helmet, CORS.
- Валидация входа через `zod`, ошибки — RFC 7807.

## Соответствие спецификациям

Реализованы RFC 6749 (`client_credentials`), RFC 7662, RFC 7009.

## Лицензия

MIT
