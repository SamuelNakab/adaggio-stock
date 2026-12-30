import { gzipSync, gunzipSync } from 'node:zlib';
import cron from 'node-cron';
import {
  S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, GetObjectCommand,
} from '@aws-sdk/client-s3';
import { query, tx } from '../db.js';
import { TZ } from '../time.js';

/** Cuántas copias diarias se guardan (las más viejas se borran). */
export const KEEP = 60;
const PREFIX = 'copias/';

/** Tablas del esquema public, en orden alfabético. */
async function tables(db) {
  const { rows } = await db.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
  );
  return rows.map((r) => r.table_name);
}

/**
 * Copia completa de la base como JSON comprimido.
 * Postgres arma el JSON de cada tabla (json_agg), así los tipos salen tal cual están guardados.
 */
export async function dumpDatabase(db = { query }) {
  const names = await tables(db);
  const parts = [];
  let rowsTotal = 0;
  for (const t of names) {
    const { rows: [r] } = await db.query(
      `SELECT COALESCE(json_agg(x), '[]'::json)::text AS data, count(*)::int AS n FROM "${t}" x`,
    );
    rowsTotal += r.n;
    parts.push(`${JSON.stringify(t)}:${r.data}`);
  }
  const meta = { app: 'adaggio-stock', created_at: new Date().toISOString(), version: process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) || null, tables: names.length, rows: rowsTotal };
  const json = `{"meta":${JSON.stringify(meta)},"tables":{${parts.join(',')}}}`;
  return { gz: gzipSync(Buffer.from(json, 'utf8')), meta };
}

/**
 * Restaura una copia: borra los datos actuales y carga los de la copia, todo en una transacción.
 * Solo toca las tablas que están en la copia y existen en la base.
 */
export async function restoreDatabase(gz) {
  const data = JSON.parse(gunzipSync(gz).toString('utf8'));
  return tx(async (db) => {
    const existing = new Set(await tables(db));
    // schema_migrations queda como está: refleja el esquema actual, no el de la copia.
    const names = Object.keys(data.tables).filter((t) => existing.has(t) && t !== 'schema_migrations');
    // Sin chequeo de claves foráneas mientras se carga (se vuelve a activar al terminar la transacción).
    await db.query('SET LOCAL session_replication_role = replica');
    await db.query(`TRUNCATE ${names.map((t) => `"${t}"`).join(', ')} CASCADE`);
    let rows = 0;
    for (const t of names) {
      const list = data.tables[t];
      if (!list.length) continue;
      await db.query(`INSERT INTO "${t}" SELECT * FROM json_populate_recordset(NULL::"${t}", $1::json)`, [JSON.stringify(list)]);
      rows += list.length;
    }
    // Las secuencias (ids autoincrementales) siguen desde el máximo restaurado.
    const { rows: seqs } = await db.query(
      `SELECT c.table_name, c.column_name, pg_get_serial_sequence(format('%I', c.table_name), c.column_name) AS seq
       FROM information_schema.columns c
       WHERE c.table_schema = 'public' AND c.column_default LIKE 'nextval(%'`,
    );
    for (const s of seqs) {
      if (!s.seq) continue;
      await db.query(
        `SELECT setval($1, COALESCE((SELECT MAX("${s.column_name}") FROM "${s.table_name}"), 0) + 1, false)`,
        [s.seq],
      );
    }
    return { tables: names.length, rows, meta: data.meta };
  });
}

