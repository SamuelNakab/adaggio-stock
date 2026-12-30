import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';

const LINKS = [
  ['/stock', 'Stock'],
  ['/vitrina', 'Vitrina'],
  ['/validar', 'Validar cargas'],
  ['/reportes', 'Reportes'],
  ['/mermas', 'Mermas y ajustes'],
  ['/sabores', 'Sabores'],
  ['/complementos', 'Complementos'],
  ['/configuracion', 'Configuración'],
];

export default function Layout({ onLogout }) {
  const [pending, setPending] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  // Actualiza el contador de cargas pendientes al cambiar de pantalla y cada minuto.
  useEffect(() => {
    let alive = true;
    const load = () => api('/stock-loads?status=pending').then((d) => alive && setPending(d.loads.length)).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [location.pathname]);

  const logout = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    onLogout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="layout">
      <nav className="nav" aria-label="Secciones">
        <img src="/logo-crema.png" alt="Adaggio" />
        {LINKS.map(([to, label]) => (
          <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
            {label}
            {to === '/validar' && pending > 0 && <span className="badge">{pending}</span>}
          </NavLink>
        ))}
        <button type="button" className="logout" onClick={logout}>Cerrar sesión</button>
      </nav>
      <main className="main">
        <Outlet context={{ refreshPending: () => api('/stock-loads?status=pending').then((d) => setPending(d.loads.length)).catch(() => {}) }} />
      </main>
    </div>
  );
}
