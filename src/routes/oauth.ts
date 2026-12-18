import { Router } from 'express';
import { oauthServer } from '../oauth/server';
import { clientAuth } from '../oauth/clientAuth';
import { tokenService } from '../services/tokenService';
import { auditService } from '../services/auditService';

export const oauthRouter = Router();

/**
 * Token endpoint. Обрабатывает grant client_credentials.
 * Аутентификация клиента выполняется первой и устанавливает req.user для oauth2orize.
 */
oauthRouter.post('/token', clientAuth, oauthServer.token(), oauthServer.errorHandler());

/** Интроспекция токенов RFC 7662. */
oauthRouter.post('/introspect', clientAuth, async (req, res, next) => {
    try {
        const token = typeof req.body?.token === 'string' ? req.body.token : '';
        // Клиент может интроспектировать только собственные токены.
        const result = token
            ? await tokenService.introspect(token, req.client?.clientId)
            : { active: false };
        auditService.enqueue({
            eventType: 'token_introspected',
            outcome: 'success',
            clientId: req.client?.clientId ?? null,
            requestId: String(req.id),
        });
        res.json(result);
    } catch (err) {
        next(err);
    }
});

/** Отзыв токенов RFC 7009. По спецификации всегда возвращает 200. */
oauthRouter.post('/revoke', clientAuth, async (req, res, next) => {
    try {
        const token = typeof req.body?.token === 'string' ? req.body.token : '';
        if (token) {
            await tokenService.revoke(token, req.client?.clientId);
        }
        res.status(200).end();
    } catch (err) {
        next(err);
    }
});
