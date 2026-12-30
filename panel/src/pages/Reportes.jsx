import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { kg, todayIso } from '../format.js';
import { Loading, Notice } from '../components/ui.jsx';

const MODES = [['7d', 'Últimos 7 días'], ['30d', 'Últimos 30 días'], ['since_load', 'Desde la última carga de cada sabor'], ['range', 'Fechas a elección']];
const REPS = [
  ['kg1_1', '1 kg · 1'], ['kg1_2', '1 kg · 2'], ['kg1_3', '1 kg · 3'], ['kg1_4', '1 kg · 4'],
  ['half_1', '½ kg · 1'], ['half_2', '½ kg · 2'], ['half_3', '½ kg · 3'],
  ['quarter_1', '¼ kg · 1'], ['quarter_2', '¼ kg · 2'], ['quarter_3', '¼ kg · 3'],
  ['cuc_1', 'Cucurucho · 1'], ['cuc_2', 'Cucurucho · 2'], ['vg_1', 'Vaso grande · 1'], ['vg_2', 'Vaso grande · 2'],
  ['vc_1', 'Vaso chico · 1'], ['vc_2', 'Vaso chico · 2'],
];

function daysAgoIso(n) {
  const d = new Date(`${todayIso()}T12:00:00-03:00`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export default function Reportes() {
  const [mode, setMode] = useState('7d');
  const [from, setFrom] = useState(daysAgoIso(6));
  const [to, setTo] = useState(todayIso());
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const query = mode === 'range' ? `mode=range&from=${from}&to=${to}` : `mode=${mode}`;

  useEffect(() => {
    if (mode === 'range' && (!from || !to)) return;
    let alive = true;
    setLoading(true);
    setError('');
    api(`/reports?${query}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [query]);

  const t = data?.totals;
  const dispTotal = t ? t.display_in_orders + t.display_out_orders : 0;
  const withOrders = data ? data.rows.filter((r) => r.display_in_orders + r.display_out_orders > 0 || r.display_days > 0) : [];
  const hours = (h) => `${Number(h).toLocaleString('es-AR', { maximumFractionDigits: 1 })} h`;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Reportes</h1>
          <p className="sub">El día cierra a las 05:00: lo vendido hasta esa hora cuenta para el día anterior.</p>
        </div>
        <a className="btn green" href={`/api/admin/reports.xlsx?${query}`} download>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
          Exportar Excel (.xlsx)
        </a>
      </div>

      <div className="card">
        <div className="pills" role="group" aria-label="Período">
          {MODES.map(([k, label]) => (
            <button key={k} type="button" className={`pill ${mode === k ? 'on' : ''}`} aria-pressed={mode === k} onClick={() => setMode(k)}>{label}</button>
          ))}
        </div>
        {mode === 'range' && (
          <div className="row">
            <div className="field"><label htmlFor="d1">Desde</label><input id="d1" type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="field"><label htmlFor="d2">Hasta</label><input id="d2" type="date" className="input" value={to} min={from} max={todayIso()} onChange={(e) => setTo(e.target.value)} /></div>
          </div>
        )}
        {data && <p className="small" style={{ margin: 0 }}>{data.period.label}{data.period.start_label ? `: ${data.period.start_label} a ${data.period.end_label}` : ''}{mode === 'since_load' ? ' · cada sabor arranca en su propia fecha (columna Desde)' : ''}</p>}
      </div>

      <Notice kind="error">{error}</Notice>
      {!data || loading ? <Loading /> : (
        <>
          <div className="grid-cards">
            <div className="stat"><span className="label">Peso vendido</span><span className="value">{kg(t.sold_grams)}</span></div>
            <div className="stat"><span className="label">Peso perdido</span><span className="value" style={{ color: 'var(--red-text)' }}>{kg(t.lost_grams)}</span><span className="small">Degustaciones + servido extra + mermas y ajustes</span></div>
            <div className="stat"><span className="label">Degustaciones</span><span className="value">{t.tastings}</span><span className="small">{t.tastings_cup} de vasito · {t.tastings_spoon} de cucharita</span></div>
            <div className="stat"><span className="label">Elegidos estando en vitrina</span><span className="value">{dispTotal ? `${Math.round((t.display_in_orders / dispTotal) * 100)} %` : '—'}</span><span className="small">{t.display_in_orders} de {dispTotal} veces que se pidió un sabor</span></div>
          </div>

          <div>
            <h2>Vista previa del Excel</h2>
            <p className="small" style={{ margin: '6px 0 0' }}>"1 kg · 2" = veces que el sabor salió en un kilo de 2 sabores. En el Excel cada columna lleva el nombre completo, y vienen tres hojas más: Vitrina, Vitrina por día y Detalle de ventas.</p>
          </div>
          <div className="table-wrap">
            <table className="t compact" style={{ minWidth: 2080 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: '9%' }}>Sabor</th>
                  <th scope="col" style={{ width: '7%' }}>Desde</th>
                  <th scope="col" className="r" style={{ width: '5%' }}>Stock inicial</th>
                  {REPS.map(([k, h]) => <th key={k} scope="col" className="r" style={{ width: '3.6%' }}>{h}</th>)}
                  <th scope="col" className="r" style={{ width: '4%' }}>Degust. vasito</th>
                  <th scope="col" className="r" style={{ width: '4%' }}>Degust. cucharita</th>
                  <th scope="col" className="r" style={{ width: '5%' }}>Peso vendido</th>
                  <th scope="col" className="r" style={{ width: '5%' }}>Peso perdido</th>
                  <th scope="col" className="r" style={{ width: '4%' }}>Pedidos</th>
                  <th scope="col" className="r" style={{ width: '5.4%' }}>Stock actual</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.flavor_id}>
                    <th scope="row" style={{ whiteSpace: 'nowrap' }}>{r.flavor}</th>
                    <td style={{ whiteSpace: 'nowrap' }}>{r.since_label}</td>
                    <td className="r">{kg(r.stock_start_grams, { unit: false })}</td>
                    {REPS.map(([k]) => <td key={k} className="r">{r[k] || ''}</td>)}
                    <td className="r">{r.tastings_cup || ''}</td>
                    <td className="r">{r.tastings_spoon || ''}</td>
                    <td className="r" style={{ fontWeight: 600 }}>{kg(r.sold_grams, { unit: false })}</td>
                    <td className="r" style={{ color: 'var(--red-text)' }}>{kg(r.lost_grams, { unit: false })}</td>
                    <td className="r">{r.orders}</td>
                    <td className="r" style={{ fontWeight: 600 }}>{kg(r.stock_end_grams, { unit: false })}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td><br /></td>
                  <td className="r">{kg(t.stock_start_grams, { unit: false })}</td>
                  {REPS.map(([k]) => <td key={k} className="r">{t[k]}</td>)}
                  <td className="r">{t.tastings_cup}</td>
                  <td className="r">{t.tastings_spoon}</td>
                  <td className="r">{kg(t.sold_grams, { unit: false })}</td>
                  <td className="r">{kg(t.lost_grams, { unit: false })}</td>
                  <td className="r">{t.orders}</td>
                  <td className="r">{kg(t.stock_end_grams, { unit: false })}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <h2>Vitrina</h2>
          <div className="table-wrap">
            <table className="t" style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: '22%' }}>Sabor</th>
                  <th scope="col" className="r" style={{ width: '10%' }}>Días en vitrina</th>
                  <th scope="col" className="r" style={{ width: '11%' }}>Horas en vitrina</th>
                  <th scope="col" className="r" style={{ width: '11%' }}>Pedidos en vitrina</th>
                  <th scope="col" className="r" style={{ width: '12%' }}>Pedidos fuera de vitrina</th>
                  <th scope="col" className="r" style={{ width: '10%' }}>% en vitrina</th>
                  <th scope="col" className="r" style={{ width: '12%' }}>Kg en vitrina</th>
                  <th scope="col" className="r" style={{ width: '12%' }}>Kg fuera de vitrina</th>
                </tr>
              </thead>
              <tbody>
                {withOrders.map((r) => {
                  const n = r.display_in_orders + r.display_out_orders;
                  return (
                    <tr key={r.flavor_id}>
                      <th scope="row">{r.flavor}</th>
                      <td className="r">{r.display_days}</td>
                      <td className="r">{hours(r.display_hours)}</td>
                      <td className="r">{r.display_in_orders}</td>
                      <td className="r">{r.display_out_orders}</td>
                      <td className="r">{n ? `${Math.round((r.display_in_orders / n) * 100)} %` : '—'}</td>
                      <td className="r">{kg(r.display_in_sold_grams, { unit: false })}</td>
                      <td className="r">{kg(r.display_out_sold_grams, { unit: false })}</td>
                    </tr>
                  );
                })}
                {!withOrders.length && <tr><td colSpan={8} className="small">No hay pedidos ni sabores en vitrina en este período.</td></tr>}
              </tbody>
            </table>
          </div>

          <details className="by-day" style={{ marginTop: 16 }}>
            <summary><strong>Vitrina por día</strong> <span className="small">({data.display_days.length} filas · también en el Excel)</span></summary>
            <p className="small" style={{ margin: '8px 0' }}>Cada día va de corte a corte: las ventas de madrugada cuentan para el día anterior. Horas en vitrina: de las 24 del día.</p>
            <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
              <table className="t" style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: '16%' }}>Día</th>
                    <th scope="col" style={{ width: '28%' }}>Sabor</th>
                    <th scope="col" style={{ width: '12%' }}>En vitrina</th>
                    <th scope="col" className="r" style={{ width: '14%' }}>Horas en vitrina</th>
                    <th scope="col" className="r" style={{ width: '14%' }}>Pedidos</th>
                    <th scope="col" className="r" style={{ width: '16%' }}>Kg vendidos</th>
                  </tr>
                </thead>
                <tbody>
                  {data.display_days.map((d) => (
                    <tr key={`${d.day}-${d.flavor_id}`}>
                      <td>{d.day_label}</td>
                      <th scope="row">{d.flavor}</th>
                      <td>{d.in_display ? 'Sí' : 'No'}</td>
                      <td className="r">{hours(d.hours)}</td>
                      <td className="r">{d.orders}</td>
                      <td className="r">{kg(d.sold_grams, { unit: false })}</td>
                    </tr>
                  ))}
                  {!data.display_days.length && <tr><td colSpan={6} className="small">Sin datos de vitrina en este período.</td></tr>}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </>
  );
}
