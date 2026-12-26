import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { resetDb, adminAgent, pairedTablet, flavorId, query, randomUUID } from './helpers.js';
import { closePool } from '../src/db.js';
import { normalizeName } from '../src/services/display.js';

let admin;
let tab;
let PIS, CHO, DDL, FRU, LIM;

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
  PIS = await flavorId('Pistacho');
  CHO = await flavorId('Chocolate');
  DDL = await flavorId('Dulce de leche');
  FRU = await flavorId('Frutilla');
  LIM = await flavorId('Limón');
});

after(async () => {
  await closePool();
});

const rowsOf = async (orderId) => {
  const { rows } = await query(
    `SELECT f.name, ofl.in_display, ofl.display_flavors FROM order_flavors ofl JOIN flavors f ON f.id = ofl.flavor_id
     WHERE ofl.order_id = $1 ORDER BY ofl.position`,
    [orderId],
  );
  return rows;
};

describe('vitrina', () => {
  test('arranca con 12 basquetas vacías', async () => {
    const { body } = await admin.get('/api/admin/display').expect(200);
    assert.equal(body.slots.length, 12);
    assert.ok(body.slots.every((s) => s.label === null));
  });

  test('texto libre; si coincide con un sabor (sin importar mayúsculas ni tildes) se vincula', async () => {
    const { body } = await admin.put('/api/admin/display').send({
      slots: [
        { slot: 1, label: 'Pistacho' },
        { slot: 2, label: '  dulce de   LECHE ' },
        { slot: 3, label: 'Sabor del mes' },
        { slot: 4, label: 'limon' },
      ],
    }).expect(200);
    const s = Object.fromEntries(body.slots.map((x) => [x.slot, x]));
    assert.equal(s[1].flavor_id, PIS);
    assert.equal(s[2].label, 'dulce de LECHE');
    assert.equal(s[2].flavor_id, DDL);
    assert.equal(s[3].flavor_id, null);
    assert.equal(s[4].flavor_id, LIM);
    await admin.put('/api/admin/display/13').send({ label: 'x' }).expect(400);
  });

  test('vaciar una basqueta y no duplicar el historial si no cambia', async () => {
    const before = (await query('SELECT COUNT(*) AS n FROM display_log')).rows[0].n;
    await admin.put('/api/admin/display/1').send({ label: 'Pistacho' }).expect(200);
    assert.equal((await query('SELECT COUNT(*) AS n FROM display_log')).rows[0].n, before);
    await admin.put('/api/admin/display/3').send({ label: '' }).expect(200);
    const { body } = await admin.get('/api/admin/display');
    assert.equal(body.slots[2].label, null);
  });

  test('cada fila de venta guarda si estaba en vitrina y la vitrina completa', async () => {
    const id = randomUUID();
    await tab.post('/api/tablet/orders').send({ id, size: 'kg_half', flavors: [PIS, CHO] }).expect(201);
    const rows = await rowsOf(id);
    assert.equal(rows[0].name, 'Pistacho');
    assert.equal(rows[0].in_display, true);
    assert.equal(rows[1].in_display, false);
    assert.equal(rows[0].display_flavors.length, 12);
    assert.equal(rows[0].display_flavors[0], 'Pistacho');
    assert.equal(rows[0].display_flavors[2], null);
    assert.deepEqual(rows[0].display_flavors, rows[1].display_flavors);
  });

  test('un pedido que llega tarde usa la vitrina de su hora real', async () => {
    // Hace 10 min había Frutilla en la basqueta 5; ahora hay Chocolate.
    await query(`INSERT INTO display_log (slot, label, flavor_id, changed_at) VALUES (5, 'Frutilla', $1, now() - interval '10 minutes')`, [FRU]);
    await admin.put('/api/admin/display/5').send({ label: 'Chocolate' }).expect(200);
    const late = randomUUID();
    await tab.post('/api/tablet/orders').send({
      id: late, size: 'cucurucho', flavors: [FRU, CHO], occurred_at: new Date(Date.now() - 5 * 60e3).toISOString(),
    }).expect(201);
    const rows = await rowsOf(late);
    assert.deepEqual(rows.map((r) => r.in_display), [true, false]);
    const now = randomUUID();
    await tab.post('/api/tablet/orders').send({ id: now, size: 'cucurucho', flavors: [FRU, CHO] }).expect(201);
    assert.deepEqual((await rowsOf(now)).map((r) => r.in_display), [false, true]);
  });

  test('la tablet recibe qué sabores están en vitrina', async () => {
    const { body } = await tab.get('/api/tablet/catalog').expect(200);
    const all = body.categories.flatMap((c) => c.flavors);
    assert.equal(all.find((f) => f.name === 'Chocolate').in_display, true);
    assert.equal(all.find((f) => f.name === 'Frutilla').in_display, false);
  });

  test('el reporte cuenta pedidos y kg en vitrina y fuera', async () => {
    const { body } = await admin.get('/api/admin/reports?mode=7d').expect(200);
    const fru = body.rows.find((r) => r.flavor === 'Frutilla');
    assert.equal(fru.display_in_orders, 1);
    assert.equal(fru.display_out_orders, 1);
    assert.equal(fru.display_in_sold_grams, 95);
    const cho = body.rows.find((r) => r.flavor === 'Chocolate');
    assert.equal(cho.display_in_orders, 1);
    assert.equal(cho.display_out_orders, 2);
  });

  test('el Excel trae las hojas Vitrina y Detalle de ventas', async () => {
    const res = await admin.get('/api/admin/reports.xlsx?mode=7d').buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['Reporte', 'Vitrina', 'Vitrina por día', 'Detalle de ventas']);
    const det = wb.getWorksheet('Detalle de ventas');
    assert.equal(det.getRow(1).getCell(2).value, 'Día operativo');
    assert.equal(det.getRow(1).getCell(8).value, 'En vitrina');
    assert.equal(det.getRow(1).getCell(20).value, 'Vitrina 12');
    assert.equal(det.rowCount, 1 + 6); // 3 pedidos de 2 sabores
    // ordenado por hora real: primero el pedido que llegó tarde
    assert.equal(det.getRow(2).getCell(6).value, 'Frutilla');
    assert.equal(det.getRow(2).getCell(8).value, 'Sí');
    assert.match(det.getRow(2).getCell(2).value, /^\d{2}\/\d{2}\/\d{4}$/);
    const pis = [...Array(6).keys()].map((i) => det.getRow(i + 2)).find((r) => r.getCell(6).value === 'Pistacho');
    assert.equal(pis.getCell(8).value, 'Sí');
    assert.equal(pis.getCell(9).value, 'Pistacho');
    const vit = wb.getWorksheet('Vitrina');
    assert.equal(vit.getRow(3).getCell(2).value, 'Pedidos en vitrina');
    assert.equal(vit.getRow(3).getCell(7).value, 'Días en vitrina');
    assert.equal(vit.getRow(3).getCell(8).value, 'Horas en vitrina');
  });

  test('historial de cambios con el valor anterior', async () => {
    const { body } = await admin.get('/api/admin/display/log').expect(200);
    const last = body.changes[0];
    assert.equal(last.slot, 5);
    assert.equal(last.label, 'Chocolate');
    assert.equal(last.previous, 'Frutilla');
  });

  test('normalizar nombres', () => {
    assert.equal(normalizeName('  Limón  c/Albahaca '), 'limon c/albahaca');
  });
});
