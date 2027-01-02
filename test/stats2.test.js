import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resetDb, adminAgent, pairedTablet, flavorId, query, randomUUID } from './helpers.js';
import { closePool } from '../src/db.js';

let admin;
let tab;
let PIS, LIM, DDL;
const today = () => new Date(Date.now() - 3 * 3600e3 - 5 * 3600e3).toISOString().slice(0, 10); // día operativo aprox.
let range;

async function orders(n, flavor) {
  for (let i = 0; i < n; i++) await tab.post('/api/tablet/orders').send({ id: randomUUID(), size: 'kg_quarter', flavors: [flavor] }).expect(201);
}

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
  PIS = await flavorId('Pistacho');
  LIM = await flavorId('Limón');
  DDL = await flavorId('Dulce de leche');
  // Etapa A: Pistacho en la vitrina.
  await admin.put('/api/admin/display').send({ slots: [{ slot: 1, label: 'Pistacho' }] }).expect(200);
  await orders(10, PIS);
  await orders(15, LIM);
  // Etapa B: sale Pistacho, entra Limón.
  await admin.put('/api/admin/display').send({ slots: [{ slot: 1, label: 'limon' }] }).expect(200);
  await orders(5, PIS);
  await orders(20, DDL);
  const { rows: [r] } = await query('SELECT MIN(business_date) AS a, MAX(business_date) AS b FROM orders');
  range = { from: r.a, to: r.b };
});

after(async () => {
  await closePool();
});

describe('visualización: vitrina, horarios, tamaños, mermas y stock', () => {
  test('efecto vitrina: kilos cada 100 pedidos con y sin vitrina', async () => {
    const { body } = await admin.get('/api/admin/stats/vitrina').query(range).expect(200);
    assert.equal(body.orders, 50);
    const pis = body.flavors.find((f) => f.id === PIS);
    assert.equal(pis.orders_in, 25);
    assert.equal(pis.per100_in, 10000); // 2,5 kg en 25 pedidos = 10 kg cada 100
    assert.equal(pis.per100_out, 5000);
    assert.equal(Math.round(pis.uplift), 100);
    const lim = body.flavors.find((f) => f.id === LIM);
    assert.equal(lim.per100_in, 0);
    assert.equal(Math.round(lim.uplift), -100);
  });

  test('qué parte de lo vendido estaba en la vitrina', async () => {
    const { body } = await admin.get('/api/admin/stats/vitrina-share').query({ ...range, group: 'day' }).expect(200);
    assert.equal(body.total_grams, 12500);
    assert.equal(body.vitrina_grams, 2500);
    assert.equal(Math.round(body.pct), 20);
    assert.equal(body.avg_flavors_in_display, 1);
  });

  test('horarios y días de la semana', async () => {
    const { body } = await admin.get('/api/admin/stats/hours').query(range).expect(200);
    assert.equal(body.cells.reduce((a, c) => a + c.orders, 0), 50);
    assert.equal(body.weekdays.length, 7);
    const wd = body.weekdays.find((w) => w.orders > 0);
    assert.equal(wd.avg_orders, 50);
    assert.ok(body.hours.length >= 1);
  });

  test('tamaños', async () => {
    const { body } = await admin.get('/api/admin/stats/sizes').query(range).expect(200);
    const q = body.sizes.find((s) => s.code === 'kg_quarter');
    assert.equal(q.orders, 50);
    assert.equal(q.grams, 12500);
    assert.equal(q.share, 100);
  });

  test('servido extra y mermas', async () => {
    await admin.post('/api/admin/waste').send({ flavor_id: DDL, grams: 300, reason: 'Se cayó' }).expect(201);
    const { body } = await admin.get('/api/admin/stats/losses').query(range).expect(200);
    assert.equal(body.totals.extra, 50 * 20);
    assert.equal(body.totals.waste, 300);
    const ddl = body.flavors.find((f) => f.id === DDL);
    assert.equal(ddl.lost, 20 * 20 + 300);
  });

  test('cuándo se termina cada balde', async () => {
    const { body: l } = await admin.post('/api/admin/stock-loads').send({ flavor_id: PIS, kg: 6 }).expect(201);
    await admin.post(`/api/admin/stock-loads/${l.load.id}/approve`).send({}).expect(200);
    // Los pedidos de hoy no cuentan para el promedio: se pasan a ayer.
    await query(`UPDATE orders SET business_date = business_date - 1`);
    const { body } = await admin.get('/api/admin/stats/runway').query({ days: 7 }).expect(200);
    assert.equal(body.open_days, 1);
    const pis = body.flavors.find((f) => f.id === PIS);
    assert.equal(pis.daily_grams, 15 * 270); // 15 cuartos de 250 g + 20 g de extra
    assert.ok(pis.days_left > 0);
  });
});
