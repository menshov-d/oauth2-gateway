import { Router } from 'express';
import { getOrm } from '../db/orm';

export const systemRouter = Router();

/** Liveness: процесс запущен. */
systemRouter.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
});

/** Readiness: зависимости (база данных) доступны. */
systemRouter.get('/ready', async (_req, res) => {
    try {
        await getOrm().em.getConnection().execute('select 1');
        res.json({ status: 'ready' });
    } catch {
        res.status(503).json({ status: 'not_ready' });
    }
});
