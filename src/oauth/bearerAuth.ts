import type { RequestHandler } from 'express';
import { tokenService } from '../services/tokenService';
import { AppError } from '../errors/AppError';

export interface BearerAuthOptions {
    scopes?: string[];
}

/**
 * Проверяет Bearer access-токен через интроспекцию и, при необходимости, убеждается, что токен содержит все требуемые scope.
 */
export function bearerAuth(options: BearerAuthOptions = {}): RequestHandler {
    return async (req, _res, next) => {
        try {
            const header = req.headers.authorization;
            if (!header || !header.startsWith('Bearer ')) {
                throw AppError.unauthorized('Отсутствует bearer-токен', 'invalid_token');
            }

            const token = header.slice('Bearer '.length).trim();
            const result = await tokenService.introspect(token);

            if (!result.active || !result.client_id) {
                throw AppError.unauthorized('Недействительный или истёкший токен', 'invalid_token');
            }

            const scopes = (result.scope ?? '').split(' ').filter(Boolean);
            const required = options.scopes ?? [];
            const missing = required.filter((scope) => !scopes.includes(scope));
            if (missing.length > 0) {
                throw AppError.forbidden(
                    `Отсутствуют обязательные scope: ${missing.join(', ')}`,
                    'insufficient_scope',
                );
            }

            req.auth = { clientId: result.client_id, scopes, tokenId: '' };
            next();
        } catch (err) {
            next(err);
        }
    };
}
