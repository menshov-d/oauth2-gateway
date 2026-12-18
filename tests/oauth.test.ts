import request from 'supertest';
import { createApp } from '../src/app';
import { TEST_CLIENT } from './setup';

const app = createApp();

const credentials = {
    client_id: TEST_CLIENT.clientId,
    client_secret: TEST_CLIENT.secret,
};

describe('OAuth2 поток client_credentials', () => {
    let accessToken = '';

    it('отклоняет запросы без учётных данных клиента (401 invalid_client)', async () => {
        const res = await request(app).post('/oauth/token').type('form').send({
            grant_type: 'client_credentials',
        });
        expect(res.status).toBe(401);
        expect(res.body.error).toBe('invalid_client');
    });

    it('выдаёт access-токен без refresh-токена', async () => {
        const res = await request(app).post('/oauth/token').type('form').send({
            grant_type: 'client_credentials',
            ...credentials,
        });

        expect(res.status).toBe(200);
        expect(res.body.token_type).toBe('Bearer');
        expect(typeof res.body.access_token).toBe('string');
        // RFC 6749 §4.4.3: refresh-токен в client_credentials не выдаётся.
        expect(res.body.refresh_token).toBeUndefined();
        expect(res.body.scope).toBe('users.read');

        accessToken = res.body.access_token;
    });

    it('отклоняет grant refresh_token как неподдерживаемый', async () => {
        const res = await request(app).post('/oauth/token').type('form').send({
            grant_type: 'refresh_token',
            refresh_token: 'irrelevant',
            ...credentials,
        });

        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.body.error).toBe('unsupported_grant_type');
    });

    it('интроспекция access-токена как активного', async () => {
        const res = await request(app).post('/oauth/introspect').type('form').send({
            token: accessToken,
            ...credentials,
        });

        expect(res.status).toBe(200);
        expect(res.body.active).toBe(true);
        expect(res.body.client_id).toBe(TEST_CLIENT.clientId);
        expect(res.body.scope).toBe('users.read');
    });

    it('отзывает access-токен', async () => {
        const revoke = await request(app).post('/oauth/revoke').type('form').send({
            token: accessToken,
            ...credentials,
        });
        expect(revoke.status).toBe(200);

        const introspect = await request(app).post('/oauth/introspect').type('form').send({
            token: accessToken,
            ...credentials,
        });
        expect(introspect.body.active).toBe(false);
    });
});
