const TZ = 'America/Argentina/Buenos_Aires';

const dtf = new Intl.DateTimeFormat('es-AR', {
  timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const tf = new Intl.DateTimeFormat('es-AR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** dd/mm/aaaa HH:mm */
export function fmtDateTime(d) {
  if (!d) return '—';
  const p = Object.fromEntries(dtf.formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
}
export const fmtTime = (d) => (d ? tf.format(new Date(d)) : '');

/** gramos -> "1,250 kg" */
export function kg(grams, { unit = true } = {}) {
  if (grams === null || grams === undefined || Number.isNaN(grams)) return '—';
  const s = (grams / 1000).toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  return unit ? `${s} kg` : s;
}

/** "1,5" o "1.5" -> 1.5 */
export function parseNum(s) {
  if (typeof s === 'number') return s;
  const n = Number(String(s ?? '').trim().replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}
/** Para inputs de kg: acepta "6", "6,5", "6.5" (el punto como decimal si hay uno solo). */
export function parseKg(s) {
  const t = String(s ?? '').trim();
  if (/^\d+\.\d{1,3}$/.test(t)) return Number(t);
  return parseNum(t);
}

export const pct = (n) => `${Number(n).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`;

/** Hoy en Argentina como YYYY-MM-DD (para inputs de fecha). */
export function todayIso() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Valor para <input type="datetime-local"> con la hora de Argentina. */
export function nowLocalInput() {
  const p = Object.fromEntries(dtf.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** "2026-12-17T20:10" (hora Argentina) -> ISO con offset */
export const localInputToIso = (v) => (v ? `${v}:00-03:00` : undefined);

export const STATUS_LABEL = { red: 'Rojo', yellow: 'Amarillo', ok: 'OK' };
