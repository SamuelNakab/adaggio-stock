import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { app, request, resetDb, adminAgent, pairedTablet, flavorId, stockOf, query, randomUUID } from './helpers.js';
import { closePool } from '../src/db.js';
import { businessDateOf } from '../src/services/stock.js';
import { buildLowStockMessage, runDailyAlert, sendWhatsApp } from '../src/services/alerts.js';
import { REPEAT_COLUMNS } from '../src/services/report.js';

let admin;
let tab;
let PIS, DDL, CHO, FRU;

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
  PIS = await flavorId('Pistacho');
  DDL = await flavorId('Dulce de leche');
  CHO = await flavorId('Chocolate');
  FRU = await flavorId('Frutilla');
});

after(async () => {
  await closePool();
});

const order = (size, flavors, extra = {}) => tab.post('/api/tablet/orders').send({ id: randomUUID(), size, flavors, ...extra });

describe('autenticación', () => {
  test('el panel exige sesión', async () => {
    await request(app).get('/api/admin/stock').expect(401);
  });
  test('login con contraseña incorrecta falla', async () => {
    await request(app).post('/api/admin/login').send({ user: 'admin', password: 'mal' }).expect(401);
  });
  test('la tablet exige token', async () => {
    await request(app).get('/api/tablet/catalog').expect(401);
    await request(app).get('/api/tablet/catalog').set('Authorization', 'Bearer cualquiera').expect(401);
  });
  test('un código de vinculación sirve una sola vez', async () => {
    const { body } = await admin.post('/api/admin/devices/pairing-code').expect(201);
    await request(app).post('/api/tablet/pair').send({ code: body.code }).expect(201);
    await request(app).post('/api/tablet/pair').send({ code: body.code }).expect(401);
  });
  test('una tablet desvinculada deja de funcionar', async () => {
    const t2 = await pairedTablet(admin);
    await t2.get('/api/tablet/catalog').expect(200);
    await admin.delete(`/api/admin/devices/${t2.device.id}`).expect(200);
    await t2.get('/api/tablet/catalog').expect(401);
  });
  test('verificar la contraseña del admin para salir del kiosco', async () => {
    await tab.post('/api/tablet/verify-admin').send({ password: 'clave-de-prueba' }).expect(200);
    await tab.post('/api/tablet/verify-admin').send({ password: 'otra' }).expect(401);
  });
});

describe('catálogo', () => {
  test('46 sabores en 5 categorías y 8 tamaños (dos degustaciones)', async () => {
    const { body } = await tab.get('/api/tablet/catalog').expect(200);
    assert.equal(body.categories.length, 5);
    assert.equal(body.categories.reduce((n, c) => n + c.flavors.length, 0), 46);
    assert.equal(body.sizes.length, 8);
    assert.ok(!body.sizes.some((s) => s.code === 'degustacion'));
    const vas = body.sizes.find((s) => s.code === 'degustacion_vasito');
    const cuch = body.sizes.find((s) => s.code === 'degustacion_cucharita');
    assert.deepEqual([vas.label, vas.grams, vas.max_flavors, vas.is_tasting], ['Degustación vasito', 20, 1, true]);
    assert.deepEqual([cuch.label, cuch.grams, cuch.max_flavors, cuch.is_tasting], ['Degustación cucharita', 10, 1, true]);
    const half = body.sizes.find((s) => s.code === 'kg_half');
    assert.equal(half.grams, 500);
    assert.equal(half.extra_grams, 30);
  });
});

