import { Entity, PrimaryKey, Property } from '@mikro-orm/core';
import { randomUUID } from 'node:crypto';

export type TokenType = 'access';

@Entity({ tableName: 'tokens' })
export class Token {
    @PrimaryKey({ type: 'uuid' })
    id: string = randomUUID();

    /** SHA-256 хэш значения opaque-токена. Сам токен не хранится. */
    @Property({ type: 'string', unique: true })
    tokenHash!: string;

    @Property({ type: 'string' })
    type!: TokenType;

    @Property({ type: 'string' })
    clientId!: string;

    @Property({ type: 'json', default: [] })
    scopes: string[] = [];

    @Property({ type: 'datetime' })
    expiresAt!: Date;

    @Property({ type: 'datetime', nullable: true })
    revokedAt?: Date | null = null;

    @Property({ type: 'datetime', defaultRaw: 'now()' })
    createdAt: Date = new Date();

    get isRevoked(): boolean {
        return this.revokedAt != null;
    }

    get isExpired(): boolean {
        return this.expiresAt.getTime() <= Date.now();
    }

    get isActive(): boolean {
        return !this.isRevoked && !this.isExpired;
    }
}
