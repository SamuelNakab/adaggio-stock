import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  RangeFilter, Segmented, ColumnChart, FlavorPicker, TableToggle, Kpi, kgColumn, kgLabel, dmy,
  addDays, addMonths, monthStart, yearStart, weekStart,
} from '../../components/viz.jsx';

const GROUPS = [
  { value: 'day', label: 'Día' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mes' },
  { value: 'year', label: 'Año' },
];
const UNIT = { day: 'día', week: 'semana', month: 'mes', year: 'año' };

function presetsFor(group, meta) {
  const t = meta.today;
  const first = meta.first_date;
  if (group === 'day') {
    return [
      { label: 'Últimos 7 días', from: addDays(t, -6), to: t },
      { label: 'Últimos 30 días', from: addDays(t, -29), to: t },
      { label: 'Últimos 90 días', from: addDays(t, -89), to: t },
      { label: 'Este mes', from: monthStart(t), to: t },
    ];
  }
  if (group === 'week') {
    return [
      { label: 'Últimas 8 semanas', from: addDays(weekStart(t), -7 * 7), to: t },
      { label: 'Últimas 12 semanas', from: addDays(weekStart(t), -11 * 7), to: t },
      { label: 'Últimas 26 semanas', from: addDays(weekStart(t), -25 * 7), to: t },
    ];
  }
  if (group === 'month') {
    return [
      { label: 'Últimos 6 meses', from: addMonths(t, -5), to: t },
      { label: 'Últimos 12 meses', from: addMonths(t, -11), to: t },
      { label: 'Este año', from: yearStart(t), to: t },
    ];
  }
  const list = [{ label: 'Últimos 3 años', from: yearStart(addMonths(t, -24)), to: t }];
  if (first) list.unshift({ label: 'Desde el inicio', from: yearStart(first), to: t });
  return list;
}
const defaultRange = (group, meta) => presetsFor(group, meta)[group === 'day' ? 1 : group === 'week' ? 1 : group === 'month' ? 1 : 0];

const SAVED = 'adaggio.viz.gusto';

function useTimeline(range, group, filter) {
  const [state, setState] = useState({ data: null, error: '' });
  useEffect(() => {
    if (!range || filter === undefined) return;
    setState({ data: null, error: '' });
    const f = filter ? `&${filter}` : '';
    api(`/stats/timeline?from=${range.from}&to=${range.to}&group=${group}${f}`)
      .then((data) => setState({ data, error: '' }))
      .catch((e) => setState({ data: null, error: e.message }));
  }, [range, group, filter]);
  return state;
}

export default function VentasEnElTiempo() {
  const [meta, setMeta] = useState(null);
  const [group, setGroup] = useState('day');
  const [range, setRange] = useState(null);
  const [cat, setCat] = useState('all');
  const [flavor, setFlavor] = useState(() => {
    try { return Number(localStorage.getItem(SAVED)) || null; } catch { return null; }
  });
  const [error, setError] = useState('');

  useEffect(() => {
    api('/stats/meta').then((m) => {
      setMeta(m);
      setRange(defaultRange('day', m));
      setFlavor((f) => f || m.categories[0]?.flavors[0]?.id || null);
    }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    try { if (flavor) localStorage.setItem(SAVED, String(flavor)); } catch { /* sin almacenamiento */ }
  }, [flavor]);

  const changeGroup = (g) => {
    setGroup(g);
    setRange(defaultRange(g, meta));
  };

  const catFilter = cat === 'all' ? '' : `category_id=${cat}`;
  const flavorFilter = flavor ? `flavor_id=${flavor}` : undefined;
  const top = useTimeline(range, group, meta ? catFilter : undefined);
  const one = useTimeline(range, group, meta ? flavorFilter : undefined);

  const flavorName = useMemo(() => meta?.categories.flatMap((c) => c.flavors).find((f) => f.id === flavor)?.name || '', [meta, flavor]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!meta || !range) return <Loading />;

  const catName = cat === 'all' ? 'Todas las categorías' : meta.categories.find((c) => c.id === cat)?.name;
  const period = `${dmy(range.from)} al ${dmy(range.to)}`;
  const d = top.data;
  const best = d ? [...d.buckets].sort((a, b) => b.grams - a.grams)[0] : null;
  const columns = [
    { key: 'range_label', label: group === 'day' ? 'Día' : 'Período' },
    kgColumn,
    { key: 'orders', label: 'Pedidos', align: 'r' },
  ];

  return (
    <>
      <div>
        <Link to="/visualizacion" className="back-link">← Visualización</Link>
        <h1>Ventas en el tiempo</h1>
        <p className="sub">Kilos vendidos en cada {UNIT[group]} (sin el servido extra ni las degustaciones, y sin los pedidos anulados).</p>
      </div>

      <RangeFilter range={range} onChange={setRange} presets={presetsFor(group, meta)} meta={meta}
        extra={<Segmented label="Agrupar por" value={group} onChange={changeGroup} options={GROUPS} />} />

      {d && (
        <div className="grid-cards">
          <Kpi label="Total vendido" value={kgLabel(d.total_grams)} sub={`${catName} · ${period}`} />
          <Kpi label={`Promedio por ${UNIT[group]}`} value={kgLabel(d.buckets.length ? d.total_grams / d.buckets.length : 0)} sub={`${d.buckets.length} ${d.buckets.length === 1 ? UNIT[group] : `${UNIT[group]}${UNIT[group].endsWith('s') ? '' : group === 'month' ? 'es' : 's'}`}`} />
          <Kpi label={`Mejor ${UNIT[group]}`} value={best && best.grams > 0 ? best.label : '—'} sub={best && best.grams > 0 ? kgLabel(best.grams) : 'Sin ventas'} />
        </div>
      )}

      <section className="card viz-panel">
        <div className="viz-head">
          <div>
            <h2>Por categoría</h2>
            <p className="small">{catName} · por {UNIT[group]} · del {period}</p>
          </div>
        </div>
        <Segmented label="Categoría" value={cat} onChange={setCat}
          options={[{ value: 'all', label: 'Todas' }, ...meta.categories.map((c) => ({ value: c.id, label: c.name }))]} />
        {top.error ? <Notice kind="error">{top.error}</Notice> : !d ? <Loading /> : (
          <>
            <ColumnChart buckets={d.buckets} />
            <TableToggle rows={d.buckets} columns={columns} filename={`ventas-por-${UNIT[group]}_${catName}_${range.from}_${range.to}.csv`} />
          </>
        )}
      </section>

      <section className="card viz-panel">
        <div className="viz-head">
          <div>
            <h2>Un gusto en particular</h2>
            <p className="small">{flavorName || 'Elegí un gusto'} · por {UNIT[group]} · del {period}{one.data ? ` · total ${kgLabel(one.data.total_grams)}` : ''}</p>
          </div>
        </div>
        <FlavorPicker single categories={meta.categories} selected={flavor ? [flavor] : []} onChange={(ids) => setFlavor(ids[0] || null)} placeholder="Elegí un gusto…" />
        {!flavor ? <p className="viz-empty">Elegí un gusto para ver sus ventas.</p> : one.error ? <Notice kind="error">{one.error}</Notice> : !one.data ? <Loading /> : (
          <>
            <ColumnChart buckets={one.data.buckets} />
            <TableToggle rows={one.data.buckets} columns={columns} filename={`ventas-por-${UNIT[group]}_${flavorName}_${range.from}_${range.to}.csv`} />
          </>
        )}
      </section>
    </>
  );
}
