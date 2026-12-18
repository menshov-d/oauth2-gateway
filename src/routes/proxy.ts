import { Router, type Request, type RequestHandler, type Response } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import { loadRoutes } from '../config/routes';
import { bearerAuth } from '../oauth/bearerAuth';
import { logger } from '../logger';

/**
 * Заголовки, которые шлюз формирует сам и передаёт в upstream. Входящие значения
 * от клиента удаляются, чтобы нельзя было подделать личность/права (спуфинг).
 */
const GATEWAY_OWNED_HEADERS = ['x-client-id', 'x-scopes', 'x-request-id'] as const;

const stripSpoofableHeaders: RequestHandler = (req, _res, next) => {
    for (const header of GATEWAY_OWNED_HEADERS) {
        delete req.headers[header];
    }
    next();
};

/**
 * Строит reverse-proxy маршруты из декларативного конфига.
 * Каждый маршрут опционально требует Bearer-токен и необходимые scope, а затем
 * пересылает запрос в настроенный upstream-микросервис.
 */
export function buildProxyRouter(): Router {
    const router = Router();

    for (const route of loadRoutes()) {
        // Сначала всегда вычищаем подделываемые заголовки (в т.ч. на маршрутах без auth).
        const handlers: RequestHandler[] = [stripSpoofableHeaders];
        if (route.auth) {
            handlers.push(bearerAuth({ scopes: route.scopes }));
        }

        const proxy = createProxyMiddleware({
            target: route.upstream,
            changeOrigin: true,
            // При монтировании на route.prefix Express срезает префикс из req.url.
            // Если stripPrefix равен false, добавляем его обратно для upstream-запроса.
            pathRewrite: route.stripPrefix ? undefined : (path: string) => `${route.prefix}${path}`,
            on: {
                proxyReq: (proxyReq, req) => {
                    const request = req as Request;
                    proxyReq.setHeader('x-request-id', String(request.id));
                    if (request.auth) {
                        proxyReq.setHeader('x-client-id', request.auth.clientId);
                        proxyReq.setHeader('x-scopes', request.auth.scopes.join(' '));
                    }
                },
                error: (err, req, res) => {
                    const request = req as Request;
                    logger.error(
                        { err, requestId: String(request.id), upstream: route.upstream },
                        'Ошибка проксирования к upstream',
                    );
                    const response = res as unknown as Response;
                    if (typeof response.writeHead === 'function' && !response.headersSent) {
                        response.writeHead(502, { 'content-type': 'application/json' });
                        response.end(
                            JSON.stringify({
                                error: 'bad_gateway',
                                message: 'Upstream-сервис недоступен',
                                requestId: String(request.id),
                            }),
                        );
                    }
                },
            },
        });

        router.use(route.prefix, ...handlers, proxy as RequestHandler);
    }

    return router;
}
