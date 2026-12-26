import { useEffect, useState } from 'react';
import { api, APK_URL } from '../api.js';
import { pendingCount, rejectedList } from '../store.js';
import { kioskStart, kioskStop, kioskStatus, openExternal } from '../kiosk.js';

export default function AdminMenu({ device, paired, onClose, onUnpair, showToast }) {
  const [step, setStep] = useState('password');
  const [pwd, setPwd] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [confirmUnpair, setConfirmUnpair] = useState(false);

  useEffect(() => {
    kioskStatus().then(setStatus);
  }, [step]);

  const check = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/verify-admin', { method: 'POST', body: { password: pwd } });
      setStep('menu');
    } catch (err) {
      setError(err.status === 0 ? 'Sin conexión: hace falta internet para verificar.' : 'Contraseña incorrecta.');
    } finally {
      setBusy(false);
      setPwd('');
    }
  };

  // Sin vincular no hay contraseña que verificar (la tablet todavía no tiene acceso al servidor).
  const unlocked = step === 'menu' || !paired;

  return (
    <div className="overlay">
      <div className="dialog" role="dialog" aria-modal="true">
        <h1>Administrador</h1>
        {!unlocked ? (
          <form onSubmit={check} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <input
              className="field"
              type="password"
              autoFocus
              placeholder="Contraseña del panel"
              value={pwd}
              onChange={(e) => setPwd(e.target.value)}
            />
            {error && <span className="error">{error}</span>}
            <div className="dialog-row">
              <button type="button" className="btn-cancel" onClick={onClose}>Cerrar</button>
              <button type="submit" className="btn-danger" style={{ background: 'var(--bordo)' }} disabled={busy || !pwd}>Entrar</button>
            </div>
          </form>
        ) : (
          <>
            <div className="menu">
              {status?.locked ? (
                <button type="button" onClick={async () => { await kioskStop(); onClose(); showToast('Modo kiosco desactivado'); }}>
                  Salir del modo kiosco
                </button>
              ) : (
                <button type="button" onClick={async () => { await kioskStart(); onClose(); }}>Activar modo kiosco</button>
              )}
              <button type="button" onClick={async () => { await kioskStop(); openExternal(APK_URL); onClose(); }}>
                Actualizar la app
              </button>
              {paired && (
                confirmUnpair ? (
                  <button type="button" className="danger" onClick={onUnpair}>Sí, desvincular esta tablet</button>
                ) : (
                  <button type="button" className="danger" onClick={() => setConfirmUnpair(true)}>Desvincular esta tablet</button>
                )
              )}
            </div>
            <div className="small">
              {device?.name ? `${device.name} · ` : ''}Versión {status?.version || '—'}
              {status?.deviceOwner ? ' · Kiosco completo' : ' · Kiosco simple'}
              {` · ${pendingCount()} sin enviar`}
              {rejectedList().length > 0 && ` · ${rejectedList().length} rechazados`}
            </div>
            <div className="dialog-row">
              <button type="button" className="btn-cancel" onClick={onClose}>Cerrar</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
