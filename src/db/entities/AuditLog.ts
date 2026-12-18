import { Entity, PrimaryKey, Property } from '@mikro-orm/core';
import { randomUUID } from 'node:crypto';

export type AuditEventType =
    | 'request'
    | 'token_issued'
    | 'token_revoked'
    | 'token_introspected'
    | 'auth_failed'
    | 'client_created'
    | 'client_updated'
    | 'client_deleted';

export type AuditOutcome = 'success' | 'failure';

/**
 * Аудит-лог только на добавление, отвечающий на вопросы «кто / когда / где / что».
 * Пишется асинхронно батчами, поэтому никогда не блокирует горячий путь.
 */
@Entity({ tableName: 'audit_logs' })
export class AuditLog {
    @PrimaryKey({ type: 'uuid' })
    id: string = randomUUID();

    /** когда */
    @Property({ type: 'datetime', defaultRaw: 'now()' })
    occurredAt: Date = new Date();

    /** кто (для client_credentials субъект — сам клиент) */
    @Property({ type: 'string', nullable: true })
    clientId?: string | null = null;

    @Property({ type: 'string', nullable: true })
    subject?: string | null = null;

    /** что */
    @Property({ type: 'string' })
    eventType!: AuditEventType;

    @Property({ type: 'string', nullable: true })
    grantType?: string | null = null;

    @Property({ type: 'string', nullable: true })
    scope?: string | null = null;

    /** где */
    @Property({ type: 'string', nullable: true })
    method?: string | null = null;

    @Property({ type: 'string', nullable: true })
    path?: string | null = null;

    @Property({ type: 'integer', nullable: true })
    statusCode?: number | null = null;

    @Property({ type: 'string', nullable: true })
    ip?: string | null = null;

    @Property({ type: 'string', nullable: true })
    userAgent?: string | null = null;

    @Property({ type: 'string', nullable: true })
    requestId?: string | null = null;

    /** результат */
    @Property({ type: 'string' })
    outcome!: AuditOutcome;

    @Property({ type: 'string', nullable: true })
    errorCode?: string | null = null;

    @Property({ type: 'integer', nullable: true })
    durationMs?: number | null = null;
}
