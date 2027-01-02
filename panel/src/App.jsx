import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { api, setOnUnauthorized } from './api.js';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Stock from './pages/Stock.jsx';
import Vitrina from './pages/Vitrina.jsx';
import Validar from './pages/Validar.jsx';
import Reportes from './pages/Reportes.jsx';
import Mermas from './pages/Mermas.jsx';
import Sabores from './pages/Sabores.jsx';
import Complementos from './pages/Complementos.jsx';
import Config from './pages/Config.jsx';
import Visualizacion from './pages/Visualizacion.jsx';
import { Loading } from './components/ui.jsx';

// Los gráficos se cargan solo cuando se abren (la librería de gráficos es pesada).
const KilosPorGusto = lazy(() => import('./pages/viz/KilosPorGusto.jsx'));
const VentasEnElTiempo = lazy(() => import('./pages/viz/VentasEnElTiempo.jsx'));
const VizVitrina = lazy(() => import('./pages/viz/Vitrina.jsx'));
const VizHorarios = lazy(() => import('./pages/viz/Horarios.jsx'));
const VizTamanos = lazy(() => import('./pages/viz/Tamanos.jsx'));
const VizMermas = lazy(() => import('./pages/viz/Mermas.jsx'));
const VizBaldes = lazy(() => import('./pages/viz/Baldes.jsx'));
const VizComparacion = lazy(() => import('./pages/viz/Comparacion.jsx'));

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = cargando, null = sin sesión
  const navigate = useNavigate();

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
      navigate('/login', { replace: true });
    });
    api('/me').then((d) => setUser(d.user)).catch(() => setUser(null));
  }, [navigate]);

  if (user === undefined) return <div className="login-wrap loading">Cargando…</div>;

  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<Login onLogin={(u) => { setUser(u); navigate('/stock', { replace: true }); }} />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<Layout onLogout={() => setUser(null)} />}>
        <Route path="/stock" element={<Stock />} />
        <Route path="/vitrina" element={<Vitrina />} />
        <Route path="/validar" element={<Validar />} />
        <Route path="/reportes" element={<Reportes />} />
        <Route path="/visualizacion" element={<Visualizacion />} />
        <Route path="/visualizacion/gustos" element={<Suspense fallback={<Loading />}><KilosPorGusto /></Suspense>} />
        <Route path="/visualizacion/tiempo" element={<Suspense fallback={<Loading />}><VentasEnElTiempo /></Suspense>} />
        <Route path="/visualizacion/vitrina" element={<Suspense fallback={<Loading />}><VizVitrina /></Suspense>} />
        <Route path="/visualizacion/horarios" element={<Suspense fallback={<Loading />}><VizHorarios /></Suspense>} />
        <Route path="/visualizacion/tamanos" element={<Suspense fallback={<Loading />}><VizTamanos /></Suspense>} />
        <Route path="/visualizacion/mermas" element={<Suspense fallback={<Loading />}><VizMermas /></Suspense>} />
        <Route path="/visualizacion/baldes" element={<Suspense fallback={<Loading />}><VizBaldes /></Suspense>} />
        <Route path="/visualizacion/comparacion" element={<Suspense fallback={<Loading />}><VizComparacion /></Suspense>} />
        <Route path="/mermas" element={<Mermas />} />
        <Route path="/sabores" element={<Sabores />} />
        <Route path="/complementos" element={<Complementos />} />
        <Route path="/configuracion" element={<Config />} />
      </Route>
      <Route path="*" element={<Navigate to="/stock" replace />} />
    </Routes>
  );
}
