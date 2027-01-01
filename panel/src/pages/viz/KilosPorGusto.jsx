import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  RangeFilter, Segmented, HBarChart, FlavorPicker, TableToggle, Kpi, kgColumn, kgLabel, dmy,
  addDays, monthStart, monthEnd, addMonths, yearStart,
} from '../../components/viz.jsx';

function presetsFor(meta) {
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

const SAVED = 'adaggio.viz.comparar';

export default function KilosPorGusto() {
  const [meta, setMeta] = useState(null);
  const [range, setRange] = useState(null);
  const [data, setData] = useState(null);
  const [cat, setCat] = useState(null);
  const [picked, setPicked] = useState(() => {
    try { return JSON.parse(localStorage.getItem(SAVED) || '[]'); } catch { return []; }
  });
  const [error, setError] = useState('');

  useEffect(() => {
    api('/stats/meta').then((m) => {
      setMeta(m);
      setCat(m.categories[0]?.id ?? null);
      setRange({ from: m.first_date && m.first_date > addDays(m.today, -29) ? m.first_date : addDays(m.today, -29), to: m.today });
    }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!range) return;
    setData(null);
    api(`/stats/by-flavor?from=${range.from}&to=${range.to}`).then(setData).catch((e) => setError(e.message));
  }, [range]);
  useEffect(() => {
    try { localStorage.setItem(SAVED, JSON.stringify(picked)); } catch { /* sin almacenamiento */ }
  }, [picked]);

  const byCat = useMemo(() => {
    if (!data) return [];
    const total = data.flavors.filter((f) => f.category_id === cat).reduce((a, f) => a + f.grams, 0);
    return data.flavors.filter((f) => f.category_id === cat)
      .map((f) => ({ ...f, share: total ? (f.grams / total) * 100 : 0 }))
      .sort((a, b) => b.grams - a.grams || a.name.localeCompare(b.name));
  }, [data, cat]);
  const compared = useMemo(() => {
    if (!data) return [];
    const map = new Map(data.flavors.map((f) => [f.id, f]));
    const all = new Map(meta.categories.flatMap((c) => c.flavors.map((f) => [f.id, f])));
    return picked.filter((id) => all.has(id)).map((id) => map.get(id) || { ...all.get(id), grams: 0, orders: 0 });
  }, [data, picked, meta]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!meta || !range) return <Loading />;

  const catName = meta.categories.find((c) => c.id === cat)?.name || '';
  const catTotals = meta.categories.map((c) => ({ ...c, grams: data ? data.flavors.filter((f) => f.category_id === c.id).reduce((a, f) => a + f.grams, 0) : 0 }));
  const top = data ? [...data.flavors].sort((a, b) => b.grams - a.grams)[0] : null;
  const topCat = [...catTotals].sort((a, b) => b.grams - a.grams)[0];
  const period = `${dmy(range.from)} al ${dmy(range.to)}`;
  const fileBase = `kilos-por-gusto_${range.from}_${range.to}`;

  return (
    <>
      <div>
        <Link to="/visualizacion" className="back-link">← Visualización</Link>
        <h1>Kilos vendidos por gusto</h1>
        <p className="sub">Kilos vendidos de cada gusto (sin el servido extra ni las degustaciones, y sin los pedidos anulados).</p>
      </div>

      <RangeFilter range={range} onChange={setRange} presets={presetsFor(meta)} meta={meta} />

      {!data ? <Loading /> : (
        <>
          <div className="grid-cards">
            <Kpi label="Total vendido" value={kgLabel(data.total_grams)} sub={period} />
            <Kpi label="Gusto más vendido" value={top && top.grams > 0 ? top.name : '—'} sub={top && top.grams > 0 ? kgLabel(top.grams) : 'Sin ventas'} />
            <Kpi label="Categoría más vendida" value={topCat && topCat.grams > 0 ? topCat.name : '—'} sub={topCat && topCat.grams > 0 ? kgLabel(topCat.grams) : 'Sin ventas'} />
          </div>

          <section className="card viz-panel">
            <div className="viz-head">
              <div>
                <h2>Ranking por categoría</h2>
                <p className="small">{catName} · del {period} · total {kgLabel(byCat.reduce((a, f) => a + f.grams, 0))}</p>
              </div>
            </div>
            <Segmented label="Categoría" value={cat} onChange={setCat}
              options={meta.categories.map((c) => ({ value: c.id, label: c.name }))} />
            <HBarChart rows={byCat} />
            <TableToggle rows={byCat} filename={`${fileBase}_${catName}.csv`}
              columns={[{ key: 'name', label: 'Gusto' }, kgColumn, { key: 'orders', label: 'Pedidos', align: 'r' },
                { key: 'share', label: '% de la categoría', align: 'r', render: (r) => `${r.share.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`, csv: (r) => r.share.toLocaleString('es-AR', { maximumFractionDigits: 1, useGrouping: false }) }]} />
          </section>

          <section className="card viz-panel">
            <div className="viz-head">
              <div>
                <h2>Comparar gustos</h2>
                <p className="small">Elegí los gustos que quieras comparar; las barras salen en el orden en que los agregás · del {period}</p>
              </div>
            </div>
            <FlavorPicker categories={meta.categories} selected={picked} onChange={setPicked} />
            <HBarChart rows={compared} allowZero emptyText="Agregá dos o más gustos para compararlos." />
            {compared.length > 0 && (
              <TableToggle rows={compared} filename={`${fileBase}_comparacion.csv`}
                columns={[{ key: 'name', label: 'Gusto' }, kgColumn, { key: 'orders', label: 'Pedidos', align: 'r' }]} />
            )}
          </section>

          <section className="card viz-panel">
            <h2>Todas las categorías</h2>
            <p className="small">Del {period}</p>
            <HBarChart rows={catTotals.map((c) => ({ id: c.id, name: c.name, grams: c.grams }))} />
          </section>
        </>
      )}
    </>
  );
}
