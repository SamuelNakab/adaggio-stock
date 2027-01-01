import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';

const LINKS = [
  ['/stock', 'Stock'],
  ['/vitrina', 'Vitrina'],
  ['/validar', 'Validar cargas'],
  ['/reportes', 'Reportes'],
  ['/visualizacion', 'Visualización'],
  ['/mermas', 'Mermas y ajustes'],
  ['/sabores', 'Sabores'],
  ['/complementos', 'Complementos'],
  ['/configuracion', 'Configuración'],
];

export default function Layout({ onLogout }) {
  const [pending, setPending] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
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

  // En el celular el menú se cierra al cambiar de pantalla.
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  const current = LINKS.find(([to]) => location.pathname.startsWith(to))?.[1] || '';

  const logout = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    onLogout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="layout">
      <nav className={`nav${menuOpen ? ' open' : ''}`} aria-label="Secciones">
        <div className="nav-top">
          <img src="/logo-crema.png" alt="Adaggio" />
          <span className="nav-current">{current}</span>
          <button type="button" className="menu-btn" aria-expanded={menuOpen} aria-controls="nav-links" onClick={() => setMenuOpen(!menuOpen)}>
            {pending > 0 && !menuOpen && <span className="badge">{pending}</span>}
            {menuOpen ? 'Cerrar' : 'Menú'}
          </button>
        </div>
        <div className="nav-links" id="nav-links">
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : undefined)}>
              {label}
              {to === '/validar' && pending > 0 && <span className="badge">{pending}</span>}
            </NavLink>
          ))}
          <button type="button" className="logout" onClick={logout}>Cerrar sesión</button>
        </div>
      </nav>
      <main className="main">
        <Outlet context={{ refreshPending: () => api('/stock-loads?status=pending').then((d) => setPending(d.loads.length)).catch(() => {}) }} />
      </main>
    </div>
  );
}
