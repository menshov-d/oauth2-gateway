import { pinoHttp } from 'pino-http';
import type { RequestHandler } from 'express';
import { logger } from '../logger';
import { auditService } from '../services/auditService';

/**
 * Структурированное логирование HTTP-доступа (метод, путь, статус, задержка) через pino-http.
 */
export const requestLogger = pinoHttp({
    logger,
    genReqId: (req) => (req as unknown as { id?: string }).id ?? '',
    customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
    },
    customSuccessMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
    customErrorMessage: (req, res) => `${req.method} ${req.url} -> ${res.statusCode}`,
});

const SKIP_AUDIT_PATHS = new Set(['/health', '/ready', '/metrics']);

/**
 * Сохраняет общую запись аудита для каждого бизнес-запроса («кто/когда/где»).
 */
export const auditLogger: RequestHandler = (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
        if (SKIP_AUDIT_PATHS.has(req.path)) return;
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        auditService.enqueue({
            eventType: 'request',
            outcome: res.statusCode < 400 ? 'success' : 'failure',
            clientId: req.auth?.clientId ?? req.client?.clientId ?? null,
            method: req.method,
            path: req.originalUrl,
            statusCode: res.statusCode,
            ip: req.ip ?? null,
            userAgent: req.headers['user-agent'] ?? null,
            requestId: String(req.id),
            errorCode: (res.locals.errorCode as string | undefined) ?? null,
            durationMs: Math.round(durationMs),
        });
    });
    next();
};
