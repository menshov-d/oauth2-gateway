# oauth2-gateway — подробное описание и алгоритмы

Документ описывает назначение сервиса, его архитектуру, модель данных, алгоритмы
работы ключевых процессов и принятые инженерные решения. Дополняет [`README.md`](../README.md).

---

## 1. Назначение

`oauth2-gateway` — это одновременно:

1. **OAuth2-сервер выпуска токенов** (grant `client_credentials`)
   для доверенных клиентов (machine-to-machine: фронтенды и другие сервисы).
2. **API-шлюз** (reverse-proxy), который принимает запросы с access-токеном,
   проверяет его и проксирует к нужному downstream-микросервису, возвращая ответ клиенту.

Токены — **opaque** (непрозрачные случайные строки, не JWT): в БД хранится только их
**SHA-256 хэш**, что позволяет мгновенно отзывать токены и не хранить секреты в открытом виде.

Дополнительно сервис ведёт **аудит в БД** (кто / когда / куда / результат) и
структурные логи приложения.

---

## 2. Компоненты

| Компонент | Файл | Роль |
|-----------|------|------|
| Bootstrap | [`src/index.ts`](../src/index.ts:1) | Инициализация ORM, миграции/схема, seed, запуск HTTP, graceful shutdown |
| Приложение | [`src/app.ts`](../src/app.ts:1) | Сборка middleware и маршрутов |
| Конфиг окружения | [`src/config/env.ts`](../src/config/env.ts:1) | Валидация env |
| Роутинг-конфиг | [`src/config/routes.ts`](../src/config/routes.ts:1) | Загрузка `config/routes.json` + подстановка `${ENV}` |
| Логгер | [`src/logger/index.ts`](../src/logger/index.ts:1) | `pino` (JSON, redaction секретов) |
| Ошибки | [`src/errors/AppError.ts`](../src/errors/AppError.ts:1) | Типизированные ошибки с HTTP-статусом и кодом |
| ORM | [`src/db/orm.ts`](../src/db/orm.ts:1), [`src/db/mikro-orm.config.ts`](../src/db/mikro-orm.config.ts:1) | Singleton MikroORM + конфиг миграций |
| Сущности | [`Client`](../src/db/entities/Client.ts:1), [`Token`](../src/db/entities/Token.ts:1), [`AuditLog`](../src/db/entities/AuditLog.ts:1) | Модель данных |
| Сервисы | [`clientService`](../src/services/clientService.ts:1), [`tokenService`](../src/services/tokenService.ts:1), [`auditService`](../src/services/auditService.ts:1) | Бизнес-логика |
| OAuth | [`oauthServer`](../src/oauth/server.ts:1), [`clientAuth`](../src/oauth/clientAuth.ts:1), [`bearerAuth`](../src/oauth/bearerAuth.ts:1) | oauth2orize + аутентификация |
| Middleware | [`requestId`](../src/middleware/requestId.ts:1), [`requestLogger`](../src/middleware/requestLogger.ts:1), [`errorHandler`](../src/middleware/errorHandler.ts:1), [`notFound`](../src/middleware/notFound.ts:1) | Наблюдаемость и обработка |
| Маршруты | [`oauth`](../src/routes/oauth.ts:1), [`admin`](../src/routes/admin.ts:1), [`proxy`](../src/routes/proxy.ts:1), [`system`](../src/routes/system.ts:1) | HTTP-эндпоинты |
| Seed | [`src/db/seed.ts`](../src/db/seed.ts:1) | Bootstrap admin-клиента |

---

## 3. Модель данных (PostgreSQL)

### `clients`
| Поле | Тип | Описание |
|------|-----|----------|
| `id` | uuid PK | внутренний идентификатор |
| `client_id` | varchar unique | публичный идентификатор клиента |
| `secret_hash` | varchar | bcrypt-хэш секрета (сам секрет не хранится) |
| `name` | varchar | человекочитаемое имя |
| `scopes` | jsonb | разрешённые scope клиента |
| `grants` | jsonb | разрешённые grant-типы |
| `enabled` | boolean | включён ли клиент |
| `created_at`, `updated_at` | timestamptz | метки времени |

### `tokens`
| Поле | Тип | Описание |
|------|-----|----------|
| `id` | uuid PK | внутренний идентификатор |
| `token_hash` | varchar unique | SHA-256 хэш значения токена |
| `type` | varchar | `access` |
| `client_id` | varchar | владелец токена |
| `scopes` | jsonb | scope, выданные токену |
| `expires_at` | timestamptz | срок действия |
| `revoked_at` | timestamptz null | момент отзыва |
| `created_at` | timestamptz | момент выпуска |

