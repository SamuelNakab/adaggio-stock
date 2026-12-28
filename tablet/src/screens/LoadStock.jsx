import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { loadQueue } from '../store.js';
import { hhmm, kg3 } from '../format.js';
import { Erase } from '../icons.jsx';
import { useFitGrid } from '../fitGrid.js';

const MAX_KG = 1000;

export default function LoadStock({ catalog, online, onSend }) {
  const [flavor, setFlavor] = useState(null);
  const [kg, setKg] = useState('');
  const [serverPending, setServerPending] = useState([]);

  useEffect(() => {
    let alive = true;
    api('/stock-loads/pending')
      .then((d) => alive && setServerPending(d.loads))
      .catch(() => {});
    return () => { alive = false; };
  }, [online]);

  const queued = loadQueue().map((l) => ({ id: l.id, flavor: l.name, kg: l.kg, created_at: l.at }));
  const pending = [...queued, ...serverPending.filter((s) => !queued.some((q) => q.id === s.id))];

  const flavors = catalog.categories.flatMap((c) => c.flavors);
  const [gridRef, layout] = useFitGrid({
    sections: [{ count: flavors.length }],
    names: flavors.map((f) => f.name),
    headerH: 0,
    sectionGap: 0,
    gap: 6,
  });

  const press = (key) => {
    setKg((cur) => {
      if (key === 'del') return cur.slice(0, -1);
      if (key === ',') return cur.includes(',') ? cur : (cur || '0') + ',';
      const [ent, dec] = cur.split(',');
      if (dec !== undefined && dec.length >= 3) return cur;
      if (dec === undefined && ent.length >= 4) return cur;
      if (cur === '0') return key;
      return cur + key;
    });
  };

  const value = Number((kg || '0').replace(',', '.'));
  const valid = flavor && value > 0 && value <= MAX_KG;

  return (
    <div className="pick">
      <section className="load-left">
        <h1>1. Elegí el sabor que llegó</h1>
        <div className="grid-area" ref={gridRef}>
          {layout && (
            <div className="fgrid" style={{ gridTemplateColumns: `repeat(${layout.cols}, minmax(0, 1fr))`, gridAutoRows: layout.rowH, gap: 6 }}>
              {flavors.map((f) => (
                <button key={f.id} type="button" className={`fl${flavor?.id === f.id ? ' sel' : ''}`} style={{ fontSize: layout.font }} onClick={() => setFlavor(f)}>
                  {f.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {pending.length > 0 && (
          <div className="pending">
            <h2>Cargas pendientes ({pending.length})</h2>
            <div className="pending-list">
              {pending.slice(0, 3).map((l) => (
                <div className="pending-item" key={l.id}>
                  <span>{l.flavor} · +{kg3(l.kg)} kg</span>
                  <span>{hhmm(l.created_at)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <aside className="side wide">
        <h2>2. ¿Cuántos kg entraron?</h2>
        <div className={`chosen${flavor ? '' : ' none'}`}>{flavor ? flavor.name : 'Elegí un sabor'}</div>
        <div className="kg-box" aria-label="Kilos que entraron">
          <strong>{kg || '0'}</strong>
          <span>kg</span>
        </div>
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0'].map((k) => (
            <button key={k} type="button" className="k" onClick={() => press(k)}>{k}</button>
          ))}
          <button type="button" className="k" aria-label="Borrar" onClick={() => press('del')}><Erase /></button>
        </div>
        <button type="button" className="btn-primary" style={{ marginTop: 'auto' }} disabled={!valid} onClick={() => onSend(flavor, value)}>
          Enviar a validar
        </button>
      </aside>
    </div>
  );
}
