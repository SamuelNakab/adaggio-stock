// Piezas compartidas de la pantalla Visualización: filtros, gráficos y tabla.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

export const BAR = '#73122C';
export const BAR_SOFT = '#CDB9A3';
const GRID = '#EDE3D3';
const MUTED = '#7A6A5C';
const TEXT = '#2B211B';

// ---------- Fechas (AAAA-MM-DD, días operativos) ----------

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const toDate = (s) => new Date(`${s}T12:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export const addMonths = (s, n) => { const d = toDate(s); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); };
export const monthStart = (s) => `${s.slice(0, 7)}-01`;
export const monthEnd = (s) => addDays(addMonths(monthStart(s), 1), -1);
export const yearStart = (s) => `${s.slice(0, 4)}-01-01`;
export const weekStart = (s) => { const d = toDate(s); const wd = (d.getUTCDay() + 6) % 7; return addDays(s, -wd); };
export const dmy = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '—');
export const monthName = (s) => MONTHS[Number(s.slice(5, 7)) - 1];

const DOW = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
/** "dom 04/01" */
export const dowDm = (s) => `${DOW[toDate(s).getUTCDay()]} ${s.slice(8, 10)}/${s.slice(5, 7)}`;

/** Atajos de fechas comunes a varias pantallas. */
export function rangePresets(meta) {
  const t = meta.today;
  const list = [
    { label: 'Hoy', from: t, to: t },
    { label: 'Últimos 7 días', from: addDays(t, -6), to: t },
    { label: 'Últimos 30 días', from: addDays(t, -29), to: t },
    { label: 'Este mes', from: monthStart(t), to: t },
    { label: 'Mes pasado', from: addMonths(t, -1), to: monthEnd(addMonths(t, -1)) },
    { label: 'Este año', from: yearStart(t), to: t },
  ];
  if (meta.first_date) list.push({ label: 'Desde el inicio', from: meta.first_date, to: t });
  return list;
}
/** Últimos 30 días (o desde el primer dato, si es más reciente). */
export const defaultRange = (meta) => ({
  from: meta.first_date && meta.first_date > addDays(meta.today, -29) ? meta.first_date : addDays(meta.today, -29),
  to: meta.today,
});

/** Cabecera de cada pantalla de gráficos. */
export function VizHeader({ title, sub }) {
  return (
    <div>
      <Link to="/visualizacion" className="back-link">← Visualización</Link>
      <h1>{title}</h1>
      {sub && <p className="sub">{sub}</p>}
    </div>
  );
}

/** Carga datos de la API cada vez que cambia la dirección. */
export function useApi(url, apiFn) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    apiFn(url).then((data) => alive && setState({ data, error: '', loading: false }))
      .catch((e) => alive && setState({ data: null, error: e.message, loading: false }));
    return () => { alive = false; };
  }, [url]);
  return state;
}

export const pctLabel = (v, d = 1) => (v === null || v === undefined ? '—' : `${Number(v).toLocaleString('es-AR', { maximumFractionDigits: d })} %`);
/** "+12,3 %" / "−4 %" con flecha. */
export function Delta({ now, before }) {
  if (!before) return <span className="delta">{now ? 'nuevo' : '—'}</span>;
  const d = ((now - before) / before) * 100;
  const up = d >= 0;
  return <span className={`delta ${up ? 'up' : 'down'}`}>{up ? '▲' : '▼'} {up ? '+' : '−'}{Math.abs(d).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %</span>;
}

// ---------- Números ----------

/** gramos -> "12,5 kg" (hasta 2 decimales) */
export const kgLabel = (g) => `${(g / 1000).toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg`;
const kgCsv = (g) => (g / 1000).toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false });

export function useIsMobile() {
  const q = '(max-width: 800px)';
  const [m, setM] = useState(() => window.matchMedia?.(q).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return undefined;
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

// ---------- Controles ----------

/** Botones para elegir una opción (categorías, día/semana/mes/año). */
export function Segmented({ options, value, onChange, label }) {
  return (
    <div className="seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Filtro de fechas: atajos + desde/hasta, y el texto de qué período se está mirando. */
export function RangeFilter({ range, onChange, presets, meta, extra }) {
  const active = presets.find((p) => p.from === range.from && p.to === range.to)?.label;
  return (
    <div className="viz-filters">
      {extra}
      <div className="viz-presets">
        {presets.map((p) => (
          <button key={p.label} type="button" className={`chip-btn${active === p.label ? ' on' : ''}`} onClick={() => onChange({ from: p.from, to: p.to })}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="viz-dates">
        <label>Desde <input type="date" className="input" value={range.from} max={range.to} onChange={(e) => e.target.value && onChange({ ...range, from: e.target.value })} /></label>
        <label>Hasta <input type="date" className="input" value={range.to} min={range.from} onChange={(e) => e.target.value && onChange({ ...range, to: e.target.value })} /></label>
      </div>
      <p className="viz-period">
        Del <strong>{dmy(range.from)}</strong> al <strong>{dmy(range.to)}</strong>
        {meta.first_date ? <> · hay datos desde el {dmy(meta.first_date)}</> : <> · todavía no hay ventas registradas</>}
      </p>
    </div>
  );
}

/** Elegir varios sabores, en el orden en que se agregan. */
export function FlavorPicker({ categories, selected, onChange, max = 12, single = false, placeholder = 'Agregar un gusto…' }) {
  const all = categories.flatMap((c) => c.flavors.map((f) => ({ ...f, category: c.name })));
  const byId = new Map(all.map((f) => [f.id, f]));
  const add = (id) => {
    if (!id) return;
    if (single) return onChange([id]);
    if (!selected.includes(id) && selected.length < max) onChange([...selected, id]);
  };
  return (
    <div className="picker">
      <select className="input" value={single ? (selected[0] ?? '') : ''} onChange={(e) => add(Number(e.target.value))} aria-label={placeholder}>
        <option value="">{placeholder}</option>
        {categories.map((c) => (
          <optgroup key={c.id} label={c.name}>
            {c.flavors.filter((f) => single || !selected.includes(f.id)).map((f) => <option key={f.id} value={f.id}>{f.name}{f.active ? '' : ' (de baja)'}</option>)}
          </optgroup>
        ))}
      </select>
      {!single && selected.length > 0 && (
        <div className="picked">
          {selected.map((id, i) => (
            <span key={id} className="picked-chip">
              <span className="picked-n">{i + 1}</span>{byId.get(id)?.name}
              <button type="button" aria-label={`Quitar ${byId.get(id)?.name}`} onClick={() => onChange(selected.filter((x) => x !== id))}>×</button>
            </span>
          ))}
          <button type="button" className="link-btn" onClick={() => onChange([])}>Quitar todos</button>
        </div>
      )}
    </div>
  );
}

// ---------- Gráficos ----------

const num = (v, d = 1) => Number(v).toLocaleString('es-AR', { maximumFractionDigits: d });

/** Qué se grafica: cómo sacar el número de cada fila y cómo escribirlo. */
export const METRICS = {
  kg: { value: (r) => r.grams / 1000, label: (v) => `${num(v, 2)} kg`, short: (v) => num(v, v >= 100 ? 0 : 1), tick: (v) => num(v, 1), note: 'Kilos vendidos' },
  orders: { value: (r) => r.orders, label: (v) => `${num(v, 0)}`, short: (v) => num(v, 0), tick: (v) => num(v, 0), note: 'Cantidad de pedidos' },
  pct: { value: (r) => r.pct ?? 0, label: (v) => `${num(v, 1)} %`, short: (v) => `${num(v, 0)}%`, tick: (v) => `${num(v, 0)}%`, note: 'Porcentaje' },
  days: { value: (r) => r.days_left ?? 0, label: (v) => `${num(v, 1)} días`, short: (v) => num(v, 1), tick: (v) => num(v, 0), note: 'Días que quedan' },
};
const metricOf = (m) => (typeof m === 'string' ? METRICS[m] : m);

function TipBox({ active, payload, title, lines }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="viz-tip">
      <div className="viz-tip-t">{title ? title(d) : d.name}</div>
      {lines ? lines(d).map((l, i) => <div key={i} className={i ? 'small' : ''}>{l}</div>) : (
        <>
          <div><strong>{kgLabel(d.grams)}</strong> vendidos</div>
          {d.orders !== undefined && <div className="small">{d.orders} {d.orders === 1 ? 'pedido' : 'pedidos'}</div>}
          {d.share !== undefined && d.share !== null && <div className="small">{num(d.share)} % del total</div>}
        </>
      )}
    </div>
  );
}

/** Nombre partido en hasta 3 renglones, a la izquierda de la barra. */
function NameTick({ x, y, payload, width }) {
  const words = String(payload.value).split(' ');
  const maxChars = Math.max(8, Math.floor(width / 7.2));
  const lines = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if ((cur + ' ' + w).trim().length > maxChars && cur) lines.push(w);
    else lines[lines.length - 1] = (cur + ' ' + w).trim();
  }
  const shown = lines.slice(0, 3);
  if (lines.length > 3) shown[2] = `${shown[2].slice(0, maxChars - 1)}…`;
  const first = 4 - (shown.length - 1) * 7;
  return (
    <text x={x - 8} y={y} textAnchor="end" fill={TEXT} fontSize={13}>
      {shown.map((l, i) => <tspan key={i} x={x - 8} dy={i === 0 ? first : 14}>{l}</tspan>)}
    </text>
  );
}

/** Marcas redondas para el eje: 0, 5, 10… (o 0, 0,5, 1…). */
export function niceTicks(max) {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const n = Math.ceil(max / step);
  return Array.from({ length: n + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
}

/** Barras horizontales: una fila por sabor (o tamaño, etc.), con el número al final de cada barra. */
export function HBarChart({ rows, emptyText = 'Sin ventas en este período.', allowZero = false, metric = 'kg', tip, labelFor }) {
  const mobile = useIsMobile();
  const M = metricOf(metric);
  const nameW = mobile ? 118 : 180;
  const data = rows.map((r) => ({ ...r, v: M.value(r) }));
  if (!data.length || (!allowZero && data.every((r) => !r.v))) return <p className="viz-empty">{emptyText}</p>;
  const ticks = niceTicks(Math.max(...data.map((d) => d.v)));
  const height = data.length * (mobile ? 46 : 40) + 36;
  const text = (d) => (labelFor ? labelFor(d) : M.label(d.v));
  const End = ({ x, y, width, height: h, index }) => (
    <text x={x + width + 6} y={y + h / 2} dy={4} fill={TEXT} fontSize={12} fontWeight={600}>{text(data[index])}</text>
  );
  return (
    <div className="viz-chart" role="img" aria-label={`Gráfico de barras: ${data.map((d) => `${d.name} ${text(d)}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: mobile ? 84 : 110, left: 0, bottom: 4 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={M.tick} axisLine={false} tickLine={false} tick={{ fill: MUTED, fontSize: 12 }} />
          <YAxis type="category" dataKey="name" width={nameW} tickLine={false} axisLine={false} interval={0}
            tick={(p) => <NameTick {...p} width={nameW - 12} />} />
          <Tooltip cursor={{ fill: 'rgba(115,18,44,0.06)' }} content={<TipBox lines={tip} />} />
          <Bar dataKey="v" fill={BAR} radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false}>
            <LabelList dataKey="v" content={<End />} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="viz-axis-note">{M.note}</p>
    </div>
  );
}

/** Barras horizontales de a dos por fila (por ejemplo "antes" y "ahora"), con leyenda. */
export function PairHBarChart({ rows, a, b, metric = 'kg', emptyText = 'Sin datos en este período.', tip }) {
  const mobile = useIsMobile();
  const M = metricOf(metric);
  const nameW = mobile ? 118 : 180;
  if (!rows.length) return <p className="viz-empty">{emptyText}</p>;
  const data = rows.map((r) => ({ ...r, va: a.value(r) ?? 0, vb: b.value(r) ?? 0 }));
  const ticks = niceTicks(Math.max(...data.flatMap((d) => [d.va, d.vb])));
  const height = data.length * (mobile ? 58 : 52) + 36;
  const End = (key) => function EndLabel({ x, y, width, height: h, index }) {
    const v = data[index][key];
    return <text x={x + width + 6} y={y + h / 2} dy={4} fill={TEXT} fontSize={11.5} fontWeight={600}>{M.label(v)}</text>;
  };
  return (
    <div className="viz-chart">
      <div className="viz-legend">
        <span><i style={{ background: a.color }} />{a.label}</span>
        <span><i style={{ background: b.color }} />{b.label}</span>
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: mobile ? 84 : 110, left: 0, bottom: 4 }} barCategoryGap={10} barGap={2}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={M.tick} axisLine={false} tickLine={false} tick={{ fill: MUTED, fontSize: 12 }} />
          <YAxis type="category" dataKey="name" width={nameW} tickLine={false} axisLine={false} interval={0}
            tick={(p) => <NameTick {...p} width={nameW - 12} />} />
          <Tooltip cursor={{ fill: 'rgba(115,18,44,0.06)' }} content={<TipBox lines={tip} />} />
          <Bar dataKey="va" name={a.label} fill={a.color} radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false}>
            <LabelList dataKey="va" content={End('va')} />
          </Bar>
          <Bar dataKey="vb" name={b.label} fill={b.color} radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false}>
            <LabelList dataKey="vb" content={End('vb')} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="viz-axis-note">{M.note}</p>
    </div>
  );
}

/** Columnas: una por día, semana, mes o año. */
export function ColumnChart({ buckets, emptyText = 'Sin ventas en este período.', metric = 'kg', tip }) {
  const mobile = useIsMobile();
  const M = metricOf(metric);
  const scroller = useRef(null);
  // Arranca mostrando lo más reciente (a la derecha).
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [buckets]);
  const data = buckets.map((b) => ({ ...b, name: b.label, v: M.value(b) }));
  if (!data.length || data.every((b) => !b.v)) return <p className="viz-empty">{emptyText}</p>;
  const n = data.length;
  const slot = mobile ? 30 : 24;
  const minW = n * slot + 60;
  const scrolls = mobile ? n > 9 : n > 40;
  const showLabels = mobile || n <= 45;
  const tilt = n > (mobile ? 5 : 10);
  const ticks = niceTicks(Math.max(...data.map((d) => d.v)));
  const maxV = Math.max(...data.map((d) => d.v));
  return (
    <div>
      <div className="viz-scroll" ref={scroller}>
        <div style={{ minWidth: minW }} role="img" aria-label={`Gráfico de columnas: ${data.map((d) => `${d.range_label} ${M.label(d.v)}`).join(', ')}`}>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={data} margin={{ top: 24, right: 8, left: 0, bottom: tilt ? 24 : 4 }} barCategoryGap="20%">
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="name" interval={0} tickLine={false} axisLine={{ stroke: GRID }}
                tick={{ fill: MUTED, fontSize: 12 }} angle={tilt ? -40 : 0} textAnchor={tilt ? 'end' : 'middle'} height={tilt ? 56 : 30} />
              <YAxis ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={M.tick} width={48} axisLine={false} tickLine={false} tick={{ fill: MUTED, fontSize: 12 }} />
              <Tooltip cursor={{ fill: 'rgba(115,18,44,0.06)' }} content={<TipBox title={(d) => d.range_label} lines={tip || ((d) => [M.label(d.v)])} />} />
              <Bar dataKey="v" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
                <LabelList dataKey="v" position="top" formatter={(v) => (v && (showLabels || v === maxV) ? M.short(v) : '')} style={{ fill: TEXT, fontSize: 10.5, fontWeight: 600 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <p className="viz-axis-note">
        {M.note}{!showLabels ? ' · se marca el período más alto; tocá una barra para ver su valor' : ''}
        {scrolls ? ' · deslizá el gráfico hacia los costados para ver todos los períodos' : ''}
      </p>
    </div>
  );
}

/** Mapa de calor: filas = días de la semana, columnas = horas. Más oscuro = más movimiento. */
export function Heatmap({ rows, cols, value, fmt, colLabel, rowLabel, note }) {
  const scroller = useRef(null);
  const all = rows.flatMap((r) => cols.map((c) => value(r, c) || 0));
  const max = Math.max(0, ...all);
  // En pantallas angostas, arranca mostrando la franja con más movimiento.
  const colSums = cols.map((c) => rows.reduce((a, r) => a + (value(r, c) || 0), 0));
  const peakCol = colSums.indexOf(Math.max(...colSums, 0));
  useEffect(() => {
    const el = scroller.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, 60 + peakCol * 40 - el.clientWidth / 2);
  }, [peakCol, cols.length]);
  if (!max) return <p className="viz-empty">Sin pedidos en este período.</p>;
  // Escala de un solo color: de crema (poco) a bordó (mucho).
  const from = [243, 235, 221];
  const to = [115, 18, 44];
  const color = (v) => {
    if (!v) return '#fbf8f3';
    const t = 0.15 + 0.85 * (v / max);
    const c = from.map((f, i) => Math.round(f + (to[i] - f) * t));
    return `rgb(${c.join(',')})`;
  };
  return (
    <div>
      <div className="viz-scroll" ref={scroller}>
        <table className="heat" style={{ minWidth: cols.length * 40 + 90 }}>
          <thead><tr><th scope="col" />{cols.map((c) => <th key={c} scope="col">{colLabel(c)}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={rowLabel(r)}>
                <th scope="row">{rowLabel(r)}</th>
                {cols.map((c) => {
                  const v = value(r, c) || 0;
                  const dark = v / max > 0.55;
                  return (
                    <td key={c} style={{ background: color(v), color: dark ? '#fff' : TEXT }} title={`${rowLabel(r)} ${colLabel(c)}: ${fmt(v)}`}>
                      {v ? fmt(v, true) : ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="heat-scale">
        <span>Menos</span>
        {[0.15, 0.35, 0.55, 0.75, 1].map((t) => <i key={t} style={{ background: color(t * max) }} />)}
        <span>Más</span>
        {note && <span className="small" style={{ marginLeft: 8 }}>{note}</span>}
      </div>
    </div>
  );
}

// ---------- Tabla y descarga ----------

function downloadCsv(filename, columns, rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => esc(c.label)).join(';'), ...rows.map((r) => columns.map((c) => esc(c.csv ? c.csv(r) : r[c.key])).join(';'))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const kgColumn = { key: 'grams', label: 'Kilos vendidos', align: 'r', render: (r) => kgLabel(r.grams), csv: (r) => kgCsv(r.grams) };

/** "Ver como tabla" + "Descargar para Excel", debajo de cada gráfico. */
export function TableToggle({ columns, rows, filename }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="viz-table">
      <div className="viz-table-actions">
        <button type="button" className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Ocultar tabla' : 'Ver como tabla'}</button>
        <button type="button" className="link-btn" onClick={() => downloadCsv(filename, columns, rows)} disabled={!rows.length}>Descargar para Excel</button>
      </div>
      {open && (
        <div className="table-wrap">
          <table className="t">
            <thead><tr>{columns.map((c) => <th key={c.key} scope="col" className={c.align === 'r' ? 'r' : ''}>{c.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>{columns.map((c, j) => (j === 0
                  ? <th key={c.key} scope="row">{c.render ? c.render(r) : r[c.key]}</th>
                  : <td key={c.key} className={c.align === 'r' ? 'r' : ''}>{c.render ? c.render(r) : r[c.key]}</td>))}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Tarjeta con número grande (total, el más vendido, etc.). */
export function Kpi({ label, value, sub }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className="value viz-kpi-value">{value}</span>
      {sub && <span className="small">{sub}</span>}
    </div>
  );
}
