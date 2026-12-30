// Puente con la parte nativa de Android (modo kiosco). En el navegador no hace nada.
import { Capacitor, registerPlugin } from '@capacitor/core';

const Kiosk = registerPlugin('Kiosk');
export const isNative = Capacitor.isNativePlatform();

export async function kioskStatus() {
  if (!isNative) return { deviceOwner: false, locked: false, version: 'web' };
  try {
    return await Kiosk.status();
  } catch {
    return { deviceOwner: false, locked: false, version: '?' };
  }
}
export const kioskStart = (auto = false) => (isNative ? Kiosk.start({ auto }).catch(() => {}) : Promise.resolve());
export const kioskStop = () => (isNative ? Kiosk.stop().catch(() => {}) : Promise.resolve());
export const openExternal = (url) => (isNative ? Kiosk.openUrl({ url }).catch(() => {}) : window.open(url, '_blank'));
export const setBrightness = (level) => (isNative ? Kiosk.setBrightness({ level }).catch(() => {}) : Promise.resolve());
