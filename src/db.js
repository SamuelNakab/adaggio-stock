import pg from 'pg';

// numeric -> number (los gramos tienen como máximo 3 decimales, entran sin problema en un double)
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// date -> string 'YYYY-MM-DD' (sin conversión de zona horaria)
pg.types.setTypeParser(1082, (v) => v);
// bigint (count, bigserial) -> number
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

let pool;

export function getPool() {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('Falta DATABASE_URL');
    const ssl = /sslmode=require/.test(url) || process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined;
    pool = new pg.Pool({ connectionString: url, ssl, max: 10 });
    pool.on('error', (err) => console.error('[db] error en el pool', err));
  }
  return pool;
}

export async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

export function query(text, params) {
  return getPool().query(text, params);
}

/** Corre fn(client) dentro de una transacción. */
export async function tx(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
