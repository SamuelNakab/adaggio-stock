import { useState } from 'react';
import { hhmm, ddmm, isToday } from '../format.js';
import { Undo } from '../icons.jsx';

export default function VoidDialog({ order, onCancel, onConfirm }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="anular-titulo">
        <span className="dialog-icon"><Undo size={28} /></span>
        <h1 id="anular-titulo">¿Anular el último pedido?</h1>
        <div className="dialog-box">
          <span>{isToday(order.at) ? 'Hoy' : ddmm(order.at)} · {hhmm(order.at)}</span>
          <strong>{order.sizeLabel} — {order.flavors.join(', ')}</strong>
        </div>
        <div className="dialog-row">
          <button type="button" className="btn-cancel" onClick={onCancel}>Volver</button>
          <button
            type="button"
            className="btn-danger"
            disabled={busy}
            onClick={async () => { setBusy(true); await onConfirm(); setBusy(false); }}
          >
            Sí, anular
          </button>
        </div>
      </div>
    </div>
  );
}