describe('pedidos y stock', () => {
  test('½ kg de dos sabores descuenta 250 g vendidos + 15 g de extra a cada uno', async () => {
    const before = await stockOf('Pistacho');
    await order('kg_half', [PIS, DDL]).expect(201);
    assert.equal(await stockOf('Pistacho'), before - 265);
    const { rows } = await query(
      `SELECT kind, grams FROM stock_movements WHERE flavor_id = $1 ORDER BY id DESC LIMIT 2`, [PIS]);
    assert.deepEqual(rows.map((r) => [r.kind, r.grams]).sort(), [['extra', -15], ['sale', -250]]);
  });

  test('1 kg de 3 sabores reparte 333,333 g + 20 g', async () => {
    const before = await stockOf('Chocolate');
    await order('kg1', [CHO, PIS, DDL]).expect(201);
    assert.equal(Math.round((before - (await stockOf('Chocolate'))) * 1000) / 1000, 353.333);
  });

  test('degustación vasito descuenta 20 g y cucharita 10 g, de un solo sabor', async () => {
    const before = await stockOf('Frutilla');
    await order('degustacion_vasito', [FRU]).expect(201);
    assert.equal(await stockOf('Frutilla'), before - 20);
    await order('degustacion_cucharita', [FRU]).expect(201);
    assert.equal(await stockOf('Frutilla'), before - 30);
    await order('degustacion_cucharita', [FRU, PIS]).expect(400);
  });

  test('el mismo pedido reenviado no se duplica', async () => {
    const id = randomUUID();
    const before = await stockOf('Frutilla');
    await tab.post('/api/tablet/orders').send({ id, size: 'vaso_chico', flavors: [FRU] }).expect(201);
    await tab.post('/api/tablet/orders').send({ id, size: 'vaso_chico', flavors: [FRU] }).expect(200);
    assert.equal(await stockOf('Frutilla'), before - 80);
  });

  test('envío en lote desde la cola sin conexión', async () => {
    const id = randomUUID();
    const { body } = await tab.post('/api/tablet/orders/batch').send({
      orders: [
        { id, size: 'cucurucho', flavors: [FRU, CHO] },
        { id, size: 'cucurucho', flavors: [FRU, CHO] },
        { id: randomUUID(), size: 'vaso_chico', flavors: [FRU, CHO, PIS] },
      ],
    }).expect(200);
    assert.deepEqual(body.results.map((r) => r.ok), [true, true, false]);
    assert.equal(body.results[1].duplicate, true);
    assert.equal(body.results[2].error, 'DEMASIADOS_SABORES');
  });

  test('no deja pasar del máximo de sabores ni repetir sabor', async () => {
    await order('kg_quarter', [PIS, DDL, CHO, FRU]).expect(400);
    await order('kg_quarter', [PIS, PIS]).expect(400);
    await order('no_existe', [PIS]).expect(400);
  });

  test('anular el último pedido devuelve el stock; uno anterior no se puede', async () => {
    const before = await stockOf('Pistacho');
    const first = randomUUID();
    const second = randomUUID();
    await tab.post('/api/tablet/orders').send({ id: first, size: 'kg_quarter', flavors: [PIS] }).expect(201);
    await tab.post('/api/tablet/orders').send({ id: second, size: 'kg_quarter', flavors: [PIS] }).expect(201);
    await tab.post(`/api/tablet/orders/${first}/void`).expect(409);
    await tab.post(`/api/tablet/orders/${second}/void`).expect(200);
    assert.equal(await stockOf('Pistacho'), before - 270);
    const { body } = await tab.get('/api/tablet/orders/last').expect(200);
    assert.equal(body.order.id, first);
  });
});

