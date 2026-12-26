import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getToken, setToken, isOffline, isUnpaired, uuid } from './api.js';
import {
  loadCatalog, saveCatalog, loadLast, saveLast, enqueueOrder, enqueueLoad, dropQueuedOrder,
  flushQueues, orderQueue, pendingCount,
} from './store.js';
import { kioskStart } from './kiosk.js';
import { headerDate } from './format.js';
import Pair from './screens/Pair.jsx';
import Home from './screens/Home.jsx';
import Flavors from './screens/Flavors.jsx';
import LoadStock from './screens/LoadStock.jsx';
import VoidDialog from './screens/VoidDialog.jsx';
import AdminMenu from './screens/AdminMenu.jsx';
import { Back, Check } from './icons.jsx';

const TITLES = { home: 'Nuevo pedido', flavors: 'Elegí los sabores', load: 'Cargar stock' };
const SYNC_EVERY_MS = 30_000;

export default function App() {
  const [token, setTok] = useState(getToken());
  const [catalog, setCatalog] = useState(loadCatalog());
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(pendingCount());
  const [last, setLast] = useState(loadLast());
  const [screen, setScreen] = useState('home');
  const [size, setSize] = useState(null);
  const [toast, setToast] = useState(null);
  const [voidOpen, setVoidOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [now, setNow] = useState(new Date());
  const syncing = useRef(false);
  const toastTimer = useRef(null);

  const showToast = useCallback((text, bad = false) => {
    clearTimeout(toastTimer.current);
    setToast({ text, bad });
    toastTimer.current = setTimeout(() => setToast(null), bad ? 3500 : 1800);
  }, []);

  const lostPairing = useCallback(() => {
    setToken(null);
    setTok(null);
  }, []);

  const sync = useCallback(async () => {
    if (syncing.current || !getToken()) return;
    syncing.current = true;
    try {
      await flushQueues();
      const cat = await api('/catalog');
      saveCatalog(cat);
      setCatalog(cat);
      // El último pedido lo dice el servidor, salvo que haya pedidos sin mandar.
      if (!orderQueue().length) {
        const { order } = await api('/orders/last');
        const l = order
          ? { id: order.id, sizeLabel: order.size_label, flavors: order.flavors, at: order.occurred_at, synced: true }
          : null;
        saveLast(l);
        setLast(l);
      }
      setOnline(true);
    } catch (err) {
      if (isUnpaired(err)) lostPairing();
      else if (isOffline(err)) setOnline(false);
    } finally {
      syncing.current = false;
      setPending(pendingCount());
    }
  }, [lostPairing]);

  useEffect(() => {
    if (!token) return undefined;
    sync();
    kioskStart(true);
    const t = setInterval(sync, SYNC_EVERY_MS);
    const onNet = () => sync();
    window.addEventListener('online', onNet);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', onNet);
    };
  }, [token, sync]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const goHome = () => {
    setScreen('home');
    setSize(null);
  };

  const sendOrder = (sz, picked) => {
    const order = {
      id: uuid(),
      size: sz.code,
      flavors: picked.map((f) => f.id),
      occurred_at: new Date().toISOString(),
    };
    enqueueOrder(order);
    const l = { id: order.id, sizeLabel: sz.label, flavors: picked.map((f) => f.name), at: order.occurred_at, synced: false };
    saveLast(l);
    setLast(l);
    setPending(pendingCount());
    goHome();
    showToast(online && navigator.onLine ? 'Pedido enviado' : 'Pedido guardado sin conexión');
    sync();
  };

  const voidLast = async () => {
    if (!last) return;
    if (dropQueuedOrder(last.id)) {
      saveLast(null);
      setLast(null);
      setPending(pendingCount());
      setVoidOpen(false);
      showToast('Pedido anulado');
      sync();
      return;
    }
    try {
      await api(`/orders/${last.id}/void`, { method: 'POST' });
      saveLast(null);
      setLast(null);
      setVoidOpen(false);
      showToast('Pedido anulado');
      sync();
    } catch (err) {
      if (isUnpaired(err)) return lostPairing();
      const msg = isOffline(err)
        ? 'Sin conexión. Probá de nuevo en un momento.'
        : err.code === 'PEDIDO_VIEJO'
          ? 'Tiene más de 24 horas. Se anula desde el panel.'
          : err.code === 'NO_ES_EL_ULTIMO'
            ? 'Ese pedido ya no es el último.'
            : 'No se pudo anular.';
      setVoidOpen(false);
      showToast(msg, true);
      sync();
    }
  };

  const sendLoad = (flavor, kg) => {
    enqueueLoad({ id: uuid(), flavor_id: flavor.id, kg, name: flavor.name, at: new Date().toISOString() });
    setPending(pendingCount());
    goHome();
    showToast('Carga enviada a validar');
    sync();
  };

  // Mantener apretado el logo 3 segundos abre el menú del administrador.
  const press = useRef(null);
  const logoDown = () => {
    clearTimeout(press.current);
    press.current = setTimeout(() => setAdminOpen(true), 3000);
  };
  const logoUp = () => clearTimeout(press.current);

  const header = (
    <header className="hdr">
      <img
        className="hdr-logo"
        src="./logo-crema.png"
        alt="Adaggio"
        draggable="false"
        onPointerDown={logoDown}
        onPointerUp={logoUp}
        onPointerLeave={logoUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div className="hdr-title">{token ? TITLES[screen] : 'Vincular tablet'}</div>
      {screen === 'load' ? (
        <button type="button" className="hdr-back" onClick={goHome}><Back />Volver a pedidos</button>
      ) : (
        <div className="hdr-right">
          <span>{headerDate(now)}</span>
          {token && (
            <span className="pill">
              <span className={`dot${online ? '' : ' off'}`} />
              {online ? 'En línea' : 'Sin conexión'}
              {pending > 0 && ` · ${pending} sin enviar`}
            </span>
          )}
        </div>
      )}
    </header>
  );

  let body;
  if (!token) {
    body = <Pair onPaired={(t) => { setToken(t); setTok(t); }} />;
  } else if (!catalog) {
    body = <div className="home"><h1>Cargando…</h1>{!online && <p className="error">Sin conexión. La tablet necesita internet la primera vez.</p>}</div>;
  } else if (screen === 'flavors' && size) {
    body = <Flavors size={size} catalog={catalog} onSend={sendOrder} onCancel={goHome} />;
  } else if (screen === 'load') {
    body = <LoadStock catalog={catalog} online={online} onSend={sendLoad} />;
  } else {
    body = (
      <Home
        sizes={catalog.sizes}
        last={last}
        onPickSize={(s) => { setSize(s); setScreen('flavors'); }}
        onVoid={() => setVoidOpen(true)}
        onLoad={() => setScreen('load')}
      />
    );
  }

  return (
    <div className="app">
      {header}
      {body}
      {voidOpen && last && <VoidDialog order={last} onCancel={() => setVoidOpen(false)} onConfirm={voidLast} />}
      {adminOpen && (
        <AdminMenu
          device={catalog?.device}
          paired={!!token}
          onClose={() => setAdminOpen(false)}
          onUnpair={() => { lostPairing(); setCatalog(null); saveCatalog(null); setLast(null); saveLast(null); setAdminOpen(false); }}
          showToast={showToast}
        />
      )}
      {toast && (
        <div className={`toast${toast.bad ? ' bad' : ''}`} role="status">
          {!toast.bad && <Check size={20} />}
          {toast.text}
        </div>
      )}
    </div>
  );
}
