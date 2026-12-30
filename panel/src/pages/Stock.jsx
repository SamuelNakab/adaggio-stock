import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PushBanner } from '../components/Avisos.jsx';
import { api } from '../api.js';
import { fmtDateTime, kg } from '../format.js';
import { Loading, Notice, StatusChip } from '../components/ui.jsx';

const ORDER = { red: 0, yellow: 1, ok: 2 };

export default function Stock() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    api('/stock').then(setData).catch((e) => setError(e.message));
  }, []);

  const flavors = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return data.flavors
      .filter((f) => f.active)
      .filter((f) => filter === 'all' || f.status === filter)
      .filter((f) => !needle || f.name.toLowerCase().includes(needle))
      .sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  }, [data, filter, q]);

  if (error) return <Notice kind="error">{error}</Notice>;
  if (!data) return <Loading />;
  const active = data.flavors.filter((f) => f.active);
  const count = (s) => active.filter((f) => f.status === s).length;
  const s = data.summary;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Stock</h1>
          <p className="sub">Actualizado {fmtDateTime(new Date())}</p>
        </div>
        <span style={{ display: 'inline-flex', gap: 8 }}>
          <Link className="btn ghost" to="/complementos">Complementos</Link>
          <Link className="btn" to="/mermas">Cargar o ajustar stock</Link>
        </span>
      </div>
      <PushBanner />

      <div className="grid-cards">
        <div className="stat"><span className="label">En rojo</span><span className="value" style={{ color: 'var(--red-text)' }}>{s.red} {s.red === 1 ? 'sabor' : 'sabores'}</span></div>
        <div className="stat"><span className="label">En amarillo</span><span className="value" style={{ color: '#8a6400' }}>{s.yellow} {s.yellow === 1 ? 'sabor' : 'sabores'}</span></div>
        <Link className={`stat ${s.pending_loads ? 'warn' : ''}`} to="/validar">
          <span className="label">Cargas por validar</span>
          <span className="value">{s.pending_loads} {s.pending_loads === 1 ? 'carga' : 'cargas'} →</span>
        </Link>
        <div className="stat">
          <span className="label">Último aviso</span>
          <span className="value" style={{ fontSize: 20, lineHeight: 1.6 }}>{s.last_alert ? fmtDateTime(s.last_alert.sent_at) : 'Todavía ninguno'}</span>
          {s.last_alert && !s.last_alert.ok && <span className="small">{s.last_alert.detail}</span>}
        </div>
      </div>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="pills" role="group" aria-label="Filtrar por estado">
          {[['all', `Todos (${active.length})`], ['red', `Rojo (${count('red')})`], ['yellow', `Amarillo (${count('yellow')})`], ['ok', `OK (${count('ok')})`]].map(([k, label]) => (
            <button key={k} type="button" className={`pill ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
        <label className="sr-only" htmlFor="buscar">Buscar sabor</label>
        <input id="buscar" className="input" style={{ width: 260 }} type="search" placeholder="Buscar sabor…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="table-wrap">
        <table className="t stock-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: '22%' }}>Sabor</th>
              <th scope="col" className="hide-m" style={{ width: '12%' }}>Categoría</th>
              <th scope="col" className="r" style={{ width: '12%' }}>Stock actual</th>
              <th scope="col" className="r hide-m" style={{ width: '15%' }}>Amarillo con o menos</th>
              <th scope="col" className="r hide-m" style={{ width: '15%' }}>Rojo con o menos</th>
              <th scope="col" style={{ width: '9%' }}>Estado</th>
              <th scope="col" className="hide-m" style={{ width: '15%' }}>Última carga validada</th>
            </tr>
          </thead>
          <tbody>
            {flavors.map((f) => (
              <tr key={f.id}>
                <th scope="row">
                  {f.name}
                  {f.base_flavor && <div className="small" style={{ fontWeight: 400 }}>Balde de {f.base_flavor}</div>}
                </th>
                <td className="hide-m">{f.category}</td>
                <td className="r" style={{ fontWeight: 700, color: f.stock_grams < 0 ? 'var(--red-text)' : undefined }}>{kg(f.stock_grams)}</td>
                <td className="r hide-m">{kg(f.stock_yellow_grams)}</td>
                <td className="r hide-m">{kg(f.stock_red_grams)}</td>
                <td>
                  <StatusChip status={f.status} />
                  {f.reasons.some((r) => r.kind === 'topping') && (
                    <div className="small">Poco: {f.reasons.filter((r) => r.kind === 'topping').map((r) => r.name.toLowerCase()).join(', ')}</div>
                  )}
                </td>
                <td className="hide-m">{f.last_load_at ? fmtDateTime(f.last_load_at) : 'Sin cargas'}</td>
              </tr>
            ))}
            {!flavors.length && <tr><td colSpan={7} className="small">No hay sabores con ese filtro.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: -8 }}>Un balde lleno tiene 6 kg. Los sabores sin ninguna carga validada no se marcan; el stock negativo siempre se ve en rojo e indica que se vendió más de lo cargado. Los gustos con base (por ejemplo Sambayón Adaggio) muestran el balde de la base y se marcan también si se termina alguno de sus complementos.</p>
    </>
  );
}
