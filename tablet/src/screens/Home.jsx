import { hhmm, ddmm, isToday, sizeHint } from '../format.js';
import { Check, Clock, Plus, Undo } from '../icons.jsx';

// Letra lo más grande posible según la palabra más larga (los nombres largos pasan a dos renglones).
function labelSize(label) {
  if (label.length <= 5) return { fontSize: 84, letterSpacing: -2 };
  const longest = Math.max(...label.split(/\s+/).map((w) => w.length));
  if (longest <= 6) return { fontSize: 60, letterSpacing: -1.2 };
  if (longest <= 9) return { fontSize: 50, letterSpacing: -1 };
  return { fontSize: 42, letterSpacing: -0.8 };
}

export default function Home({ sizes, last, onPickSize, onVoid, onLoad }) {
  return (
    <main className="home">
      <h1>¿Qué tamaño pidió?</h1>
      <div className="sizes">
        {sizes.map((s) => (
          <button key={s.code} type="button" className={`tile${s.is_tasting ? ' tasting' : ''}`} onClick={() => onPickSize(s)}>
            <span className="tile-label" style={labelSize(s.label)}>{s.label}</span>
            <span className="tile-hint">{sizeHint(s)}</span>
          </button>
        ))}
      </div>

      <div className="bottom">
        <section className="last" aria-label="Último pedido">
          {last ? (
            <>
              <div className="last-info">
                <span className={`check${last.synced ? '' : ' wait'}`}>{last.synced ? <Check /> : <Clock />}</span>
                <div className="last-text">
                  <span className="last-meta">
                    Último pedido · {isToday(last.at) ? '' : `${ddmm(last.at)} `}{hhmm(last.at)}
                  </span>
                  <span className="last-desc">{last.sizeLabel} — {last.flavors.join(', ')}</span>
                </div>
              </div>
              <button type="button" className="btn-void" onClick={onVoid}><Undo />Anular último pedido</button>
            </>
          ) : (
            <div className="last-info"><span className="last-desc" style={{ color: 'var(--muted)' }}>Todavía no hay pedidos</span></div>
          )}
        </section>
        <button type="button" className="btn-load" onClick={onLoad}><Plus />Cargar stock</button>
      </div>
    </main>
  );
}
