import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  Segmented, PairHBarChart, TableToggle, VizHeader, useApi, kgLabel, dmy, addDays, addMonths, monthStart, monthEnd, weekStart, Delta, BAR, BAR_SOFT,
} from '../../components/viz.jsx';

const MODES = [
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mes' },
  { value: 'd7', label: 'Últimos 7 días' },
  { value: 'd30', label: 'Últimos 30 días' },
];

/** Período actual y anterior, terminando ayer (el día de hoy todavía no terminó). */
function ranges(mode, today) {
  const y = addDays(today, -1);
  if (mode === 'd7' || mode === 'd30') {
    const n = mode === 'd7' ? 7 : 30;
    return { cur: { from: addDays(y, -(n - 1)), to: y }, prev: { from: addDays(y, -(2 * n - 1)), to: addDays(y, -n) }, curName: `Últimos ${n} días`, prevName: `${n} días anteriores` };
  }
  if (mode === 'week') {
    const start = weekStart(y);
    const full = weekStart(today) !== start; // hoy es lunes: se compara la semana pasada completa
    const len = Math.round((Date.parse(y) - Date.parse(start)) / 864e5);
    return {
      cur: { from: start, to: y }, prev: { from: addDays(start, -7), to: addDays(start, -7 + len) },
      curName: full ? 'Semana pasada' : 'Esta semana', prevName: full ? 'La semana anterior' : 'Semana pasada (mismos días)',
    };
  }
  const start = monthStart(y);
  const day = Number(y.slice(8, 10));
  const pStart = addMonths(start, -1);
  const pEnd = addDays(pStart, Math.min(day, Number(monthEnd(pStart).slice(8, 10))) - 1);
  const full = monthStart(today) !== start;
  return { cur: { from: start, to: y }, prev: { from: pStart, to: pEnd }, curName: full ? 'Mes pasado' : 'Este mes', prevName: full ? 'El mes anterior' : 'Mes pasado (mismos días)' };
}

const kgCsv = (g) => (g / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false });
const diffPct = (now, before) => (before ? ((now - before) / before) * 100 : null);

