import request from 'supertest';
import { createApp } from '../src/app';

const app = createApp();

describe('системные эндпоинты', () => {
    it('GET /health возвращает ok', async () => {
        const res = await request(app).get('/health');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ok');
    });

    it('GET /ready сообщает о готовности базы данных', async () => {
        const res = await request(app).get('/ready');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ready');
    });

    it('возвращает 404 в формате RFC 7807 для неизвестных маршрутов', async () => {
        const res = await request(app).get('/definitely-not-here');
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('route_not_found');
        expect(res.body.requestId).toBeTruthy();
    });

    it('отклоняет защищённые прокси-маршруты без токена', async () => {
        const res = await request(app).get('/api/users/1');
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('invalid_token');
    });
});
