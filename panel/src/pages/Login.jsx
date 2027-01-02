import { useState } from 'react';
import { api } from '../api.js';
import { tabletBack, backToTablet } from '../tablet.js';
import { Notice } from '../components/ui.jsx';

export default function Login({ onLogin }) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const d = await api('/login', { method: 'POST', body: { user, password } });
      onLogin(d.user);
    } catch (err) {
      setError(err.status === 429 ? 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' : err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="login" onSubmit={submit}>
        <img src="/logo-bordo.png" alt="Adaggio" />
        <p className="who">Panel de control de stock</p>
        <div className="field">
          <label htmlFor="u">Usuario</label>
          <input id="u" className="input" autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="p">Contraseña</label>
          <input id="p" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <Notice kind="error">{error}</Notice>
        <button className="btn" disabled={busy}>{busy ? 'Entrando…' : 'Ingresar'}</button>
        {tabletBack() && (
          <button type="button" className="btn ghost" onClick={backToTablet}>Volver a la tablet</button>
        )}
      </form>
    </div>
  );
}
