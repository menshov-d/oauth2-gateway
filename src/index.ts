import 'reflect-metadata';
import http from 'node:http';
import { createApp } from './app';
import { env, adminScopes } from './config/env';
import { logger } from './logger';
import { initOrm, closeOrm } from './db/orm';
import { auditService } from './services/auditService';
import { clientService } from './services/clientService';
import { tokenService } from './services/tokenService';
import { loadRoutes } from './config/routes';

async function bootstrap(): Promise<void> {
    const orm = await initOrm();

    if (env.MIGRATE_ON_START) {
        await orm.migrator.up();
    } else if (env.DB_SYNC) {
        await orm.schema.updateSchema();
    }

    loadRoutes(); // быстрое завершение при некорректном конфиге маршрутов
    await clientService.ensureBootstrapClient(
        env.ADMIN_CLIENT_ID,
        env.ADMIN_CLIENT_SECRET,
        adminScopes,
    );

    auditService.start();

    // Периодически удаляем истёкшие токены, чтобы таблица не росла бесконечно.
    const cleanupTimer = setInterval(() => {
        void tokenService.deleteExpired().catch((err) => {
            logger.error({ err }, 'Не удалось очистить истёкшие токены');
        });
    }, env.TOKEN_CLEANUP_INTERVAL_MS);
    cleanupTimer.unref();

    const app = createApp();
    const server = http.createServer(app);

    server.listen(env.PORT, () => {
        logger.info({ port: env.PORT, env: env.NODE_ENV }, 'oauth2-gateway запущен');
    });

    let shuttingDown = false;
    const shutdown = async (signal: string): Promise<void> => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info({ signal }, 'Завершение работы');

        const forceExit = setTimeout(() => {
            logger.error('Превышено время корректного завершения, принудительный выход');
            process.exit(1);
        }, 10000);
        forceExit.unref();

        server.close(async () => {
            clearInterval(cleanupTimer);
            await auditService.shutdown();
            await closeOrm();
            logger.info('Завершение работы выполнено');
            process.exit(0);
        });
    };

    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
    logger.error({ err }, 'Критическая ошибка при запуске');
    process.exit(1);
});
