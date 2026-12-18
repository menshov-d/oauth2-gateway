import type { ErrorRequestHandler } from 'express';
import { AppError } from '../errors/AppError';
import { logger } from '../logger';
import { isProduction } from '../config/env';

/**
 * Централизованный обработчик ошибок, формирующий ответы RFC 7807 (Problem Details).
 * Операционные AppError сохраняют свой статус/код; всё остальное становится 500.
 *
 * Запись аудита для запроса пишется в `auditLogger`; здесь мы лишь
 * выставляем код ошибки через res.locals, чтобы он попал в эту единственную запись.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    const appError =
        err instanceof AppError
            ? err
            : new AppError('Внутренняя ошибка сервера', {
                statusCode: 500,
                code: 'internal_error',
                isOperational: false,
                cause: err,
            });

    res.locals.errorCode = appError.code;

    if (appError.statusCode >= 500) {
        logger.error({ err, requestId: String(req.id), code: appError.code }, 'Необработанная ошибка запроса');
    } else {
        logger.warn(
            { requestId: String(req.id), code: appError.code, statusCode: appError.statusCode },
            appError.message,
        );
    }

    if (res.headersSent) return;

    if (appError.statusCode === 401) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="oauth2-gateway", error="invalid_token"');
    }

    res.status(appError.statusCode).json({
        type: `https://errors.oauth2-gateway/${appError.code}`,
        title: appError.message,
        status: appError.statusCode,
        code: appError.code,
        instance: req.originalUrl,
        requestId: String(req.id),
        ...(appError.details !== undefined ? { details: appError.details } : {}),
        ...(!isProduction && !appError.isOperational && err instanceof Error
            ? { stack: err.stack }
            : {}),
    });
};
