import type { RequestHandler } from 'express';
import { clientService } from '../services/clientService';
import { auditService } from '../services/auditService';

function parseBasic(header?: string): { clientId: string; secret: string } | null {
    if (!header || !header.startsWith('Basic ')) return null;
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf-8');
    const separator = decoded.indexOf(':');
    if (separator === -1) return null;
    return {
        clientId: decoded.slice(0, separator),
        secret: decoded.slice(separator + 1),
    };
}

/**
 * Аутентифицирует вызывающего клиента (RFC 6749 §2.3.1) через HTTP Basic или поля формы client_id/client_secret и прикрепляет его к req.user, 
 * чтобы token endpoint oauth2orize мог его использовать.
 */
export const clientAuth: RequestHandler = async (req, res, next) => {
    try {
        const basic = parseBasic(req.headers.authorization);
        const clientId = basic?.clientId ?? (req.body?.client_id as string | undefined);
        const secret = basic?.secret ?? (req.body?.client_secret as string | undefined);

        const reject = (reason: string): void => {
            auditService.enqueue({
                eventType: 'auth_failed',
                outcome: 'failure',
                clientId: clientId ?? null,
                method: req.method,
                path: req.path,
                requestId: String(req.id),
                ip: req.ip,
                userAgent: req.headers['user-agent'] ?? null,
                errorCode: 'invalid_client',
            });
            res
                .status(401)
                .set('WWW-Authenticate', 'Basic realm="oauth2-gateway"')
                .json({ error: 'invalid_client', error_description: reason });
        };

        if (!clientId || !secret) {
            reject('Требуется аутентификация клиента');
            return;
        }

        // Всегда выполняем bcrypt-сравнение (даже для неизвестного клиента),
        // чтобы время ответа не выдавало, существует ли client_id.
        const client = await clientService.findByClientId(clientId);
        const valid = await clientService.verifySecret(client, secret);

        // Единое сообщение: не различаем «нет клиента» и «неверный секрет»,
        // чтобы не давать подсказок атакующему.
        if (!client || !client.enabled || !valid) {
            reject('Неверные учётные данные клиента');
            return;
        }

        req.client = client;
        req.user = client;
        next();
    } catch (err) {
        next(err);
    }
};
