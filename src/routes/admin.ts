import { Router } from 'express';
import { z } from 'zod';
import { clientService } from '../services/clientService';
import { bearerAuth } from '../oauth/bearerAuth';
import { auditService } from '../services/auditService';
import { AppError } from '../errors/AppError';
import { adminScopes } from '../config/env';

export const adminRouter = Router();

// Каждый admin-маршрут требует токен с admin-scope.
adminRouter.use(bearerAuth({ scopes: adminScopes }));

const grantEnum = z.enum(['client_credentials']);

const createSchema = z.object({
    clientId: z.string().min(3).max(64),
    name: z.string().min(1).max(128),
    scopes: z.array(z.string().min(1)).optional(),
    grants: z.array(grantEnum).optional(),
    enabled: z.boolean().optional(),
});

const updateSchema = z.object({
    name: z.string().min(1).max(128).optional(),
    scopes: z.array(z.string().min(1)).optional(),
    grants: z.array(grantEnum).optional(),
    enabled: z.boolean().optional(),
});

function parse<T>(schema: z.ZodType<T>, data: unknown): T {
    const result = schema.safeParse(data);
    if (!result.success) {
        throw AppError.badRequest('Ошибка валидации', 'validation_error', result.error.flatten());
    }
    return result.data;
}

adminRouter.post('/clients', async (req, res, next) => {
    try {
        const input = parse(createSchema, req.body);
        const { client, secret } = await clientService.create(input);
        auditService.enqueue({
            eventType: 'client_created',
            outcome: 'success',
            clientId: req.auth?.clientId ?? null,
            subject: client.clientId,
            requestId: String(req.id),
        });
        res.status(201).json({ ...client.toJSON(), clientSecret: secret });
    } catch (err) {
        next(err);
    }
});

adminRouter.get('/clients', async (_req, res, next) => {
    try {
        const clients = await clientService.list();
        res.json({ data: clients.map((c) => c.toJSON()) });
    } catch (err) {
        next(err);
    }
});

adminRouter.get('/clients/:clientId', async (req, res, next) => {
    try {
        const client = await clientService.findByClientId(req.params.clientId);
        if (!client) {
            throw AppError.notFound(`Клиент '${req.params.clientId}' не найден`, 'client_not_found');
        }
        res.json(client.toJSON());
    } catch (err) {
        next(err);
    }
});

adminRouter.patch('/clients/:clientId', async (req, res, next) => {
    try {
        const patch = parse(updateSchema, req.body);
        const client = await clientService.update(req.params.clientId, patch);
        auditService.enqueue({
            eventType: 'client_updated',
            outcome: 'success',
            clientId: req.auth?.clientId ?? null,
            subject: client.clientId,
            requestId: String(req.id),
        });
        res.json(client.toJSON());
    } catch (err) {
        next(err);
    }
});

adminRouter.delete('/clients/:clientId', async (req, res, next) => {
    try {
        await clientService.remove(req.params.clientId);
        auditService.enqueue({
            eventType: 'client_deleted',
            outcome: 'success',
            clientId: req.auth?.clientId ?? null,
            subject: req.params.clientId,
            requestId: String(req.id),
        });
        res.status(204).end();
    } catch (err) {
        next(err);
    }
});

adminRouter.post('/clients/:clientId/rotate-secret', async (req, res, next) => {
    try {
        const { client, secret } = await clientService.rotateSecret(req.params.clientId);
        auditService.enqueue({
            eventType: 'client_updated',
            outcome: 'success',
            clientId: req.auth?.clientId ?? null,
            subject: client.clientId,
            requestId: String(req.id),
        });
        res.json({ ...client.toJSON(), clientSecret: secret });
    } catch (err) {
        next(err);
    }
});
