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
export const dmy = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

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
  const { rows: [o] } = await query(
    `SELECT COUNT(*)::int AS n FROM orders o JOIN sizes z ON z.code = o.size_code
     WHERE o.voided_at IS NULL AND NOT z.is_tasting AND o.business_date BETWEEN $1::date AND $2::date`,
    [from, to],
  );
  return { from, to, total_grams: Math.round(total * 1000) / 1000, orders: o.n, flavors: rows.map((r) => ({ ...r, grams: Number(r.grams) })) };
}

/**
 * Kilos vendidos por período (día, semana, mes o año), con los períodos sin ventas en 0.
 * Filtro opcional: una categoría o un sabor.
 */
export async function salesTimeline({ from, to, group, categoryId = null, flavorId = null, sizeCode = null }) {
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
         AND ($6::text IS NULL OR o.size_code = $6)
       GROUP BY 1
     )
     SELECT to_char(b.start, 'YYYY-MM-DD') AS start, COALESCE(s.grams, 0) AS grams, COALESCE(s.orders, 0)::int AS orders
     FROM b LEFT JOIN s USING (start) ORDER BY b.start`,
    [from, to, group, categoryId, flavorId, sizeCode],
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
  return { from, to, group, total_grams: Math.round(total * 1000) / 1000, total_orders: buckets.reduce((a, b) => a + b.orders, 0), buckets };
}

// ---------- Vitrina ----------

const NORM = (col) => `regexp_replace(trim(translate(lower(${col}), 'áéíóúüñàèìòù', 'aeiouunaeiou')), '\\s+', ' ', 'g')`;

/**
 * Pedidos (no anulados, no degustaciones) con la vitrina de ese momento,
 * y qué sabores estaban expuestos en cada uno (por nombre de la basqueta).
 */
const EXPOSURE_CTE = `
  ord AS (
    SELECT o.id, o.business_date,
           (SELECT x.display_flavors FROM order_flavors x WHERE x.order_id = o.id ORDER BY x.position LIMIT 1) AS snap
    FROM orders o JOIN sizes z ON z.code = o.size_code
    WHERE o.voided_at IS NULL AND NOT z.is_tasting AND o.business_date BETWEEN $1::date AND $2::date
  ),
  ordv AS (
    SELECT * FROM ord WHERE snap IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(snap) l WHERE l IS NOT NULL)
  ),
  expo AS (
    SELECT DISTINCT ordv.id AS order_id, f.id AS flavor_id
    FROM ordv CROSS JOIN LATERAL unnest(ordv.snap) AS l(label)
    JOIN flavors f ON l.label IS NOT NULL AND ${NORM('f.name')} = ${NORM('l.label')}
  ),
  sold AS (
    SELECT m.order_id, m.flavor_id, -SUM(m.grams) AS grams
    FROM stock_movements m JOIN ordv ON ordv.id = m.order_id
    WHERE m.kind = 'sale'
    GROUP BY 1, 2
  )`;

/**
 * Efecto vitrina: para cada sabor, kilos vendidos cada 100 pedidos del local
 * cuando estaba en la vitrina y cuando no. Comparar "cada 100 pedidos" descuenta
 * que haya días con más o menos gente.
 */
export async function vitrinaEffect({ from, to }) {
  checkRange(from, to);
  const { rows: [t] } = await query(`WITH ${EXPOSURE_CTE} SELECT COUNT(*)::int AS n FROM ordv`, [from, to]);
  const { rows } = await query(
    `WITH ${EXPOSURE_CTE},
     n_in AS (SELECT flavor_id, COUNT(*)::int AS n FROM expo GROUP BY 1),
     g AS (
       SELECT s.flavor_id,
              SUM(s.grams) FILTER (WHERE e.order_id IS NOT NULL) AS g_in,
              SUM(s.grams) FILTER (WHERE e.order_id IS NULL) AS g_out
       FROM sold s LEFT JOIN expo e ON e.order_id = s.order_id AND e.flavor_id = s.flavor_id
       GROUP BY 1
     )
     SELECT f.id, f.name, f.category_id, c.name AS category,
            COALESCE(n_in.n, 0) AS orders_in, COALESCE(g.g_in, 0) AS grams_in, COALESCE(g.g_out, 0) AS grams_out
     FROM flavors f JOIN categories c ON c.id = f.category_id
     LEFT JOIN n_in ON n_in.flavor_id = f.id
     LEFT JOIN g ON g.flavor_id = f.id
     WHERE (f.active OR g.g_in > 0 OR g.g_out > 0)
     ORDER BY c.sort, f.sort, f.name`,
    [from, to],
  );
  const N = t.n;
  const MIN = 20; // pedidos mínimos de cada lado para que la comparación valga
  const flavors = rows.map((r) => {
    const nIn = r.orders_in;
    const nOut = N - nIn;
    const rateIn = nIn ? (Number(r.grams_in) / nIn) * 100 : null;
    const rateOut = nOut ? (Number(r.grams_out) / nOut) * 100 : null;
    const enough = nIn >= MIN && nOut >= MIN;
    return {
      id: r.id, name: r.name, category_id: r.category_id, category: r.category,
      orders_in: nIn, orders_out: nOut, grams_in: Number(r.grams_in), grams_out: Number(r.grams_out),
      per100_in: rateIn, per100_out: rateOut, enough,
      uplift: enough && rateOut > 0 ? (rateIn / rateOut - 1) * 100 : null,
    };
  });
  return { from, to, orders: N, min_orders: MIN, flavors };
}

/** Qué parte de los kilos vendidos eran de sabores que estaban en la vitrina, por período. */
export async function vitrinaShare({ from, to, group }) {
  checkRange(from, to);
  if (!GROUPS.includes(group)) throw badRequest('AGRUPACION_INVALIDA', 'Agrupación inválida');
  const { rows: [{ n }] } = await query(
    `SELECT COUNT(*)::int AS n FROM generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), ('1 ' || $3)::interval)`,
    [from, to, group],
  );
  if (n > MAX_BUCKETS) throw badRequest('DEMASIADOS_PERIODOS', `Son ${n} barras: elegí un rango más corto o agrupá por semana o por mes`);
  const { rows } = await query(
    `WITH ${EXPOSURE_CTE},
     b AS (SELECT gs::date AS start FROM generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), ('1 ' || $3)::interval) gs),
     s AS (
       SELECT date_trunc($3, ordv.business_date)::date AS start,
              SUM(sold.grams) AS total,
              SUM(sold.grams) FILTER (WHERE e.order_id IS NOT NULL) AS vit
       FROM sold JOIN ordv ON ordv.id = sold.order_id
       LEFT JOIN expo e ON e.order_id = sold.order_id AND e.flavor_id = sold.flavor_id
       GROUP BY 1
     )
     SELECT to_char(b.start, 'YYYY-MM-DD') AS start, COALESCE(s.total, 0) AS total, COALESCE(s.vit, 0) AS vit
     FROM b LEFT JOIN s USING (start) ORDER BY b.start`,
    [from, to, group],
  );
  const { rows: [avg] } = await query(
    `WITH ${EXPOSURE_CTE} SELECT COALESCE(AVG(k), 0) AS avg FROM (SELECT COUNT(*) AS k FROM expo GROUP BY order_id) x`,
    [from, to],
  );
  const { rows: [act] } = await query('SELECT COUNT(*)::int AS n FROM flavors WHERE active');
  const buckets = rows.map((r) => {
    const end = bucketEnd(r.start, group);
    return {
      start: r.start, end, label: bucketLabel(r.start, group),
      range_label: group === 'day' ? dmy(r.start) : `${dmy(r.start < from ? from : r.start)} al ${dmy(end > to ? to : end)}`,
      total_grams: Number(r.total), vitrina_grams: Number(r.vit),
      pct: Number(r.total) > 0 ? (Number(r.vit) / Number(r.total)) * 100 : null,
    };
  });
  const total = buckets.reduce((a, b) => a + b.total_grams, 0);
  const vit = buckets.reduce((a, b) => a + b.vitrina_grams, 0);
  return {
    from, to, group, buckets,
    total_grams: total, vitrina_grams: vit, pct: total > 0 ? (vit / total) * 100 : null,
    avg_flavors_in_display: Number(avg.avg), active_flavors: act.n,
  };
}

// ---------- Horarios y días ----------

/**
 * Pedidos y kilos por día de la semana (del día operativo) y hora.
 * Las horas después de medianoche (antes del corte) quedan al final del día operativo.
 */
export async function hoursHeatmap({ from, to }) {
  checkRange(from, to);
  const settings = await getSettings();
  const { rows } = await query(
    `SELECT EXTRACT(ISODOW FROM o.business_date)::int AS dow,
            EXTRACT(HOUR FROM o.occurred_at AT TIME ZONE 'America/Argentina/Buenos_Aires')::int AS hour,
            COUNT(DISTINCT o.id)::int AS orders,
            COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'sale'), 0) AS grams
     FROM orders o JOIN sizes z ON z.code = o.size_code
     LEFT JOIN stock_movements m ON m.order_id = o.id
     WHERE o.voided_at IS NULL AND NOT z.is_tasting AND o.business_date BETWEEN $1::date AND $2::date
     GROUP BY 1, 2`,
    [from, to],
  );
  const { rows: days } = await query(
    `SELECT EXTRACT(ISODOW FROM d)::int AS dow, COUNT(*)::int AS days,
            COUNT(*) FILTER (WHERE d IN (SELECT DISTINCT business_date FROM orders WHERE voided_at IS NULL))::int AS open_days
     FROM generate_series($1::date, $2::date, '1 day') d GROUP BY 1`,
    [from, to],
  );
  const { rows: wk } = await query(
    `SELECT EXTRACT(ISODOW FROM o.business_date)::int AS dow, COUNT(DISTINCT o.id)::int AS orders,
            COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'sale'), 0) AS grams
     FROM orders o JOIN sizes z ON z.code = o.size_code
     LEFT JOIN stock_movements m ON m.order_id = o.id
     WHERE o.voided_at IS NULL AND NOT z.is_tasting AND o.business_date BETWEEN $1::date AND $2::date
     GROUP BY 1`,
    [from, to],
  );
  const cutoff = Number(settings.cutoff_hour ?? 5);
  const NAMES = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const weekdays = [1, 2, 3, 4, 5, 6, 7].map((d) => {
    const w = wk.find((x) => x.dow === d) || { orders: 0, grams: 0 };
    const open = days.find((x) => x.dow === d)?.open_days || 0;
    return {
      dow: d, name: NAMES[d], open_days: open,
      orders: w.orders, grams: Number(w.grams),
      avg_orders: open ? w.orders / open : 0, avg_grams: open ? Number(w.grams) / open : 0,
    };
  });
  // Orden de las horas empezando en el corte (05, 06, … 23, 00, … 04).
  const hourOrder = (h) => (h - cutoff + 24) % 24;
  const used = [...new Set(rows.map((r) => r.hour))].sort((a, b) => hourOrder(a) - hourOrder(b));
  const hours = used.length ? Array.from({ length: hourOrder(used[used.length - 1]) - hourOrder(used[0]) + 1 }, (_, i) => (used[0] + i) % 24) : [];
  const cells = rows.map((r) => ({ dow: r.dow, hour: r.hour, orders: r.orders, grams: Number(r.grams) }));
  return { from, to, cutoff_hour: cutoff, hours, weekdays, cells };
}

// ---------- Tamaños ----------

export async function bySize({ from, to }) {
  checkRange(from, to);
  const { rows } = await query(
    `SELECT z.code, z.label, z.grams AS size_grams, z.is_tasting, z.sort,
            COUNT(o.id)::int AS orders,
            COALESCE(SUM(o.flavor_count), 0)::int AS flavor_slots
     FROM sizes z
     LEFT JOIN orders o ON o.size_code = z.code AND o.voided_at IS NULL AND o.business_date BETWEEN $1::date AND $2::date
     WHERE z.active OR EXISTS (SELECT 1 FROM orders x WHERE x.size_code = z.code AND x.business_date BETWEEN $1::date AND $2::date)
     GROUP BY z.code ORDER BY z.sort, z.label`,
    [from, to],
  );
  const total = rows.filter((r) => !r.is_tasting).reduce((a, r) => a + r.orders, 0);
  return {
    from, to, total_orders: total,
    sizes: rows.map((r) => ({
      code: r.code, name: r.label, is_tasting: r.is_tasting, orders: r.orders,
      grams: r.orders * Number(r.size_grams),
      avg_flavors: r.orders ? r.flavor_slots / r.orders : 0,
      share: !r.is_tasting && total ? (r.orders / total) * 100 : null,
    })),
  };
}

// ---------- Servido extra y mermas ----------

/** Helado que sale sin cobrar, por sabor: servido extra, degustaciones, mermas y faltantes en recuentos. */
export async function losses({ from, to }) {
  checkRange(from, to);
  const settings = await getSettings();
  const cutoff = Number(settings.cutoff_hour ?? 5);
  const { rows } = await query(
    `WITH m AS (
       SELECT m.flavor_id, m.kind, m.grams
       FROM stock_movements m LEFT JOIN orders o ON o.id = m.order_id
       WHERE (o.id IS NULL OR o.voided_at IS NULL)
         AND COALESCE(o.business_date, ((m.occurred_at AT TIME ZONE 'America/Argentina/Buenos_Aires') - make_interval(hours => $3))::date)
             BETWEEN $1::date AND $2::date
     )
     SELECT f.id, f.name, f.category_id, c.name AS category,
            COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'sale'), 0) AS sale,
            COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'extra'), 0) AS extra,
            COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'tasting'), 0) AS tasting,
            COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'waste'), 0) AS waste,
            COALESCE(-SUM(m.grams) FILTER (WHERE m.kind = 'adjust' AND m.grams < 0), 0) AS shortage,
            COALESCE(SUM(m.grams) FILTER (WHERE m.kind = 'adjust' AND m.grams > 0), 0) AS surplus
     FROM flavors f JOIN categories c ON c.id = f.category_id
     LEFT JOIN m ON m.flavor_id = f.id
     GROUP BY f.id, c.id
     HAVING f.active OR COUNT(m.kind) > 0
     ORDER BY c.sort, f.sort, f.name`,
    [from, to, cutoff],
  );
  const flavors = rows.map((r) => {
    const x = { id: r.id, name: r.name, category_id: r.category_id, category: r.category };
    for (const k of ['sale', 'extra', 'tasting', 'waste', 'shortage', 'surplus']) x[k] = Number(r[k]);
    x.lost = x.extra + x.tasting + x.waste + x.shortage;
    x.lost_pct = x.sale + x.lost > 0 ? (x.lost / (x.sale + x.lost)) * 100 : null;
    return x;
  });
  const sum = (k) => flavors.reduce((a, f) => a + f[k], 0);
  const totals = { sale: sum('sale'), extra: sum('extra'), tasting: sum('tasting'), waste: sum('waste'), shortage: sum('shortage'), surplus: sum('surplus'), lost: sum('lost') };
  totals.lost_pct = totals.sale + totals.lost > 0 ? (totals.lost / (totals.sale + totals.lost)) * 100 : null;
  return { from, to, totals, flavors };
}

// ---------- Cuándo se termina cada balde ----------

/**
 * Días de stock que le quedan a cada balde (y a cada complemento), según el consumo
 * promedio de los últimos N días con ventas.
 */
export async function runway({ days = 14 }) {
  const settings = await getSettings();
  const today = iso(await businessDateOf({ query }, new Date(), settings.cutoff_hour));
  const from = addDays(today, -days);
  const to = addDays(today, -1);
  const { rows: [{ open }] } = await query(
    `SELECT COUNT(DISTINCT business_date)::int AS open FROM orders
     WHERE voided_at IS NULL AND business_date BETWEEN $1::date AND $2::date`,
    [from, to],
  );
  const { rows: used } = await query(
    `SELECT COALESCE(f.base_flavor_id, f.id) AS root, -SUM(m.grams) AS grams
     FROM stock_movements m JOIN orders o ON o.id = m.order_id JOIN flavors f ON f.id = m.flavor_id
     WHERE m.kind IN ('sale', 'extra', 'tasting') AND o.voided_at IS NULL AND o.business_date BETWEEN $1::date AND $2::date
     GROUP BY 1`,
    [from, to],
  );
  const { rows: tops } = await query(
    `SELECT tm.topping_id, -SUM(tm.qty) AS qty
     FROM topping_movements tm JOIN orders o ON o.id = tm.order_id
     WHERE tm.kind = 'use' AND o.voided_at IS NULL AND o.business_date BETWEEN $1::date AND $2::date
     GROUP BY 1`,
    [from, to],
  );
  const { stockOverview, toppingOverview } = await import('./stock.js');
  const flavors = (await stockOverview({ query }, { onlyActive: true })).filter((f) => !f.base_flavor_id);
  const usedBy = new Map(used.map((u) => [u.root, Number(u.grams)]));
  const rowsF = flavors.filter((f) => f.reference_grams != null || usedBy.has(f.id)).map((f) => {
    const daily = open ? (usedBy.get(f.id) || 0) / open : 0;
    const daysLeft = daily > 0 ? Math.max(0, f.stock_grams) / daily : null;
    return {
      id: f.id, name: f.name, category: f.category, status: f.status,
      stock_grams: f.stock_grams, daily_grams: daily, days_left: daysLeft,
      date_out: daysLeft != null ? addDays(today, Math.floor(daysLeft)) : null,
    };
  });
  const usedT = new Map(tops.map((t) => [t.topping_id, Number(t.qty)]));
  const rowsT = (await toppingOverview({ query }, { onlyActive: true })).filter((t) => t.has_load || usedT.has(t.id)).map((t) => {
    const daily = open ? (usedT.get(t.id) || 0) / open : 0;
    const daysLeft = daily > 0 ? Math.max(0, t.stock_qty) / daily : null;
    return {
      id: t.id, name: t.name, unit: t.unit, status: t.status, stock_qty: t.stock_qty, daily_qty: daily, days_left: daysLeft,
      date_out: daysLeft != null ? addDays(today, Math.floor(daysLeft)) : null,
    };
  });
  const byDays = (a, b) => (a.days_left ?? Infinity) - (b.days_left ?? Infinity);
  return { today, days, from, to, open_days: open, flavors: rowsF.sort(byDays), toppings: rowsT.sort(byDays) };
}
