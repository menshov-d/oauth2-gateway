/**
 * Операционная ошибка с HTTP-статусом и стабильным машиночитаемым кодом.
 * Ожидаются только ошибки с `isOperational`; всё остальное считается багом.
 */
export class AppError extends Error {
    public readonly statusCode: number;
    public readonly code: string;
    public readonly details?: unknown;
    public readonly isOperational: boolean;

    constructor(
        message: string,
        options: {
            statusCode?: number;
            code?: string;
            details?: unknown;
            isOperational?: boolean;
            cause?: unknown;
        } = {},
    ) {
        super(message);
        this.name = 'AppError';
        this.statusCode = options.statusCode ?? 500;
        this.code = options.code ?? 'internal_error';
        this.details = options.details;
        this.isOperational = options.isOperational ?? true;
        if (options.cause) this.cause = options.cause;
        Error.captureStackTrace?.(this, AppError);
    }

    static badRequest(message: string, code = 'bad_request', details?: unknown): AppError {
        return new AppError(message, { statusCode: 400, code, details });
    }

    static unauthorized(message = 'Не авторизован', code = 'unauthorized'): AppError {
        return new AppError(message, { statusCode: 401, code });
    }

    static forbidden(message = 'Доступ запрещён', code = 'forbidden'): AppError {
        return new AppError(message, { statusCode: 403, code });
    }

    static notFound(message = 'Не найдено', code = 'not_found'): AppError {
        return new AppError(message, { statusCode: 404, code });
    }

    static conflict(message: string, code = 'conflict'): AppError {
        return new AppError(message, { statusCode: 409, code });
    }
}
