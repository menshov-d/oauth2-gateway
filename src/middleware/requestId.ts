import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

const HEADER = 'x-request-id';

/**
 * Присваивает correlation id каждому запросу, используя входящий, если он есть,
 * и возвращает его обратно в ответе.
 */
export const requestId: RequestHandler = (req, res, next) => {
    const incoming = req.headers[HEADER];
    const id = typeof incoming === 'string' && incoming.length > 0 ? incoming : randomUUID();
    req.id = id;
    res.setHeader(HEADER, id);
    next();
};
