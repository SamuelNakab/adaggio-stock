import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtDateTime, parseNum } from '../format.js';
import { Loading, Notice } from '../components/ui.jsx';
import { AvisosCard } from '../components/Avisos.jsx';

function Sizes({ setMsg }) {
  const [sizes, setSizes] = useState(null);
  const [edit, setEdit] = useState({});
  useEffect(() => { api('/sizes').then((d) => setSizes(d.sizes)).catch((e) => setMsg({ kind: 'error', text: e.message })); }, []);
  if (!sizes) return <Loading />;
  const val = (s, k) => edit[s.code]?.[k] ?? String(s[k]);
  const set = (s, k, v) => setEdit({ ...edit, [s.code]: { ...edit[s.code], [k]: v } });
  const dirty = Object.keys(edit).length > 0;

  const save = async () => {
    try {
      const out = [];
      for (const [code, ch] of Object.entries(edit)) {
        const body = {};
        if (ch.grams !== undefined) body.grams = parseNum(ch.grams);
        if (ch.extra_grams !== undefined) body.extra_grams = parseNum(ch.extra_grams);
        if (ch.max_flavors !== undefined) body.max_flavors = parseNum(ch.max_flavors);
        const d = await api(`/sizes/${code}`, { method: 'PATCH', body });
        out.push(d.size);
      }
      setSizes(sizes.map((s) => out.find((o) => o.code === s.code) || s));
      setEdit({});
      setMsg({ kind: 'ok', text: 'Tamaños guardados. Valen para los pedidos nuevos.' });
    } catch (e) { setMsg({ kind: 'error', text: e.message }); }
  };

  return (
    <section className="card">
      <h2>Tamaños</h2>
      <p className="small" style={{ margin: 0 }}>El servido extra se descuenta del stock y aparece como peso perdido. Los cambios valen para los pedidos nuevos.</p>
      <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th scope="col" style={{ width: '31%' }}>Tamaño</th>
            <th scope="col" className="r" style={{ width: '23%' }}>Gramos</th>
            <th scope="col" className="r" style={{ width: '25%' }}>Servido extra</th>
            <th scope="col" className="r" style={{ width: '21%' }}>Máx. sabores</th>
          </tr>
        </thead>
        <tbody>
          {sizes.map((s) => (
            <tr key={s.code}>
              <th scope="row">{s.label}</th>
              <td className="r"><input aria-label={`Gramos ${s.label}`} className="input num" style={{ width: 84, height: 36 }} value={val(s, 'grams')} onChange={(e) => set(s, 'grams', e.target.value)} /></td>
              <td className="r">{s.is_tasting ? '—' : <input aria-label={`Extra ${s.label}`} className="input num" style={{ width: 72, height: 36 }} value={val(s, 'extra_grams')} onChange={(e) => set(s, 'extra_grams', e.target.value)} />}</td>
              <td className="r">{s.is_tasting ? '1' : <input aria-label={`Máximo de sabores ${s.label}`} className="input num" style={{ width: 56, height: 36 }} value={val(s, 'max_flavors')} onChange={(e) => set(s, 'max_flavors', e.target.value)} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} disabled={!dirty} onClick={save}>Guardar tamaños</button>
    </section>
  );
}

function WhatsApp({ settings, setSettings, setMsg }) {
  const [to, setTo] = useState(settings.whatsapp_to);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/whatsapp/preview').then(setPreview).catch(() => {}); }, []);

  const save = async (patch) => {
    try {
      const d = await api('/settings', { method: 'PATCH', body: patch });
      setSettings(d.settings);
      setMsg({ kind: 'ok', text: 'Aviso por WhatsApp guardado.' });
    } catch (e) { setMsg({ kind: 'error', text: e.message }); }
  };
  const test = async () => {
    setBusy(true);
    try {
      const r = await api('/whatsapp/test', { method: 'POST' });
      setMsg(r.sent ? { kind: 'ok', text: 'Mensaje de prueba enviado.' } : { kind: 'error', text: `No se mandó: ${r.detail || r.reason}` });
    } catch (e) { setMsg({ kind: 'error', text: e.message }); } finally { setBusy(false); }
  };

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>WhatsApp (opcional)</h2>
        <button type="button" className={`chip ${settings.whatsapp_enabled ? 'ok' : 'muted'}`} style={{ border: 0, cursor: 'pointer' }}
          onClick={() => save({ whatsapp_enabled: !settings.whatsapp_enabled })}>
          {settings.whatsapp_enabled ? 'Activado · tocá para apagar' : 'Apagado · tocá para activar'}
        </button>
      </div>
      {!settings.twilio_configured && <Notice kind="info">Falta configurar Twilio (las variables en Railway). Hasta entonces el aviso no se manda.</Notice>}
      <div className="row">
        <div className="field" style={{ flex: '2 1 200px' }}><label htmlFor="w1">Enviar a</label><input id="w1" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <button type="button" className="btn ghost" style={{ height: 42 }} disabled={to === settings.whatsapp_to}
          onClick={() => save({ whatsapp_to: to.replace(/[\s-]/g, '') })}>Guardar</button>
      </div>
      <p className="small" style={{ margin: 0 }}>Además de la notificación, se puede mandar el mismo aviso por WhatsApp (a la hora del aviso). Necesita una cuenta de Twilio. El número va con +54 9 y sin el 15.</p>
      <div className="wa-preview">
        <div className="wa-bubble">{preview ? (preview.count ? preview.text : 'Hoy no hay sabores con stock bajo: no se mandaría nada.') : '…'}</div>
        <div className="small" style={{ marginTop: 8, color: '#4e6b3a' }}>Así se vería ahora</div>
      </div>
      <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={test}>Enviar mensaje de prueba</button>
    </section>
  );
}

function Tablets({ setMsg }) {
  const [devices, setDevices] = useState([]);
  const [code, setCode] = useState(null);
  const load = () => api('/devices').then((d) => setDevices(d.devices.filter((x) => !x.revoked_at))).catch(() => {});
  useEffect(() => { load(); }, []);
  const gen = async () => {
    try { setCode(await api('/devices/pairing-code', { method: 'POST' })); } catch (e) { setMsg({ kind: 'error', text: e.message }); }
  };
  const unlink = async (d) => {
    if (!window.confirm(`¿Desvincular "${d.name}"? Deja de poder cargar pedidos hasta que la vuelvas a vincular.`)) return;
    try { await api(`/devices/${d.id}`, { method: 'DELETE' }); setMsg({ kind: 'ok', text: 'Tablet desvinculada.' }); load(); } catch (e) { setMsg({ kind: 'error', text: e.message }); }
  };
  return (
    <section className="card">
      <h2>Tablet</h2>
      {devices.length === 0 && <p className="small" style={{ margin: 0 }}>Todavía no hay ninguna tablet vinculada.</p>}
      {devices.map((d) => {
        const online = d.last_seen_at && Date.now() - new Date(d.last_seen_at).getTime() < 10 * 60e3;
        return (
          <div key={d.id} className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: online ? 'var(--green)' : '#c4ae96' }} />
              <span><strong>{d.name}</strong> · {d.last_seen_at ? `última conexión ${fmtDateTime(d.last_seen_at)}` : 'nunca se conectó'}</span>
            </span>
            <button type="button" className="link-btn danger" onClick={() => unlink(d)}>Desvincular</button>
          </div>
        );
      })}
      {code ? (
        <div className="notice info">
          Código para vincular la tablet: <div className="code-box">{code.code}</div>Vence en {code.expires_in_minutes} minutos y sirve una sola vez.
        </div>
      ) : (
        <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} onClick={gen}>Generar código para vincular una tablet</button>
      )}
      <p className="small" style={{ margin: 0 }}>Para salir del modo kiosco en la tablet se pide la contraseña del admin.</p>
    </section>
  );
}