/** Lugar donde se guardan las copias: un bucket S3 (Railway). */
export function s3StoreFromEnv(env = process.env) {
  const { BACKUP_BUCKET, BACKUP_ENDPOINT, BACKUP_REGION, BACKUP_ACCESS_KEY_ID, BACKUP_SECRET_ACCESS_KEY } = env;
  if (!BACKUP_BUCKET || !BACKUP_ENDPOINT || !BACKUP_ACCESS_KEY_ID || !BACKUP_SECRET_ACCESS_KEY) return null;
  const s3 = new S3Client({
    endpoint: BACKUP_ENDPOINT,
    region: BACKUP_REGION || 'auto',
    forcePathStyle: env.BACKUP_PATH_STYLE === 'true',
    credentials: { accessKeyId: BACKUP_ACCESS_KEY_ID, secretAccessKey: BACKUP_SECRET_ACCESS_KEY },
  });
  const Bucket = BACKUP_BUCKET;
  return {
    async put(key, body) {
      await s3.send(new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: 'application/gzip' }));
    },
    async list() {
      const out = [];
      let ContinuationToken;
      do {
        const r = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: PREFIX, ContinuationToken }));
        for (const o of r.Contents || []) out.push({ key: o.Key, size: o.Size, modified: o.LastModified });
        ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (ContinuationToken);
      return out;
    },
    async remove(keys) {
      if (keys.length) await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }));
    },
    async get(key) {
      const r = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
      return Buffer.from(await r.Body.transformToByteArray());
    },
  };
}

let storeOverride;
/** Para los tests: reemplaza el bucket por otro lugar (por ejemplo, en memoria). */
export function setBackupStore(store) {
  storeOverride = store;
}
export function backupStore() {
  return storeOverride !== undefined ? storeOverride : s3StoreFromEnv();
}

/** Nombre del archivo: copias/adaggio-2026-12-30-0530.json.gz (hora de Argentina). */
export function backupKey(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now).map((x) => [x.type, x.value]),
  );
  return `${PREFIX}adaggio-${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}.json.gz`;
}

/** Hace una copia, la sube y borra las que sobran. Queda registrada en backup_log. */
export async function runBackup({ now = new Date() } = {}) {
  const store = backupStore();
  if (!store) {
    await query('INSERT INTO backup_log (ok, detail) VALUES (false, $1)', ['Sin lugar para guardar copias (faltan las variables BACKUP_*)']);
    return { ok: false, detail: 'Copias de seguridad sin configurar' };
  }
  try {
    const { gz, meta } = await dumpDatabase();
    const key = backupKey(now);
    await store.put(key, gz);
    const all = (await store.list()).sort((a, b) => (a.key < b.key ? 1 : -1));
    const old = all.slice(KEEP).map((o) => o.key);
    await store.remove(old);
    const detail = `${meta.tables} tablas, ${meta.rows} filas`;
    await query('INSERT INTO backup_log (ok, file_key, bytes, detail) VALUES (true, $1, $2, $3)', [key, gz.length, detail]);
    return { ok: true, key, bytes: gz.length, detail, removed: old.length };
  } catch (err) {
    const detail = `Error: ${err.message}`.slice(0, 300);
    await query('INSERT INTO backup_log (ok, detail) VALUES (false, $1)', [detail]).catch(() => {});
    return { ok: false, detail };
  }
}

/** Copias disponibles, de la más nueva a la más vieja. */
export async function listBackups() {
  const store = backupStore();
  if (!store) return { configured: false, files: [] };
  const files = (await store.list()).sort((a, b) => (a.key < b.key ? 1 : -1));
  return { configured: true, files };
}

/** Si no hubo una copia buena en las últimas 20 horas (por ejemplo, el servidor estuvo caído a las 05:30), hace una. */
export async function backupIfStale() {
  if (!backupStore()) return null;
  const { rows } = await query(`SELECT 1 FROM backup_log WHERE ok AND created_at > now() - interval '20 hours' LIMIT 1`);
  if (rows.length) return null;
  const r = await runBackup();
  console.log('[copias] al arrancar', JSON.stringify({ ok: r.ok, key: r.key, detail: r.detail }));
  return r;
}

/** Todos los días a las 05:30 (Argentina), después del cierre del día operativo. */
export function startBackupScheduler() {
  setTimeout(() => backupIfStale().catch((e) => console.error('[copias] error', e)), 60_000).unref();
  return cron.schedule(
    '30 5 * * *',
    async () => {
      const r = await runBackup();
      console.log('[copias]', JSON.stringify({ ok: r.ok, key: r.key, detail: r.detail }));
    },
    { timezone: TZ },
  );
}
