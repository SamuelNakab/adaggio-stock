import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { resetDb, adminAgent, pairedTablet, flavorId, query, randomUUID } from './helpers.js';
import { closePool } from '../src/db.js';
import { dumpDatabase, restoreDatabase, runBackup, setBackupStore, backupKey, KEEP } from '../src/services/backup.js';

// Lugar de copias en memoria, en vez del bucket.
const mem = new Map();
const store = {
  async put(k, b) { mem.set(k, b); },
  async list() { return [...mem].map(([key, b]) => ({ key, size: b.length })); },
  async remove(keys) { for (const k of keys) mem.delete(k); },
  async get(k) { return mem.get(k); },
};

let admin;
let tab;

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
  setBackupStore(store);
});

after(async () => {
  setBackupStore(undefined);
  await closePool();
});

describe('copias de seguridad', () => {
  test('el nombre del archivo usa la fecha y hora de Argentina', () => {
    assert.equal(backupKey(new Date('2026-12-30T08:30:00Z')), 'copias/adaggio-2026-12-30-0530.json.gz');
  });

  test('copiar y restaurar deja la base igual que estaba', async () => {
    const pis = await flavorId('Pistacho');
    const { body: l } = await admin.post('/api/admin/stock-loads').send({ flavor_id: pis, kg: 6 }).expect(201);
    await admin.post(`/api/admin/stock-loads/${l.load.id}/approve`).send({}).expect(200);
    await tab.post('/api/tablet/orders').send({ id: randomUUID(), size: 'kg_quarter', flavors: [pis] }).expect(201);
    const count = async () => (await query('SELECT (SELECT count(*) FROM orders) AS o, (SELECT COALESCE(SUM(grams),0) FROM stock_movements) AS g, (SELECT count(*) FROM devices) AS d')).rows[0];
    const before = await count();

    const { gz, meta } = await dumpDatabase();
    assert.ok(meta.tables > 10);
    const parsed = JSON.parse(gunzipSync(gz).toString());
    assert.equal(parsed.tables.orders.length, 1);

    // Algo se rompe: se borran pedidos y movimientos.
    await query('DELETE FROM orders');
    await query('DELETE FROM stock_movements');
    assert.equal((await count()).o, 0);

    await restoreDatabase(gz);
    assert.deepEqual(await count(), before);

    // Los ids siguen funcionando después de restaurar (secuencias al día).
    await tab.post('/api/tablet/orders').send({ id: randomUUID(), size: 'kg_quarter', flavors: [pis] }).expect(201);
    // La tablet sigue vinculada.
    await tab.get('/api/tablet/catalog').expect(200);
  });

  test('la copia diaria se sube, queda registrada y se guardan solo las últimas', async () => {
    for (let i = 0; i < KEEP + 2; i++) mem.set(`copias/adaggio-2025-01-01-${String(i).padStart(4, '0')}.json.gz`, Buffer.from('x'));
    const r = await runBackup({ now: new Date('2026-12-30T08:30:00Z') });
    assert.equal(r.ok, true);
    assert.equal(r.key, 'copias/adaggio-2026-12-30-0530.json.gz');
    assert.equal(mem.size, KEEP);
    assert.ok(mem.has(r.key));
    const { body } = await admin.get('/api/admin/backups').expect(200);
    assert.equal(body.configured, true);
    assert.equal(body.log[0].ok, true);
    assert.equal(body.files[0].key, r.key);
  });

  test('desde el panel se hace una copia y se descarga', async () => {
    const { body } = await admin.post('/api/admin/backups').expect(201);
    assert.equal(body.ok, true);
    const res = await admin.get('/api/admin/backups/download').query({ key: body.key }).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    assert.ok(JSON.parse(gunzipSync(res.body).toString()).tables.flavors.length > 10);
    await admin.get('/api/admin/backups/download').query({ key: '../secreto' }).expect(400);
  });

  test('sin lugar configurado avisa y no se rompe', async () => {
    setBackupStore(null);
    const r = await runBackup();
    assert.equal(r.ok, false);
    const { body } = await admin.get('/api/admin/backups').expect(200);
    assert.equal(body.configured, false);
    setBackupStore(store);
  });

  test('la tablet recibe el horario de la pantalla', async () => {
    await admin.patch('/api/admin/settings').send({ screen_off_enabled: true, screen_open_time: '12:00', screen_close_time: '00:30' }).expect(200);
    const { body } = await tab.get('/api/tablet/catalog').expect(200);
    assert.deepEqual(body.screen, { off_enabled: true, open_time: '12:00', close_time: '00:30', tz: 'America/Argentina/Buenos_Aires' });
    await admin.patch('/api/admin/settings').send({ screen_open_time: '10:00', screen_close_time: '10:00' }).expect(400);
  });
});