function ScreenHours({ settings, setSettings, setMsg }) {
  const [open, setOpen] = useState(settings.screen_open_time);
  const [close, setClose] = useState(settings.screen_close_time);
  const save = async (patch, okText) => {
    try {
      const d = await api('/settings', { method: 'PATCH', body: patch });
      setSettings(d.settings);
      setMsg({ kind: 'ok', text: okText });
    } catch (e) { setMsg({ kind: 'error', text: e.message }); }
  };
  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Pantalla fuera de horario</h2>
        <button type="button" className={`chip ${settings.screen_off_enabled ? 'ok' : 'muted'}`} style={{ border: 0, cursor: 'pointer' }}
          onClick={() => save({ screen_off_enabled: !settings.screen_off_enabled }, settings.screen_off_enabled ? 'Pantalla fuera de horario apagada.' : 'Pantalla fuera de horario activada.')}>
          {settings.screen_off_enabled ? 'Activado · tocá para apagar' : 'Apagado · tocá para activar'}
        </button>
      </div>
      <div className="row">
        <div className="field" style={{ flex: '1 1 110px' }}><label htmlFor="s1">Abre</label><input id="s1" className="input" inputMode="numeric" placeholder="12:00" maxLength={5} value={open} onChange={(e) => setOpen(e.target.value)} /></div>
        <div className="field" style={{ flex: '1 1 110px' }}><label htmlFor="s2">Cierra</label><input id="s2" className="input" inputMode="numeric" placeholder="00:30" maxLength={5} value={close} onChange={(e) => setClose(e.target.value)} /></div>
        <button type="button" className="btn ghost" style={{ height: 42 }} disabled={open === settings.screen_open_time && close === settings.screen_close_time}
          onClick={() => save({ screen_open_time: open, screen_close_time: close }, 'Horario guardado.')}>Guardar</button>
      </div>
      <p className="small" style={{ margin: 0 }}>Fuera de ese horario la tablet pone la pantalla en negro con el brillo al mínimo, para cuidar la pantalla y la batería. Si alguien la toca, se prende 2 minutos. Necesita la app 1.2.0 o más nueva.</p>
    </section>
  );
}

