import { createHash, randomBytes } from 'node:crypto';
import { getOrm } from '../db/orm';
import { Token, TokenType } from '../db/entities/Token';
import { Client } from '../db/entities/Client';
import { env } from '../config/env';
import { auditService } from './auditService';

export interface IssuedTokens {
    accessToken: string;
    accessTokenExpiresIn: number;
    scope: string;
}

export interface IntrospectionResult {
    active: boolean;
    scope?: string;
    client_id?: string;
    token_type?: string;
    exp?: number;
    iat?: number;
}

function generateOpaqueToken(): string {
    return randomBytes(32).toString('base64url');
}

function hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

function secondsFromNow(ttlSeconds: number): Date {
    return new Date(Date.now() + ttlSeconds * 1000);
}

function buildToken(data: {
    tokenHash: string;
    type: TokenType;
    clientId: string;
    scopes: string[];
    expiresAt: Date;
}): Token {
    const token = new Token();
    token.tokenHash = data.tokenHash;
    token.type = data.type;
    token.clientId = data.clientId;
    token.scopes = data.scopes;
    token.expiresAt = data.expiresAt;
    return token;
}

export const tokenService = {
    hashToken,

    /**
     * Выдаёт access-токен по grant client_credentials (RFC 6749 §4.4).
     * Refresh-токен не выдаётся (RFC 6749 §4.4.3): у M2M-клиента нет resource owner, и он получает новый access-токен повторным 
     * запросом с теми же учётными данными.
     */
    async issueForClientCredentials(client: Client, scopes?: string[]): Promise<IssuedTokens> {
        const em = getOrm().em.fork();
        const effectiveScopes = scopes && scopes.length > 0 ? scopes : client.scopes ?? [];
        const scope = effectiveScopes.join(' ');
        const accessRaw = generateOpaqueToken();
        const accessToken = buildToken({
            tokenHash: hashToken(accessRaw),
            type: 'access',
            clientId: client.clientId,
            scopes: effectiveScopes,
            expiresAt: secondsFromNow(env.ACCESS_TOKEN_TTL),
        });
        em.persist(accessToken);
        await em.flush();
        auditService.enqueue({
            eventType: 'token_issued',
            outcome: 'success',
            clientId: client.clientId,
            subject: client.clientId,
            grantType: 'client_credentials',
            scope,
        });
        return {
            accessToken: accessRaw,
            accessTokenExpiresIn: env.ACCESS_TOKEN_TTL,
            scope,
        };
    },
    /**
     * Интроспекция токена (RFC 7662). Если передан clientId, токен чужого клиента
     * считается неактивным: клиент может проверять только собственные токены.
     * Внутренний вызов (bearerAuth шлюза) идёт без clientId — это доверенный путь.
     */
    async introspect(tokenRaw: string, clientId?: string): Promise<IntrospectionResult> {
        const em = getOrm().em.fork();
        const token = await em.findOne(Token, { tokenHash: hashToken(tokenRaw) });

        if (!token || !token.isActive) {
            return { active: false };
        }

        if (clientId !== undefined && token.clientId !== clientId) {
            return { active: false };
        }

        return {
            active: true,
            scope: (token.scopes ?? []).join(' '),
            client_id: token.clientId,
            token_type: 'Bearer',
            exp: Math.floor(token.expiresAt.getTime() / 1000),
            iat: Math.floor(token.createdAt.getTime() / 1000),
        };
    },

    /**
     * Удаляет истёкшие токены, чтобы таблица не росла бесконечно.
     * Возвращает количество удалённых записей.
     */
    async deleteExpired(): Promise<number> {
        const em = getOrm().em.fork();
        return em.nativeDelete(Token, { expiresAt: { $lt: new Date() } });
    },
    async revoke(tokenRaw: string, clientId?: string): Promise<boolean> {
        const em = getOrm().em.fork();
        const token = await em.findOne(Token, { tokenHash: hashToken(tokenRaw) });
        if (!token || (clientId && token.clientId !== clientId) || token.isRevoked) {
            return false;
        }
        token.revokedAt = new Date();
        await em.flush();
        auditService.enqueue({
            eventType: 'token_revoked',
            outcome: 'success',
            clientId: token.clientId,
        });
        return true;
    },
};