describe('cargas, colores, mermas y ajustes', () => {
  test('una carga pendiente no suma; aprobada (corregida) sí, y fija la referencia', async () => {
    const MAR = await flavorId('Maracuyá');
    const id = randomUUID();
    await tab.post('/api/tablet/stock-loads').send({ id, flavor_id: MAR, kg: 6 }).expect(201);
    assert.equal(await stockOf('Maracuyá'), 0);
    const pend = await tab.get('/api/tablet/stock-loads/pending').expect(200);
    assert.ok(pend.body.loads.some((l) => l.id === id && l.kg === 6));
    await admin.post(`/api/admin/stock-loads/${id}/approve`).send({ kg: 5 }).expect(200);
    assert.equal(await stockOf('Maracuyá'), 5000);
    await admin.post(`/api/admin/stock-loads/${id}/approve`).send({}).expect(409);
    const { rows } = await query('SELECT reference_grams FROM flavors WHERE id = $1', [MAR]);
    assert.equal(rows[0].reference_grams, 5000);
  });

  test('carga rechazada no suma', async () => {
    const LIM = await flavorId('Limón');
    const { body } = await admin.post('/api/admin/stock-loads').send({ flavor_id: LIM, kg: 3 }).expect(201);
    await admin.post(`/api/admin/stock-loads/${body.load.id}/reject`).expect(200);
    assert.equal(await stockOf('Limón'), 0);
  });

  test('amarillo con 3 kg o menos y rojo con 1,5 kg o menos', async () => {
    const color = async (name) => {
      const { body } = await tab.get('/api/tablet/catalog');
      return body.categories.flatMap((c) => c.flavors).find((f) => f.name === name).status;
    };
    const MAR = await flavorId('Maracuyá'); // 5000 g cargados
    assert.equal(await color('Maracuyá'), 'ok');
    await order('kg1', [MAR]).expect(201);  // -1060 => 3940
    assert.equal(await color('Maracuyá'), 'ok');
    await order('kg1', [MAR]).expect(201);  // -1060 => 2880
    assert.equal(await color('Maracuyá'), 'yellow');
    await order('kg_quarter', [MAR]).expect(201); // -270 => 2610
    await order('kg_quarter', [MAR]).expect(201); // -270 => 2340
    assert.equal(await color('Maracuyá'), 'yellow');
    await order('kg1', [MAR]).expect(201);  // -1060 => 1280
    assert.equal(await color('Maracuyá'), 'red');
    await order('kg1', [MAR]).expect(201);  // -1060 => 220
    assert.equal(await color('Maracuyá'), 'red');
    // un sabor sin cargas y con stock negativo se ve en rojo
    assert.equal(await color('Pistacho'), 'red');
  });

  test('los sabores que se piden menos: amarillo con 1,5 kg y rojo con 1 kg', async () => {
    const { body } = await admin.get('/api/admin/flavors').expect(200);
    const th = (n) => { const f = body.flavors.find((x) => x.name === n); return [f.yellow_grams, f.red_grams]; };
    for (const n of ['Chocolate blanco', 'Chocolate Italiano', 'Avellanas', 'Almendra', 'Snicker', 'Pomelo rosado',
      'Limón c/albahaca', 'Menta granizada', 'Tiramisú', 'Cereza a la panna', 'Flan c/dulce de leche', 'Granizado',
      'Pera', 'Ananá', 'Dulce de leche Nutella']) {
      assert.deepEqual(th(n), [1500, 1000], n);
    }
    assert.equal(body.flavors.filter((f) => f.yellow_grams === 1500).length, 15);
    assert.deepEqual(th('Dulce de leche'), [3000, 1500]);
    // Pera con 1,2 kg: amarillo (no rojo)
    const PERA = await flavorId('Pera');
    const { body: l } = await admin.post('/api/admin/stock-loads').send({ flavor_id: PERA, kg: 1.2 }).expect(201);
    await admin.post(`/api/admin/stock-loads/${l.load.id}/approve`).send({}).expect(200);
    const cat = await tab.get('/api/tablet/catalog');
    assert.equal(cat.body.categories.flatMap((c) => c.flavors).find((f) => f.name === 'Pera').status, 'yellow');
  });

  test('merma y ajuste por recuento', async () => {
    const MAR = await flavorId('Maracuyá');
    const before = await stockOf('Maracuyá');
    await admin.post('/api/admin/waste').send({ flavor_id: MAR, grams: 150, reason: 'Se cayó' }).expect(201);
    assert.equal(await stockOf('Maracuyá'), before - 150);
    const { body } = await admin.post('/api/admin/adjustments').send({ flavor_id: MAR, real_kg: 0.05 }).expect(201);
    assert.equal(body.real_grams, 50);
    assert.equal(await stockOf('Maracuyá'), 50);
    const mov = await admin.get('/api/admin/movements').expect(200);
    assert.ok(mov.body.movements.some((m) => m.kind === 'adjust'));
  });

  test('umbrales por sabor editables (rojo <= amarillo)', async () => {
    const MAR = await flavorId('Maracuyá');
    await admin.patch(`/api/admin/flavors/${MAR}`).send({ yellow_kg: 1, red_kg: 2 }).expect(400);
    const { body } = await admin.patch(`/api/admin/flavors/${MAR}`).send({ yellow_kg: 2.5, red_kg: 1 }).expect(200);
    assert.equal(body.flavor.yellow_grams, 2500);
    assert.equal(body.flavor.red_grams, 1000);
  });

  test('agregar y dar de baja un sabor', async () => {
    const { body } = await admin.post('/api/admin/flavors').send({ name: 'Durazno', category_id: 4 }).expect(201);
    assert.equal(body.flavor.yellow_grams, 3000);
    assert.equal(body.flavor.red_grams, 1500);
    await admin.post('/api/admin/flavors').send({ name: 'durazno', category_id: 4 }).expect(400);
    await admin.patch(`/api/admin/flavors/${body.flavor.id}`).send({ active: false }).expect(200);
    const cat = await tab.get('/api/tablet/catalog');
    assert.ok(!cat.body.categories.flatMap((c) => c.flavors).some((f) => f.name === 'Durazno'));
  });
});

describe('día operativo', () => {
  test('las ventas hasta las 05:00 son del día anterior', async () => {
    const db = { query };
    assert.equal(await businessDateOf(db, '2026-12-14T03:30:00Z', 5), '2026-12-13'); // 00:30 en Argentina
    assert.equal(await businessDateOf(db, '2026-12-14T07:59:00Z', 5), '2026-12-13'); // 04:59
    assert.equal(await businessDateOf(db, '2026-12-14T08:00:00Z', 5), '2026-12-14'); // 05:00
  });
});

