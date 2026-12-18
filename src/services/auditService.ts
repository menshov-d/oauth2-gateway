import { getOrm } from '../db/orm';
import { AuditLog, AuditEventType, AuditOutcome } from '../db/entities/AuditLog';
import { logger } from '../logger';

export interface AuditEntry {
    eventType: AuditEventType;
    outcome: AuditOutcome;
    clientId?: string | null;
    subject?: string | null;
    grantType?: string | null;
    scope?: string | null;
    method?: string | null;
    path?: string | null;
    statusCode?: number | null;
    ip?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
    errorCode?: string | null;
    durationMs?: number | null;
}

/**
 * Буферизует записи аудита и сбрасывает их батчами, чтобы не добавлять
 * обращение к БД в горячий путь запроса. Ошибки никогда не ломают обработку запроса.
 */
/** Предел буфера, чтобы при недоступной БД не исчерпать память. */
const MAX_BUFFER_ENTRIES = 10000;

class AuditService {
    private buffer: AuditEntry[] = [];
    private timer: NodeJS.Timeout | null = null;
    private flushing = false;

    start(intervalMs = 1000): void {
        if (this.timer) return;
        this.timer = setInterval(() => void this.flush(), intervalMs);
        this.timer.unref();
    }

    enqueue(entry: AuditEntry): void {
        this.buffer.push(entry);
        if (this.buffer.length > MAX_BUFFER_ENTRIES) {
            const dropped = this.buffer.length - MAX_BUFFER_ENTRIES;
            this.buffer.splice(0, dropped);
            logger.warn({ dropped }, 'Буфер аудита переполнен, старые записи отброшены');
        }
        if (this.buffer.length >= 100) void this.flush();
    }

    async flush(): Promise<void> {
        if (this.flushing || this.buffer.length === 0) return;
        this.flushing = true;
        // Забираем батч, но при ошибке вернём его обратно — аудит не теряется.
        const batch = this.buffer.splice(0, this.buffer.length);
        try {
            const em = getOrm().em.fork();
            for (const entry of batch) {
                const log = new AuditLog();
                Object.assign(log, entry);
                em.persist(log);
            }
            await em.flush();
        } catch (err) {
            logger.error({ err, count: batch.length }, 'Не удалось сохранить батч аудит-логов');
            // Возвращаем несохранённые записи в начало буфера для повторной попытки.
            this.buffer = batch.concat(this.buffer);
            if (this.buffer.length > MAX_BUFFER_ENTRIES) {
                this.buffer.splice(0, this.buffer.length - MAX_BUFFER_ENTRIES);
            }
        } finally {
            this.flushing = false;
        }
    }

    async shutdown(): Promise<void> {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        await this.flush();
    }
}

export const auditService = new AuditService();