Активность токена = `revoked_at IS NULL AND expires_at > now()`.

### `audit_logs`
| Поле | Тип | Описание |
|------|-----|----------|
| `id` | uuid PK | |
| `occurred_at` | timestamptz | **когда** |
| `client_id`, `subject` | varchar null | **кто** |
| `event_type` | varchar | `request`, `token_issued`, `token_revoked`, `token_introspected`, `auth_failed`, `client_created/updated/deleted` |
| `grant_type`, `scope` | varchar null | контекст выдачи |
| `method`, `path`, `status_code`, `ip`, `user_agent`, `request_id` | — | **куда** / контекст |
| `outcome` | varchar | `success` \| `failure` |
| `error_code` | varchar null | код ошибки |
| `duration_ms` | int null | длительность |

---

## 4. Диаграмма потока запроса

```
                       ┌─────────────────────────────────────────────┐
 client ──HTTP──►      │ requestId → pino-http → auditLogger          │
                       └─────────────────────────────────────────────┘
                                            │
        ┌───────────────────┬───────────────┼───────────────────┬─────────────────┐
        ▼                   ▼               ▼                   ▼                 ▼
   /oauth/token        /oauth/introspect  /oauth/revoke      /admin/*          /api/*
        │                   │               │                   │                 │
   clientAuth          clientAuth       clientAuth        bearerAuth(admin)  bearerAuth(scopes)
        │                   │               │                   │                 │
   oauth2orize ──► tokenService          tokenService       clientService     http-proxy → микросервис
        │                   │               │                   │                 │
        └───────────────────┴───────────────┴───────────────────┴─────────────────┘
                                            │
                                  auditLogger (res.on('finish')) ──► audit_logs
                                            │
                              ошибки ──► errorHandler (RFC 7807) + res.locals.errorCode
```

---

## 5. Алгоритмы

### 5.1. Запуск сервиса (bootstrap)

Файл [`src/index.ts`](../src/index.ts:1):

1. Валидируется окружение ([`env.ts`](../src/config/env.ts:1)) — при ошибке процесс завершается.
   В `NODE_ENV=production` дополнительно запрещён дефолтный `ADMIN_CLIENT_SECRET` (fail-fast).
2. `initOrm()` — подключение к PostgreSQL.
3. Схема БД:
   - если `MIGRATE_ON_START=true` → применяются миграции (`orm.getMigrator().up()`);
   - иначе если `DB_SYNC=true` → автосоздание/обновление схемы (`orm.schema.updateSchema()`).
4. `loadRoutes()` — ранняя валидация `config/routes.json` (fail fast).
5. `ensureBootstrapClient(...)` — создаётся admin-клиент, если его нет (идемпотентно).
6. `auditService.start()` — запуск фонового батч-флаша аудита.
7. Запуск периодической очистки истёкших токенов (`tokenService.deleteExpired()`,
   интервал `TOKEN_CLEANUP_INTERVAL_MS`).
8. `createApp()` + `server.listen(PORT)`.
9. Подписка на `SIGINT`/`SIGTERM` → graceful shutdown (остановка очистки токенов,
   закрытие сервера, флаш аудита, закрытие ORM, с таймаутом 10 с).

### 5.2. Жизненный цикл запроса

1. `requestId` — присваивает `req.id` (из заголовка `x-request-id` или новый UUID), дублирует в ответ.
2. `requestLogger` (`pino-http`) — структурный лог доступа.
3. `auditLogger` — вешает обработчик `res.on('finish')`, который по завершении запишет
   запись `request` в аудит (кто/когда/куда, `status_code`, `duration_ms`, `error_code` из `res.locals`).
4. Далее запрос уходит в один из маршрутизаторов (см. ниже).
5. При ошибке — `notFound` (404) или `errorHandler` (RFC 7807). `errorHandler` кладёт код ошибки
   в `res.locals.errorCode`, чтобы он попал в единую запись аудита (без дублирования).

### 5.3. Выпуск токенов (`client_credentials`)

