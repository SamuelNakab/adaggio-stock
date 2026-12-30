import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDateTime } from '../format.js';
import { Notice } from './ui.jsx';
import {
  pushSupported, isIOS, isStandalone, currentSubscription, enablePush, disablePush, defaultDeviceName,
} from '../push.js';

/** Estado de los avisos en ESTE celular: 'loading' | 'unsupported' | 'ios' | 'denied' | 'off' | 'on'. */
export function useThisDevice() {
  const [state, setState] = useState('loading');
  const [tail, setTail] = useState(null);
  const refresh = async () => {
    if (!pushSupported()) return setState(isIOS() && !isStandalone() ? 'ios' : 'unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    const sub = await currentSubscription().catch(() => null);
    setTail(sub ? sub.endpoint.slice(-12) : null);
    setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
  };
  useEffect(() => { refresh(); }, []);
  return { state, tail, refresh };
}

/** Cartel en la pantalla Stock para activar los avisos desde el celular. */
export function PushBanner() {
  const { state, refresh } = useThisDevice();
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem('adaggio.avisos.oculto') === '1'; } catch { return false; }
  });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const mobile = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 800px)').matches;
  if (hidden || !mobile || !['off', 'denied', 'ios'].includes(state)) return null;

  const hide = () => {
    try { localStorage.setItem('adaggio.avisos.oculto', '1'); } catch { /* sin almacenamiento */ }
    setHidden(true);
  };
  const enable = async () => {
    setBusy(true);
    try {
      await enablePush(defaultDeviceName());
      setMsg({ kind: 'ok', text: 'Listo: a la noche te va a llegar el aviso de stock bajo a este celular.' });
      await refresh();
    } catch (e) {
      setMsg({ kind: 'error', text: e.message });
    } finally { setBusy(false); }
  };

  if (msg?.kind === 'ok') return <Notice kind="ok">{msg.text}</Notice>;
  return (
    <div className="push-banner">
      <div>
        <strong>Avisos de stock bajo en este celular</strong>
        <div className="small">
          {state === 'ios' && 'En iPhone: tocá Compartir → "Agregar a inicio", abrí el panel desde ese ícono y activá los avisos ahí.'}
          {state === 'denied' && 'Las notificaciones están bloqueadas para este sitio. Habilitalas en Chrome: el candado al lado de la dirección → Notificaciones → Permitir.'}
          {state === 'off' && 'Te llega una notificación a la noche con los gustos y complementos que se están terminando.'}
        </div>
        {msg?.kind === 'error' && <div className="small" style={{ color: 'var(--red-text)', marginTop: 4 }}>{msg.text}</div>}
      </div>
      <div className="push-banner-actions">
        {state === 'off' && <button type="button" className="btn sm" disabled={busy} onClick={enable}>Activar avisos</button>}
        <button type="button" className="link-btn" onClick={hide}>Ahora no</button>
      </div>
    </div>
  );
}

