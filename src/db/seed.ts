import 'reflect-metadata';
import { initOrm, closeOrm } from './orm';
import { env, adminScopes } from '../config/env';
import { clientService } from '../services/clientService';
import { logger } from '../logger';

async function main(): Promise<void> {
    await initOrm();

    await clientService.ensureBootstrapClient(
        env.ADMIN_CLIENT_ID,
        env.ADMIN_CLIENT_SECRET,
        adminScopes,
    );

    logger.info({ clientId: env.ADMIN_CLIENT_ID }, 'Наполнение завершено');
    await closeOrm();
}

main().catch((err) => {
    logger.error({ err }, 'Наполнение не удалось');
    process.exit(1);
});
