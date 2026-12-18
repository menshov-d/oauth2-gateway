import pino from 'pino';
import { env, isProduction, isTest } from '../config/env';

const redactPaths = [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    '*.client_secret',
    '*.password',
    '*.token',
    '*.refresh_token',
    '*.access_token',
];

/**
 * Логгер приложения. В production пишет структурированный JSON в stdout
 * (готов для сборщиков логов контейнера); в development — читаемый вывод.
 */
export const logger = pino({
    level: isTest ? 'silent' : env.LOG_LEVEL,
    redact: { paths: redactPaths, censor: '[REDACTED]' },
    base: undefined,
    transport: isProduction
        ? undefined
        : {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'SYS:standard', singleLine: false },
        },
});
