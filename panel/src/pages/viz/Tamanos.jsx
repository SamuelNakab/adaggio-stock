import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  RangeFilter, Segmented, HBarChart, ColumnChart, TableToggle, Kpi, VizHeader, useApi, rangePresets, defaultRange, kgLabel, dmy, pctLabel,
} from '../../components/viz.jsx';

const GROUPS = [{ value: 'day', label: 'Día' }, { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }, { value: 'year', label: 'Año' }];
const num = (v, d = 1) => Number(v).toLocaleString('es-AR', { maximumFractionDigits: d });

export default function Tamanos() {
  const [meta, setMeta] = useState(null);
  const [range, setRange] = useState(null);
  const [what, setWhat] = useState('orders');
  const [size, setSize] = useState(null);
  const [group, setGroup] = useState('week');
  const [error, setError] = useState('');
  useEffect(() => {
    api('/stats/meta').then((m) => { setMeta(m); setRange(defaultRange(m)); }).catch((e) => setError(e.message));
  }, []);
  const q = range ? `from=${range.from}&to=${range.to}` : null;
  const sz = useApi(q && `/stats/sizes?${q}`, api);
  const sizes = sz.data ? sz.data.sizes.filter((s) => !s.is_tasting) : [];
  const chosen = size || sizes.slice().sort((a, b) => b.orders - a.orders)[0]?.code || null;
  const tl = useApi(q && chosen && `/stats/timeline?${q}&group=${group}&size=${encodeURIComponent(chosen)}`, api);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!meta || !range) return <Loading />;
  const period = `${dmy(range.from)} al ${dmy(range.to)}`;
  const d = sz.data;
  const top = sizes.length ? [...sizes].sort((a, b) => b.orders - a.orders)[0] : null;
  const totalKg = sizes.reduce((a, s) => a + s.grams, 0);
  const avgFlavors = d && d.total_orders ? sizes.reduce((a, s) => a + s.avg_flavors * s.orders, 0) / d.total_orders : 0;
  const tastings = d ? d.sizes.filter((s) => s.is_tasting) : [];

  return (
    <>
      <VizHeader title="Tamaños" sub="Cuántos cucuruchos, vasitos, cuartos, medios y kilos se venden, y cómo cambia con el tiempo." />
      <RangeFilter range={range} onChange={setRange} presets={rangePresets(meta)} meta={meta} />
      {sz.error ? <Notice kind="error">{sz.error}</Notice> : !d ? <Loading /> : (
        <>
          <div className="grid-cards">
            <Kpi label="Pedidos" value={num(d.total_orders, 0)} sub={`${kgLabel(totalKg)} · ${period}`} />
            <Kpi label="Tamaño más vendido" value={top && top.orders ? top.name : '—'} sub={top && top.orders ? `${pctLabel(top.share)} de los pedidos` : 'Sin pedidos'} />
            <Kpi label="Gustos por pedido (promedio)" value={d.total_orders ? num(avgFlavors, 1) : '—'} sub={tastings.some((t) => t.orders) ? `Degustaciones: ${tastings.filter((t) => t.orders).map((t) => `${t.name} ${t.orders}`).join(' · ')}` : 'Sin degustaciones'} />
          </div>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Por tamaño</h2>
              <p className="small">{what === 'orders' ? 'Cantidad de pedidos' : 'Kilos vendidos'} de cada tamaño · del {period}</p>
            </div>
            <Segmented label="Qué mostrar" value={what} onChange={setWhat} options={[{ value: 'orders', label: 'Pedidos' }, { value: 'kg', label: 'Kilos' }]} />
            <HBarChart rows={[...sizes].sort((a, b) => (what === 'orders' ? b.orders - a.orders : b.grams - a.grams))}
              metric={what === 'orders' ? { value: (r) => r.orders, label: (v) => `${num(v, 0)}`, tick: (v) => num(v, 0), note: 'Cantidad de pedidos' } : 'kg'}
              labelFor={what === 'orders' ? (r) => `${num(r.orders, 0)} · ${pctLabel(r.share, 0)}` : undefined}
              tip={(r) => [`${num(r.orders, 0)} pedidos (${pctLabel(r.share)})`, kgLabel(r.grams), `${num(r.avg_flavors)} gustos por pedido`]}
              emptyText="Sin pedidos en este período." />
            <TableToggle rows={sizes} filename={`tamanos_${range.from}_${range.to}.csv`} columns={[
              { key: 'name', label: 'Tamaño' },
              { key: 'orders', label: 'Pedidos', align: 'r' },
              { key: 'share', label: '% de los pedidos', align: 'r', render: (r) => pctLabel(r.share), csv: (r) => (r.share == null ? '' : r.share.toLocaleString('es-AR', { maximumFractionDigits: 1, useGrouping: false })) },
              { key: 'grams', label: 'Kilos', align: 'r', render: (r) => kgLabel(r.grams), csv: (r) => (r.grams / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false }) },
              { key: 'avg_flavors', label: 'Gustos por pedido', align: 'r', render: (r) => num(r.avg_flavors), csv: (r) => num(r.avg_flavors).replace('.', '') },
            ]} />
          </section>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Un tamaño en el tiempo</h2>
              <p className="small">Pedidos de {sizes.find((s) => s.code === chosen)?.name || '…'} por {GROUPS.find((g) => g.value === group).label.toLowerCase()} · del {period}</p>
            </div>
            <Segmented label="Tamaño" value={chosen} onChange={setSize} options={sizes.map((s) => ({ value: s.code, label: s.name }))} />
            <Segmented label="Agrupar por" value={group} onChange={setGroup} options={GROUPS} />
            {tl.error ? <Notice kind="error">{tl.error}</Notice> : !tl.data ? <Loading /> : (
              <>
                <ColumnChart buckets={tl.data.buckets} metric="orders" emptyText="Sin pedidos de este tamaño en el período."
                  tip={(b) => [`${b.orders} pedidos`, kgLabel(b.grams)]} />
                <TableToggle rows={tl.data.buckets} filename={`tamano_${chosen}_${range.from}_${range.to}.csv`} columns={[
                  { key: 'range_label', label: 'Período' }, { key: 'orders', label: 'Pedidos', align: 'r' },
                  { key: 'grams', label: 'Kilos', align: 'r', render: (b) => kgLabel(b.grams), csv: (b) => (b.grams / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false }) },
                ]} />
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}