describe('reportes', () => {
  test('últimos 7 días: repeticiones, degustaciones, pesos y pedidos', async () => {
    const { body } = await admin.get('/api/admin/reports?mode=7d').expect(200);
    const pis = body.rows.find((r) => r.flavor === 'Pistacho');
    assert.equal(pis.half_2, 1);
    assert.equal(pis.kg1_3, 1);
    assert.equal(pis.quarter_1, 1); // el anulado no cuenta
    assert.equal(pis.orders, 3);
    assert.equal(pis.sold_grams, 833.333);
    const fru = body.rows.find((r) => r.flavor === 'Frutilla');
    assert.equal(fru.tastings, 2); // vasito + cucharita
    assert.equal(fru.tastings_cup, 1);
    assert.equal(fru.tastings_spoon, 1);
    assert.equal(fru.cuc_2, 1);
    assert.equal(fru.lost_grams, 30); // sin extra en vasos/cucurucho
    assert.equal(body.rows.length, 46); // Durazno dado de baja sin movimientos no aparece
    assert.equal(body.totals.flavor, 'Total');
  });

  test('desde la última carga: cada sabor arranca en su carga', async () => {
    const { body } = await admin.get('/api/admin/reports?mode=since_load').expect(200);
    const mar = body.rows.find((r) => r.flavor === 'Maracuyá');
    assert.equal(mar.stock_start_grams, 5000);
    assert.equal(mar.kg1_1, 4);
    assert.equal(mar.quarter_1, 2);
    assert.equal(mar.stock_end_grams, 50);
    const pis = body.rows.find((r) => r.flavor === 'Pistacho');
    assert.equal(pis.since_label, 'Sin cargas');
  });

  test('fechas a elección y validación', async () => {
    await admin.get('/api/admin/reports?mode=range&from=31/02/2026&to=01/03/2026').expect(400);
    await admin.get('/api/admin/reports?mode=range&from=10/12/2026&to=01/12/2026').expect(400);
    const { body } = await admin.get('/api/admin/reports?mode=range&from=01/01/2020&to=02/01/2020').expect(200);
    assert.equal(body.totals.orders, 0);
  });

  test('el Excel tiene las columnas acordadas', async () => {
    const res = await admin.get('/api/admin/reports.xlsx?mode=30d').buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    assert.match(res.headers['content-disposition'], /adaggio-reporte-ultimos-30-dias/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const ws = wb.getWorksheet('Reporte');
    const headers = ws.getRow(5).values.slice(1);
    assert.deepEqual(headers, [
      'Sabor', 'Desde', 'Stock inicial (kg)', ...REPEAT_COLUMNS.map((c) => c[3]),
      'Degustaciones vasito', 'Degustaciones cucharita', 'Peso vendido (kg)', 'Peso perdido (kg)', 'Cantidad de pedidos totales', 'Stock actual (kg)',
    ]);
    assert.equal(ws.getRow(6).getCell(1).value, 'Dulce de leche');
    assert.equal(ws.getRow(6 + 46).getCell(1).value, 'Total');
    assert.match(String(ws.getCell('A2').value), /\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/);
  });
});

describe('aviso por WhatsApp', () => {
  test('el mensaje lista los sabores en rojo y amarillo', async () => {
    const msg = await buildLowStockMessage(new Date('2026-12-14T02:00:00Z'));
    assert.match(msg.text, /^Adaggio · Stock bajo — 13\/12\/2026 23:00/);
    assert.match(msg.text, /Rojo:\n.*Maracuyá: 0,050 kg/s);
    assert.ok(!msg.list.includes('\n'));
    assert.match(msg.list, /Maracuyá 0,050 kg \(rojo\)/);
  });

  test('sin Twilio configurado no manda, y no se repite en el día', async () => {
    const r1 = await sendWhatsApp('+5491130453310', 'hola');
    assert.equal(r1.skipped, true);
    const a = await runDailyAlert();
    assert.equal(a.sent, false);
    const b = await runDailyAlert();
    assert.equal(b.reason, 'ya enviado hoy');
  });

  test('la configuración no expone la contraseña y valida formatos', async () => {
    await admin.patch('/api/admin/settings').send({ whatsapp_time: '25:00' }).expect(400);
    const { body } = await admin.patch('/api/admin/settings').send({ whatsapp_time: '23:30' }).expect(200);
    assert.equal(body.settings.whatsapp_time, '23:30');
    assert.equal(body.settings.twilio_configured, false);
    assert.ok(!('admin_password_hash' in body.settings));
  });
});

describe('contraseña del admin', () => {
  test('cambiar la contraseña invalida la anterior', async () => {
    await admin.post('/api/admin/password').send({ current: 'clave-de-prueba', next: 'nueva-clave-123' }).expect(200);
    await request(app).post('/api/admin/login').send({ user: 'admin', password: 'clave-de-prueba' }).expect(401);
    await request(app).post('/api/admin/login').send({ user: 'admin', password: 'nueva-clave-123' }).expect(200);
    // la sesión de quien la cambió sigue andando
    await admin.get('/api/admin/me').expect(200);
  });
});
