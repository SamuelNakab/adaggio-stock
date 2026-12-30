import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtDateTime, kg, parseNum } from '../format.js';
import { FlavorSelect, Loading, Notice, StatusChip } from '../components/ui.jsx';

const UNIT = { u: 'unidades', g: 'gramos' };
const qty = (n, unit) => `${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 })} ${unit}`;
const numText = (n) => Number(n).toLocaleString('es-AR', { maximumFractionDigits: 3 });

/** Fila de un complemento: stock, umbrales, cargar, recuento y edición. */
function ToppingRow({ t, run }) {
  const [mode, setMode] = useState(null); // 'load' | 'count' | 'edit'
  const [value, setValue] = useState('');
  const [edit, setEdit] = useState(null);

  const open = (m) => {
    setMode(m);
    setValue('');
    if (m === 'edit') setEdit({ name: t.name, unit: t.unit, yellow: numText(t.yellow_qty), red: numText(t.red_qty) });
  };
  const close = () => setMode(null);

  const submit = async () => {
    if (mode === 'edit') {
      const body = { name: edit.name.trim(), unit: edit.unit, yellow_qty: parseNum(edit.yellow), red_qty: parseNum(edit.red) };
      if (await run(() => api(`/toppings/${t.id}`, { method: 'PATCH', body }), `${body.name} guardado.`)) close();
      return;
    }
    const n = parseNum(value);
    if (mode === 'load') {
      if (!(n > 0)) return run(() => Promise.reject(new Error('Poné una cantidad mayor a 0.')));
      if (await run(() => api(`/toppings/${t.id}/load`, { method: 'POST', body: { qty: n } }), `Carga guardada: ${t.name}, ${qty(n, t.unit)}.`)) close();
    } else {
      if (!(n >= 0)) return run(() => Promise.reject(new Error('Poné la cantidad real que hay.')));
      if (await run(() => api(`/toppings/${t.id}/adjust`, { method: 'POST', body: { real_qty: n } }), `Recuento guardado: ${t.name} quedó en ${qty(n, t.unit)}.`)) close();
    }
  };

  const toggle = () => run(() => api(`/toppings/${t.id}`, { method: 'PATCH', body: { active: !t.active } }),
    t.active ? `${t.name} dado de baja.` : `${t.name} reactivado.`);

  return (
    <>
      <tr className={t.active ? '' : 'inactive'}>
        <th scope="row">{t.name}</th>
        <td>{UNIT[t.unit]}</td>
        <td className="r" style={{ fontWeight: 700, color: t.stock_qty < 0 ? 'var(--red-text)' : undefined }}>{qty(t.stock_qty, t.unit)}</td>
        <td className="r">{qty(t.yellow_qty, t.unit)}</td>
        <td className="r">{qty(t.red_qty, t.unit)}</td>
        <td>{t.active ? <StatusChip status={t.status} /> : <span className="chip muted">Dado de baja</span>}</td>
        <td>{t.last_load_at ? fmtDateTime(t.last_load_at) : 'Sin cargas'}</td>
        <td className="r">
          <span style={{ display: 'inline-flex', gap: 12 }}>
            <button type="button" className="link-btn" onClick={() => open('load')}>Cargar</button>
            <button type="button" className="link-btn" onClick={() => open('count')}>Recuento</button>
            <button type="button" className="link-btn" onClick={() => open('edit')}>Editar</button>
            <button type="button" className={`link-btn ${t.active ? 'danger' : ''}`} onClick={toggle}>{t.active ? 'Dar de baja' : 'Reactivar'}</button>
          </span>
        </td>
      </tr>
      {mode && (
        <tr>
          <td colSpan={8} style={{ background: 'var(--crema)' }}>
            <div className="row" style={{ alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
              {mode === 'edit' ? (
                <>
                  <div className="field"><label htmlFor={`tn${t.id}`}>Nombre</label><input id={`tn${t.id}`} className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
                  <div className="field">
                    <label htmlFor={`tu${t.id}`}>Se cuenta en</label>
                    <select id={`tu${t.id}`} className="input" value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })}>
                      <option value="u">unidades</option><option value="g">gramos</option>
                    </select>
                  </div>
                  <div className="field"><label htmlFor={`ty${t.id}`}>Amarillo con ({t.unit}) o menos</label><input id={`ty${t.id}`} className="input num" style={{ width: 120 }} value={edit.yellow} onChange={(e) => setEdit({ ...edit, yellow: e.target.value })} /></div>
                  <div className="field"><label htmlFor={`tr${t.id}`}>Rojo con ({t.unit}) o menos</label><input id={`tr${t.id}`} className="input num" style={{ width: 120 }} value={edit.red} onChange={(e) => setEdit({ ...edit, red: e.target.value })} /></div>
                </>
              ) : (
                <div className="field">
                  <label htmlFor={`tq${t.id}`}>{mode === 'load' ? `Cuánto llegó (${UNIT[t.unit]})` : `Cuánto hay ahora (${UNIT[t.unit]})`}</label>
                  <input id={`tq${t.id}`} className="input num" style={{ width: 160 }} autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
                </div>
              )}
              <button type="button" className="btn sm" style={{ height: 42 }} onClick={submit}>Guardar</button>
              <button type="button" className="btn sm ghost" style={{ height: 42 }} onClick={close}>Cancelar</button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** Editor de un gusto: de qué balde sale y qué complementos lleva. */
function CompositionEditor({ flavor, flavors, toppings, run, onDone }) {
  const [base, setBase] = useState(flavor.base_flavor_id);
  const [tops, setTops] = useState(() => Object.fromEntries(flavor.toppings.map((t) => [t.id, numText(t.qty_per_kg)])));

  const bases = flavors.filter((f) => f.id !== flavor.id && !f.base_flavor_id);
  const save = async () => {
    const list = Object.entries(tops).map(([id, v]) => ({ topping_id: Number(id), qty_per_kg: parseNum(v || '0') }));
    if (list.some((x) => !(x.qty_per_kg >= 0))) return run(() => Promise.reject(new Error('Revisá las cantidades por kg.')));
    if (await run(() => api(`/flavors/${flavor.id}/composition`, { method: 'PUT', body: { base_flavor_id: base, toppings: list } }), `${flavor.name} guardado.`)) onDone();
  };

  return (
    <div className="card">
      <h2>{flavor.name}</h2>
      <div className="field" style={{ maxWidth: 360 }}>
        <label htmlFor="cbase">Sale del balde de</label>
        <select id="cbase" className="input" value={base ?? ''} onChange={(e) => setBase(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Tiene balde propio</option>
          {bases.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={{ fontWeight: 600, marginBottom: 8 }}>Complementos y cuánto se usa por cada kg servido de {flavor.name}</legend>
        {toppings.filter((t) => t.active || tops[t.id] !== undefined).map((t) => {
          const on = tops[t.id] !== undefined;
          return (
            <div key={t.id} className="row" style={{ gap: 12, alignItems: 'center', marginBottom: 8 }}>
              <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', minWidth: 240 }}>
                <input type="checkbox" checked={on} onChange={(e) => {
                  const next = { ...tops };
                  if (e.target.checked) next[t.id] = '0'; else delete next[t.id];
                  setTops(next);
                }} />
                {t.name}
              </label>
              {on && (
                <>
                  <input aria-label={`${t.name} por kg`} className="input num" style={{ width: 110 }} value={tops[t.id]} onChange={(e) => setTops({ ...tops, [t.id]: e.target.value })} />
                  <span className="small">{t.unit === 'u' ? 'unidades' : 'gramos'} por kg</span>
                </>
              )}
            </div>
          );
        })}
      </fieldset>
      <p className="small">Ejemplo: con 20 cerezas por kg, un ½ kg de un solo gusto descuenta unas 10 cerezas, y un ¼ con 2 gustos unas 2 o 3. Con 0 no se descuenta nada, pero igual se marca si se termina el complemento.</p>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn" onClick={save}>Guardar</button>
        <button type="button" className="btn ghost" onClick={onDone}>Cancelar</button>
      </div>
    </div>
  );
}

export default function Complementos() {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [form, setForm] = useState({ name: '', unit: 'u', yellow: '', red: '' });
  const [editing, setEditing] = useState(null);
  const [pick, setPick] = useState(null);

  const refresh = () => api('/toppings').then(setData);
  useEffect(() => { refresh().catch((e) => setMsg({ kind: 'error', text: e.message })); }, []);

  const run = async (fn, okText) => {
    try {
      await fn();
      if (okText) setMsg({ kind: 'ok', text: okText });
      await refresh();
      return true;
    } catch (e) {
      setMsg({ kind: 'error', text: e.message });
      return false;
    }
  };

  if (!data) return msg.text ? <Notice kind="error">{msg.text}</Notice> : <Loading />;

  const add = async (e) => {
    e.preventDefault();
    const body = { name: form.name.trim(), unit: form.unit, yellow_qty: parseNum(form.yellow || '0'), red_qty: parseNum(form.red || '0') };
    if (!body.name) return setMsg({ kind: 'error', text: 'Poné el nombre del complemento.' });
    if (await run(() => api('/toppings', { method: 'POST', body }), `${body.name} agregado.`)) setForm({ name: '', unit: 'u', yellow: '', red: '' });
  };

  const composed = data.flavors.filter((f) => f.base_flavor_id || f.toppings.length);
  const editingFlavor = editing ? data.flavors.find((f) => f.id === editing) : null;

  return (
    <>
      <div>
        <h1>Complementos</h1>
        <p className="sub">Cerezas, nueces, almendras y todo lo que se agrega a un gusto. Si se terminan, el gusto que los lleva se marca en amarillo o en rojo.</p>
      </div>
      <Notice kind={msg.kind}>{msg.text}</Notice>

      <div className="table-wrap">
        <table className="t" style={{ minWidth: 980 }}>
          <thead>
            <tr>
              <th scope="col">Complemento</th>
              <th scope="col">Se cuenta en</th>
              <th scope="col" className="r">Stock actual</th>
              <th scope="col" className="r">Amarillo con o menos</th>
              <th scope="col" className="r">Rojo con o menos</th>
              <th scope="col">Estado</th>
              <th scope="col">Última carga</th>
              <th scope="col" className="r">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {data.toppings.map((t) => <ToppingRow key={t.id} t={t} run={run} />)}
            {!data.toppings.length && <tr><td colSpan={8} className="small">Todavía no hay complementos.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: -8 }}>Un complemento que nunca se cargó no se marca. Las cargas de complementos entran directo, sin validar.</p>

      <form className="card" onSubmit={add} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <h2 style={{ width: '100%' }}>Agregar complemento</h2>
        <div className="field" style={{ flex: '2 1 200px' }}><label htmlFor="c1">Nombre</label><input id="c1" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div className="field" style={{ flex: '1 1 140px' }}>
          <label htmlFor="c2">Se cuenta en</label>
          <select id="c2" className="input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
            <option value="u">unidades</option><option value="g">gramos</option>
          </select>
        </div>
        <div className="field" style={{ flex: '1 1 140px' }}><label htmlFor="c3">Amarillo con o menos</label><input id="c3" className="input num" value={form.yellow} onChange={(e) => setForm({ ...form, yellow: e.target.value })} /></div>
        <div className="field" style={{ flex: '1 1 140px' }}><label htmlFor="c4">Rojo con o menos</label><input id="c4" className="input num" value={form.red} onChange={(e) => setForm({ ...form, red: e.target.value })} /></div>
        <button className="btn" style={{ height: 42 }}>Agregar</button>
      </form>

      <div>
        <h2>Gustos con base y complementos</h2>
        <p className="sub">Un gusto con base no tiene balde propio: vende del balde de la base. Se pone en amarillo o en rojo si se está terminando el balde o cualquiera de sus complementos.</p>
      </div>

      {editingFlavor ? (
        <CompositionEditor key={editingFlavor.id} flavor={editingFlavor} flavors={data.flavors} toppings={data.toppings} run={run} onDone={() => setEditing(null)} />
      ) : (
        <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
          <div className="field" style={{ minWidth: 280 }}>
            <label htmlFor="cpick">Configurar otro gusto</label>
            <FlavorSelect id="cpick" flavors={data.flavors} value={pick} onChange={setPick} />
          </div>
          <button type="button" className="btn" style={{ height: 42 }} disabled={!pick} onClick={() => { setEditing(pick); setPick(null); }}>Configurar</button>
        </div>
      )}

      <div className="table-wrap">
        <table className="t" style={{ minWidth: 860 }}>
          <thead>
            <tr>
              <th scope="col">Gusto</th>
              <th scope="col">Sale del balde de</th>
              <th scope="col">Complementos (por kg servido)</th>
              <th scope="col" className="r">Balde</th>
              <th scope="col">Estado</th>
              <th scope="col" className="r">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {composed.map((f) => (
              <tr key={f.id}>
                <th scope="row">{f.name}</th>
                <td>{f.base_flavor || 'Balde propio'}</td>
                <td>
                  {f.toppings.length ? f.toppings.map((t) => (
                    <div key={t.id}>
                      {t.name}: {t.qty_per_kg > 0 ? qty(t.qty_per_kg, t.unit) : <span style={{ color: 'var(--red-text)', fontWeight: 600 }}>falta poner cuánto</span>}
                    </div>
                  )) : '—'}
                </td>
                <td className="r">{kg(f.stock_grams)}</td>
                <td>
                  <StatusChip status={f.status} />
                  {f.reasons.length > 0 && <div className="small">{f.reasons.map((r) => (r.kind === 'base' ? `balde de ${r.name}` : `${r.name.toLowerCase()} (${qty(r.stock_qty, r.unit)})`)).join(', ')}</div>}
                </td>
                <td className="r"><button type="button" className="link-btn" onClick={() => setEditing(f.id)}>Editar</button></td>
              </tr>
            ))}
            {!composed.length && <tr><td colSpan={6} className="small">Ningún gusto usa base ni complementos.</td></tr>}
          </tbody>
        </table>
      </div>

      {data.movements.length > 0 && (
        <>
          <h2>Últimas cargas y recuentos</h2>
          <div className="table-wrap">
            <table className="t" style={{ minWidth: 640 }}>
              <thead><tr><th scope="col">Fecha</th><th scope="col">Complemento</th><th scope="col">Tipo</th><th scope="col" className="r">Cantidad</th><th scope="col">Nota</th></tr></thead>
              <tbody>
                {data.movements.map((m) => (
                  <tr key={m.id}>
                    <td>{fmtDateTime(m.occurred_at)}</td>
                    <th scope="row">{m.topping}</th>
                    <td>{m.kind === 'load' ? 'Carga' : 'Recuento'}</td>
                    <td className="r">{m.qty > 0 ? '+' : ''}{qty(m.qty, m.unit)}</td>
                    <td className="small">{m.note || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
