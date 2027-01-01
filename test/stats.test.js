import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resetDb, adminAgent, pairedTablet, flavorId, query, randomUUID } from './helpers.js';
import { closePool } from '../src/db.js';

let admin;
let tab;
let PIS, DDL, LIM;

async function sale(size, flavors, businessDate) {
  const id = randomUUID();
  await tab.post('/api/tablet/orders').send({ id, size, flavors }).expect(201);
  await query('UPDATE orders SET business_date = $2 WHERE id = $1', [id, businessDate]);
  return id;
}

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
  PIS = await flavorId('Pistacho');
  DDL = await flavorId('Dulce de leche');
  LIM = await flavorId('Limón');
  await sale('kg1', [PIS], '2026-12-01'); // 1000 g
  await sale('kg_half', [PIS, DDL], '2026-12-02'); // 250 + 250
  await sale('kg_quarter', [DDL], '2026-12-08'); // 250 (otra semana)
  await sale('kg_quarter', [LIM], '2027-01-03'); // 250 (otro mes y otro año)
  const anulado = await sale('kg1', [PIS], '2026-12-02');
  await query('UPDATE orders SET voided_at = now() WHERE id = $1', [anulado]);
  await sale('degustacion_vasito', [PIS], '2026-12-02'); // degustación: no cuenta como venta
});

after(async () => {
  await closePool();
});

describe('visualización', () => {
  test('meta: categorías con sus sabores y desde cuándo hay datos', async () => {
    const { body } = await admin.get('/api/admin/stats/meta').expect(200);
    assert.equal(body.categories.length, 5);
    assert.ok(body.categories.find((c) => c.name === 'Frutos secos').flavors.some((f) => f.name === 'Pistacho'));
    assert.equal(body.first_date, '2026-12-01');
    assert.equal(body.last_date, '2027-01-03');
  });

  test('kilos por sabor en un rango (sin anulados, sin degustaciones ni extra)', async () => {
    const { body } = await admin.get('/api/admin/stats/by-flavor').query({ from: '2026-12-01', to: '2026-12-31' }).expect(200);
    const g = (id) => body.flavors.find((f) => f.id === id);
    assert.equal(g(PIS).grams, 1250);
    assert.equal(g(PIS).orders, 2);
    assert.equal(g(DDL).grams, 500);
    assert.equal(g(LIM).grams, 0);
    assert.equal(body.total_grams, 1750);
    await admin.get('/api/admin/stats/by-flavor').query({ from: '2026-12-31', to: '2026-12-01' }).expect(400);
    await admin.get('/api/admin/stats/by-flavor').query({ from: 'ayer', to: '2026-12-01' }).expect(400);
  });

  test('por día, con los días sin ventas en 0', async () => {
    const { body } = await admin.get('/api/admin/stats/timeline').query({ from: '2026-12-01', to: '2026-12-08', group: 'day' }).expect(200);
    assert.equal(body.buckets.length, 8);
    assert.deepEqual(body.buckets.slice(0, 3).map((b) => [b.label, b.grams]), [['01/12', 1000], ['02/12', 500], ['03/12', 0]]);
    assert.equal(body.buckets[7].grams, 250);
  });

  test('por semana (empieza el lunes) y filtrado por categoría o sabor', async () => {
    const { body } = await admin.get('/api/admin/stats/timeline').query({ from: '2026-12-01', to: '2026-12-13', group: 'week' }).expect(200);
    assert.deepEqual(body.buckets.map((b) => [b.start, b.grams]), [['2026-11-30', 1500], ['2026-12-07', 250]]);
    assert.equal(body.buckets[0].range_label, '01/12/2026 al 06/12/2026');
    const dulces = (await admin.get('/api/admin/stats/timeline').query({ from: '2026-12-01', to: '2026-12-13', group: 'week', category_id: (await query(`SELECT id FROM categories WHERE name='Dulces'`)).rows[0].id }).expect(200)).body;
    assert.deepEqual(dulces.buckets.map((b) => b.grams), [250, 250]);
    const pis = (await admin.get('/api/admin/stats/timeline').query({ from: '2026-12-01', to: '2026-12-13', group: 'week', flavor_id: PIS }).expect(200)).body;
    assert.deepEqual(pis.buckets.map((b) => b.grams), [1250, 0]);
  });

  test('por mes y por año', async () => {
    const m = (await admin.get('/api/admin/stats/timeline').query({ from: '2026-12-01', to: '2027-01-31', group: 'month' }).expect(200)).body;
    assert.deepEqual(m.buckets.map((b) => [b.label, b.grams]), [['dic 2026', 1750], ['ene 2027', 250]]);
    const y = (await admin.get('/api/admin/stats/timeline').query({ from: '2026-01-01', to: '2027-12-31', group: 'year' }).expect(200)).body;
    assert.deepEqual(y.buckets.map((b) => [b.label, b.grams]), [['2026', 1750], ['2027', 250]]);
  });

  test('no deja pedir demasiadas barras', async () => {
    await admin.get('/api/admin/stats/timeline').query({ from: '2020-01-01', to: '2026-12-31', group: 'day' }).expect(400);
  });
});
