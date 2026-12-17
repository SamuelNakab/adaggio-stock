import { query } from '../db.js';
import { getSettings } from '../settings.js';
import { businessDateOf, businessDayStart } from './stock.js';
import { fmtDate, fmtDateTime, parseDate } from '../time.js';
import { badRequest } from '../errors.js';

/** Columnas de repeticiones: [clave, tamaño, cantidad de sabores, encabezado del Excel]. */
export const REPEAT_COLUMNS = [
  ['kg1_1', 'kg1', 1, 'Repeticiones en 1 kg entre un sabor'],
  ['kg1_2', 'kg1', 2, 'Repeticiones en 1 kg entre dos sabores'],
  ['kg1_3', 'kg1', 3, 'Repeticiones en 1 kg entre tres sabores'],
  ['kg1_4', 'kg1', 4, 'Repeticiones en 1 kg entre cuatro sabores'],
  ['half_1', 'kg_half', 1, 'Repeticiones en 1/2 kg entre un sabor'],
  ['half_2', 'kg_half', 2, 'Repeticiones en 1/2 kg entre dos sabores'],
  ['half_3', 'kg_half', 3, 'Repeticiones en 1/2 kg entre tres sabores'],
  ['quarter_1', 'kg_quarter', 1, 'Repeticiones en 1/4 kg entre un sabor'],
  ['quarter_2', 'kg_quarter', 2, 'Repeticiones en 1/4 kg entre dos sabores'],
  ['quarter_3', 'kg_quarter', 3, 'Repeticiones en 1/4 kg entre tres sabores'],
  ['cuc_1', 'cucurucho', 1, 'Repeticiones en cucurucho solo'],
  ['cuc_2', 'cucurucho', 2, 'Repeticiones en cucurucho entre dos sabores'],
  ['vg_1', 'vaso_grande', 1, 'Repeticiones en vaso grande entre un sabor'],
  ['vg_2', 'vaso_grande', 2, 'Repeticiones en vaso grande entre dos sabores'],
  ['vc_1', 'vaso_chico', 1, 'Repeticiones en vaso chico entre un sabor'],
  ['vc_2', 'vaso_chico', 2, 'Repeticiones en vaso chico entre dos sabores'],
];

export const MODES = ['7d', '30d', 'since_load', 'range'];

/** Resuelve el período pedido en instantes de inicio y fin. */
async function resolvePeriod({ mode, from, to }) {
  const settings = await getSettings();
  const cutoff = settings.cutoff_hour;
  const now = new Date();
  if (mode === 'since_load') {
    return { mode, label: 'Desde la última carga de cada sabor', start: null, end: now };
  }
  let d1, d2;
  const today = await businessDateOf({ query }, now, cutoff);
  if (mode === '7d' || mode === '30d') {
    const days = mode === '7d' ? 7 : 30;
    d2 = today;
    const { rows } = await query('SELECT ($1::date - $2::int) AS d', [today, days - 1]);
    d1 = rows[0].d;
  } else if (mode === 'range') {
    d1 = parseDate(from);
    d2 = parseDate(to);
    if (!d1 || !d2) throw badRequest('FECHAS_INVALIDAS', 'Fechas inválidas (usá dd/mm/aaaa)');
    if (d1 > d2) throw badRequest('FECHAS_INVALIDAS', 'La fecha "desde" es posterior a "hasta"');
  } else {
    throw badRequest('MODO_INVALIDO', 'Período inválido');
  }
  const start = await businessDayStart({ query }, d1, cutoff);
  const { rows } = await query('SELECT ($1::date + 1) AS d', [d2]);
  let end = await businessDayStart({ query }, rows[0].d, cutoff);
  if (end > now) end = now;
  const label = mode === '7d' ? 'Últimos 7 días' : mode === '30d' ? 'Últimos 30 días' : `Del ${fmtDate(d1)} al ${fmtDate(d2)}`;
  return { mode, label, start, end, fromDate: d1, toDate: d2 };
}

