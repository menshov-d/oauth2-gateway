import type { RequestHandler } from 'express';
import { AppError } from '../errors/AppError';

export const notFound: RequestHandler = (req, _res, next) => {
    next(AppError.notFound(`Маршрут ${req.method} ${req.originalUrl} не найден`, 'route_not_found'));
};
