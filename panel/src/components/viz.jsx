// Piezas compartidas de la pantalla Visualización: filtros, gráficos y tabla.
import { useEffect, useRef, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

export const BAR = '#73122C';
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

// ---------- Números ----------

/** gramos -> "12,5 kg" (hasta 2 decimales) */
export const kgLabel = (g) => `${(g / 1000).toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg`;
const kgTick = (kgVal) => kgVal.toLocaleString('es-AR', { maximumFractionDigits: 1 });
const kgCsv = (g) => (g / 1000).toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3, useGrouping: false });

/** Marcas redondas para el eje de kilos: 0, 5, 10, 15… (o 0, 0,5, 1…). */
export function niceTicks(maxKg) {
  if (!(maxKg > 0)) return [0, 1];
  const raw = maxKg / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
  const n = Math.ceil(maxKg / step);
  return Array.from({ length: n + 1 }, (_, i) => Math.round(i * step * 1000) / 1000);
}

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

function TipBox({ active, payload, title }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="viz-tip">
      <div className="viz-tip-t">{title ? title(d) : d.name}</div>
      <div><strong>{kgLabel(d.grams)}</strong> vendidos</div>
      {d.orders !== undefined && <div className="small">{d.orders} {d.orders === 1 ? 'pedido' : 'pedidos'}</div>}
      {d.share !== undefined && <div className="small">{d.share.toLocaleString('es-AR', { maximumFractionDigits: 1 })} % del total</div>}
    </div>
  );
}

/** Nombre del sabor partido en hasta 2 renglones, a la izquierda de la barra. */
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

/** Kilos al final de la barra, en un solo renglón. */
function EndLabel({ x, y, width, height, value }) {
  return <text x={x + width + 6} y={y + height / 2} dy={4} fill={TEXT} fontSize={12} fontWeight={600}>{kgLabel(value)}</text>;
}

/** Barras horizontales: un sabor por fila, con los kilos al final de cada barra. */
export function HBarChart({ rows, emptyText = 'Sin ventas en este período.', allowZero = false }) {
  const mobile = useIsMobile();
  const nameW = mobile ? 118 : 180;
  if (!rows.length || (!allowZero && rows.every((r) => !r.grams))) return <p className="viz-empty">{emptyText}</p>;
  const data = rows.map((r) => ({ ...r, kg: r.grams / 1000 }));
  const ticks = niceTicks(Math.max(...data.map((d) => d.kg)));
  const height = data.length * (mobile ? 46 : 40) + 36;
  return (
    <div className="viz-chart" role="img" aria-label={`Gráfico de barras: ${rows.map((r) => `${r.name} ${kgLabel(r.grams)}`).join(', ')}`}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 72, left: 0, bottom: 4 }} barCategoryGap={8}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={kgTick} axisLine={false} tickLine={false} tick={{ fill: MUTED, fontSize: 12 }} />
          <YAxis type="category" dataKey="name" width={nameW} tickLine={false} axisLine={false} interval={0}
            tick={(p) => <NameTick {...p} width={nameW - 12} />} />
          <Tooltip cursor={{ fill: 'rgba(115,18,44,0.06)' }} content={<TipBox />} />
          <Bar dataKey="kg" fill={BAR} radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false} minPointSize={0}>
            <LabelList dataKey="grams" content={<EndLabel />} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <p className="viz-axis-note">Kilos vendidos</p>
    </div>
  );
}

/** Columnas: una por día, semana, mes o año. */
export function ColumnChart({ buckets, emptyText = 'Sin ventas en este período.' }) {
  const mobile = useIsMobile();
  const scroller = useRef(null);
  // Arranca mostrando lo más reciente (a la derecha).
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [buckets]);
  if (!buckets.length || buckets.every((b) => !b.grams)) return <p className="viz-empty">{emptyText}</p>;
  const data = buckets.map((b) => ({ ...b, name: b.label, kg: b.grams / 1000 }));
  const n = data.length;
  const slot = mobile ? 30 : 24;
  const minW = n * slot + 60;
  const scrolls = mobile ? n > 9 : n > 40;
  const ticks = niceTicks(Math.max(...data.map((d) => d.kg)));
  // Cada barra lleva su número (con 1 decimal) mientras entre; si no, se marca la más alta.
  const showLabels = mobile || n <= 45;
  const short = (g) => (g ? (g / 1000).toLocaleString('es-AR', { maximumFractionDigits: g >= 100000 ? 0 : 1 }) : '');
  const tilt = n > (mobile ? 5 : 10);
  const maxG = Math.max(...data.map((d) => d.grams));
  return (
    <div>
    <div className="viz-scroll" ref={scroller}>
      <div style={{ minWidth: minW }} role="img" aria-label={`Gráfico de columnas: ${data.map((d) => `${d.range_label} ${kgLabel(d.grams)}`).join(', ')}`}>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={data} margin={{ top: 24, right: 8, left: 0, bottom: tilt ? 24 : 4 }} barCategoryGap="20%">
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="name" interval={0} tickLine={false} axisLine={{ stroke: GRID }}
              tick={{ fill: MUTED, fontSize: 12 }} angle={tilt ? -40 : 0} textAnchor={tilt ? 'end' : 'middle'} height={tilt ? 56 : 30} />
            <YAxis ticks={ticks} domain={[0, ticks[ticks.length - 1]]} tickFormatter={kgTick} width={44} axisLine={false} tickLine={false} tick={{ fill: MUTED, fontSize: 12 }} />
            <Tooltip cursor={{ fill: 'rgba(115,18,44,0.06)' }} content={<TipBox title={(d) => d.range_label} />} />
            <Bar dataKey="kg" fill={BAR} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
              {showLabels && <LabelList dataKey="grams" position="top" formatter={short} style={{ fill: TEXT, fontSize: 10.5, fontWeight: 600 }} />}
              {!showLabels && maxG > 0 && (
                <LabelList dataKey="grams" position="top" formatter={(g) => (g === maxG ? kgLabel(g).replace(' kg', '') : '')} style={{ fill: TEXT, fontSize: 11, fontWeight: 600 }} />
              )}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
      <p className="viz-axis-note">
        Kilos vendidos{!showLabels ? ' · se marca el período más alto; tocá una barra para ver su valor' : ''}
        {scrolls ? ' · deslizá el gráfico hacia los costados para ver todos los períodos' : ''}
      </p>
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
