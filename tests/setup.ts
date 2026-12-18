import 'reflect-metadata';
import { initOrm, closeOrm } from '../src/db/orm';
import { auditService } from '../src/services/auditService';
import { clientService } from '../src/services/clientService';

export const TEST_CLIENT = {
    clientId: 'test-client',
    secret: 'test-secret',
    scopes: ['users.read'],
};

beforeAll(async () => {
    const orm = await initOrm();
    await orm.schema.refreshDatabase();

    await clientService.create({
        clientId: TEST_CLIENT.clientId,
        name: 'Тестовый клиент',
        secret: TEST_CLIENT.secret,
        scopes: TEST_CLIENT.scopes,
        grants: ['client_credentials'],
    });
});

afterAll(async () => {
    await auditService.shutdown();
    await closeOrm();
});
