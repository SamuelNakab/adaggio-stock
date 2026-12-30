import { randomUUID } from 'node:crypto';
import { query, tx } from '../db.js';
import { getSettings } from '../settings.js';
import { TZ } from '../time.js';
import { badRequest, conflict, notFound } from '../errors.js';
import { displayAt, isInDisplay } from './display.js';

const round3 = (n) => Math.round(n * 1000) / 1000;

/** Fecha operativa (YYYY-MM-DD) de un instante, con el corte de las X hs. */
export async function businessDateOf(db, ts, cutoffHour) {
  const { rows } = await db.query(
    `SELECT ((($1::timestamptz) AT TIME ZONE '${TZ}') - make_interval(hours => $2::int))::date AS d`,
    [ts, cutoffHour],
  );
  return rows[0].d;
}

/** Inicio (timestamptz) de una fecha operativa. */
export async function businessDayStart(db, isoDate, cutoffHour) {
  const { rows } = await db.query(
    `SELECT (($1::date)::timestamp + make_interval(hours => $2::int)) AT TIME ZONE '${TZ}' AS t`,
    [isoDate, cutoffHour],
  );
  return rows[0].t;
}

/** Color de un sabor según su stock y la referencia (stock después de la última carga). */
/**
 * Color de un sabor según los kg que le quedan: rojo si queda el umbral rojo o menos,
 * amarillo si queda el umbral amarillo o menos. Stock negativo, siempre rojo.
 * Un sabor que nunca tuvo una carga aprobada no se marca (salvo que esté en negativo).
 */
export function flavorStatus(stockGrams, hasLoad, yellowGrams, redGrams) {
  if (stockGrams < 0) return 'red';
  if (!hasLoad) return 'ok';
  if (stockGrams <= redGrams) return 'red';
  if (stockGrams <= yellowGrams) return 'yellow';
  return 'ok';
}

const STATUS_RANK = { ok: 0, yellow: 1, red: 2 };
const worst = (...st) => st.reduce((a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a), 'ok');

/** Color de un complemento: igual que un sabor, pero en sus unidades (u o g). */
export function toppingStatus(stockQty, hasLoad, yellowQty, redQty) {
  return flavorStatus(Number(stockQty), hasLoad, Number(yellowQty), Number(redQty));
}

/** Stock actual de los complementos, con estado. */
export async function toppingOverview(db = { query }, { onlyActive = false } = {}) {
  const { rows } = await db.query(
    `SELECT t.id, t.name, t.unit, t.yellow_qty, t.red_qty, t.active, t.sort,
            COALESCE(SUM(m.qty), 0) AS stock_qty,
            BOOL_OR(m.kind IN ('load','adjust')) AS has_load,
            MAX(m.occurred_at) FILTER (WHERE m.kind = 'load') AS last_load_at
     FROM toppings t LEFT JOIN topping_movements m ON m.topping_id = t.id
     ${onlyActive ? 'WHERE t.active' : ''}
     GROUP BY t.id ORDER BY t.sort, t.name`,
  );
  return rows.map((t) => ({
    ...t,
    yellow_qty: Number(t.yellow_qty),
    red_qty: Number(t.red_qty),
    stock_qty: round3(Number(t.stock_qty)),
    has_load: Boolean(t.has_load),
    status: toppingStatus(t.stock_qty, Boolean(t.has_load), t.yellow_qty, t.red_qty),
  }));
}

/**
 * Stock actual de todos los sabores, con estado.
 * Un gusto con base (ej. Sambayón Adaggio) comparte el balde de la base (Sambayón):
 * el stock del balde es la suma de los movimientos de la base y de todos sus gustos derivados.
 * El gusto derivado se marca con el peor color entre el balde y sus complementos.
 */
