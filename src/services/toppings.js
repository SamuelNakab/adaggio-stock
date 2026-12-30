import { query, tx } from '../db.js';
import { badRequest, conflict, notFound } from '../errors.js';

const round3 = (n) => Math.round(n * 1000) / 1000;
export const UNIT_LABEL = { u: 'u', g: 'g' };

function checkThresholds(yellow, red) {
  if (red > yellow) throw badRequest('UMBRALES_INVALIDOS', 'El rojo tiene que ser menor o igual que el amarillo');
}

export async function createTopping({ name, unit, yellowQty, redQty }) {
  checkThresholds(yellowQty, redQty);
  const dup = await query('SELECT 1 FROM toppings WHERE lower(name) = lower($1)', [name]);
  if (dup.rowCount) throw badRequest('COMPLEMENTO_EXISTENTE', 'Ya existe un complemento con ese nombre');
  const { rows } = await query(
    `INSERT INTO toppings (name, unit, yellow_qty, red_qty, sort)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(sort),0)+1 FROM toppings)) RETURNING *`,
    [name, unit, round3(yellowQty), round3(redQty)],
  );
  return rows[0];
}

export async function updateTopping(id, patch) {
  const { rows: [cur] } = await query('SELECT * FROM toppings WHERE id = $1', [id]);
  if (!cur) throw notFound('COMPLEMENTO_NO_ENCONTRADO');
  const next = {
    name: patch.name ?? cur.name,
    unit: patch.unit ?? cur.unit,
    yellow_qty: patch.yellowQty ?? cur.yellow_qty,
    red_qty: patch.redQty ?? cur.red_qty,
    active: patch.active ?? cur.active,
  };
  checkThresholds(next.yellow_qty, next.red_qty);
  if (next.unit !== cur.unit) {
    const used = await query('SELECT 1 FROM topping_movements WHERE topping_id = $1 LIMIT 1', [id]);
    if (used.rowCount) throw conflict('UNIDAD_CON_MOVIMIENTOS', 'No se puede cambiar la unidad de un complemento que ya tiene cargas o consumos');
  }
  if (next.name.toLowerCase() !== cur.name.toLowerCase()) {
    const dup = await query('SELECT 1 FROM toppings WHERE lower(name) = lower($1) AND id <> $2', [next.name, id]);
    if (dup.rowCount) throw badRequest('COMPLEMENTO_EXISTENTE', 'Ya existe un complemento con ese nombre');
  }
  const { rows } = await query(
    'UPDATE toppings SET name = $2, unit = $3, yellow_qty = $4, red_qty = $5, active = $6 WHERE id = $1 RETURNING *',
    [id, next.name, next.unit, round3(next.yellow_qty), round3(next.red_qty), next.active],
  );
  return rows[0];
}

async function toppingStock(db, id) {
  const { rows } = await db.query('SELECT COALESCE(SUM(qty),0) AS s FROM topping_movements WHERE topping_id = $1', [id]);
  return Number(rows[0].s);
}

/** Carga de un complemento (desde el panel, entra directo). */
export async function loadTopping({ id, qty, note }) {
  if (!(qty > 0)) throw badRequest('CANTIDAD_INVALIDA', 'La cantidad tiene que ser mayor a 0');
  return tx(async (db) => {
    const { rows: [t] } = await db.query('SELECT id FROM toppings WHERE id = $1 FOR UPDATE', [id]);
    if (!t) throw notFound('COMPLEMENTO_NO_ENCONTRADO');
    await db.query(
      `INSERT INTO topping_movements (topping_id, kind, qty, note, occurred_at) VALUES ($1, 'load', $2, $3, now())`,
      [id, round3(qty), note || null],
    );
    return { id, stock_qty: round3(await toppingStock(db, id)) };
  });
}

/** Recuento: deja el complemento en la cantidad real. */
export async function adjustTopping({ id, realQty, note }) {
  if (!(realQty >= 0)) throw badRequest('CANTIDAD_INVALIDA', 'La cantidad real no puede ser negativa');
  return tx(async (db) => {
    const { rows: [t] } = await db.query('SELECT id, unit FROM toppings WHERE id = $1 FOR UPDATE', [id]);
    if (!t) throw notFound('COMPLEMENTO_NO_ENCONTRADO');
    const before = await toppingStock(db, id);
    const diff = round3(realQty - before);
    if (diff !== 0) {
      await db.query(
        `INSERT INTO topping_movements (topping_id, kind, qty, note, occurred_at) VALUES ($1, 'adjust', $2, $3, now())`,
        [id, diff, note || `Recuento: sistema ${round3(before)} ${t.unit} → real ${round3(realQty)} ${t.unit}`],
      );
    }
    return { id, before_qty: round3(before), real_qty: round3(realQty), diff_qty: diff };
  });
}

/** Últimas cargas y recuentos de complementos. */
export async function recentToppingMovements(limit = 30) {
  const { rows } = await query(
    `SELECT m.id, m.kind, m.qty, m.note, m.occurred_at, t.name AS topping, t.unit
     FROM topping_movements m JOIN toppings t ON t.id = m.topping_id
     WHERE m.kind IN ('load','adjust')
     ORDER BY m.occurred_at DESC, m.id DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

/**
 * Define de qué balde sale un gusto y qué complementos lleva (y cuánto por kg servido).
 * Reglas: la base no puede ser el mismo gusto ni otro gusto con base,
 * y un gusto que es base de otros no puede tener base.
 */
export async function setComposition(flavorId, { baseFlavorId, toppings }) {
  const ids = toppings.map((t) => t.topping_id);
  if (new Set(ids).size !== ids.length) throw badRequest('COMPLEMENTO_REPETIDO', 'Hay complementos repetidos');
  return tx(async (db) => {
    const { rows: [f] } = await db.query('SELECT id, name FROM flavors WHERE id = $1 FOR UPDATE', [flavorId]);
    if (!f) throw notFound('SABOR_NO_ENCONTRADO');
    if (baseFlavorId != null) {
      if (baseFlavorId === flavorId) throw badRequest('BASE_INVALIDA', 'Un gusto no puede ser su propia base');
      const { rows: [b] } = await db.query('SELECT id, base_flavor_id FROM flavors WHERE id = $1', [baseFlavorId]);
      if (!b) throw badRequest('BASE_INVALIDA', 'La base no existe');
      if (b.base_flavor_id) throw badRequest('BASE_INVALIDA', 'La base tiene que ser un gusto con balde propio');
      const kids = await db.query('SELECT 1 FROM flavors WHERE base_flavor_id = $1 LIMIT 1', [flavorId]);
      if (kids.rowCount) throw badRequest('BASE_INVALIDA', `${f.name} es base de otros gustos, no puede salir del balde de otro`);
    }
    if (ids.length) {
      const { rows } = await db.query('SELECT id FROM toppings WHERE id = ANY($1::int[])', [ids]);
      if (rows.length !== ids.length) throw badRequest('COMPLEMENTO_INVALIDO', 'Algún complemento no existe');
    }
    await db.query('UPDATE flavors SET base_flavor_id = $2 WHERE id = $1', [flavorId, baseFlavorId ?? null]);
    await db.query('DELETE FROM flavor_toppings WHERE flavor_id = $1', [flavorId]);
    for (const t of toppings) {
      await db.query('INSERT INTO flavor_toppings (flavor_id, topping_id, qty_per_kg) VALUES ($1, $2, $3)', [flavorId, t.topping_id, round3(t.qty_per_kg)]);
    }
    return { flavor_id: flavorId, base_flavor_id: baseFlavorId ?? null, toppings };
  });
}
