import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { parseKg } from '../format.js';

// Umbrales en kg: "3" -> "3", 1500 g -> "1,5"
const kgText = (g) => (g / 1000).toLocaleString('es-AR', { maximumFractionDigits: 3 });
import { Loading, Notice } from '../components/ui.jsx';

function Row({ f, categories, onSaved, onError }) {
  const [edit, setEdit] = useState(null);
  const save = async () => {
    try {
      const body = { name: edit.name.trim(), category_id: Number(edit.category_id), yellow_kg: parseKg(edit.yellow_kg), red_kg: parseKg(edit.red_kg) };
      await api(`/flavors/${f.id}`, { method: 'PATCH', body });
      setEdit(null);
      onSaved(`${body.name} guardado.`);
    } catch (e) { onError(e.message); }
  };
  const toggle = async () => {
    if (f.active && !window.confirm(`¿Dar de baja ${f.name}? Deja de aparecer en la tablet, pero su historial queda en los reportes.`)) return;
    try {
      await api(`/flavors/${f.id}`, { method: 'PATCH', body: { active: !f.active } });
      onSaved(f.active ? `${f.name} dado de baja.` : `${f.name} vuelve a estar en la tablet.`);
    } catch (e) { onError(e.message); }
  };

  if (edit) {
    return (
      <tr>
        <th scope="row"><input aria-label="Nombre" className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></th>
        <td>
          <select aria-label="Categoría" className="input" value={edit.category_id} onChange={(e) => setEdit({ ...edit, category_id: e.target.value })}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </td>
        <td className="r"><input aria-label="Amarillo con (kg) o menos" className="input num" style={{ width: 80 }} value={edit.yellow_kg} onChange={(e) => setEdit({ ...edit, yellow_kg: e.target.value })} /></td>
        <td className="r"><input aria-label="Rojo con (kg) o menos" className="input num" style={{ width: 80 }} value={edit.red_kg} onChange={(e) => setEdit({ ...edit, red_kg: e.target.value })} /></td>
        <td />
        <td className="r">
          <span style={{ display: 'inline-flex', gap: 8 }}>
            <button type="button" className="btn sm" onClick={save}>Guardar</button>
            <button type="button" className="btn sm ghost" onClick={() => setEdit(null)}>Cancelar</button>
          </span>
        </td>
      </tr>
    );
  }
  return (
    <tr className={f.active ? '' : 'inactive'}>
      <th scope="row">
        {f.name}
        {f.base_flavor && <div className="small" style={{ fontWeight: 400 }}>Usa el balde de {f.base_flavor} y sus umbrales</div>}
      </th>
      <td>{f.category}</td>
      <td className="r">{kgText(f.stock_yellow_grams)} kg</td>
      <td className="r">{kgText(f.stock_red_grams)} kg</td>
      <td>{f.active ? <span style={{ color: 'var(--green-text)', fontWeight: 600 }}>Activo</span> : <span className="chip muted">Dado de baja</span>}</td>
      <td className="r">
        <span style={{ display: 'inline-flex', gap: 12 }}>
          <button type="button" className="link-btn" onClick={() => setEdit({ name: f.name, category_id: f.category_id, yellow_kg: kgText(f.yellow_grams), red_kg: kgText(f.red_grams) })}>Editar</button>
          <button type="button" className={`link-btn ${f.active ? 'danger' : ''}`} onClick={toggle}>{f.active ? 'Dar de baja' : 'Reactivar'}</button>
        </span>
      </td>
    </tr>
  );
}

export default function Sabores() {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [form, setForm] = useState({ name: '', category_id: '', yellow_kg: '3', red_kg: '1,5' });

  const load = () => api('/flavors').then(setData).catch((e) => setMsg({ kind: 'error', text: e.message }));
  useEffect(() => { load(); }, []);

  const add = async (e) => {
    e.preventDefault();
    try {
      const body = { name: form.name.trim(), category_id: Number(form.category_id), yellow_kg: parseKg(form.yellow_kg), red_kg: parseKg(form.red_kg) };
      if (!body.name || !body.category_id) throw new Error('Poné el nombre y la categoría.');
      await api('/flavors', { method: 'POST', body });
      setMsg({ kind: 'ok', text: `${body.name} agregado.` });
      setForm({ name: '', category_id: form.category_id, yellow_kg: '3', red_kg: '1,5' });
      load();
    } catch (err) { setMsg({ kind: 'error', text: err.message }); }
  };

  if (!data) return msg.text ? <Notice kind="error">{msg.text}</Notice> : <Loading />;
  const active = data.flavors.filter((f) => f.active).length;

  return (
    <>
      <div>
        <h1>Sabores</h1>
        <p className="sub">{active} sabores activos. Los que des de baja no aparecen en la tablet, pero su historial queda en los reportes.</p>
      </div>
      <Notice kind={msg.kind}>{msg.text}</Notice>

      <form className="card" onSubmit={add} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <h2 style={{ width: '100%' }}>Agregar sabor</h2>
        <div className="field" style={{ flex: '2 1 220px' }}><label htmlFor="s1">Nombre</label><input id="s1" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div className="field" style={{ flex: '1 1 160px' }}>
          <label htmlFor="s2">Categoría</label>
          <select id="s2" className="input" value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
            <option value="">Elegí</option>
            {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field" style={{ flex: '1 1 150px' }}><label htmlFor="s3">Amarillo con (kg) o menos</label><input id="s3" className="input num" value={form.yellow_kg} onChange={(e) => setForm({ ...form, yellow_kg: e.target.value })} /></div>
        <div className="field" style={{ flex: '1 1 150px' }}><label htmlFor="s4">Rojo con (kg) o menos</label><input id="s4" className="input num" value={form.red_kg} onChange={(e) => setForm({ ...form, red_kg: e.target.value })} /></div>
        <button className="btn" style={{ height: 42 }}>Agregar</button>
      </form>

      <div className="table-wrap">
        <table className="t" style={{ minWidth: 860 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '28%' }}>Sabor</th>
              <th scope="col" style={{ width: '16%' }}>Categoría</th>
              <th scope="col" className="r" style={{ width: '14%' }}>Amarillo con o menos</th>
              <th scope="col" className="r" style={{ width: '13%' }}>Rojo con o menos</th>
              <th scope="col" style={{ width: '11%' }}>En la tablet</th>
              <th scope="col" className="r" style={{ width: '18%' }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {data.flavors.map((f) => (
              <Row key={f.id} f={f} categories={data.categories}
                onSaved={(t) => { setMsg({ kind: 'ok', text: t }); load(); }}
                onError={(t) => setMsg({ kind: 'error', text: t })} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: -8 }}>Se marca en amarillo o en rojo cuando al sabor le quedan esos kg o menos. Un balde lleno tiene 6 kg.</p>
    </>
  );
}
