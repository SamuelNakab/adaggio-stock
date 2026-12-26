import { useState } from 'react';
import { api } from '../api.js';
import { Erase } from '../icons.jsx';

export default function Pair({ onPaired }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (full) => {
    setBusy(true);
    setError('');
    try {
      const { token } = await api('/pair', { method: 'POST', body: { code: full, name: 'Tablet del mostrador' } });
      onPaired(token);
    } catch (err) {
      setError(err.status === 0 ? 'Sin conexión. Revisá el Wi-Fi.' : 'El código no es válido o venció. Generá otro en el panel.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  const press = (k) => {
    if (busy) return;
    setError('');
    if (k === 'del') return setCode((c) => c.slice(0, -1));
    if (code.length >= 6) return;
    const next = code + k;
    setCode(next);
    if (next.length === 6) submit(next);
  };

  return (
    <main className="pair">
      <div className="pair-left">
        <h1>Vincular esta tablet</h1>
        <p>En el panel, entrá a <strong>Configuración → Tablets</strong> y tocá <strong>Generar código</strong>. Escribí acá los 6 números.</p>
        <div className="code">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={i === code.length ? 'on' : ''}>{code[i] || ''}</span>
          ))}
        </div>
        {busy && <p>Vinculando…</p>}
        {error && <p className="error">{error}</p>}
      </div>
      <div className="pair-keys">
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
            <button key={k} type="button" className="k" onClick={() => press(k)}>{k}</button>
          ))}
          <span />
          <button type="button" className="k" onClick={() => press('0')}>0</button>
          <button type="button" className="k" aria-label="Borrar" onClick={() => press('del')}><Erase /></button>
        </div>
      </div>
    </main>
  );
}
