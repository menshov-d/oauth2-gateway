import { MikroORM } from '@mikro-orm/postgresql';
import config from './mikro-orm.config';

let orm: MikroORM | null = null;

export async function initOrm(): Promise<MikroORM> {
    if (orm) return orm;
    orm = await MikroORM.init(config);
    return orm;
}

export function getOrm(): MikroORM {
    if (!orm) {
        throw new Error('MikroORM не инициализирован. Сначала вызвать initOrm().');
    }
    return orm;
}

export async function closeOrm(): Promise<void> {
    if (orm) {
        await orm.close(true);
        orm = null;
    }
}
