import { useState } from 'react';
import { api } from '../../api.js';
import { Loading, Notice } from '../../components/ui.jsx';
import {
  Segmented, HBarChart, TableToggle, Kpi, VizHeader, useApi, kgLabel, dmy, dowDm,
} from '../../components/viz.jsx';

const WINDOWS = [{ value: 7, label: 'Últimos 7 días' }, { value: 14, label: 'Últimos 14 días' }, { value: 30, label: 'Últimos 30 días' }];
const num = (v, d = 1) => Number(v).toLocaleString('es-AR', { maximumFractionDigits: d });
const UNIT = { u: 'u', g: 'g' };

export default function Baldes() {
  const [days, setDays] = useState(14);
  const r = useApi(`/stats/runway?days=${days}`, api);
  const d = r.data;
  const withDays = d ? d.flavors.filter((f) => f.days_left != null) : [];
  const soon = withDays.filter((f) => f.days_left <= 2);
  const daysMetric = { value: (x) => x.days_left, label: (v) => `${num(v)} días`, tick: (v) => num(v, 0), note: 'Días que quedan, al ritmo de venta actual' };
  const label = (x) => `${num(x.days_left)} ${x.days_left === 1 ? 'día' : 'días'} · ${x.date_out ? dowDm(x.date_out) : ''}`;

  return (
    <>
      <VizHeader title="Cuándo se termina cada balde" sub="Cuántos días le quedan a cada gusto y a cada complemento según lo que se viene vendiendo. Sirve para saber qué pedirle al proveedor." />
      <div className="viz-filters">
        <Segmented label="Promedio de" value={days} onChange={setDays} options={WINDOWS} />
        {d && <p className="viz-period">Promedio del <strong>{dmy(d.from)}</strong> al <strong>{dmy(d.to)}</strong> ({d.open_days} {d.open_days === 1 ? 'día' : 'días'} con ventas) · stock de hoy</p>}
      </div>
      {r.error ? <Notice kind="error">{r.error}</Notice> : !d ? <Loading /> : (
        <>
          <div className="grid-cards">
            <Kpi label="Se terminan en 2 días o menos" value={`${soon.length} ${soon.length === 1 ? 'gusto' : 'gustos'}`} sub={soon.slice(0, 3).map((f) => f.name).join(', ') || 'Ninguno'} />
            <Kpi label="El primero en terminarse" value={withDays[0]?.name || '—'} sub={withDays[0] ? label(withDays[0]) : 'Sin datos'} />
            <Kpi label="Complemento más justo" value={d.toppings.find((t) => t.days_left != null)?.name || '—'} sub={d.toppings.find((t) => t.days_left != null) ? label(d.toppings.find((t) => t.days_left != null)) : 'Sin consumo cargado'} />
          </div>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Gustos</h2>
              <p className="small">Stock actual dividido por lo que se usa por día (ventas, servido extra y degustaciones). Los gustos con base (como Sambayón Adaggio) cuentan en el balde de la base.</p>
            </div>
            {d.open_days === 0 ? <p className="viz-empty">No hay ventas en los últimos {days} días para calcular el ritmo.</p> : (
              <HBarChart rows={withDays} metric={daysMetric} labelFor={label} emptyText="Ningún gusto con stock y ventas recientes."
                tip={(x) => [label(x), `Stock: ${kgLabel(Math.max(0, x.stock_grams))}`, `Se usan ${kgLabel(x.daily_grams)} por día`]} />
            )}
            <TableToggle rows={d.flavors} filename={`dias-de-stock_${d.today}.csv`} columns={[
              { key: 'name', label: 'Gusto' },
              { key: 'stock_grams', label: 'Stock', align: 'r', render: (x) => kgLabel(x.stock_grams), csv: (x) => (x.stock_grams / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false }) },
              { key: 'daily_grams', label: 'Uso por día', align: 'r', render: (x) => kgLabel(x.daily_grams), csv: (x) => (x.daily_grams / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3, useGrouping: false }) },
              { key: 'days_left', label: 'Días que quedan', align: 'r', render: (x) => (x.days_left == null ? 'sin ventas recientes' : num(x.days_left)), csv: (x) => (x.days_left == null ? '' : num(x.days_left).replace('.', '')) },
              { key: 'date_out', label: 'Se termina aprox.', align: 'r', render: (x) => (x.date_out ? dowDm(x.date_out) : '—'), csv: (x) => (x.date_out ? dmy(x.date_out) : '') },
            ]} />
          </section>

          <section className="card viz-panel">
            <div className="viz-head">
              <h2>Complementos</h2>
              <p className="small">Cerezas, nueces, almendras y los demás complementos, con lo que se descuenta en cada venta.</p>
            </div>
            <HBarChart rows={d.toppings.filter((t) => t.days_left != null)} metric={daysMetric} labelFor={label}
              emptyText="Todavía no hay consumo de complementos (hay que cargar cuánto se usa por kg en Complementos)."
              tip={(x) => [label(x), `Stock: ${num(Math.max(0, x.stock_qty), 0)} ${UNIT[x.unit]}`, `Se usan ${num(x.daily_qty)} ${UNIT[x.unit]} por día`]} />
            <TableToggle rows={d.toppings} filename={`dias-de-complementos_${d.today}.csv`} columns={[
              { key: 'name', label: 'Complemento' },
              { key: 'stock_qty', label: 'Stock', align: 'r', render: (x) => `${num(x.stock_qty)} ${UNIT[x.unit]}` },
              { key: 'daily_qty', label: 'Uso por día', align: 'r', render: (x) => `${num(x.daily_qty)} ${UNIT[x.unit]}` },
              { key: 'days_left', label: 'Días que quedan', align: 'r', render: (x) => (x.days_left == null ? 'sin consumo' : num(x.days_left)) },
              { key: 'date_out', label: 'Se termina aprox.', align: 'r', render: (x) => (x.date_out ? dowDm(x.date_out) : '—'), csv: (x) => (x.date_out ? dmy(x.date_out) : '') },
            ]} />
          </section>
        </>
      )}
    </>
  );
}
