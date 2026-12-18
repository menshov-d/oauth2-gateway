import { Entity, PrimaryKey, Property } from '@mikro-orm/core';
import { randomUUID } from 'node:crypto';

export type GrantType = 'client_credentials';

@Entity({ tableName: 'clients' })
export class Client {
    @PrimaryKey({ type: 'uuid' })
    id: string = randomUUID();

    @Property({ type: 'string', unique: true })
    clientId!: string;

    /** bcrypt-хэш секрета клиента. Секрет в открытом виде не хранится. */
    @Property({ type: 'string', hidden: true })
    secretHash!: string;

    @Property({ type: 'string' })
    name!: string;

    @Property({ type: 'json', default: [] })
    scopes: string[] = [];

    @Property({ type: 'json', default: [] })
    grants: GrantType[] = [];

    @Property({ type: 'boolean', default: true })
    enabled = true;

    @Property({ type: 'datetime', defaultRaw: 'now()' })
    createdAt: Date = new Date();

    @Property({ type: 'datetime', onUpdate: () => new Date(), defaultRaw: 'now()' })
    updatedAt: Date = new Date();

    toJSON(): Record<string, unknown> {
        return {
            id: this.id,
            clientId: this.clientId,
            name: this.name,
            scopes: this.scopes,
            grants: this.grants,
            enabled: this.enabled,
            createdAt: this.createdAt,
            updatedAt: this.updatedAt,
        };
    }
}
