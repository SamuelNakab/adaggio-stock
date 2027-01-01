import { query } from '../db.js';
import { badRequest } from '../errors.js';
import { businessDateOf } from './stock.js';
import { getSettings } from '../settings.js';

/**
 * Estadísticas para la pantalla Visualización.
 * "Vendido" = gramos de venta (kind 'sale') de pedidos no anulados, por día operativo.
 * No incluye el servido extra ni las degustaciones.
 */

export const GROUPS = ['day', 'week', 'month', 'year'];
const MAX_BUCKETS = 400;
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const iso = (d) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));
const dm = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const dmy = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

function addDays(s, n) {
  const d = new Date(`${s}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
}
function bucketEnd(start, group) {
  const d = new Date(`${start}T12:00:00Z`);
  if (group === 'day') return start;
  if (group === 'week') return addDays(start, 6);
  if (group === 'month') { d.setUTCMonth(d.getUTCMonth() + 1, 0); return iso(d); }
  return `${start.slice(0, 4)}-12-31`;
}
/** Etiqueta corta de cada barra. */
export function bucketLabel(start, group) {
  if (group === 'day') return dm(start);
  if (group === 'week') return `Sem. ${dm(start)}`;
  if (group === 'month') return `${MONTHS[Number(start.slice(5, 7)) - 1]} ${start.slice(0, 4)}`;
  return start.slice(0, 4);
}

/** Categorías, sabores y el rango de fechas que tiene datos. */
export async function statsMeta() {
  const settings = await getSettings();
  const today = iso(await businessDateOf({ query }, new Date(), settings.cutoff_hour));
  const { rows: cats } = await query('SELECT id, name, sort FROM categories ORDER BY sort, name');
  const { rows: flavors } = await query(
    `SELECT f.id, f.name, f.category_id, f.active
     FROM flavors f JOIN categories c ON c.id = f.category_id
     ORDER BY c.sort, f.sort, f.name`,
  );
  const { rows: [r] } = await query(
    `SELECT MIN(o.business_date) AS first, MAX(o.business_date) AS last, COUNT(*)::int AS orders
     FROM orders o WHERE o.voided_at IS NULL`,
  );
  return {
    today,
    first_date: r.first ? iso(r.first) : null,
    last_date: r.last ? iso(r.last) : null,
    orders: r.orders,
    categories: cats.map((c) => ({ ...c, flavors: flavors.filter((f) => f.category_id === c.id) })),
  };
}

function checkRange(from, to) {
  if (from > to) throw badRequest('RANGO_INVALIDO', 'La fecha "desde" tiene que ser anterior a la fecha "hasta"');
}

/** Kilos vendidos por sabor en un rango de días operativos (incluye los sabores activos sin ventas). */
export async function salesByFlavor({ from, to }) {
  checkRange(from, to);
  const { rows } = await query(
    `SELECT f.id, f.name, f.active, f.category_id, c.name AS category,
            COALESCE(s.grams, 0) AS grams, COALESCE(s.orders, 0)::int AS orders
     FROM flavors f
     JOIN categories c ON c.id = f.category_id
     LEFT JOIN (
       SELECT m.flavor_id, -SUM(m.grams) AS grams, COUNT(DISTINCT m.order_id) AS orders
       FROM stock_movements m JOIN orders o ON o.id = m.order_id
       WHERE m.kind = 'sale' AND o.voided_at IS NULL AND o.business_date BETWEEN $1::date AND $2::date
       GROUP BY m.flavor_id
     ) s ON s.flavor_id = f.id
     WHERE f.active OR s.grams > 0
     ORDER BY c.sort, f.sort, f.name`,
    [from, to],
  );
  const total = rows.reduce((a, r) => a + Number(r.grams), 0);
  return { from, to, total_grams: Math.round(total * 1000) / 1000, flavors: rows.map((r) => ({ ...r, grams: Number(r.grams) })) };
}

/**
 * Kilos vendidos por período (día, semana, mes o año), con los períodos sin ventas en 0.
 * Filtro opcional: una categoría o un sabor.
 */
export async function salesTimeline({ from, to, group, categoryId = null, flavorId = null }) {
  checkRange(from, to);
  if (!GROUPS.includes(group)) throw badRequest('AGRUPACION_INVALIDA', 'Agrupación inválida');
  const { rows: [{ n }] } = await query(
    `SELECT COUNT(*)::int AS n FROM generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), ('1 ' || $3)::interval)`,
    [from, to, group],
  );
  if (n > MAX_BUCKETS) throw badRequest('DEMASIADOS_PERIODOS', `Son ${n} barras: elegí un rango más corto o agrupá por semana o por mes`);
  const { rows } = await query(
    `WITH b AS (
       SELECT gs::date AS start
       FROM generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), ('1 ' || $3)::interval) gs
     ),
     s AS (
       SELECT date_trunc($3, o.business_date)::date AS start, -SUM(m.grams) AS grams, COUNT(DISTINCT o.id) AS orders
       FROM stock_movements m
       JOIN orders o ON o.id = m.order_id
       JOIN flavors f ON f.id = m.flavor_id
       WHERE m.kind = 'sale' AND o.voided_at IS NULL
         AND o.business_date BETWEEN $1::date AND $2::date
         AND ($4::int IS NULL OR f.category_id = $4)
         AND ($5::int IS NULL OR f.id = $5)
       GROUP BY 1
     )
     SELECT to_char(b.start, 'YYYY-MM-DD') AS start, COALESCE(s.grams, 0) AS grams, COALESCE(s.orders, 0)::int AS orders
     FROM b LEFT JOIN s USING (start) ORDER BY b.start`,
    [from, to, group, categoryId, flavorId],
  );
  const buckets = rows.map((r) => {
    const end = bucketEnd(r.start, group);
    return {
      start: r.start,
      end,
      label: bucketLabel(r.start, group),
      range_label: group === 'day' ? dmy(r.start) : `${dmy(r.start < from ? from : r.start)} al ${dmy(end > to ? to : end)}`,
      grams: Number(r.grams),
      orders: r.orders,
    };
  });
  const total = buckets.reduce((a, b) => a + b.grams, 0);
  return { from, to, group, total_grams: Math.round(total * 1000) / 1000, buckets };
}
