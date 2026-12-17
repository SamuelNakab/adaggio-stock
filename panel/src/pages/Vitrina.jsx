import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { fmtDateTime } from '../format.js';
import { Loading, Notice } from '../components/ui.jsx';

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function SlotEditor({ slot, names, onSave, onCancel }) {
  const [value, setValue] = useState(slot.label || '');
  const [hi, setHi] = useState(0);
  const ref = useRef(null);
  const done = useRef(false);

  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);

  const suggestions = useMemo(() => {
    const n = norm(value);
    if (!n) return names.slice(0, 8);
    const starts = names.filter((x) => norm(x).startsWith(n));
    const has = names.filter((x) => !norm(x).startsWith(n) && norm(x).includes(n));
    return [...starts, ...has].slice(0, 8);
  }, [value, names]);

  const finish = (label) => {
    if (done.current) return;
    done.current = true;
    onSave(label);
  };

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, suggestions.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      // Enter con una sugerencia marcada la usa; si lo escrito ya es exacto o no hay sugerencias, queda lo escrito.
      const exact = names.find((x) => norm(x) === norm(value));
      if (!value.trim()) finish('');
      else finish(exact || suggestions[hi] || value);
    } else if (e.key === 'Escape') { done.current = true; onCancel(); }
  };

  return (
    <div className="slot editing">
      <span className="n">{slot.slot}</span>
      <label className="sr-only" htmlFor={`b${slot.slot}`}>Basqueta {slot.slot}</label>
      <input
        id={`b${slot.slot}`}
        ref={ref}
        className="input"
        style={{ height: 40, fontWeight: 600 }}
        value={value}
        placeholder="Vacía"
        autoComplete="off"
        role="combobox"
        aria-expanded={suggestions.length > 0}
        onChange={(e) => { setValue(e.target.value); setHi(0); }}
        onKeyDown={onKey}
        onBlur={() => finish(value)}
      />
      {suggestions.length > 0 && (
        <ul className="suggest" role="listbox">
          {suggestions.map((s, i) => (
            <li key={s} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); finish(s); }}>{s}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Vitrina() {
  const [slots, setSlots] = useState(null);
  const [names, setNames] = useState([]);
  const [log, setLog] = useState([]);
  const [editing, setEditing] = useState(null);
  const [savedAt, setSavedAt] = useState(null);
  const [error, setError] = useState('');

  const loadLog = () => api('/display/log?limit=20').then((d) => setLog(d.changes)).catch(() => {});

  useEffect(() => {
    Promise.all([api('/display'), api('/flavors')])
      .then(([d, f]) => {
        setSlots(d.slots);
        setNames(f.flavors.filter((x) => x.active).map((x) => x.name));
      })
      .catch((e) => setError(e.message));
    loadLog();
  }, []);

  const save = async (slot, label) => {
    setEditing(null);
    const clean = label.replace(/\s+/g, ' ').trim();
    if ((slot.label || '') === clean) return;
    try {
      const d = await api(`/display/${slot.slot}`, { method: 'PUT', body: { label: clean || null } });
      setSlots(d.slots);
      setSavedAt(new Date());
      setError('');
      loadLog();
    } catch (e) {
      setError(`No se pudo guardar la basqueta ${slot.slot}: ${e.message}`);
    }
  };

  if (!slots) return error ? <Notice kind="error">{error}</Notice> : <Loading />;
  const filled = slots.filter((s) => s.label).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Vitrina</h1>
          <p className="sub">Tocá una basqueta y escribí qué gusto tiene. Se guarda solo.</p>
        </div>
        {savedAt && <span className="chip ok" style={{ fontSize: 14, padding: '8px 12px' }}>Guardado {fmtDateTime(savedAt)}</span>}
      </div>
      <Notice kind="error">{error}</Notice>

      <section className="card" aria-label="Basquetas de la vitrina">
        <div className="row small" style={{ justifyContent: 'space-between', textTransform: 'uppercase', letterSpacing: '.4px', fontWeight: 600 }}>
          <span>Frente de la vitrina</span><span>{filled} de 12 con sabor</span>
        </div>
        <div className="vitrina">
          {slots.map((s) => (editing === s.slot ? (
            <SlotEditor key={s.slot} slot={s} names={names} onSave={(label) => save(s, label)} onCancel={() => setEditing(null)} />
          ) : (
            <button key={s.slot} type="button" className={`slot ${s.label ? '' : 'empty'}`} onClick={() => setEditing(s.slot)}>
              <span className="n">{s.slot}</span>
              {s.label ? (
                <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span className="name">{s.label}</span>
                  {!s.flavor_id && <span className="hint">No es un sabor de la lista</span>}
                </span>
              ) : <span className="name">Vacía</span>}
            </button>
          )))}
        </div>
      </section>

      <h2>Últimos cambios</h2>
      <div className="table-wrap">
        <table className="t" style={{ minWidth: 640 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '24%' }}>Fecha y hora</th>
              <th scope="col" style={{ width: '14%' }}>Basqueta</th>
              <th scope="col" style={{ width: '31%' }}>Antes</th>
              <th scope="col" style={{ width: '31%' }}>Ahora</th>
            </tr>
          </thead>
          <tbody>
            {log.map((c) => (
              <tr key={c.id}>
                <td>{fmtDateTime(c.changed_at)}</td>
                <th scope="row">{c.slot}</th>
                <td className={c.previous ? '' : 'inactive'}>{c.previous || 'Vacía'}</td>
                <td className={c.label ? '' : 'inactive'}>{c.label || 'Vacía'}</td>
              </tr>
            ))}
            {!log.length && <tr><td colSpan={4} className="small">Todavía no hubo cambios.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
