import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resetDb, adminAgent, pairedTablet, flavorId, query, randomUUID } from './helpers.js';
import { closePool } from '../src/db.js';
import { buildLowStockMessage } from '../src/services/alerts.js';

let admin;
let tab;
let SAM, SAMA, DDL, DDLN, CHO, CHOA;
const T = {};

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
  SAM = await flavorId('Sambayón');
  SAMA = await flavorId('Sambayón Adaggio');
  DDL = await flavorId('Dulce de leche');
  DDLN = await flavorId('Dulce de leche c/nuez');
  CHO = await flavorId('Chocolate');
  CHOA = await flavorId('Chocolate con almendras');
  const { rows } = await query('SELECT id, name FROM toppings');
  for (const r of rows) T[r.name] = r.id;
});

after(async () => {
  await closePool();
});

const order = (size, flavors) => tab.post('/api/tablet/orders').send({ id: randomUUID(), size, flavors });
const catalogStatus = async () => {
  const { body } = await tab.get('/api/tablet/catalog').expect(200);
  return Object.fromEntries(body.categories.flatMap((c) => c.flavors).map((f) => [f.name, f.status]));
};
const toppingQty = async (name) => {
  const { rows } = await query('SELECT COALESCE(SUM(qty),0) AS s FROM topping_movements WHERE topping_id = $1', [T[name]]);
  return rows[0].s;
};
async function loadAndApprove(flavor, kg) {
  const { body } = await admin.post('/api/admin/stock-loads').send({ flavor_id: flavor, kg }).expect(201);
  await admin.post(`/api/admin/stock-loads/${body.load.id}/approve`).send({}).expect(200);
  return body.load;
}

