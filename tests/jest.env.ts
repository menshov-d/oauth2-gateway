// Значения по умолчанию для тестового окружения.
// Выполняется в `setupFiles` до загрузки тестовых файлов и модулей приложения,
// поэтому env-переменные успевают прочитаться в src/config/env.ts.
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.DATABASE_URL =
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5432/oauth2_gateway_test';
process.env.ROUTES_CONFIG_PATH = process.env.ROUTES_CONFIG_PATH ?? 'config/routes.json';
process.env.USERS_SERVICE_URL = process.env.USERS_SERVICE_URL ?? 'http://localhost:4001';
process.env.ORDERS_SERVICE_URL = process.env.ORDERS_SERVICE_URL ?? 'http://localhost:4002';
process.env.ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_TTL ?? '900';
process.env.ADMIN_CLIENT_ID = process.env.ADMIN_CLIENT_ID ?? 'admin';
process.env.ADMIN_CLIENT_SECRET = process.env.ADMIN_CLIENT_SECRET ?? 'test-admin-secret';
process.env.ADMIN_CLIENT_SCOPES = process.env.ADMIN_CLIENT_SCOPES ?? 'admin';
process.env.CORS_ORIGINS = process.env.CORS_ORIGINS ?? '';

export { };
