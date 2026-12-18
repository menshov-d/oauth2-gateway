import dotenv from 'dotenv';

dotenv.config();

// Собираем все ошибки, чтобы сообщить о них одним сообщением, а не по одной.
const errors: string[] = [];

/** Строка с необязательным значением по умолчанию. Без default — обязательна. */
function str(key: string, def?: string): string {
    const raw = process.env[key];
    if (raw !== undefined && raw !== '') return raw;
    if (def !== undefined) return def;
    errors.push(`${key} обязательна`);
    return '';
}

/** Целое число >= min с значением по умолчанию. */
function int(key: string, def: number, min = 0): number {
    const raw = process.env[key];
    if (raw === undefined || raw === '') return def;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min) {
        errors.push(`${key} должна быть целым числом >= ${min}, получено "${raw}"`);
        return def;
    }
    return value;
}

/** Значение из фиксированного набора. */
function oneOf<T extends string>(key: string, allowed: readonly T[], def: T): T {
    const raw = process.env[key];
    if (raw === undefined || raw === '') return def;
    if (!(allowed as readonly string[]).includes(raw)) {
        errors.push(`${key} должна быть одним из [${allowed.join(', ')}], получено "${raw}"`);
        return def;
    }
    return raw as T;
}

/** Булево из true/false/1/0. */
function bool(key: string, def = false): boolean {
    const raw = process.env[key];
    if (raw === undefined || raw === '') return def;
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
    errors.push(`${key} должна быть одним из [true, false, 1, 0], получено "${raw}"`);
    return def;
}

export const env = {
    NODE_ENV: oneOf('NODE_ENV', ['development', 'test', 'production'], 'development'),
    PORT: int('PORT', 3000, 1),
    LOG_LEVEL: oneOf(
        'LOG_LEVEL',
        ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
        'info',
    ),

    DATABASE_URL: str('DATABASE_URL'),
    DB_SYNC: bool('DB_SYNC'),
    MIGRATE_ON_START: bool('MIGRATE_ON_START'),

    ACCESS_TOKEN_TTL: int('ACCESS_TOKEN_TTL', 900, 1),

    ADMIN_CLIENT_ID: str('ADMIN_CLIENT_ID', 'admin'),
    ADMIN_CLIENT_SECRET: str('ADMIN_CLIENT_SECRET', 'change-me-admin-secret'),
    ADMIN_CLIENT_SCOPES: str('ADMIN_CLIENT_SCOPES', 'admin'),

    CORS_ORIGINS: str('CORS_ORIGINS', ''),
    ROUTES_CONFIG_PATH: str('ROUTES_CONFIG_PATH', 'config/routes.json'),
    RATE_LIMIT_WINDOW_MS: int('RATE_LIMIT_WINDOW_MS', 60000, 1),
    RATE_LIMIT_MAX: int('RATE_LIMIT_MAX', 120, 1),
    // Количество доверенных прокси-хопов перед шлюзом (0 = не доверять).
    TRUST_PROXY_HOPS: int('TRUST_PROXY_HOPS', 0, 0),
    // Интервал очистки истёкших токенов (мс).
    TOKEN_CLEANUP_INTERVAL_MS: int('TOKEN_CLEANUP_INTERVAL_MS', 3600000, 1000),
};

const DEFAULT_ADMIN_SECRET = 'change-me-admin-secret';

// Fail-fast: в production дефолтный admin-секрет недопустим — иначе публичный
// известный секрет даёт полный доступ к Admin API.
if (env.NODE_ENV === 'production' && env.ADMIN_CLIENT_SECRET === DEFAULT_ADMIN_SECRET) {
    errors.push('ADMIN_CLIENT_SECRET не должен быть значением по умолчанию в production');
}

if (errors.length > 0) {
    // eslint-disable-next-line no-console
    console.error(`Некорректная конфигурация окружения:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
}

export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';

export const corsOrigins = env.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

export const adminScopes = env.ADMIN_CLIENT_SCOPES.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
