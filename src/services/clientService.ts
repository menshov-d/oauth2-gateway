import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { getOrm } from '../db/orm';
import { Client, GrantType } from '../db/entities/Client';
import { AppError } from '../errors/AppError';

const SALT_ROUNDS = 10;

// Хэш-заглушка для выравнивания времени ответа при неизвестном клиенте,
// чтобы по задержке нельзя было определить существование client_id.
const DUMMY_SECRET_HASH = bcrypt.hashSync('dummy-secret-for-constant-time', SALT_ROUNDS);

export interface CreateClientInput {
    clientId: string;
    name: string;
    secret?: string;
    scopes?: string[];
    grants?: GrantType[];
    enabled?: boolean;
}

export interface UpdateClientInput {
    name?: string;
    scopes?: string[];
    grants?: GrantType[];
    enabled?: boolean;
}

export const clientService = {
    generateSecret(): string {
        return randomBytes(32).toString('base64url');
    },

    hashSecret(secret: string): Promise<string> {
        return bcrypt.hash(secret, SALT_ROUNDS);
    },

    /**
     * Проверяет секрет клиента за постоянное время. Если клиент не найден
     * (null), всё равно выполняет bcrypt-сравнение с заглушкой, чтобы время
     * ответа не зависело от существования клиента.
     */
    async verifySecret(client: Client | null, secret: string): Promise<boolean> {
        const hash = client?.secretHash ?? DUMMY_SECRET_HASH;
        const ok = await bcrypt.compare(secret, hash);
        return client !== null && ok;
    },

    async findByClientId(clientId: string): Promise<Client | null> {
        return getOrm().em.fork().findOne(Client, { clientId });
    },

    async list(): Promise<Client[]> {
        return getOrm().em.fork().find(Client, {}, { orderBy: { createdAt: 'asc' } });
    },

    async create(input: CreateClientInput): Promise<{ client: Client; secret: string }> {
        const em = getOrm().em.fork();
        const existing = await em.findOne(Client, { clientId: input.clientId });
        if (existing) {
            throw AppError.conflict(`Клиент '${input.clientId}' уже существует`, 'client_exists');
        }
        const secret = input.secret ?? clientService.generateSecret();
        const client = new Client();
        client.clientId = input.clientId;
        client.name = input.name;
        client.secretHash = await clientService.hashSecret(secret);
        client.scopes = input.scopes ?? [];
        client.grants = input.grants ?? ['client_credentials'];
        client.enabled = input.enabled ?? true;
        em.persist(client);
        await em.flush();
        return { client, secret };
    },

    async update(clientId: string, patch: UpdateClientInput): Promise<Client> {
        const em = getOrm().em.fork();
        const client = await em.findOne(Client, { clientId });
        if (!client) throw AppError.notFound(`Клиент '${clientId}' не найден`, 'client_not_found');
        if (patch.name !== undefined) client.name = patch.name;
        if (patch.scopes !== undefined) client.scopes = patch.scopes;
        if (patch.grants !== undefined) client.grants = patch.grants;
        if (patch.enabled !== undefined) client.enabled = patch.enabled;
        await em.flush();
        return client;
    },

    async remove(clientId: string): Promise<void> {
        const em = getOrm().em.fork();
        const client = await em.findOne(Client, { clientId });
        if (!client) throw AppError.notFound(`Клиент '${clientId}' не найден`, 'client_not_found');
        await em.removeAndFlush(client);
    },

    async rotateSecret(clientId: string): Promise<{ client: Client; secret: string }> {
        const em = getOrm().em.fork();
        const client = await em.findOne(Client, { clientId });
        if (!client) throw AppError.notFound(`Клиент '${clientId}' не найден`, 'client_not_found');
        const secret = clientService.generateSecret();
        client.secretHash = await clientService.hashSecret(secret);
        await em.flush();
        return { client, secret };
    },

    async ensureBootstrapClient(clientId: string, secret: string, scopes: string[]): Promise<void> {
        const existing = await clientService.findByClientId(clientId);
        if (existing) return;
        await clientService.create({
            clientId,
            name: 'Bootstrap admin-клиент',
            secret,
            scopes,
            grants: ['client_credentials'],
        });
    },
};
