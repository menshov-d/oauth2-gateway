import fs from 'node:fs';
import path from 'node:path';
import { env } from './env';

/**
 * Декларативная таблица маршрутов. Хранится в JSON, версионируется в Git.
 * Плейсхолдеры `${VAR}` подставляются из окружения процесса.
 */
export interface RouteConfig {
    id: string;
    prefix: string;
    upstream: string;
    stripPrefix: boolean;
    auth: boolean;
    scopes: string[];
}

const PLACEHOLDER = /\$\{([A-Z0-9_]+)\}/g;

function interpolateEnv(raw: string): string {
    return raw.replace(PLACEHOLDER, (_match, name: string) => {
        const value = process.env[name];
        if (value === undefined) {
            throw new Error(`Конфиг маршрутов ссылается на отсутствующую переменную окружения: ${name}`);
        }
        return value;
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUrl(value: string): boolean {
    try {
        // eslint-disable-next-line no-new
        new URL(value);
        return true;
    } catch {
        return false;
    }
}

/**
 * Проверяет один маршрут. Все ошибки складываются в общий массив `errors`
 * с указанием пути поля; при наличии ошибок возвращает null.
 */
function validateRoute(value: unknown, index: number, errors: string[]): RouteConfig | null {
    const pathPrefix = `routes[${index}]`;

    if (!isRecord(value)) {
        errors.push(`${pathPrefix} должен быть объектом`);
        return null;
    }

    const before = errors.length;

    const id = value.id;
    if (typeof id !== 'string' || id.trim() === '') {
        errors.push(`${pathPrefix}.id обязателен и должен быть непустой строкой`);
    }

    const prefix = value.prefix;
    if (typeof prefix !== 'string' || !prefix.startsWith('/')) {
        errors.push(`${pathPrefix}.prefix должен быть строкой, начинающейся с "/"`);
    }

    const upstream = value.upstream;
    if (typeof upstream !== 'string') {
        errors.push(`${pathPrefix}.upstream обязателен и должен быть строкой`);
    } else if (!isUrl(upstream)) {
        errors.push(`${pathPrefix}.upstream должен быть корректным URL, получено "${upstream}"`);
    }

    const stripPrefix = value.stripPrefix ?? false;
    if (typeof stripPrefix !== 'boolean') {
        errors.push(`${pathPrefix}.stripPrefix должен быть булевым значением`);
    }

    const auth = value.auth ?? true;
    if (typeof auth !== 'boolean') {
        errors.push(`${pathPrefix}.auth должен быть булевым значением`);
    }

    const scopes = value.scopes ?? [];
    if (!Array.isArray(scopes) || scopes.some((scope) => typeof scope !== 'string')) {
        errors.push(`${pathPrefix}.scopes должен быть массивом строк`);
    }

    if (errors.length > before) return null;

    return {
        id: id as string,
        prefix: prefix as string,
        upstream: upstream as string,
        stripPrefix: stripPrefix as boolean,
        auth: auth as boolean,
        scopes: scopes as string[],
    };
}

/** Валидирует распарсенный JSON конфига и возвращает типизированный список маршрутов. */
function validateRoutesConfig(value: unknown): RouteConfig[] {
    if (!isRecord(value)) {
        throw new Error('Некорректный конфиг маршрутов: корень должен быть объектом');
    }

    const rawRoutes = value.routes;
    if (!Array.isArray(rawRoutes) || rawRoutes.length === 0) {
        throw new Error('Некорректный конфиг маршрутов: "routes" должен быть непустым массивом');
    }

    const errors: string[] = [];
    const routes: RouteConfig[] = [];
    const seenIds = new Set<string>();

    rawRoutes.forEach((rawRoute, index) => {
        const route = validateRoute(rawRoute, index, errors);
        if (!route) return;

        if (seenIds.has(route.id)) {
            errors.push(`routes[${index}].id "${route.id}" дублируется`);
            return;
        }
        seenIds.add(route.id);
        routes.push(route);
    });

    if (errors.length > 0) {
        throw new Error(`Некорректный конфиг маршрутов:\n  - ${errors.join('\n  - ')}`);
    }

    return routes;
}

let cached: RouteConfig[] | null = null;

export function loadRoutes(): RouteConfig[] {
    if (cached) return cached;

    const filePath = path.resolve(process.cwd(), env.ROUTES_CONFIG_PATH);
    const raw = fs.readFileSync(filePath, 'utf-8');
    const interpolated = interpolateEnv(raw);

    const parsedJson: unknown = JSON.parse(interpolated);
    cached = validateRoutesConfig(parsedJson);
    return cached;
}