export async function stockOverview(db = { query }, { onlyActive = false } = {}) {
  const { rows } = await db.query(
    `SELECT f.id, f.name, f.active, f.sort, f.yellow_grams, f.red_grams, f.reference_grams, f.base_flavor_id,
            c.id AS category_id, c.name AS category, c.sort AS category_sort,
            COALESCE(SUM(m.grams), 0) AS own_grams,
            (SELECT MAX(l.created_at) FROM stock_loads l WHERE l.flavor_id = f.id AND l.status = 'approved') AS last_load_at
     FROM flavors f
     JOIN categories c ON c.id = f.category_id
     LEFT JOIN stock_movements m ON m.flavor_id = f.id
     GROUP BY f.id, c.id
     ORDER BY c.sort, f.sort, f.name`,
  );
  const toppings = new Map((await toppingOverview(db)).map((t) => [t.id, t]));
  const { rows: links } = await db.query('SELECT flavor_id, topping_id, qty_per_kg FROM flavor_toppings ORDER BY topping_id');

  const byId = new Map(rows.map((r) => [r.id, r]));
  const rootOf = (r) => (r.base_flavor_id && byId.has(r.base_flavor_id) ? r.base_flavor_id : r.id);
  const pool = new Map();
  for (const r of rows) {
    const k = rootOf(r);
    const p = pool.get(k) || { grams: 0, hasLoad: false, lastLoad: null };
    p.grams += Number(r.own_grams);
    p.hasLoad ||= r.reference_grams != null;
    if (r.last_load_at && (!p.lastLoad || r.last_load_at > p.lastLoad)) p.lastLoad = r.last_load_at;
    pool.set(k, p);
  }
  const linksOf = new Map();
  for (const l of links) {
    const t = toppings.get(l.topping_id);
    if (!t) continue;
    if (!linksOf.has(l.flavor_id)) linksOf.set(l.flavor_id, []);
    linksOf.get(l.flavor_id).push({
      id: t.id, name: t.name, unit: t.unit, qty_per_kg: Number(l.qty_per_kg), active: t.active,
      stock_qty: t.stock_qty, status: t.active ? t.status : 'ok',
    });
  }

  const out = rows.map((r) => {
    const rootId = rootOf(r);
    const root = byId.get(rootId);
    const p = pool.get(rootId);
    const stock = round3(p.grams);
    const bucketStatus = flavorStatus(stock, p.hasLoad, Number(root.yellow_grams), Number(root.red_grams));
    const tops = linksOf.get(r.id) || [];
    const status = worst(bucketStatus, ...tops.map((t) => t.status));
    // Por qué está marcado: el balde, algún complemento o ambos.
    const reasons = [];
    if (bucketStatus !== 'ok') reasons.push({ kind: 'base', name: root.name, status: bucketStatus });
    for (const t of tops) if (t.status !== 'ok') reasons.push({ kind: 'topping', name: t.name, status: t.status, stock_qty: t.stock_qty, unit: t.unit });
    return {
      id: r.id,
      name: r.name,
      active: r.active,
      sort: r.sort,
      category_id: r.category_id,
      category: r.category,
      category_sort: r.category_sort,
      yellow_grams: Number(r.yellow_grams),
      red_grams: Number(r.red_grams),
      reference_grams: r.reference_grams,
      base_flavor_id: rootId !== r.id ? rootId : null,
      base_flavor: rootId !== r.id ? root.name : null,
      // Umbrales que se usan para el color: los del balde (la base si tiene).
      stock_yellow_grams: Number(root.yellow_grams),
      stock_red_grams: Number(root.red_grams),
      own_grams: round3(Number(r.own_grams)),
      stock_grams: stock,
      last_load_at: p.lastLoad,
      toppings: tops,
      bucket_status: bucketStatus,
      reasons,
      status,
    };
  });
  return onlyActive ? out.filter((f) => f.active) : out;
}

/** Ids del balde de un sabor: la base (o él mismo) y todos los gustos que salen de ella. */
async function bucketOf(db, flavorId) {
  const { rows: [f] } = await db.query('SELECT id, COALESCE(base_flavor_id, id) AS root FROM flavors WHERE id = $1', [flavorId]);
  if (!f) return null;
  const { rows } = await db.query('SELECT id FROM flavors WHERE id = $1 OR base_flavor_id = $1', [f.root]);
  return { root: f.root, ids: rows.map((x) => x.id) };
}

async function stockOf(db, flavorId) {
  const b = await bucketOf(db, flavorId);
  const { rows } = await db.query('SELECT COALESCE(SUM(grams),0) AS s FROM stock_movements WHERE flavor_id = ANY($1::int[])', [b.ids]);
  return Number(rows[0].s);
}