function Backups({ setMsg }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api('/backups').then(setData).catch((e) => setMsg({ kind: 'error', text: e.message }));
  useEffect(() => { load(); }, []);
  const run = async () => {
    setBusy(true);
    try {
      const r = await api('/backups', { method: 'POST' });
      setMsg(r.ok ? { kind: 'ok', text: 'Copia de seguridad hecha.' } : { kind: 'error', text: `No se pudo hacer la copia: ${r.detail}` });
      await load();
    } catch (e) { setMsg({ kind: 'error', text: e.message }); } finally { setBusy(false); }
  };
  if (!data) return <section className="card"><h2>Copias de seguridad</h2><Loading /></section>;
  const last = data.log[0];
  return (
    <section className="card">
      <h2>Copias de seguridad</h2>
      {!data.configured && <Notice kind="info">Las copias no están configuradas en el servidor.</Notice>}
      {data.error && <Notice kind="error">{data.error}</Notice>}
      <p style={{ margin: 0 }}>
        {last ? (last.ok ? <>Última copia: <strong>{fmtDateTime(last.created_at)}</strong></> : <span style={{ color: 'var(--red-text)' }}>La última copia falló ({fmtDateTime(last.created_at)}): {last.detail}</span>) : 'Todavía no se hizo ninguna copia.'}
      </p>
      <p className="small" style={{ margin: 0 }}>Se hace una copia completa todos los días a las 05:30 y se guardan las últimas {data.keep}.</p>
      {data.files.length > 0 && (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {data.files.slice(0, 5).map((f) => (
            <li key={f.key} className="small">
              <a href={`/api/admin/backups/download?key=${encodeURIComponent(f.key)}`}>{f.key.replace('copias/', '')}</a> · {Math.max(1, Math.round(f.size / 1024))} KB
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} disabled={busy || !data.configured} onClick={run}>Hacer una copia ahora</button>
    </section>
  );
}

function Account({ setMsg }) {
  const [user, setUser] = useState('');
  const [current, setCurrentUser] = useState('');
  const [f, setF] = useState({ pass: '', next: '', repeat: '' });
  useEffect(() => { api('/me').then((d) => { setUser(d.user || ''); setCurrentUser(d.user || ''); }).catch(() => {}); }, []);
  const submit = async (e) => {
    e.preventDefault();
    const body = { current: f.pass };
    if (user.trim() && user.trim() !== current) body.next_user = user.trim();
    if (f.next || f.repeat) {
      if (f.next !== f.repeat) return setMsg({ kind: 'error', text: 'Las contraseñas nuevas no coinciden.' });
      body.next_password = f.next;
    }
    if (!body.next_user && !body.next_password) return setMsg({ kind: 'error', text: 'Cambiá el usuario o escribí una contraseña nueva.' });
    try {
      const d = await api('/account', { method: 'POST', body });
      setCurrentUser(d.user);
      setUser(d.user);
      setF({ pass: '', next: '', repeat: '' });
      setMsg({ kind: 'ok', text: `Guardado. Desde ahora se entra con el usuario "${d.user}"${body.next_password ? ' y la contraseña nueva' : ''}. Se cerraron las otras sesiones.` });
    } catch (err) { setMsg({ kind: 'error', text: err.message }); }
  };
  return (
    <form className="card" onSubmit={submit}>
      <h2>Usuario y contraseña</h2>
      <div className="field"><label htmlFor="p0">Usuario</label><input id="p0" className="input" autoComplete="username" autoCapitalize="none" value={user} onChange={(e) => setUser(e.target.value)} /></div>
      <div className="field"><label htmlFor="p2">Contraseña nueva (dejala vacía para no cambiarla)</label><input id="p2" type="password" className="input" autoComplete="new-password" minLength={8} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></div>
      <div className="field"><label htmlFor="p3">Repetir la contraseña nueva</label><input id="p3" type="password" className="input" autoComplete="new-password" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })} /></div>
      <div className="field"><label htmlFor="p1">Contraseña actual (para confirmar)</label><input id="p1" type="password" className="input" autoComplete="current-password" value={f.pass} onChange={(e) => setF({ ...f, pass: e.target.value })} required /></div>
      <button className="btn" style={{ alignSelf: 'flex-start' }}>Guardar</button>
      <p className="small" style={{ margin: 0 }}>La contraseña también es la que pide la tablet para salir del modo kiosco.</p>
    </form>
  );
}

export default function Config() {
  const [settings, setSettings] = useState(null);
  const [cutoff, setCutoff] = useState('');
  const [msg, setMsg] = useState({ kind: '', text: '' });
  useEffect(() => {
    api('/settings').then((d) => { setSettings(d.settings); setCutoff(String(d.settings.cutoff_hour)); }).catch((e) => setMsg({ kind: 'error', text: e.message }));
  }, []);

  const saveCutoff = async () => {
    try {
      const d = await api('/settings', { method: 'PATCH', body: { cutoff_hour: parseNum(cutoff) } });
      setSettings(d.settings);
      setMsg({ kind: 'ok', text: 'Cierre del día guardado.' });
    } catch (e) { setMsg({ kind: 'error', text: e.message }); }
  };

  if (!settings) return msg.text ? <Notice kind="error">{msg.text}</Notice> : <Loading />;
  return (
    <>
      <div>
        <h1>Configuración</h1>
        <p className="sub">Los cambios valen para los pedidos nuevos; no modifican los que ya se registraron.</p>
      </div>
      <Notice kind={msg.kind}>{msg.text}</Notice>
      <div className="grid-forms" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(460px, 1fr))' }}>
        <AvisosCard settings={settings} setSettings={setSettings} setMsg={setMsg} />
        <Sizes setMsg={setMsg} />
      </div>
      <div className="grid-forms" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <section className="card">
          <h2>Cierre del día</h2>
          <div className="row" style={{ alignItems: 'center' }}>
            <span>Las ventas hasta las</span>
            <label className="sr-only" htmlFor="h1">Hora de corte</label>
            <select id="h1" className="input" style={{ width: 92 }} value={cutoff} onChange={(e) => setCutoff(e.target.value)}>
              {Array.from({ length: 13 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
            </select>
            <span>cuentan para el día anterior.</span>
          </div>
          <button type="button" className="btn ghost" style={{ alignSelf: 'flex-start' }} disabled={String(settings.cutoff_hour) === cutoff} onClick={saveCutoff}>Guardar</button>
        </section>
        <Tablets setMsg={setMsg} />
        <ScreenHours settings={settings} setSettings={setSettings} setMsg={setMsg} />
        <Backups setMsg={setMsg} />
        <Account setMsg={setMsg} />
      </div>
      <details className="more">
        <summary>WhatsApp (opcional)</summary>
        <WhatsApp settings={settings} setSettings={setSettings} setMsg={setMsg} />
      </details>
    </>
  );
}
