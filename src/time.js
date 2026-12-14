export const TZ = 'America/Argentina/Buenos_Aires';

const fmt = new Intl.DateTimeFormat('es-AR', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Date -> 'dd/mm/aaaa HH:mm' en hora de Argentina. */
export function fmtDateTime(d) {
  if (!d) return '';
  const parts = Object.fromEntries(fmt.formatToParts(new Date(d)).map((p) => [p.type, p.value]));
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** 'YYYY-MM-DD' -> 'dd/mm/aaaa' */
export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** Acepta 'dd/mm/aaaa' o 'YYYY-MM-DD' y devuelve 'YYYY-MM-DD' (o null si no es válida). */
export function parseDate(s) {
  if (!s) return null;
  let y, m, d;
  let mt = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (mt) [, d, m, y] = mt;
  else if ((mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) [, y, m, d] = mt;
  else return null;
  const dt = new Date(Date.UTC(+y, +m - 1, +d));
  if (dt.getUTCFullYear() !== +y || dt.getUTCMonth() !== +m - 1 || dt.getUTCDate() !== +d) return null;
  return `${y}-${m}-${d}`;
}

/** Hora local de Argentina 'HH:MM' de un Date. */
export function localHHMM(d = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.hour}:${p.minute}`;
}