```
client ──POST /oauth/token (grant_type=client_credentials)──►
  clientAuth: разбор Basic/форм-полей → поиск Client → bcrypt-сверка секрета
              → req.user = client (иначе 401 invalid_client + запись auth_failed)
  oauth2orize exchange(client_credentials):
      0. проверка, что client_credentials есть в grants клиента (иначе unauthorized_client)
      1. проверка запрошенного scope ⊆ scopes клиента (иначе invalid_scope)
      2. tokenService.issueForClientCredentials(client, scopes):
         - генерируется access-токен (32 random bytes, base64url)
         - в БД сохраняется ТОЛЬКО его SHA-256 хэш, expires_at = now + ACCESS_TOKEN_TTL
         - аудит: token_issued (success)
      3. ответ: { access_token, token_type: Bearer, expires_in, scope }
```

> **Соответствие RFC 6749 §4.4.3:** refresh-токен в `client_credentials` не выдаётся.
> У M2M-клиента нет resource owner, поэтому он обновляет access-токен повторным
> запросом с `grant_type=client_credentials`.

### 5.4. Introspection (RFC 7662)

```
client ──POST /oauth/introspect (token=...)──► clientAuth ──► tokenService.introspect(raw, clientId):
  hash = SHA-256(raw); поиск Token
  если нет или не активен → { active: false }
  если токен принадлежит другому клиенту → { active: false }  (только свои токены)
  иначе → { active: true, scope, client_id, token_type, exp, iat }
  аудит: token_introspected
```

> Внутренний вызов из [`bearerAuth`](../src/oauth/bearerAuth.ts:1) идёт **без** `clientId` —
> это доверенный путь шлюза, которому нужно проверять любые токены.
```

### 5.5. Revocation (RFC 7009)

```
client ──POST /oauth/revoke (token=...)──► clientAuth ──► tokenService.revoke(raw, clientId):
  поиск Token по хэшу; проверка владельца
  revoked_at = now
  аудит: token_revoked
  ответ: всегда 200 (по спецификации), тело пустое