describe('gustos con base y complementos', () => {
  test('la migración asocia los tres gustos con su base y sus complementos', async () => {
    const { rows } = await query(
      `SELECT f.name, b.name AS base, array_agg(t.name ORDER BY t.name) AS tops
       FROM flavors f JOIN flavors b ON b.id = f.base_flavor_id
       JOIN flavor_toppings ft ON ft.flavor_id = f.id JOIN toppings t ON t.id = ft.topping_id
       GROUP BY f.name, b.name ORDER BY f.name`,
    );
    assert.deepEqual(rows, [
      { name: 'Chocolate con almendras', base: 'Chocolate', tops: ['Almendras caramelizadas'] },
      { name: 'Dulce de leche c/nuez', base: 'Dulce de leche', tops: ['Nueces'] },
      { name: 'Sambayón Adaggio', base: 'Sambayón', tops: ['Almendras caramelizadas', 'Cerezas'] },
    ]);
  });

  test('se configura el consumo por kg desde el panel', async () => {
    await admin.put(`/api/admin/flavors/${SAMA}/composition`).send({
      base_flavor_id: SAM,
      toppings: [{ topping_id: T.Cerezas, qty_per_kg: 20 }, { topping_id: T['Almendras caramelizadas'], qty_per_kg: 100 }],
    }).expect(200);
    await admin.put(`/api/admin/flavors/${DDLN}/composition`).send({ base_flavor_id: DDL, toppings: [{ topping_id: T.Nueces, qty_per_kg: 30 }] }).expect(200);
  });

  test('un complemento sin cargas no marca nada', async () => {
    await loadAndApprove(SAM, 6);
    const st = await catalogStatus();
    assert.equal(st['Sambayón'], 'ok');
    assert.equal(st['Sambayón Adaggio'], 'ok');
  });

  test('la carga a un gusto con base va al balde de la base', async () => {
    const load = await loadAndApprove(SAMA, 1);
    const { rows } = await query('SELECT flavor_id FROM stock_loads WHERE id = $1', [load.id]);
    assert.equal(rows[0].flavor_id, SAM);
    await admin.post('/api/admin/adjustments').send({ flavor_id: SAM, real_kg: 6 }).expect(201);
  });

  test('vender Sambayón Adaggio descuenta del balde de Sambayón y descuenta los complementos', async () => {
    await admin.post(`/api/admin/toppings/${T.Cerezas}/load`).send({ qty: 100 }).expect(201);
    await admin.post(`/api/admin/toppings/${T['Almendras caramelizadas']}/load`).send({ qty: 1000 }).expect(201);
    await order('kg_half', [SAMA]).expect(201); // 500 g + 30 g de servido extra
    const { body } = await admin.get('/api/admin/stock').expect(200);
    const sam = body.flavors.find((f) => f.id === SAM);
    const sama = body.flavors.find((f) => f.id === SAMA);
    assert.equal(sam.stock_grams, 5470);
    assert.equal(sama.stock_grams, 5470);
    assert.equal(sama.base_flavor, 'Sambayón');
    assert.equal(await toppingQty('Cerezas'), 89.4); // 20 por kg × 0,53 kg
    assert.equal(await toppingQty('Almendras caramelizadas'), 947);
  });

  test('si se terminan las cerezas, solo Sambayón Adaggio se pone en amarillo', async () => {
    await admin.post(`/api/admin/toppings/${T.Cerezas}/adjust`).send({ real_qty: 5 }).expect(201);
    const st = await catalogStatus();
    assert.equal(st['Sambayón'], 'ok');
    assert.equal(st['Sambayón Adaggio'], 'yellow');
  });

  test('si se repone la cereza pero baja el sambayón, los dos en amarillo', async () => {
    await admin.post(`/api/admin/toppings/${T.Cerezas}/load`).send({ qty: 60 }).expect(201);
    await admin.post('/api/admin/adjustments').send({ flavor_id: SAMA, real_kg: 2.5 }).expect(201); // el ajuste va al balde
    const st = await catalogStatus();
    assert.equal(st['Sambayón'], 'yellow');
    assert.equal(st['Sambayón Adaggio'], 'yellow');
  });

  test('si queda muy poco sambayón, los dos en rojo', async () => {
    await admin.post('/api/admin/adjustments').send({ flavor_id: SAM, real_kg: 1 }).expect(201);
    const st = await catalogStatus();
    assert.equal(st['Sambayón'], 'red');
    assert.equal(st['Sambayón Adaggio'], 'red');
  });

  test('las nueces marcan Dulce de leche c/nuez y no al Dulce de leche', async () => {
    await loadAndApprove(DDL, 6);
    await admin.post(`/api/admin/toppings/${T.Nueces}/load`).send({ qty: 30 }).expect(201);
    await order('kg1', [DDLN]).expect(201); // 1060 g × 30 por kg = 31,8 nueces → queda en -1,8
    const st = await catalogStatus();
    assert.equal(st['Dulce de leche'], 'ok');
    assert.equal(st['Dulce de leche c/nuez'], 'red');
  });

  test('anular un pedido devuelve los complementos', async () => {
    const before = await toppingQty('Nueces');
    const { body } = await order('kg_quarter', [DDLN]).expect(201);
    assert.ok((await toppingQty('Nueces')) < before);
    await tab.post(`/api/tablet/orders/${body.id}/void`).expect(200);
    assert.equal(await toppingQty('Nueces'), before);
  });

  test('el aviso por WhatsApp dice qué complemento falta', async () => {
    const msg = await buildLowStockMessage();
    assert.match(msg.text, /Dulce de leche c\/nuez: 4,940 kg · poco: nueces -1,8 u/);
    assert.match(msg.text, /Complementos:\n• Nueces: -1,8 u \(rojo\)/);
  });

  test('reglas de base: ni ella misma ni encadenada', async () => {
    await admin.put(`/api/admin/flavors/${CHOA}/composition`).send({ base_flavor_id: CHOA, toppings: [] }).expect(400);
    await admin.put(`/api/admin/flavors/${CHOA}/composition`).send({ base_flavor_id: SAMA, toppings: [] }).expect(400);
    await admin.put(`/api/admin/flavors/${SAM}/composition`).send({ base_flavor_id: CHO, toppings: [] }).expect(400);
  });

  test('alta y edición de complementos', async () => {
    const { body } = await admin.post('/api/admin/toppings').send({ name: 'Pistachos', unit: 'g', yellow_qty: 200, red_qty: 50 }).expect(201);
    await admin.patch(`/api/admin/toppings/${body.topping.id}`).send({ red_qty: 300 }).expect(400);
    await admin.patch(`/api/admin/toppings/${body.topping.id}`).send({ yellow_qty: 400 }).expect(200);
    await admin.patch(`/api/admin/toppings/${T.Cerezas}`).send({ unit: 'g' }).expect(409);
    const { body: list } = await admin.get('/api/admin/toppings').expect(200);
    assert.equal(list.toppings.find((t) => t.name === 'Pistachos').yellow_qty, 400);
  });
});
