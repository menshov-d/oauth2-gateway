import express, { type Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { corsOrigins, env } from './config/env';
import { requestId } from './middleware/requestId';
import { requestLogger, auditLogger } from './middleware/requestLogger';
import { notFound } from './middleware/notFound';
import { errorHandler } from './middleware/errorHandler';
import { oauthRouter } from './routes/oauth';
import { adminRouter } from './routes/admin';
import { buildProxyRouter } from './routes/proxy';
import { systemRouter } from './routes/system';

export function createApp(): Express {
    const app = express();
    app.disable('x-powered-by');
    // Разрешено не более TRUST_PROXY_HOPS промежуточных узлов; при 0 полностью отключается доверие к заголовкам X-Forwarded-*.
    app.set('trust proxy', env.TRUST_PROXY_HOPS > 0 ? env.TRUST_PROXY_HOPS : false);
    app.use(helmet());
    app.use(cors({ origin: corsOrigins.length > 0 ? corsOrigins : false }));
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: false }));
    app.use(requestId);
    app.use(requestLogger);
    app.use(auditLogger);
    app.use(systemRouter);

    const limiter = rateLimit({
        windowMs: env.RATE_LIMIT_WINDOW_MS,
        max: env.RATE_LIMIT_MAX,
        standardHeaders: true,
        legacyHeaders: false,
    });
    // Отдельный лимитер для Admin API, чтобы защитить его от перебора и не
    // смешивать счётчики с /oauth.
    const adminLimiter = rateLimit({
        windowMs: env.RATE_LIMIT_WINDOW_MS,
        max: env.RATE_LIMIT_MAX,
        standardHeaders: true,
        legacyHeaders: false,
    });
    app.use('/oauth', limiter, oauthRouter);
    app.use('/admin', adminLimiter, adminRouter);

    // Маршруты шлюза (монтируются последними, после конкретных эндпоинтов).
    app.use(buildProxyRouter());

    app.use(notFound);
    app.use(errorHandler);

    return app;
}
