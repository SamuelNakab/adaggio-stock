import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDateTime, kg, localInputToIso, nowLocalInput, parseKg, parseNum } from '../format.js';
import { FlavorSelect, Loading, Notice } from '../components/ui.jsx';

const KIND = { load: 'Carga', waste: 'Merma', adjust: 'Ajuste' };

export default function Mermas() {
  const { refreshPending } = useOutletContext();
  const [flavors, setFlavors] = useState(null);
  const [moves, setMoves] = useState([]);
  const [orders, setOrders] = useState([]);
  const [msg, setMsg] = useState({ kind: '', text: '' });

  const [waste, setWaste] = useState({ flavor: null, grams: '', when: nowLocalInput(), reason: '' });
  const [adj, setAdj] = useState({ flavor: null, real: '' });
  const [load, setLoad] = useState({ flavor: null, kg: '' });

  const refresh = async () => {
    const [f, m, o] = await Promise.all([api('/flavors'), api('/movements?limit=30'), api('/orders?limit=20')]);
    setFlavors(f.flavors);
    setMoves(m.movements);
    setOrders(o.orders);
  };
  useEffect(() => { refresh().catch((e) => setMsg({ kind: 'error', text: e.message })); }, []);

  const run = async (fn, okText) => {
    try {
      await fn();
      setMsg({ kind: 'ok', text: okText });
      await refresh();
      return true;
    } catch (e) {
      setMsg({ kind: 'error', text: e.message });
      return false;
    }
  };

  if (!flavors) return msg.text ? <Notice kind="error">{msg.text}</Notice> : <Loading />;
  const byId = Object.fromEntries(flavors.map((f) => [f.id, f]));
  const adjFlavor = adj.flavor ? byId[adj.flavor] : null;
  const realKg = parseKg(adj.real);
  const diff = adjFlavor && realKg >= 0 ? realKg * 1000 - adjFlavor.stock_grams : null;

  const submitWaste = async (e) => {
    e.preventDefault();
    const grams = parseNum(waste.grams);
    if (!waste.flavor || !(grams > 0)) return setMsg({ kind: 'error', text: 'Elegí el sabor y poné los gramos.' });
    const ok = await run(() => api('/waste', { method: 'POST', body: { flavor_id: waste.flavor, grams, reason: waste.reason || undefined, occurred_at: localInputToIso(waste.when) } }),
      `Merma registrada: ${byId[waste.flavor].name}, ${grams} g.`);
    if (ok) setWaste({ flavor: null, grams: '', when: nowLocalInput(), reason: '' });
  };

  const submitAdj = async (e) => {
    e.preventDefault();
    if (!adj.flavor || !(realKg >= 0)) return setMsg({ kind: 'error', text: 'Elegí el sabor y poné el stock real en kg.' });
    const ok = await run(() => api('/adjustments', { method: 'POST', body: { flavor_id: adj.flavor, real_kg: realKg } }),
      `Ajuste guardado: ${byId[adj.flavor].name} quedó en ${kg(realKg * 1000)}.`);
    if (ok) setAdj({ flavor: null, real: '' });
  };

  const submitLoad = async (e) => {
    e.preventDefault();
    const value = parseKg(load.kg);
    if (!load.flavor || !(value > 0)) return setMsg({ kind: 'error', text: 'Elegí el sabor y poné los kg.' });
    const ok = await run(() => api('/stock-loads', { method: 'POST', body: { flavor_id: load.flavor, kg: value } }),
      `Carga enviada a validar: ${byId[load.flavor].name}, ${kg(value * 1000)}.`);
    if (ok) { setLoad({ flavor: null, kg: '' }); refreshPending(); }
  };

  const voidOrder = async (o) => {
    if (!window.confirm(`¿Anular el pedido de las ${fmtDateTime(o.occurred_at)} (${o.size_label}: ${o.flavors.join(', ')})? El helado vuelve al stock.`)) return;
    await run(() => api(`/orders/${o.id}/void`, { method: 'POST' }), 'Pedido anulado.');
  };

  return (
    <>
      <div>
        <h1>Mermas, ajustes y cargas</h1>
        <p className="sub">Las mermas y los ajustes suman a "peso perdido" en los reportes. Las cargas quedan pendientes hasta que las validás.</p>
      </div>
      <Notice kind={msg.kind}>{msg.text}</Notice>

      <div className="grid-forms">
        <form className="card" onSubmit={submitWaste}>
          <h2>Registrar merma</h2>
          <div className="field"><label htmlFor="m1">Sabor</label><FlavorSelect id="m1" flavors={flavors} value={waste.flavor} onChange={(v) => setWaste({ ...waste, flavor: v })} /></div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <div className="field" style={{ flex: 1 }}><label htmlFor="m2">Gramos</label><input id="m2" className="input num" inputMode="numeric" value={waste.grams} onChange={(e) => setWaste({ ...waste, grams: e.target.value })} /></div>
            <div className="field" style={{ flex: 1.5 }}><label htmlFor="m3">Fecha y hora</label><input id="m3" type="datetime-local" className="input" value={waste.when} onChange={(e) => setWaste({ ...waste, when: e.target.value })} /></div>
          </div>
          <div className="field"><label htmlFor="m4">Motivo (opcional)</label><input id="m4" className="input" value={waste.reason} onChange={(e) => setWaste({ ...waste, reason: e.target.value })} /></div>
          <button className="btn">Registrar merma</button>
        </form>

        <form className="card" onSubmit={submitAdj}>
          <h2>Ajustar stock (recuento)</h2>
          <div className="field"><label htmlFor="a1">Sabor</label><FlavorSelect id="a1" flavors={flavors} value={adj.flavor} onChange={(v) => setAdj({ ...adj, flavor: v })} /></div>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <div className="field" style={{ flex: 1 }}><span className="lbl">Según el sistema</span><span className="readonly">{adjFlavor ? kg(adjFlavor.stock_grams) : '—'}</span></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="a2">Stock real (kg)</label><input id="a2" className="input num" style={{ fontWeight: 700 }} inputMode="decimal" value={adj.real} onChange={(e) => setAdj({ ...adj, real: e.target.value })} /></div>
          </div>
          {diff !== null && (
            <div className={`notice ${diff < 0 ? 'error' : 'ok'}`} style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Diferencia {diff < 0 ? '→ peso perdido' : '(sobra helado)'}</span><strong>{diff > 0 ? '+' : ''}{kg(diff)}</strong>
            </div>
          )}
          <button className="btn">Guardar ajuste</button>
        </form>

        <form className="card" onSubmit={submitLoad}>
          <h2>Cargar stock (llegó mercadería)</h2>
          <div className="field"><label htmlFor="c1">Sabor</label><FlavorSelect id="c1" flavors={flavors} value={load.flavor} onChange={(v) => setLoad({ ...load, flavor: v })} /></div>
          <div className="field"><label htmlFor="c2">Kg que entraron</label><input id="c2" className="input num" style={{ fontWeight: 700 }} inputMode="decimal" value={load.kg} onChange={(e) => setLoad({ ...load, kg: e.target.value })} /></div>
          <p className="small" style={{ margin: 0 }}>Queda pendiente en Validar cargas, igual que las que se hacen desde la tablet.</p>
          <button className="btn">Enviar a validar</button>
        </form>
      </div>

      <h2>Movimientos recientes</h2>
      <div className="table-wrap">
        <table className="t" style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '18%' }}>Fecha y hora</th>
              <th scope="col" style={{ width: '12%' }}>Tipo</th>
              <th scope="col" style={{ width: '22%' }}>Sabor</th>
              <th scope="col" className="r" style={{ width: '14%' }}>Cantidad</th>
              <th scope="col" style={{ width: '34%' }}>Detalle</th>
            </tr>
          </thead>
          <tbody>
            {moves.map((m) => (
              <tr key={m.id}>
                <td>{fmtDateTime(m.occurred_at)}</td>
                <td>{KIND[m.kind]}</td>
                <th scope="row">{m.flavor}</th>
                <td className="r" style={{ color: m.grams < 0 ? 'var(--red-text)' : 'var(--green-text)' }}>{m.grams > 0 ? '+' : ''}{kg(m.grams)}</td>
                <td>{m.note || ''}</td>
              </tr>
            ))}
            {!moves.length && <tr><td colSpan={5} className="small">Todavía no hay movimientos.</td></tr>}
          </tbody>
        </table>
      </div>

      <div>
        <h2>Pedidos recientes</h2>
        <p className="small" style={{ margin: '6px 0 0' }}>La tablet solo puede anular el último pedido. Desde acá se puede anular cualquiera.</p>
      </div>
      <div className="table-wrap">
        <table className="t" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '20%' }}>Fecha y hora</th>
              <th scope="col" style={{ width: '16%' }}>Tamaño</th>
              <th scope="col" style={{ width: '44%' }}>Sabores</th>
              <th scope="col" className="r" style={{ width: '20%' }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className={o.voided_at ? 'inactive' : ''}>
                <td>{fmtDateTime(o.occurred_at)}</td>
                <th scope="row" style={{ fontWeight: 600 }}>{o.size_label}</th>
                <td>{o.flavors.join(', ')}</td>
                <td className="r">{o.voided_at ? <span className="chip muted">Anulado</span> : <button type="button" className="link-btn danger" onClick={() => voidOrder(o)}>Anular</button>}</td>
              </tr>
            ))}
            {!orders.length && <tr><td colSpan={4} className="small">Todavía no hay pedidos.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