```

### 5.6. Admin API (управление клиентами)

Все маршруты [`/admin/*`](../src/routes/admin.ts:1) защищены `bearerAuth` со scope `admin`.

| Метод | Путь | Алгоритм |
|-------|------|----------|
| POST | `/admin/clients` | валидация `zod` → проверка уникальности `clientId` → генерация секрета → bcrypt → сохранение → возврат клиента + `clientSecret` (единожды) |
| GET | `/admin/clients` | список клиентов |
| GET | `/admin/clients/:clientId` | клиент по id (404 при отсутствии) |
| PATCH | `/admin/clients/:clientId` | частичное обновление (name/scopes/grants/enabled) |
| DELETE | `/admin/clients/:clientId` | удаление |
| POST | `/admin/clients/:clientId/rotate-secret` | генерация нового секрета, перезапись хэша, возврат нового секрета |

Каждое действие пишет аудит (`client_created/updated/deleted`).

### 5.7. Проксирование к микросервисам

Файл [`src/routes/proxy.ts`](../src/routes/proxy.ts:1):

1. Из [`config/routes.json`](../config/routes.json:1) читается таблица маршрутов
   (префикс пути → upstream URL), `${VAR}` подставляются из окружения.
2. Для каждого маршрута:
   - сначала удаляются входящие заголовки `x-client-id`, `x-scopes`, `x-request-id`
     (защита от спуфинга) — на всех маршрутах, включая `auth=false`;
   - если `auth=true` → выполняется `bearerAuth` с проверкой `scopes`;
   - далее `createProxyMiddleware` с `target = upstream`.
3. При монтировании на `route.prefix` Express срезает префикс из `req.url`; если
   `stripPrefix=false` — префикс добавляется обратно в `pathRewrite`.
4. В upstream прокидываются заголовки: `x-request-id`, `x-client-id`, `x-scopes`
   (формируются шлюзом заново).
5. Ошибка upstream → лог `error` и ответ `502 bad_gateway` с `request_id`.

### 5.8. Аудит-логирование (батчами)

Файл [`src/services/auditService.ts`](../src/services/auditService.ts:1):

- `enqueue(entry)` — кладёт запись в буфер (не блокирует обработку запроса);
- при накоплении ≥ 100 записей или раз в секунду `flush()` пишет батч одним `em.flush()`;
- при ошибке записи батч возвращается в буфер и повторяется — аудит не теряется;
- размер буфера ограничен (`MAX_BUFFER_ENTRIES`) — при недоступной БД память не растёт;
- ошибки записи логируются, но **никогда** не ломают обработку запроса;
- при shutdown буфер дописывается (`shutdown()`).

### 5.9. Обработка ошибок

Файл [`src/middleware/errorHandler.ts`](../src/middleware/errorHandler.ts:1):

- `AppError` сохраняет свой `statusCode`/`code`; прочие ошибки → 500 `internal_error`;
- ошибки ≥ 500 логируются как `error`, остальные — как `warn`;
- код ошибки кладётся в `res.locals.errorCode` (попадёт в аудит);
- ответ в формате RFC 7807 (Problem Details) с `requestId`;
- для 401 добавляется заголовок `WWW-Authenticate`.

---

## 6. Маршрутизация (`config/routes.json`)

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

- `prefix` — по какому пути шлюз принимает запросы;
- `upstream` — адрес микросервиса (поддерживает `${ENV}`);
- `stripPrefix` — убирать ли префикс перед отправкой в upstream;
- `auth` — требовать ли Bearer-токен;
- `scopes` — необходимые scope (проверяются в `bearerAuth`).

Валидация схемы — через `zod`; при отсутствии переменной окружения — ошибка на старте.

---

## 7. Конфигурация (env)

Полный список — в [`.env.example`](../.env.example:1). Ключевое:

| Переменная | Назначение |
|------------|-----------|
| `DATABASE_URL` | подключение к PostgreSQL |
| `DB_SYNC` / `MIGRATE_ON_START` | способ подготовки схемы (dev / prod) |
| `ACCESS_TOKEN_TTL` | TTL access-токена (сек) |
| `TOKEN_CLEANUP_INTERVAL_MS` | интервал очистки истёкших токенов (мс) |
| `ADMIN_CLIENT_ID/SECRET/SCOPES` | bootstrap admin-клиент |
| `ROUTES_CONFIG_PATH` | путь к таблице маршрутов |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | rate-limit на `/oauth/*` и `/admin/*` |
| `TRUST_PROXY_HOPS` | число доверенных прокси-хопов (0 = не доверять) |
| `CORS_ORIGINS` | разрешённые origin |

---

## 8. Безопасность

- Секреты клиентов — **bcrypt**; значения токенов — **SHA-256**, в открытом виде не хранятся.
- **Timing-safe** аутентификация клиента: bcrypt-сравнение выполняется всегда
  (с хэшем-заглушкой для неизвестного клиента), сообщение об ошибке единое.
- Анти-спуфинг: входящие `x-client-id`/`x-scopes`/`x-request-id` удаляются перед проксированием.
- Интроспекция ограничена собственными токенами клиента.
- Проверка разрешённых grants при выпуске токена.
- **Fail-fast** для дефолтного `ADMIN_CLIENT_SECRET` в production.
- Redaction секретов/токенов в логах (`authorization`, `cookie`, `password`, `token`).
- `helmet`, `cors`, rate-limit на `/oauth/*` и `/admin/*`.
- `trust proxy` — только ограниченное число хопов (защита от обхода IP-rate-limit).
- Валидация входа (`zod`), ошибки — RFC 7807.
- Короткоживущие access-токены + мгновенный отзыв + периодическая очистка истёкших.

---

## 9. Проверка и эксплуатация

```bash
npm run build       # компиляция TypeScript
npm run lint        # eslint
npm test            # jest (требует PostgreSQL)
npm run db:migrate:create   # создать миграцию
npm run db:migrate          # применить миграции
npm run db:seed             # bootstrap admin-клиента
```

CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml:1)) прогоняет lint → build → test
с сервисом PostgreSQL.

---

## 10. Инженерные решения (обоснование)

| Решение | Почему |
|---------|--------|
| Opaque-токены вместо JWT | мгновенный отзыв, не нужно хранить подпись, сервер — единственный источник истины |
| Хэширование токенов (SHA-256) | утечка БД не раскрывает действующие токены |
| oauth2orize | проверенная реализация grants, arity-based callbacks |
| MikroORM | типизированные сущности, миграции, удобный `em.fork()` |
| Явные `type` в `@Property` | независимость от `emitDecoratorMetadata` (работает под esbuild/ts-jest) |
| Декларативный `routes.json` | версионируется в Git, без БД в hot-path маршрутизации |
| Батчевый аудит в БД | не нагружает путь выдачи токенов |
| Единая запись «request» в аудите | исключает дублирование записей при ошибках |
| Настраиваемый `trust proxy` | безопасный rate-limit за прокси |
| Очистка заголовков перед прокси | защита от подделки личности/прав в upstream |
| Постоянное время аутентификации | защита от определения существования client_id |
| Ограничение интроспекции своими токенами | клиент не видит чужие токены |
| Повторная попытка флаша аудита | аудит не теряется при сбое записи |