/** Tarjeta de Configuración: avisos al celular. */
export function AvisosCard({ settings, setSettings, setMsg }) {
  const device = useThisDevice();
  const [subs, setSubs] = useState([]);
  const [time, setTime] = useState(settings.whatsapp_time);
  const [name, setName] = useState(defaultDeviceName());
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadSubs = () => api('/push/subscriptions').then((d) => setSubs(d.subscriptions)).catch(() => {});
  useEffect(() => {
    loadSubs();
    api('/whatsapp/preview').then(setPreview).catch(() => {});
  }, []);

  const save = async (patch, okText) => {
    try {
      const d = await api('/settings', { method: 'PATCH', body: patch });
      setSettings(d.settings);
      setMsg({ kind: 'ok', text: okText });
    } catch (e) { setMsg({ kind: 'error', text: e.message }); }
  };
  const enable = async () => {
    setBusy(true);
    try {
      await enablePush(name.trim() || defaultDeviceName());
      setMsg({ kind: 'ok', text: 'Avisos activados en este celular.' });
      await Promise.all([device.refresh(), loadSubs()]);
    } catch (e) { setMsg({ kind: 'error', text: e.message }); } finally { setBusy(false); }
  };
  const disableHere = async () => {
    const tail = await disablePush();
    const mine = subs.find((s) => s.endpoint_tail === tail);
    if (mine) await api(`/push/subscriptions/${mine.id}`, { method: 'DELETE' }).catch(() => {});
    setMsg({ kind: 'ok', text: 'Este celular ya no recibe los avisos.' });
    await Promise.all([device.refresh(), loadSubs()]);
  };
  const remove = async (s) => {
    if (!window.confirm(`¿Quitar "${s.label}"? Deja de recibir los avisos.`)) return;
    await api(`/push/subscriptions/${s.id}`, { method: 'DELETE' }).catch((e) => setMsg({ kind: 'error', text: e.message }));
    loadSubs();
  };
  const test = async () => {
    setBusy(true);
    try {
      const r = await api('/alerts/test', { method: 'POST' });
      setMsg(r.sent ? { kind: 'ok', text: `Aviso de prueba enviado (${r.detail}).` } : { kind: 'error', text: `No se mandó: ${r.detail || r.reason}` });
      loadSubs();
    } catch (e) { setMsg({ kind: 'error', text: e.message }); } finally { setBusy(false); }
  };

  const active = subs.filter((s) => !s.disabled_at);
  return (
    <section className="card" id="avisos">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Avisos al celular</h2>
        <button type="button" className={`chip ${settings.push_enabled ? 'ok' : 'muted'}`} style={{ border: 0, cursor: 'pointer' }}
          onClick={() => save({ push_enabled: !settings.push_enabled }, settings.push_enabled ? 'Avisos al celular apagados.' : 'Avisos al celular activados.')}>
          {settings.push_enabled ? 'Activado · tocá para apagar' : 'Apagado · tocá para activar'}
        </button>
      </div>
      <p className="small" style={{ margin: 0 }}>Todas las noches llega una notificación con los gustos y complementos que quedan poco (amarillo) o muy poco (rojo). Si no hay ninguno, no se manda nada.</p>

      <div className="row">
        <div className="field" style={{ flex: '1 1 110px', maxWidth: 160 }}><label htmlFor="a1">Hora del aviso</label><input id="a1" className="input" inputMode="numeric" placeholder="23:00" maxLength={5} value={time} onChange={(e) => setTime(e.target.value)} /></div>
        <button type="button" className="btn ghost" style={{ height: 42 }} disabled={time === settings.whatsapp_time} onClick={() => save({ whatsapp_time: time }, 'Hora del aviso guardada.')}>Guardar</button>
      </div>

      <div className="device-box">
        <strong>Este dispositivo</strong>
        {device.state === 'loading' && <span className="small">Revisando…</span>}
        {device.state === 'unsupported' && <span className="small">Este navegador no permite avisos. En Android, abrí el panel con Chrome.</span>}
        {device.state === 'ios' && <span className="small">En iPhone: tocá Compartir → "Agregar a inicio", abrí el panel desde ese ícono y activá los avisos ahí.</span>}
        {device.state === 'denied' && <span className="small">Las notificaciones están bloqueadas para este sitio. En Chrome: el candado al lado de la dirección → Notificaciones → Permitir. Después recargá la página.</span>}
        {device.state === 'off' && (
          <div className="row">
            <div className="field" style={{ flex: '2 1 180px' }}><label htmlFor="a2">Nombre de este celular</label><input id="a2" className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <button type="button" className="btn" style={{ height: 42 }} disabled={busy} onClick={enable}>Activar avisos en este celular</button>
          </div>
        )}
        {device.state === 'on' && (
          <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="chip ok">Recibe los avisos</span>
            <button type="button" className="link-btn danger" onClick={disableHere}>Dejar de recibir en este celular</button>
          </div>
        )}
      </div>

      <div>
        <strong>Celulares que reciben el aviso ({active.length})</strong>
        {subs.length === 0 && <p className="small" style={{ margin: '6px 0 0' }}>Todavía ninguno. Abrí este panel en el celular y tocá "Activar avisos en este celular".</p>}
        <ul className="device-list">
          {subs.map((s) => (
            <li key={s.id}>
              <span>
                <strong>{s.label}</strong>{device.tail === s.endpoint_tail && ' (este)'}
                <span className="small" style={{ display: 'block' }}>
                  {s.disabled_at ? <span style={{ color: 'var(--red-text)' }}>Desactivado: {s.last_error}</span>
                    : s.last_error ? <span style={{ color: 'var(--red-text)' }}>Último error: {s.last_error}</span>
                      : s.last_ok_at ? `Último aviso recibido: ${fmtDateTime(s.last_ok_at)}` : `Activado el ${fmtDateTime(s.created_at)}`}
                </span>
              </span>
              <button type="button" className="link-btn danger" onClick={() => remove(s)}>Quitar</button>
            </li>
          ))}
        </ul>
      </div>

      <div className="notif-preview">
        <div className="notif">
          <img src="/icon-192.png" alt="" width="36" height="36" />
          <div>
            <div className="notif-title">Adaggio · Stock bajo</div>
            <div className="notif-body">{preview ? (preview.count ? preview.push_body : 'Hoy no hay stock bajo: no se mandaría nada.') : '…'}</div>
          </div>
        </div>
        <div className="small" style={{ marginTop: 8 }}>Así se vería ahora</div>
      </div>
      <div className="row">
        <button type="button" className="btn ghost" disabled={busy || active.length === 0} onClick={test}>Mandar aviso de prueba</button>
        <Link to="/stock" className="link-btn" style={{ alignSelf: 'center' }}>Ver el stock</Link>
      </div>
    </section>
  );
}