/** Acepta la hora de la tablet si es razonable (hasta 3 días atrás y 5 min adelante); si no, usa la del servidor. */
function pickOccurredAt(clientTs) {
  const now = Date.now();
  if (clientTs) {
    const t = new Date(clientTs).getTime();
    if (Number.isFinite(t) && t <= now + 5 * 60e3 && t >= now - 3 * 24 * 3600e3) return new Date(t);
  }
  return new Date(now);
}

/**
 * Registra un pedido. Idempotente por id: si ya existe, devuelve el existente.
 * Reparte los gramos y el servido extra en partes iguales entre los sabores.
 */
export async function createOrder({ id, deviceId = null, sizeCode, flavorIds, occurredAt }) {
  if (!Array.isArray(flavorIds) || flavorIds.length === 0) throw badRequest('SIN_SABORES', 'Elegí al menos un sabor');
  if (new Set(flavorIds).size !== flavorIds.length) throw badRequest('SABOR_REPETIDO', 'Hay sabores repetidos');
  return tx(async (db) => {
    const { rows: [size] } = await db.query('SELECT * FROM sizes WHERE code = $1', [sizeCode]);
    if (!size) throw badRequest('TAMANO_INVALIDO', 'Tamaño inválido');
    if (flavorIds.length > size.max_flavors) throw badRequest('DEMASIADOS_SABORES', `${size.label} lleva hasta ${size.max_flavors} sabores`);

    const { rows: flavors } = await db.query('SELECT id, name, active FROM flavors WHERE id = ANY($1::int[])', [flavorIds]);
    if (flavors.length !== flavorIds.length) throw badRequest('SABOR_INVALIDO', 'Algún sabor no existe');

    const settings = await getSettings(db);
    const when = pickOccurredAt(occurredAt);
    const bdate = await businessDateOf(db, when, settings.cutoff_hour);

    const ins = await db.query(
      `INSERT INTO orders (id, device_id, size_code, flavor_count, occurred_at, business_date)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
      [id, deviceId, sizeCode, flavorIds.length, when, bdate],
    );
    if (ins.rowCount === 0) return { id, duplicate: true };
    // Vitrina a la hora real del pedido (sirve también para pedidos que llegan tarde desde la cola sin conexión).
    const snapshot = await displayAt(db, when);
    const displayList = snapshot.map((s) => s.label ?? null);
    const nameOf = new Map(flavors.map((f) => [f.id, f.name]));
    const n = flavorIds.length;
    // Complementos que se descuentan por kg servido de cada gusto.
    const { rows: links } = await db.query(
      `SELECT ft.flavor_id, ft.topping_id, ft.qty_per_kg FROM flavor_toppings ft
       JOIN toppings t ON t.id = ft.topping_id
       WHERE ft.flavor_id = ANY($1::int[]) AND ft.qty_per_kg > 0`,
      [flavorIds],
    );
    for (let i = 0; i < n; i++) {
      const fid = flavorIds[i];
      await db.query(
        'INSERT INTO order_flavors (order_id, flavor_id, position, in_display, display_flavors) VALUES ($1, $2, $3, $4, $5)',
        [id, fid, i + 1, isInDisplay(snapshot, fid, nameOf.get(fid)), displayList],
      );
      if (size.is_tasting) {
        await db.query(
          `INSERT INTO stock_movements (flavor_id, kind, grams, order_id, occurred_at) VALUES ($1, 'tasting', $2, $3, $4)`,
          [fid, -round3(size.grams / n), id, when],
        );
      } else {
        await db.query(
          `INSERT INTO stock_movements (flavor_id, kind, grams, order_id, occurred_at) VALUES ($1, 'sale', $2, $3, $4)`,
          [fid, -round3(size.grams / n), id, when],
        );
        if (size.extra_grams > 0) {
          await db.query(
            `INSERT INTO stock_movements (flavor_id, kind, grams, order_id, occurred_at) VALUES ($1, 'extra', $2, $3, $4)`,
            [fid, -round3(size.extra_grams / n), id, when],
          );
        }
      }
      const servedGrams = (Number(size.grams) + (size.is_tasting ? 0 : Number(size.extra_grams))) / n;
      for (const l of links.filter((x) => x.flavor_id === fid)) {
        const used = round3((Number(l.qty_per_kg) * servedGrams) / 1000);
        if (used > 0) {
          await db.query(
            `INSERT INTO topping_movements (topping_id, kind, qty, order_id, occurred_at) VALUES ($1, 'use', $2, $3, $4)`,
            [l.topping_id, -used, id, when],
          );
        }
      }
    }
    return { id, duplicate: false, business_date: bdate };
  });
}

/** Último pedido (no anulado) de una tablet. */
export async function lastOrder(deviceId, db = { query }) {
  const { rows } = await db.query(
    `SELECT o.id, o.size_code, s.label AS size_label, o.occurred_at,
            array_agg(f.name ORDER BY of.position) AS flavors
     FROM orders o
     JOIN sizes s ON s.code = o.size_code
     JOIN order_flavors of ON of.order_id = o.id
     JOIN flavors f ON f.id = of.flavor_id
     WHERE o.device_id = $1 AND o.voided_at IS NULL
     GROUP BY o.id, s.label
     ORDER BY o.occurred_at DESC, o.received_at DESC
     LIMIT 1`,
    [deviceId],
  );
  return rows[0] || null;
}

/** Anula el último pedido de la tablet (solo ese, y solo dentro de las 24 hs). */
export async function voidLastOrder(deviceId, orderId) {
  return tx(async (db) => {
    const last = await lastOrder(deviceId, db);
    if (!last || last.id !== orderId) throw conflict('NO_ES_EL_ULTIMO', 'Solo se puede anular el último pedido');
    if (Date.now() - new Date(last.occurred_at).getTime() > 24 * 3600e3) throw conflict('PEDIDO_VIEJO', 'El pedido tiene más de 24 horas');
    await db.query('DELETE FROM stock_movements WHERE order_id = $1', [orderId]);
    await db.query('DELETE FROM topping_movements WHERE order_id = $1', [orderId]);
    await db.query('UPDATE orders SET voided_at = now() WHERE id = $1', [orderId]);
    return { id: orderId, voided: true };
  });
}

/** Anula cualquier pedido desde el panel. */
export async function voidOrderAdmin(orderId) {
  return tx(async (db) => {
    const { rows: [o] } = await db.query('SELECT id, voided_at FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
    if (!o) throw notFound('PEDIDO_NO_ENCONTRADO');
    if (o.voided_at) return { id: orderId, voided: true };
    await db.query('DELETE FROM stock_movements WHERE order_id = $1', [orderId]);
    await db.query('DELETE FROM topping_movements WHERE order_id = $1', [orderId]);
    await db.query('UPDATE orders SET voided_at = now() WHERE id = $1', [orderId]);
    return { id: orderId, voided: true };
  });
}

/** Carga de stock (queda pendiente hasta que el admin la valida). Idempotente por id. */
export async function createLoad({ id = randomUUID(), flavorId, grams, source, deviceId = null }) {
  if (!(grams > 0)) throw badRequest('KG_INVALIDOS', 'La cantidad tiene que ser mayor a 0');
  const { rows: [f] } = await query('SELECT id, COALESCE(base_flavor_id, id) AS root FROM flavors WHERE id = $1', [flavorId]);
  if (!f) throw badRequest('SABOR_INVALIDO', 'El sabor no existe');
  // Un gusto con base no tiene balde propio: la carga va al balde de la base.
  flavorId = f.root;
  const { rows } = await query(
    `INSERT INTO stock_loads (id, flavor_id, grams, source, device_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO NOTHING RETURNING *`,
    [id, flavorId, round3(grams), source, deviceId],
  );
  if (rows[0]) return rows[0];
  const again = await query('SELECT * FROM stock_loads WHERE id = $1', [id]);
  return again.rows[0];
}

export async function listLoads({ status, limit = 100 } = {}) {
  const params = [];
  let where = '';
  if (status) {
    params.push(status);
    where = 'WHERE l.status = $1';
  }
  params.push(limit);
  const { rows } = await query(
    `SELECT l.*, f.name AS flavor, d.name AS device
     FROM stock_loads l JOIN flavors f ON f.id = l.flavor_id LEFT JOIN devices d ON d.id = l.device_id
     ${where}
     ORDER BY l.created_at DESC LIMIT $${params.length}`,
    params,
  );
  return rows;
}

/** Aprueba una carga (opcionalmente corrigiendo los gramos). Actualiza la referencia del sabor. */
export async function approveLoad(id, correctedGrams) {
  return tx(async (db) => {
    const { rows: [l] } = await db.query('SELECT * FROM stock_loads WHERE id = $1 FOR UPDATE', [id]);
    if (!l) throw notFound('CARGA_NO_ENCONTRADA');
    if (l.status !== 'pending') throw conflict('CARGA_YA_DECIDIDA', 'La carga ya fue aprobada o rechazada');
    const grams = correctedGrams != null ? round3(correctedGrams) : l.grams;
    if (!(grams > 0)) throw badRequest('KG_INVALIDOS', 'La cantidad tiene que ser mayor a 0');
    await db.query(`UPDATE stock_loads SET status = 'approved', approved_grams = $2, decided_at = now() WHERE id = $1`, [id, grams]);
    await db.query(
      `INSERT INTO stock_movements (flavor_id, kind, grams, load_id, occurred_at) VALUES ($1, 'load', $2, $3, $4)`,
      [l.flavor_id, grams, id, l.created_at],
    );
    const stock = await stockOf(db, l.flavor_id);
    await db.query('UPDATE flavors SET reference_grams = $2 WHERE id = $1', [l.flavor_id, stock > 0 ? stock : grams]);
    return { id, status: 'approved', approved_grams: grams, stock_grams: round3(stock) };
  });
}

export async function rejectLoad(id) {
  const { rows } = await query(
    `UPDATE stock_loads SET status = 'rejected', decided_at = now() WHERE id = $1 AND status = 'pending' RETURNING id`,
    [id],
  );
  if (!rows[0]) {
    const ex = await query('SELECT status FROM stock_loads WHERE id = $1', [id]);
    if (!ex.rows[0]) throw notFound('CARGA_NO_ENCONTRADA');
    throw conflict('CARGA_YA_DECIDIDA', 'La carga ya fue aprobada o rechazada');
  }
  return { id, status: 'rejected' };
}

/** Merma en gramos (va a peso perdido). */
export async function addWaste({ flavorId, grams, reason, occurredAt }) {
  if (!(grams > 0)) throw badRequest('GRAMOS_INVALIDOS', 'Los gramos tienen que ser mayores a 0');
  const { rows: [f] } = await query('SELECT id, COALESCE(base_flavor_id, id) AS root FROM flavors WHERE id = $1', [flavorId]);
  if (!f) throw badRequest('SABOR_INVALIDO', 'El sabor no existe');
  flavorId = f.root;
  const when = occurredAt ? new Date(occurredAt) : new Date();
  const { rows } = await query(
    `INSERT INTO stock_movements (flavor_id, kind, grams, note, occurred_at) VALUES ($1, 'waste', $2, $3, $4) RETURNING id`,
    [flavorId, -round3(grams), reason || null, when],
  );
  return { id: rows[0].id };
}

/** Ajuste por recuento: deja el stock en el valor real; la diferencia va a peso perdido. */
export async function adjustStock({ flavorId, realGrams, note }) {
  if (!(realGrams >= 0)) throw badRequest('GRAMOS_INVALIDOS', 'El stock real no puede ser negativo');
  return tx(async (db) => {
    const { rows: [f] } = await db.query('SELECT id, COALESCE(base_flavor_id, id) AS root FROM flavors WHERE id = $1', [flavorId]);
    if (!f) throw badRequest('SABOR_INVALIDO', 'El sabor no existe');
    flavorId = f.root;
    await db.query('SELECT id FROM flavors WHERE id = $1 FOR UPDATE', [flavorId]);
    const before = await stockOf(db, flavorId);
    const diff = round3(realGrams - before);
    if (diff !== 0) {
      await db.query(
        `INSERT INTO stock_movements (flavor_id, kind, grams, note, occurred_at) VALUES ($1, 'adjust', $2, $3, now())`,
        [flavorId, diff, note || `Recuento: sistema ${round3(before)} g → real ${round3(realGrams)} g`],
      );
    }
    return { flavor_id: flavorId, before_grams: round3(before), real_grams: round3(realGrams), diff_grams: diff };
  });
}

/** Últimos movimientos manuales y cargas, para el panel. */
export async function recentMovements(limit = 50) {
  const { rows } = await query(
    `SELECT m.id, m.kind, m.grams, m.note, m.occurred_at, f.name AS flavor
     FROM stock_movements m JOIN flavors f ON f.id = m.flavor_id
     WHERE m.kind IN ('load','waste','adjust')
     ORDER BY m.occurred_at DESC, m.id DESC LIMIT $1`,
    [limit],
  );
  return rows;
}
