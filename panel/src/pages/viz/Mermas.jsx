import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  RangeFilter, Segmented, HBarChart, TableToggle, Kpi, VizHeader, useApi, rangePresets, defaultRange, kgLabel, dmy, pctLabel,
} from '../../components/viz.jsx';

const KINDS = [
  { value: 'lost', label: 'Todo sin cobrar', help: 'Servido extra + degustaciones + mermas + faltantes en los recuentos' },
  { value: 'extra', label: 'Servido extra', help: 'El helado de más que se sirve en cada pedido (según cada tamaño)' },
  { value: 'tasting', label: 'Degustaciones', help: 'Vasitos y cucharitas de degustación' },
  { value: 'waste', label: 'Mermas', help: 'Lo que se cargó como merma (se cayó, se venció, etc.)' },
  { value: 'shortage', label: 'Faltantes', help: 'Lo que faltaba al hacer un recuento del balde' },
];
const kgCsv = (g) => (g / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false });

export default function Mermas() {
  const [meta, setMeta] = useState(null);
  const [range, setRange] = useState(null);
  const [kind, setKind] = useState('lost');
  const [error, setError] = useState('');
  useEffect(() => {
    api('/stats/meta').then((m) => { setMeta(m); setRange(defaultRange(m)); }).catch((e) => setError(e.message));
  }, []);
  const l = useApi(range && `/stats/losses?from=${range.from}&to=${range.to}`, api);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!meta || !range) return <Loading />;
  const d = l.data;
  const period = `${dmy(range.from)} al ${dmy(range.to)}`;
  const k = KINDS.find((x) => x.value === kind);
  const rows = d ? d.flavors.filter((f) => f[kind] > 0).map((f) => ({ ...f, grams: f[kind] })).sort((a, b) => b.grams - a.grams) : [];
  const t = d?.totals;

  return (
    <>
      <VizHeader title="Servido extra y mermas" sub="El helado que sale de los baldes sin cobrarse: dónde se va y en qué gustos." />
      <RangeFilter range={range} onChange={setRange} presets={rangePresets(meta)} meta={meta} />
      {l.error ? <Notice kind="error">{l.error}</Notice> : !d ? <Loading /> : (
        <>
          <div className="grid-cards">
            <Kpi label="Sin cobrar" value={kgLabel(t.lost)} sub={`${pctLabel(t.lost_pct)} de todo el helado que salió`} />
            <Kpi label="Servido extra" value={kgLabel(t.extra)} sub={`Degustaciones: ${kgLabel(t.tasting)}`} />
            <Kpi label="Mermas y faltantes" value={kgLabel(t.waste + t.shortage)} sub={`Mermas ${kgLabel(t.waste)} · faltantes ${kgLabel(t.shortage)}${t.surplus ? ` · sobrantes ${kgLabel(t.surplus)}` : ''}`} />
          </div>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Por gusto</h2>
              <p className="small">{k.help} · del {period}</p>
            </div>
            <Segmented label="Qué mostrar" value={kind} onChange={setKind} options={KINDS.map(({ value, label }) => ({ value, label }))} />
            <HBarChart rows={rows} metric={{ value: (r) => r.grams / 1000, label: (v) => `${v.toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg`, tick: (v) => v.toLocaleString('es-AR', { maximumFractionDigits: 1 }), note: `Kilos · ${k.label.toLowerCase()}` }}
              emptyText="Nada para mostrar en este período."
              tip={(r) => [`${kgLabel(r.grams)} (${k.label.toLowerCase()})`, `Vendido: ${kgLabel(r.sale)}`, `Sin cobrar: ${pctLabel(r.lost_pct)} de lo que salió del balde`]} />
            <TableToggle rows={d.flavors.filter((f) => f.sale || f.lost || f.surplus)} filename={`servido-extra-y-mermas_${range.from}_${range.to}.csv`} columns={[
              { key: 'name', label: 'Gusto' },
              { key: 'sale', label: 'Vendido', align: 'r', render: (r) => kgLabel(r.sale), csv: (r) => kgCsv(r.sale) },
              { key: 'extra', label: 'Servido extra', align: 'r', render: (r) => kgLabel(r.extra), csv: (r) => kgCsv(r.extra) },
              { key: 'tasting', label: 'Degustaciones', align: 'r', render: (r) => kgLabel(r.tasting), csv: (r) => kgCsv(r.tasting) },
              { key: 'waste', label: 'Mermas', align: 'r', render: (r) => kgLabel(r.waste), csv: (r) => kgCsv(r.waste) },
              { key: 'shortage', label: 'Faltantes', align: 'r', render: (r) => kgLabel(r.shortage), csv: (r) => kgCsv(r.shortage) },
              { key: 'surplus', label: 'Sobrantes', align: 'r', render: (r) => kgLabel(r.surplus), csv: (r) => kgCsv(r.surplus) },
              { key: 'lost_pct', label: '% sin cobrar', align: 'r', render: (r) => pctLabel(r.lost_pct), csv: (r) => (r.lost_pct == null ? '' : r.lost_pct.toLocaleString('es-AR', { maximumFractionDigits: 1, useGrouping: false })) },
            ]} />
          </section>
        </>
      )}
    </>
  );
}
