import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { resetDb, adminAgent, pairedTablet, flavorId, query, randomUUID } from './helpers.js';
import { closePool } from '../src/db.js';

// Historial armado a mano en noviembre de 2026 (corte del día a las 05:00, hora de Argentina).
let admin;
let PIS, CHO, FRU;

before(async () => {
  await resetDb();
  admin = await adminAgent();
  const tab = await pairedTablet(admin);
  PIS = await flavorId('Pistacho');
  CHO = await flavorId('Chocolate');
  FRU = await flavorId('Frutilla');
  const log = [
    [2, 'pistacho ', null, '2026-11-09T10:00:00-03:00'], // por nombre, antes del período
    [1, 'Pistacho', PIS, '2026-11-10T12:00:00-03:00'],
    [2, null, null, '2026-11-10T20:00:00-03:00'],
    [1, 'Chocolate', CHO, '2026-11-11T17:00:00-03:00'],
    [1, null, null, '2026-11-12T08:00:00-03:00'],
  ];
  for (const [slot, label, fid, at] of log) {
    await query('INSERT INTO display_log (slot, label, flavor_id, changed_at) VALUES ($1, $2, $3, $4)', [slot, label, fid, at]);
  }
  // 01:30 del 12/11 es del día operativo 11/11; Frutilla nunca estuvo en la vitrina.
  // La API solo acepta horas de los últimos 3 días, así que después se mueven a noviembre.
  const orders = [[PIS, '2026-11-12T01:30:00-03:00', '2026-11-11'], [FRU, '2026-11-12T12:00:00-03:00', '2026-11-12']];
  for (const [fid, at, day] of orders) {
    const id = randomUUID();
    await tab.post('/api/tablet/orders').send({ id, size: 'cucurucho', flavors: [fid] }).expect(201);
    await query('UPDATE orders SET occurred_at = $2, business_date = $3 WHERE id = $1', [id, at, day]);
    await query('UPDATE stock_movements SET occurred_at = $2 WHERE order_id = $1', [id, at]);
  }
});

after(async () => {
  await closePool();
});

test('días y horas en vitrina por sabor, y la tabla por día', async () => {
  const { body } = await admin.get('/api/admin/reports?mode=range&from=10/11/2026&to=12/11/2026').expect(200);
  const row = (n) => body.rows.find((r) => r.flavor === n);
  // Pistacho: dos basquetas que se superponen cuentan una vez. 10/11 entero (24 h) + 11/11 hasta las 17 (12 h).
  assert.equal(row('Pistacho').display_days, 2);
  assert.equal(row('Pistacho').display_hours, 36);
  // Chocolate: 11/11 de 17 a 05 (12 h) + 12/11 de 05 a 08 (3 h).
  assert.equal(row('Chocolate').display_days, 2);
  assert.equal(row('Chocolate').display_hours, 15);
  assert.equal(row('Frutilla').display_days, 0);

  const days = body.display_days.map((d) => [d.day_label, d.flavor, d.in_display, d.hours, d.orders]);
  assert.deepEqual(days, [
    ['10/11/2026', 'Pistacho', true, 24, 0],
    ['11/11/2026', 'Chocolate', true, 12, 0],
    ['11/11/2026', 'Pistacho', true, 12, 1],
    ['12/11/2026', 'Chocolate', true, 3, 0],
    ['12/11/2026', 'Frutilla', false, 0, 1],
  ]);
  assert.equal(body.display_days.find((d) => d.flavor === 'Frutilla').sold_grams, 190);
});

test('el Excel trae la hoja Vitrina por día y el día operativo en el detalle', async () => {
  const res = await admin.get('/api/admin/reports.xlsx?mode=range&from=10/11/2026&to=12/11/2026').buffer(true).parse((r, cb) => {
    const chunks = [];
    r.on('data', (c) => chunks.push(c));
    r.on('end', () => cb(null, Buffer.concat(chunks)));
  }).expect(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.body);
  const vd = wb.getWorksheet('Vitrina por día');
  assert.deepEqual(vd.getRow(3).values.slice(1), ['Día', 'Sabor', 'En vitrina', 'Horas en vitrina', 'Pedidos', 'Kg vendidos']);
  assert.deepEqual(vd.getRow(4).values.slice(1, 6), ['10/11/2026', 'Pistacho', 'Sí', 24, 0]);
  assert.deepEqual(vd.getRow(8).values.slice(1, 6), ['12/11/2026', 'Frutilla', 'No', 0, 1]);
  const det = wb.getWorksheet('Detalle de ventas');
  const pis = det.getRow(2);
  assert.equal(pis.getCell(6).value, 'Pistacho');
  assert.equal(pis.getCell(1).value, '12/11/2026 01:30');
  assert.equal(pis.getCell(2).value, '11/11/2026');
});
