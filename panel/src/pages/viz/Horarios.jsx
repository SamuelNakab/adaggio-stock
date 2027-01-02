import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  RangeFilter, Segmented, Heatmap, HBarChart, TableToggle, Kpi, VizHeader, useApi, rangePresets, defaultRange, kgLabel, dmy,
} from '../../components/viz.jsx';

const hh = (h) => `${String(h).padStart(2, '0')} h`;
const num = (v, d = 1) => Number(v).toLocaleString('es-AR', { maximumFractionDigits: d });

export default function Horarios() {
  const [meta, setMeta] = useState(null);
  const [range, setRange] = useState(null);
  const [what, setWhat] = useState('orders');
  const [error, setError] = useState('');
  useEffect(() => {
    api('/stats/meta').then((m) => { setMeta(m); setRange(defaultRange(m)); }).catch((e) => setError(e.message));
  }, []);
  const h = useApi(range && `/stats/hours?from=${range.from}&to=${range.to}`, api);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!meta || !range) return <Loading />;
  const d = h.data;
  const period = `${dmy(range.from)} al ${dmy(range.to)}`;
  const cell = (row, hour) => {
    const c = d.cells.find((x) => x.dow === row.dow && x.hour === hour);
    if (!c) return 0;
    return what === 'orders' ? c.orders : c.grams / 1000;
  };
  const peak = d ? [...d.cells].sort((a, b) => (what === 'orders' ? b.orders - a.orders : b.grams - a.grams))[0] : null;
  const wdRows = d ? d.weekdays.map((w) => ({ ...w, name: w.name, grams: w.avg_grams, orders: Math.round(w.avg_orders * 10) / 10 })) : [];
  const open = wdRows.filter((w) => w.open_days > 0);
  const best = open.length ? [...open].sort((a, b) => b.grams - a.grams)[0] : null;
  const worst = open.length ? [...open].sort((a, b) => a.grams - b.grams)[0] : null;

  return (
    <>
      <VizHeader title="Horarios y días" sub="A qué hora y qué días de la semana hay más movimiento. Sirve para organizar los turnos y la reposición." />
      <RangeFilter range={range} onChange={setRange} presets={rangePresets(meta)} meta={meta} />
      {h.error ? <Notice kind="error">{h.error}</Notice> : !d ? <Loading /> : (
        <>
          <div className="grid-cards">
            <Kpi label="Horario con más pedidos" value={peak ? `${d.weekdays[peak.dow - 1].name} ${hh(peak.hour)}` : '—'} sub={peak ? `${peak.orders} pedidos en total en esa franja` : 'Sin pedidos'} />
            <Kpi label="Día más fuerte" value={best && best.grams ? best.name : '—'} sub={best && best.grams ? `${kgLabel(best.grams)} por día en promedio` : 'Sin ventas'} />
            <Kpi label="Día más flojo" value={worst && worst.grams ? worst.name : '—'} sub={worst && worst.grams ? `${kgLabel(worst.grams)} por día en promedio` : 'Sin ventas'} />
          </div>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Movimiento por día y hora</h2>
              <p className="small">Total de {what === 'orders' ? 'pedidos' : 'kilos vendidos'} en cada franja horaria · del {period}. Las horas de después de medianoche cuentan para el día anterior.</p>
            </div>
            <Segmented label="Qué mostrar" value={what} onChange={setWhat} options={[{ value: 'orders', label: 'Pedidos' }, { value: 'kg', label: 'Kilos' }]} />
            <Heatmap rows={d.weekdays} cols={d.hours} value={cell} rowLabel={(r) => r.name.slice(0, 3)} colLabel={hh}
              fmt={(v, short) => (what === 'orders' ? num(v, 0) : short ? num(v, v >= 10 ? 0 : 1) : kgLabel(v * 1000))}
              note={what === 'orders' ? 'Cada casilla: pedidos en esa hora' : 'Cada casilla: kilos vendidos en esa hora'} />
          </section>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Promedio por día de la semana</h2>
              <p className="small">{what === 'orders' ? 'Pedidos' : 'Kilos vendidos'} en promedio cada {what === 'orders' ? 'día' : 'día'} de ese tipo que abrió el local · del {period}</p>
            </div>
            <HBarChart rows={wdRows} metric={what === 'orders' ? { ...{ value: (r) => r.orders, label: (v) => `${num(v)} pedidos`, tick: (v) => num(v, 0), note: 'Pedidos por día, en promedio' } } : { value: (r) => r.grams / 1000, label: (v) => `${num(v, 2)} kg`, tick: (v) => num(v, 1), note: 'Kilos por día, en promedio' }}
              tip={(r) => [`${kgLabel(r.grams)} por día`, `${num(r.orders)} pedidos por día`, `${r.open_days} ${r.open_days === 1 ? 'día abierto' : 'días abiertos'} en el período`]} />
            <TableToggle rows={wdRows} filename={`dias-de-la-semana_${range.from}_${range.to}.csv`} columns={[
              { key: 'name', label: 'Día' },
              { key: 'open_days', label: 'Días abiertos', align: 'r' },
              { key: 'grams', label: 'Kilos por día (promedio)', align: 'r', render: (r) => kgLabel(r.grams), csv: (r) => (r.grams / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false }) },
              { key: 'orders', label: 'Pedidos por día (promedio)', align: 'r', render: (r) => num(r.orders), csv: (r) => num(r.orders).replace('.', '') },
            ]} />
          </section>
        </>
      )}
    </>
  );
}
