import { defineConfig } from '@mikro-orm/postgresql';
import { Client } from './entities/Client';
import { Token } from './entities/Token';
import { AuditLog } from './entities/AuditLog';
import { env } from '../config/env';

export default defineConfig({
    clientUrl: env.DATABASE_URL,
    entities: [Client, Token, AuditLog],
    debug: env.NODE_ENV === 'development',
    migrations: {
        path: 'dist/db/migrations',
        pathTs: 'src/db/migrations',
        transactional: true,
    },
});
