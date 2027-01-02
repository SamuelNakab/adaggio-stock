import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  RangeFilter, Segmented, PairHBarChart, ColumnChart, TableToggle, Kpi, VizHeader, useApi, rangePresets, defaultRange,
  pctLabel, kgLabel, dmy, BAR, BAR_SOFT,
} from '../../components/viz.jsx';

const GROUPS = [{ value: 'day', label: 'Día' }, { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }];
const kg100 = (g) => (g === null || g === undefined ? '—' : kgLabel(g));

export default function Vitrina() {
  const [meta, setMeta] = useState(null);
  const [range, setRange] = useState(null);
  const [cat, setCat] = useState('all');
  const [group, setGroup] = useState('day');
  const [error, setError] = useState('');
  useEffect(() => {
    api('/stats/meta').then((m) => { setMeta(m); setRange(defaultRange(m)); }).catch((e) => setError(e.message));
  }, []);
  const q = range ? `from=${range.from}&to=${range.to}` : null;
  const eff = useApi(q && `/stats/vitrina?${q}`, api);
  const share = useApi(q && `/stats/vitrina-share?${q}&group=${group}`, api);

  const rows = useMemo(() => {
    if (!eff.data) return [];
    return eff.data.flavors.filter((f) => cat === 'all' || f.category_id === cat);
  }, [eff.data, cat]);
  const chartRows = rows.filter((f) => f.enough).sort((a, b) => b.uplift - a.uplift);
  const few = rows.filter((f) => !f.enough).length;

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!meta || !range) return <Loading />;
  const period = `${dmy(range.from)} al ${dmy(range.to)}`;
  const s = share.data;
  const expected = s && s.active_flavors ? (s.avg_flavors_in_display / s.active_flavors) * 100 : null;
  const gains = chartRows.filter((f) => f.uplift > 0).length;

  return (
    <>
      <VizHeader title="Efecto vitrina" sub="Cuánto más se vende un gusto cuando está en la vitrina, comparando los mismos períodos con y sin él expuesto." />
      <RangeFilter range={range} onChange={setRange} presets={rangePresets(meta)} meta={meta} />

      {s && (
        <div className="grid-cards">
          <Kpi label="Kilos vendidos que estaban en la vitrina" value={pctLabel(s.pct)} sub={`${kgLabel(s.vitrina_grams)} de ${kgLabel(s.total_grams)}`} />
          <Kpi label="Lo esperable sin efecto vitrina" value={pctLabel(expected)} sub={`en promedio hubo ${s.avg_flavors_in_display.toLocaleString('es-AR', { maximumFractionDigits: 1 })} de ${s.active_flavors} gustos en la vitrina`} />
          <Kpi label="Gustos que venden más en la vitrina" value={eff.data ? `${gains} de ${chartRows.length}` : '…'} sub="entre los que tienen datos suficientes" />
        </div>
      )}

      <section className="card viz-panel">
        <div className="viz-head">
          <h2>Con y sin vitrina, por gusto</h2>
          <p className="small">Kilos que se venden de cada gusto cada 100 pedidos del local, cuando está en la vitrina y cuando no · del {period}</p>
        </div>
        <Segmented label="Categoría" value={cat} onChange={setCat}
          options={[{ value: 'all', label: 'Todas' }, ...meta.categories.map((c) => ({ value: c.id, label: c.name }))]} />
        {eff.error ? <Notice kind="error">{eff.error}</Notice> : !eff.data ? <Loading /> : eff.data.orders === 0 ? (
          <p className="viz-empty">No hay pedidos con la vitrina cargada en este período. Cargá qué hay en cada basqueta en la pantalla Vitrina.</p>
        ) : (
          <>
            <PairHBarChart rows={chartRows} emptyText="Ningún gusto tiene todavía datos suficientes con y sin vitrina."
              a={{ label: 'En la vitrina', color: BAR, value: (r) => r.per100_in / 1000 }}
              b={{ label: 'Fuera de la vitrina', color: BAR_SOFT, value: (r) => r.per100_out / 1000 }}
              metric={{ label: (v) => `${v.toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg`, tick: (v) => v.toLocaleString('es-AR', { maximumFractionDigits: 1 }), note: 'Kilos cada 100 pedidos del local · ordenados de mayor a menor diferencia' }}
              tip={(r) => [`En la vitrina: ${kg100(r.per100_in)} cada 100 pedidos`, `Fuera: ${kg100(r.per100_out)} cada 100 pedidos`, `Diferencia: ${r.uplift >= 0 ? '+' : ''}${pctLabel(r.uplift)}`]} />
            <p className="small" style={{ margin: 0 }}>
              Se comparan kilos "cada 100 pedidos" para que no influya que haya días con más o menos gente.
              {few > 0 && ` ${few} ${few === 1 ? 'gusto queda' : 'gustos quedan'} afuera del gráfico porque tienen menos de ${eff.data.min_orders} pedidos con o sin vitrina (están en la tabla).`}
            </p>
            <TableToggle rows={rows} filename={`efecto-vitrina_${range.from}_${range.to}.csv`} columns={[
              { key: 'name', label: 'Gusto' },
              { key: 'orders_in', label: 'Pedidos del local con el gusto en vitrina', align: 'r' },
              { key: 'orders_out', label: 'Pedidos sin el gusto en vitrina', align: 'r' },
              { key: 'per100_in', label: 'Kg cada 100 pedidos (en vitrina)', align: 'r', render: (r) => kg100(r.per100_in), csv: (r) => (r.per100_in == null ? '' : (r.per100_in / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false })) },
              { key: 'per100_out', label: 'Kg cada 100 pedidos (fuera)', align: 'r', render: (r) => kg100(r.per100_out), csv: (r) => (r.per100_out == null ? '' : (r.per100_out / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false })) },
              { key: 'uplift', label: 'Diferencia', align: 'r', render: (r) => (r.enough ? `${r.uplift >= 0 ? '+' : ''}${pctLabel(r.uplift)}` : 'pocos datos'), csv: (r) => (r.enough && r.uplift != null ? r.uplift.toLocaleString('es-AR', { maximumFractionDigits: 1, useGrouping: false }) : '') },
            ]} />
          </>
        )}
      </section>

      <section className="card viz-panel">
        <div className="viz-head">
          <h2>Cuánto de lo vendido estaba en la vitrina</h2>
          <p className="small">Porcentaje de los kilos vendidos que eran de gustos expuestos en la vitrina en ese momento · del {period}</p>
        </div>
        <Segmented label="Agrupar por" value={group} onChange={setGroup} options={GROUPS} />
        {share.error ? <Notice kind="error">{share.error}</Notice> : !s ? <Loading /> : (
          <>
            <ColumnChart buckets={s.buckets} metric="pct" emptyText="No hay ventas con la vitrina cargada en este período."
              tip={(b) => [pctLabel(b.pct), `${kgLabel(b.vitrina_grams)} de ${kgLabel(b.total_grams)}`]} />
            <TableToggle rows={s.buckets} filename={`ventas-en-vitrina_${range.from}_${range.to}.csv`} columns={[
              { key: 'range_label', label: 'Período' },
              { key: 'total_grams', label: 'Kilos vendidos', align: 'r', render: (b) => kgLabel(b.total_grams), csv: (b) => (b.total_grams / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false }) },
              { key: 'vitrina_grams', label: 'Kilos de gustos en vitrina', align: 'r', render: (b) => kgLabel(b.vitrina_grams), csv: (b) => (b.vitrina_grams / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false }) },
              { key: 'pct', label: '% en vitrina', align: 'r', render: (b) => pctLabel(b.pct), csv: (b) => (b.pct == null ? '' : b.pct.toLocaleString('es-AR', { maximumFractionDigits: 1, useGrouping: false })) },
            ]} />
          </>
        )}
      </section>
    </>
  );
}
