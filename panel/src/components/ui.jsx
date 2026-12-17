import { STATUS_LABEL } from '../format.js';

export function StatusChip({ status }) {
  return <span className={`chip ${status}`}>{STATUS_LABEL[status] || status}</span>;
}

export function Notice({ kind = 'info', children }) {
  if (!children) return null;
  return <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function Loading() {
  return <div className="loading">Cargando…</div>;
}

/** Selector de sabores agrupado por categoría. */
export function FlavorSelect({ id, flavors, value, onChange, includeInactive = false }) {
  const groups = new Map();
  for (const f of flavors) {
    if (!includeInactive && !f.active) continue;
    if (!groups.has(f.category)) groups.set(f.category, []);
    groups.get(f.category).push(f);
  }
  return (
    <select id={id} className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">Elegí un sabor</option>
      {[...groups].map(([cat, list]) => (
        <optgroup key={cat} label={cat}>
          {list.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
