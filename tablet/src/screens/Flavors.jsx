import { useState } from 'react';
import { Check } from '../icons.jsx';

export default function Flavors({ size, catalog, onSend, onCancel }) {
  const [sel, setSel] = useState([]);
  const max = size.max_flavors;

  const toggle = (f) => {
    setSel((cur) => {
      if (cur.some((x) => x.id === f.id)) return cur.filter((x) => x.id !== f.id);
      if (max === 1) return [f];
      if (cur.length >= max) return cur;
      return [...cur, f];
    });
  };

  return (
    <div className="pick">
      <section className="cats">
        {catalog.categories.map((cat) => (
          <div className="cat" key={cat.id}>
            <h2>{cat.name}</h2>
            <div className="grid8">
              {cat.flavors.map((f) => {
                const idx = sel.findIndex((x) => x.id === f.id);
                const cls = idx >= 0 ? 'sel' : f.status === 'red' ? 'red' : f.status === 'yellow' ? 'yellow' : '';
                return (
                  <button key={f.id} type="button" className={`fl ${cls}`} aria-pressed={idx >= 0} onClick={() => toggle(f)}>
                    <span>{f.name}</span>
                    {idx >= 0 && max > 1 && <span className="badge">{idx + 1}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <aside className="side">
        <div className={`side-size${size.label.length > 6 ? ' long' : ''}`}>
          <strong>{size.label}</strong>
          <button type="button" className="link" onClick={onCancel}>Cambiar</button>
        </div>
        <div className="count">
          {max === 1 ? 'Elegí 1 sabor' : <>Elegí hasta {max} sabores · <strong>{sel.length} de {max}</strong></>}
        </div>
        <ol className="slots">
          {Array.from({ length: max }, (_, i) => (
            <li key={i} className={`slot${sel[i] ? '' : ' empty'}`}>
              <span className="slot-n">{i + 1}</span>
              <span className="slot-name">{sel[i]?.name || 'Sin elegir'}</span>
            </li>
          ))}
        </ol>
        <div className="actions">
          <button type="button" className="btn-send" disabled={!sel.length} onClick={() => onSend(size, sel)}>
            <Check size={24} />Enviar pedido
          </button>
          <button type="button" className="btn-ghost" onClick={onCancel}>Cancelar</button>
        </div>
      </aside>
    </div>
  );
}
