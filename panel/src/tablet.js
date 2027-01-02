// Panel abierto desde la tablet del mostrador: se guarda a dónde volver y se vuelve solo si nadie lo usa.
import { api } from './api.js';

const KEY = 'adaggio.tablet.back';
const ALLOWED = ['https://localhost/', 'capacitor://localhost/', 'http://localhost/'];
export const TABLET_IDLE_MS = 5 * 60_000;

/** Lee ?tablet=1&back=… al abrir el panel y lo guarda para esta pestaña. */
export function captureTabletMode() {
  try {
    const p = new URLSearchParams(window.location.search);
    if (p.get('tablet') === '1') {
      const back = p.get('back');
      sessionStorage.setItem(KEY, ALLOWED.includes(back) ? back : ALLOWED[0]);
      p.delete('tablet');
      p.delete('back');
      const qs = p.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    }
  } catch { /* sin almacenamiento */ }
}

export function tabletBack() {
  try { return sessionStorage.getItem(KEY); } catch { return null; }
}

/** Cierra la sesión del panel y vuelve a la app de la tablet. */
export async function backToTablet() {
  const back = tabletBack() || ALLOWED[0];
  await api('/logout', { method: 'POST' }).catch(() => {});
  try { sessionStorage.removeItem(KEY); } catch { /* nada */ }
  window.location.replace(back);
}
