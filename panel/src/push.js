// Avisos al celular: registro del service worker y suscripción a notificaciones.
import { api } from './api.js';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

async function registration() {
  registerServiceWorker();
  return navigator.serviceWorker.ready;
}

function keyToBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** La suscripción de este celular, si tiene. */
export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await registration();
  return reg.pushManager.getSubscription();
}

/** Nombre sugerido para este celular. */
export function defaultDeviceName() {
  const ua = navigator.userAgent;
  const model = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)?.[1];
  if (model && model !== 'K') return `Celular ${model}`;
  if (/android/i.test(ua)) return 'Celular Android';
  if (isIOS()) return 'iPhone';
  return 'Este dispositivo';
}

/** Pide permiso y activa los avisos en este celular. Devuelve el error en texto si no se puede. */
export async function enablePush(label) {
  if (!pushSupported()) throw new Error(isIOS() ? 'En iPhone primero agregá el panel a la pantalla de inicio y abrilo desde ahí.' : 'Este navegador no permite avisos. Abrí el panel con Chrome.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('No se dio permiso para las notificaciones. Se habilita desde los ajustes del sitio en Chrome (el candado al lado de la dirección → Notificaciones → Permitir).');
  const reg = await registration();
  const { key } = await api('/push/public-key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) });
  await api('/push/subscriptions', { method: 'POST', body: { subscription: sub.toJSON(), label: label || defaultDeviceName() } });
  return sub;
}

/** Deja de recibir en este celular. */
export async function disablePush() {
  const sub = await currentSubscription();
  if (!sub) return null;
  const tail = sub.endpoint.slice(-12);
  await sub.unsubscribe().catch(() => {});
  return tail;
}
