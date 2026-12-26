const TZ = 'America/Argentina/Buenos_Aires';

const dayFmt = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, weekday: 'short' });
const dateFmt = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** "Dom 13/12/2026 · 21:15" */
export function headerDate(d = new Date()) {
  const day = dayFmt.format(d).replace('.', '');
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${dateFmt.format(d)} · ${timeFmt.format(d)}`;
}
export const hhmm = (d) => timeFmt.format(new Date(d));
export const ddmm = (d) => dateFmt.format(new Date(d));

export function isToday(d) {
  return dateFmt.format(new Date(d)) === dateFmt.format(new Date());
}

/** 5.5 -> "5,500" (como en el diseño: siempre 3 decimales) */
export const kg3 = (n) => Number(n).toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

export function sizeHint(size) {
  return size.max_flavors === 1 ? '1 sabor' : `Hasta ${size.max_flavors} sabores`;
}