export default function Comparacion() {
  const [meta, setMeta] = useState(null);
  const [mode, setMode] = useState('week');
  const [error, setError] = useState('');
  useEffect(() => { api('/stats/meta').then(setMeta).catch((e) => setError(e.message)); }, []);
  const r = meta ? ranges(mode, meta.today) : null;
  const cur = useApi(r && `/stats/by-flavor?from=${r.cur.from}&to=${r.cur.to}`, api);
  const prev = useApi(r && `/stats/by-flavor?from=${r.prev.from}&to=${r.prev.to}`, api);

  const merged = useMemo(() => {
    if (!cur.data || !prev.data) return [];
    const p = new Map(prev.data.flavors.map((f) => [f.id, f]));
    const ids = new Set([...cur.data.flavors.map((f) => f.id), ...prev.data.flavors.map((f) => f.id)]);
    const c = new Map(cur.data.flavors.map((f) => [f.id, f]));
    return [...ids].map((id) => {
      const a = p.get(id); const b = c.get(id);
      const base = b || a;
      return { id, name: base.name, category_id: base.category_id, category: base.category, before: a?.grams || 0, now: b?.grams || 0 };
    }).map((x) => ({ ...x, diff: x.now - x.before, diff_pct: diffPct(x.now, x.before) }));
  }, [cur.data, prev.data]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!meta) return <Loading />;
  const ready = cur.data && prev.data;
  const cats = ready ? meta.categories.map((c) => ({
    id: c.id, name: c.name,
    before: merged.filter((f) => f.category_id === c.id).reduce((s, f) => s + f.before, 0),
    now: merged.filter((f) => f.category_id === c.id).reduce((s, f) => s + f.now, 0),
  })) : [];
  const up = [...merged].filter((f) => f.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 5);
  const down = [...merged].filter((f) => f.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 5);
  const kgPer = (d) => (d.orders ? d.total_grams / d.orders : 0);

  return (
    <>
      <VizHeader title="Comparación con el período anterior" sub="Cómo viene el período contra el anterior, con la diferencia en kilos y en porcentaje. No cuenta el día de hoy, que todavía no terminó." />
      <div className="viz-filters">
        <Segmented label="Comparar" value={mode} onChange={setMode} options={MODES} />
        <p className="viz-period">
          <strong>{r.curName}</strong> ({dmy(r.cur.from)} al {dmy(r.cur.to)}) contra <strong>{r.prevName.toLowerCase()}</strong> ({dmy(r.prev.from)} al {dmy(r.prev.to)})
        </p>
      </div>
      {cur.error || prev.error ? <Notice kind="error">{cur.error || prev.error}</Notice> : !ready ? <Loading /> : (
        <>
          <div className="grid-cards">
            <div className="stat"><span className="label">Kilos vendidos</span><span className="value viz-kpi-value">{kgLabel(cur.data.total_grams)}</span><span className="small"><Delta now={cur.data.total_grams} before={prev.data.total_grams} /> · antes {kgLabel(prev.data.total_grams)}</span></div>
            <div className="stat"><span className="label">Pedidos</span><span className="value viz-kpi-value">{cur.data.orders}</span><span className="small"><Delta now={cur.data.orders} before={prev.data.orders} /> · antes {prev.data.orders}</span></div>
            <div className="stat"><span className="label">Kilos por pedido</span><span className="value viz-kpi-value">{kgLabel(kgPer(cur.data))}</span><span className="small"><Delta now={kgPer(cur.data)} before={kgPer(prev.data)} /> · antes {kgLabel(kgPer(prev.data))}</span></div>
          </div>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Por categoría</h2>
              <p className="small">{r.prevName} contra {r.curName.toLowerCase()}</p>
            </div>
            <PairHBarChart rows={cats}
              a={{ label: r.prevName, color: BAR_SOFT, value: (x) => x.before / 1000 }}
              b={{ label: r.curName, color: BAR, value: (x) => x.now / 1000 }}
              tip={(x) => [`${r.prevName}: ${kgLabel(x.before)}`, `${r.curName}: ${kgLabel(x.now)}`, `Diferencia: ${x.before ? `${diffPct(x.now, x.before) >= 0 ? '+' : ''}${diffPct(x.now, x.before).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %` : '—'}`]} />
          </section>

          <div className="grid-forms" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
            {[['Los que más crecieron', up], ['Los que más cayeron', down]].map(([title, list]) => (
              <section key={title} className="card viz-panel">
                <h2>{title}</h2>
                {!list.length ? <p className="viz-empty">Ninguno.</p> : (
                  <ul className="ranking">
                    {list.map((f) => (
                      <li key={f.id}>
                        <span><strong>{f.name}</strong><span className="small" style={{ display: 'block' }}>{kgLabel(f.before)} → {kgLabel(f.now)}</span></span>
                        <span className="r"><strong>{f.diff > 0 ? '+' : '−'}{kgLabel(Math.abs(f.diff))}</strong><span style={{ display: 'block' }}><Delta now={f.now} before={f.before} /></span></span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          <section className="card viz-panel">
            <h2>Todos los gustos</h2>
            <TableToggle rows={[...merged].sort((a, b) => b.now - a.now)} filename={`comparacion_${r.cur.from}_${r.cur.to}.csv`} columns={[
              { key: 'name', label: 'Gusto' },
              { key: 'category', label: 'Categoría' },
              { key: 'before', label: r.prevName, align: 'r', render: (x) => kgLabel(x.before), csv: (x) => kgCsv(x.before) },
              { key: 'now', label: r.curName, align: 'r', render: (x) => kgLabel(x.now), csv: (x) => kgCsv(x.now) },
              { key: 'diff', label: 'Diferencia (kg)', align: 'r', render: (x) => `${x.diff > 0 ? '+' : x.diff < 0 ? '−' : ''}${kgLabel(Math.abs(x.diff))}`, csv: (x) => kgCsv(x.diff) },
              { key: 'diff_pct', label: 'Diferencia (%)', align: 'r', render: (x) => <Delta now={x.now} before={x.before} />, csv: (x) => (x.diff_pct == null ? '' : x.diff_pct.toLocaleString('es-AR', { maximumFractionDigits: 1, useGrouping: false })) },
            ]} />
          </section>
        </>
      )}
    </>
  );
}
