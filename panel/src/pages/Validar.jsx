import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDateTime, kg, parseKg } from '../format.js';
import { Loading, Notice } from '../components/ui.jsx';

const STATUS = { approved: ['Aprobada', 'var(--green-text)'], rejected: ['Rechazada', 'var(--red-text)'], pending: ['Pendiente', '#6b4e00'] };

export default function Validar() {
  const { refreshPending } = useOutletContext();
  const [pending, setPending] = useState(null);
  const [history, setHistory] = useState([]);
  const [stock, setStock] = useState({});
  const [edits, setEdits] = useState({});
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const [p, all, st] = await Promise.all([api('/stock-loads?status=pending'), api('/stock-loads'), api('/stock')]);
    setPending(p.loads.slice().reverse());
    setHistory(all.loads.filter((l) => l.status !== 'pending').slice(0, 30));
    setStock(Object.fromEntries(st.flavors.map((f) => [f.id, f.stock_grams])));
    refreshPending();
  };

  useEffect(() => { load().catch((e) => setMsg({ kind: 'error', text: e.message })); }, []);

  const kgOf = (l) => (edits[l.id] !== undefined ? edits[l.id] : String(l.grams / 1000).replace('.', ','));

  const decide = async (l, approve) => {
    setBusy(true);
    try {
      if (approve) {
        const value = parseKg(kgOf(l));
        if (!(value > 0)) throw new Error(`Revisá los kg de ${l.flavor}`);
        await api(`/stock-loads/${l.id}/approve`, { method: 'POST', body: { kg: value } });
      } else {
        await api(`/stock-loads/${l.id}/reject`, { method: 'POST' });
      }
      setMsg({ kind: 'ok', text: `${l.flavor}: carga ${approve ? 'aprobada' : 'rechazada'}.` });
      await load();
    } catch (e) {
      setMsg({ kind: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const approveAll = async () => {
    setBusy(true);
    let ok = 0;
    try {
      for (const l of pending) {
        const value = parseKg(kgOf(l));
        if (!(value > 0)) throw new Error(`Revisá los kg de ${l.flavor}`);
        await api(`/stock-loads/${l.id}/approve`, { method: 'POST', body: { kg: value } });
        ok++;
      }
      setMsg({ kind: 'ok', text: `Se aprobaron ${ok} cargas.` });
    } catch (e) {
      setMsg({ kind: 'error', text: `${ok ? `Se aprobaron ${ok}. ` : ''}${e.message}` });
    } finally {
      await load().catch(() => {});
      setBusy(false);
    }
  };

  if (!pending) return msg.text ? <Notice kind="error">{msg.text}</Notice> : <Loading />;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Validar cargas de stock</h1>
          <p className="sub">Una carga no suma al stock hasta que la aprobás. Si el número está mal, corregilo antes de aprobar.</p>
        </div>
        {pending.length > 1 && <button type="button" className="btn green" disabled={busy} onClick={approveAll}>Aprobar las {pending.length}</button>}
      </div>
      <Notice kind={msg.kind}>{msg.text}</Notice>

      {pending.length === 0 ? (
        <div className="card"><p style={{ margin: 0 }}>No hay cargas esperando validación.</p></div>
      ) : (
        <div className="grid-forms" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))' }}>
          {pending.map((l) => {
            const v = parseKg(kgOf(l));
            const cur = stock[l.flavor_id] ?? 0;
            return (
              <article key={l.id} className="card">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <h2 style={{ fontSize: 22 }}>{l.flavor}</h2>
                  <span className="chip pending">Pendiente</span>
                </div>
                <div className="small">Cargada desde {l.source === 'tablet' ? 'la tablet' : 'el panel'} · {fmtDateTime(l.created_at)}</div>
                <div className="row">
                  <div className="field">
                    <label htmlFor={`kg-${l.id}`}>Kg que entraron</label>
                    <input id={`kg-${l.id}`} className="input num" style={{ width: 140, fontWeight: 700 }} inputMode="decimal"
                      value={kgOf(l)} onChange={(e) => setEdits({ ...edits, [l.id]: e.target.value })} />
                  </div>
                  <div style={{ paddingBottom: 10 }}>Stock: <strong>{kg(cur)}</strong> → queda <strong>{v > 0 ? kg(cur + v * 1000) : '—'}</strong></div>
                </div>
                <div className="row">
                  <button type="button" className="btn danger" style={{ flex: 1 }} disabled={busy} onClick={() => decide(l, false)}>Rechazar</button>
                  <button type="button" className="btn green" style={{ flex: 1 }} disabled={busy} onClick={() => decide(l, true)}>Aprobar</button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <h2>Historial de cargas</h2>
      <div className="table-wrap">
        <table className="t" style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '18%' }}>Cargada</th>
              <th scope="col" style={{ width: '24%' }}>Sabor</th>
              <th scope="col" className="r" style={{ width: '14%' }}>Kg</th>
              <th scope="col" style={{ width: '12%' }}>Desde</th>
              <th scope="col" style={{ width: '14%' }}>Estado</th>
              <th scope="col" style={{ width: '18%' }}>Validada</th>
            </tr>
          </thead>
          <tbody>
            {history.map((l) => (
              <tr key={l.id}>
                <td>{fmtDateTime(l.created_at)}</td>
                <th scope="row">{l.flavor}</th>
                <td className="r">+{kg(l.approved_grams ?? l.grams, { unit: false })}{l.approved_grams != null && l.approved_grams !== l.grams && <span className="small"> (cargaron {kg(l.grams, { unit: false })})</span>}</td>
                <td>{l.source === 'tablet' ? 'Tablet' : 'Panel'}</td>
                <td style={{ color: STATUS[l.status][1], fontWeight: 600 }}>{STATUS[l.status][0]}</td>
                <td>{fmtDateTime(l.decided_at)}</td>
              </tr>
            ))}
            {!history.length && <tr><td colSpan={6} className="small">Todavía no hay cargas validadas.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
