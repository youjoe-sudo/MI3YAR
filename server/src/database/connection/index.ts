// طبقة الاتصال بقاعدة البيانات: PostgreSQL (Supabase) عبر pg Pool، أو PGlite محلية للتطوير
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { config } from '../../config/env.js';

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Db {
  readonly kind: 'postgres' | 'pglite';
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  one<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// معاملات SSL: Supabase يتطلب SSL. نفعّل SSL دائمًا إلا إذا طلب الرابط sslmode=disable صراحة.
function sslFor(conn: string): false | { rejectUnauthorized: boolean; ca?: string } {
  return /[?&]sslmode=disable/i.test(conn) ? false : { rejectUnauthorized: false };
}

// رابط الـPooler من Supabase (PgBouncer) يدعم pg Pool مع الاستعلامات المعلمية العادية.
// في وضع Transaction (منفذ 6543) يجب ألا تُستخدم Prepared Statements باسم — طبقة repositories لا تستخدمها.
export function describeDatabaseTarget(): { kind: 'postgres' | 'pglite'; source: 'pool' | 'direct' | 'none'; host: string } {
  if (config.databaseSource !== 'none') {
    let host = '';
    try {
      host = new URL(config.databaseUrl).host;
    } catch {
      host = '';
    }
    return { kind: 'postgres', source: config.databaseSource, host };
  }
  return { kind: 'pglite', source: 'none', host: '' };
}

class PgDb implements Db {
  readonly kind = 'postgres' as const;
  constructor(private pool: Pool) {}
  async query<T>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const res = await this.pool.query(text, params as never[]);
    return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
  }
  async one<T>(text: string, params: unknown[] = []): Promise<T | null> {
    const r = await this.query<T>(text, params);
    return r.rows[0] ?? null;
  }
  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }
  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();
    const tx: Db = {
      kind: 'postgres',
      query: async <R>(text: string, params: unknown[] = []) => {
        const res = await client.query(text, params as never[]);
        return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
      },
      one: async <R>(text: string, params: unknown[] = []) => {
        const res = await client.query(text, params as never[]);
        return (res.rows[0] as R) ?? null;
      },
      exec: async (sql: string) => {
        await client.query(sql);
      },
      transaction: (inner) => inner(tx),
      close: async () => {},
    };
    try {
      await client.query('BEGIN');
      const out = await fn(tx);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
  async close() {
    await this.pool.end();
  }
}

class PGliteDb implements Db {
  readonly kind = 'pglite' as const;
  constructor(private lite: PGlite) {}
  async query<T>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    const res = await this.lite.query<T>(text, params as never[]);
    return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
  }
  async one<T>(text: string, params: unknown[] = []): Promise<T | null> {
    const r = await this.query<T>(text, params);
    return r.rows[0] ?? null;
  }
  async exec(sql: string): Promise<void> {
    await this.lite.exec(sql);
  }
  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    return this.lite.transaction(async (t) => {
      const tx: Db = {
        kind: 'pglite',
        query: async <R>(text: string, params: unknown[] = []) => {
          const res = await t.query<R>(text, params as never[]);
          return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
        },
        one: async <R>(text: string, params: unknown[] = []) => {
          const res = await t.query<R>(text, params as never[]);
          return (res.rows[0] as R) ?? null;
        },
        exec: async (sql: string) => {
          await t.exec(sql);
        },
        transaction: (inner) => inner(tx),
        close: async () => {},
      };
      return fn(tx);
    });
  }
  async close() {
    await this.lite.close();
  }
}

let instance: Db | null = null;

export function getDb(): Db {
  if (instance) return instance;
  if (config.databaseSource !== 'none' && config.databaseUrl) {
    if (config.databaseIgnoredInvalid) {
      console.warn('[db] تجاهل قيمة اتصال ليست رابط PostgreSQL صالح (يجب أن تبدأ بـ postgresql://).');
    }
    const pool = new Pool({
      connectionString: config.databaseUrl,
      max: config.databasePoolMax,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
      ssl: sslFor(config.databaseUrl),
    });
    pool.on('error', (err) => {
      console.error('[db] خطأ في اتصال مجمع PostgreSQL:', err.message);
    });
    console.log(`[db] استخدام PostgreSQL عبر ${config.databaseSource === 'pool' ? 'DATABASE_POOL_URL' : 'DATABASE_URL'}.`);
    instance = new PgDb(pool);
  } else {
    if (config.databaseIgnoredInvalid) {
      console.warn('[db] قيمة DATABASE_URL/DATABASE_POOL_URL غير صالحة (يجب أن تبدأ بـ postgresql://) — تم تجاهلها.');
    }
    // بديل تطوير محلي فقط عند غياب رابط PostgreSQL (قاعدة PostgreSQL مدمجة غير شبكية)
    const dir = path.resolve(config.localDbPath);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    instance = new PGliteDb(new PGlite(dir));
  }
  return instance;
}

export async function closeDb() {
  if (instance) {
    await instance.close();
    instance = null;
  }
}