/**
 * Arma el reporte por sabor. Todas las cantidades de peso salen en gramos.
 * En el modo "desde la última carga", cada sabor arranca en su propia carga
 * (incluida en el stock inicial).
 */
export async function buildReport(params) {
  const period = await resolvePeriod(params);
  const sinceLoad = period.mode === 'since_load';

  const boundsSql = sinceLoad
    ? `SELECT f.id AS flavor_id,
              COALESCE((SELECT MAX(m.occurred_at) FROM stock_movements m WHERE m.flavor_id = f.id AND m.kind = 'load'), '-infinity'::timestamptz) AS s,
              $1::timestamptz AS e
       FROM flavors f`
    : `SELECT f.id AS flavor_id, $2::timestamptz AS s, $1::timestamptz AS e FROM flavors f`;
  const params2 = sinceLoad ? [period.end] : [period.end, period.start];
  // En "desde la última carga" la carga misma cuenta en el stock inicial.
  const inPeriod = (col) => (sinceLoad ? `${col} > b.s AND ${col} < b.e` : `${col} >= b.s AND ${col} < b.e`);
  const beforePeriod = (col) => (sinceLoad ? `${col} <= b.s` : `${col} < b.s`);

  const { rows: flavorRows } = await query(
    `WITH b AS (${boundsSql})
     SELECT f.id, f.name, f.active, c.sort AS csort, f.sort AS fsort, b.s, b.e,
       COALESCE(SUM(m.grams) FILTER (WHERE ${beforePeriod('m.occurred_at')}), 0) AS stock_start,
       COALESCE(SUM(m.grams) FILTER (WHERE m.occurred_at < b.e), 0) AS stock_end,
       COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'sale' AND ${inPeriod('m.occurred_at')}), 0) AS sold,
       COALESCE(-SUM(m.grams) FILTER (WHERE m.kind IN ('extra','tasting','waste','adjust') AND ${inPeriod('m.occurred_at')}), 0) AS lost,
       COUNT(m.id) FILTER (WHERE ${inPeriod('m.occurred_at')}) AS movements
     FROM flavors f
     JOIN categories c ON c.id = f.category_id
     JOIN b ON b.flavor_id = f.id
     LEFT JOIN stock_movements m ON m.flavor_id = f.id
     GROUP BY f.id, c.sort, b.s, b.e
     ORDER BY c.sort, f.sort, f.name`,
    params2,
  );

  const { rows: countRows } = await query(
    `WITH b AS (${boundsSql})
     SELECT ofl.flavor_id, o.size_code, o.flavor_count, COUNT(*) AS n
     FROM orders o
     JOIN order_flavors ofl ON ofl.order_id = o.id
     JOIN b ON b.flavor_id = ofl.flavor_id
     WHERE o.voided_at IS NULL AND ${inPeriod('o.occurred_at')}
     GROUP BY ofl.flavor_id, o.size_code, o.flavor_count`,
    params2,
  );
  // Vitrina: pedidos (sin degustaciones) y gramos vendidos, en vitrina o fuera.
  const { rows: displayRows } = await query(
    `WITH b AS (${boundsSql})
     SELECT ofl.flavor_id,
            COUNT(*) FILTER (WHERE ofl.in_display) AS in_orders,
            COUNT(*) FILTER (WHERE NOT ofl.in_display) AS out_orders,
            COALESCE(SUM(sm.sold) FILTER (WHERE ofl.in_display), 0) AS in_grams,
            COALESCE(SUM(sm.sold) FILTER (WHERE NOT ofl.in_display), 0) AS out_grams
     FROM orders o
     JOIN sizes sz ON sz.code = o.size_code AND NOT sz.is_tasting
     JOIN order_flavors ofl ON ofl.order_id = o.id
     JOIN b ON b.flavor_id = ofl.flavor_id
     LEFT JOIN LATERAL (
       SELECT -SUM(m.grams) AS sold FROM stock_movements m
       WHERE m.order_id = o.id AND m.flavor_id = ofl.flavor_id AND m.kind = 'sale'
     ) sm ON true
     WHERE o.voided_at IS NULL AND ${inPeriod('o.occurred_at')}
     GROUP BY ofl.flavor_id`,
    params2,
  );
  const disp = new Map(displayRows.map((r) => [r.flavor_id, r]));

  const counts = new Map();
  for (const r of countRows) counts.set(`${r.flavor_id}|${r.size_code}|${r.flavor_count}`, r.n);
  const get = (fid, size, n) => counts.get(`${fid}|${size}|${n}`) || 0;

  const rows = [];
  for (const f of flavorRows) {
    if (!f.active && f.movements === 0) continue; // sabores dados de baja sin movimiento en el período
    const repeats = {};
    let orders = 0;
    for (const [key, size, n] of REPEAT_COLUMNS) {
      repeats[key] = get(f.id, size, n);
      orders += repeats[key];
    }
    const hasStart = f.s instanceof Date && Number.isFinite(f.s.getTime());
    rows.push({
      flavor_id: f.id,
      flavor: f.name,
      since: hasStart ? f.s : null,
      since_label: hasStart ? fmtDateTime(f.s) : 'Sin cargas',
      stock_start_grams: round3(f.stock_start),
      ...repeats,
      tastings: get(f.id, 'degustacion', 1),
      sold_grams: round3(f.sold),
      lost_grams: round3(f.lost),
      orders,
      stock_end_grams: round3(f.stock_end),
      display_in_orders: disp.get(f.id)?.in_orders || 0,
      display_out_orders: disp.get(f.id)?.out_orders || 0,
      display_in_sold_grams: round3(disp.get(f.id)?.in_grams || 0),
      display_out_sold_grams: round3(disp.get(f.id)?.out_grams || 0),
    });
  }

  const totals = {
    flavor: 'Total', stock_start_grams: 0, tastings: 0, sold_grams: 0, lost_grams: 0, orders: 0, stock_end_grams: 0,
    display_in_orders: 0, display_out_orders: 0, display_in_sold_grams: 0, display_out_sold_grams: 0,
  };
  for (const [key] of REPEAT_COLUMNS) totals[key] = 0;
  for (const r of rows) {
    for (const k of Object.keys(totals)) if (k !== 'flavor') totals[k] += r[k];
  }
  for (const k of ['stock_start_grams', 'sold_grams', 'lost_grams', 'stock_end_grams', 'display_in_sold_grams', 'display_out_sold_grams']) totals[k] = round3(totals[k]);

  let detail;
  if (params.withDetail) {
    const { rows: det } = await query(
      `WITH b AS (${boundsSql})
       SELECT o.id AS order_id, o.occurred_at, sz.label AS size, o.flavor_count, f.name AS flavor,
              ofl.in_display, ofl.display_flavors,
              (SELECT -SUM(m.grams) FROM stock_movements m
               WHERE m.order_id = o.id AND m.flavor_id = ofl.flavor_id AND m.kind IN ('sale','tasting')) AS grams
       FROM orders o
       JOIN sizes sz ON sz.code = o.size_code
       JOIN order_flavors ofl ON ofl.order_id = o.id
       JOIN flavors f ON f.id = ofl.flavor_id
       JOIN b ON b.flavor_id = ofl.flavor_id
       WHERE o.voided_at IS NULL AND ${inPeriod('o.occurred_at')}
       ORDER BY o.occurred_at, o.id, ofl.position`,
      params2,
    );
    detail = det.map((d) => ({ ...d, grams: round3(d.grams || 0), occurred_label: fmtDateTime(d.occurred_at) }));
  }

  return {
    detail,
    period: {
      mode: period.mode,
      label: period.label,
      start: period.start,
      end: period.end,
      start_label: period.start ? fmtDateTime(period.start) : null,
      end_label: fmtDateTime(period.end),
    },
    rows,
    totals,
  };
}

function round3(n) {
  return Math.round(Number(n) * 1000) / 1000;
}
