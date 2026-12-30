import cron from 'node-cron';
import { query } from '../db.js';
import { getSettings } from '../settings.js';
import { stockOverview, toppingOverview, businessDateOf } from './stock.js';
import { sendPushAll } from './push.js';
import { fmtDateTime, localHHMM, TZ } from '../time.js';

const kg = (g) => (g / 1000).toFixed(3).replace('.', ',');

const qtyText = (q, unit) => `${Number(q).toLocaleString('es-AR', { maximumFractionDigits: 3 })} ${unit}`;

/** Detalle de un sabor marcado: el balde y, si corresponde, qué complemento se está terminando. */
function flavorDetail(f) {
  const parts = [`${kg(f.stock_grams)} kg`];
  const tops = f.reasons.filter((r) => r.kind === 'topping');
  if (tops.length) parts.push(`poco: ${tops.map((t) => `${t.name.toLowerCase()} ${qtyText(t.stock_qty, t.unit)}`).join(', ')}`);
  return parts.join(' · ');
}

/** Sabores activos en amarillo o rojo (y complementos bajos), y el texto del mensaje. */
export async function buildLowStockMessage(now = new Date()) {
  const flavors = (await stockOverview({ query }, { onlyActive: true })).filter((f) => f.status !== 'ok');
  const toppings = (await toppingOverview({ query }, { onlyActive: true })).filter((t) => t.status !== 'ok');
  const red = flavors.filter((f) => f.status === 'red');
  const yellow = flavors.filter((f) => f.status === 'yellow');
  const lines = [`Adaggio · Stock bajo — ${fmtDateTime(now)}`];
  if (red.length) {
    lines.push('Rojo:');
    for (const f of red) lines.push(`• ${f.name}: ${flavorDetail(f)}`);
  }
  if (yellow.length) {
    lines.push('Amarillo:');
    for (const f of yellow) lines.push(`• ${f.name}: ${flavorDetail(f)}`);
  }
  if (toppings.length) {
    lines.push('Complementos:');
    for (const t of toppings) lines.push(`• ${t.name}: ${qtyText(t.stock_qty, t.unit)} (${t.status === 'red' ? 'rojo' : 'amarillo'})`);
  }
  // Las variables de una plantilla de WhatsApp no pueden tener saltos de línea: va todo en una línea.
  const list = [
    ...red.map((f) => `${f.name} ${flavorDetail(f)} (rojo)`),
    ...yellow.map((f) => `${f.name} ${flavorDetail(f)} (amarillo)`),
    ...toppings.map((t) => `${t.name} ${qtyText(t.stock_qty, t.unit)} (${t.status === 'red' ? 'rojo' : 'amarillo'})`),
  ].join('; ');
  return { count: flavors.length + toppings.length, text: lines.join('\n'), list, red, yellow, toppings };
}

/** Manda un WhatsApp por Twilio. Si faltan las credenciales, no manda y lo informa. */
export async function sendWhatsApp(to, text, { list, dateLabel } = {}) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (!sid || !token || !from) return { ok: false, skipped: true, detail: 'Twilio sin configurar' };

  const body = new URLSearchParams();
  body.set('From', from.startsWith('whatsapp:') ? from : `whatsapp:${from}`);
  body.set('To', to.startsWith('whatsapp:') ? to : `whatsapp:${to}`);
  // Con plantilla aprobada (necesaria para mensajes iniciados por el negocio):
  // variable {{1}} = fecha y hora, {{2}} = lista de sabores.
  if (process.env.TWILIO_CONTENT_SID) {
    body.set('ContentSid', process.env.TWILIO_CONTENT_SID);
    body.set('ContentVariables', JSON.stringify({ 1: dateLabel || '', 2: list || '' }));
  } else {
    body.set('Body', text);
  }
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, detail: `Twilio ${res.status}: ${json.message || 'error'}` };
  return { ok: true, detail: json.sid };
}

/** Texto corto para la notificación del celular. */
export function pushPayload(msg, now = new Date()) {
  const names = (list) => list.map((f) => {
    const tops = f.reasons.filter((r) => r.kind === 'topping').map((r) => r.name.toLowerCase());
    return tops.length && !f.reasons.some((r) => r.kind === 'base') ? `${f.name} (${tops.join(', ')})` : f.name;
  }).join(', ');
  const lines = [];
  if (msg.red.length) lines.push(`Muy poco: ${names(msg.red)}`);
  if (msg.yellow.length) lines.push(`Poco: ${names(msg.yellow)}`);
  if (msg.toppings.length) lines.push(`Complementos: ${msg.toppings.map((t) => `${t.name.toLowerCase()} ${t.status === 'red' ? '(muy poco)' : '(poco)'}`).join(', ')}`);
  return {
    title: msg.count ? `Adaggio · Stock bajo (${fmtDateTime(now).slice(0, 5)})` : 'Adaggio · Aviso de prueba',
    body: lines.length ? lines.join('\n') : 'No hay gustos ni complementos con stock bajo.',
    url: '/stock',
    tag: 'adaggio-stock-bajo',
  };
}

/**
 * Manda el aviso diario si corresponde: notificación a los celulares activados y, si está prendido, WhatsApp.
 * force=true lo manda igual (aviso de prueba). Queda registrado en alert_log.
 */
export async function runDailyAlert({ force = false, now = new Date() } = {}) {
  const settings = await getSettings();
  const bdate = await businessDateOf({ query }, now, settings.cutoff_hour);
  const pushOn = settings.push_enabled !== false;
  const waOn = Boolean(settings.whatsapp_enabled);
  if (!force) {
    if (!pushOn && !waOn) return { sent: false, reason: 'desactivado' };
    const already = await query(`SELECT 1 FROM alert_log WHERE business_date = $1 AND channel IN ('aviso', 'whatsapp')`, [bdate]);
    if (already.rowCount) return { sent: false, reason: 'ya enviado hoy' };
  }
  const msg = await buildLowStockMessage(now);
  if (msg.count === 0 && !force) {
    await query('INSERT INTO alert_log (business_date, channel, ok, detail) VALUES ($1, $2, true, $3)', [bdate, 'aviso', 'sin stock bajo, no se mandó']);
    return { sent: false, reason: 'sin sabores bajos' };
  }
  const parts = [];
  let ok = false;
  let push = null;
  let whatsapp = null;
  if (pushOn || force) {
    push = await sendPushAll(pushPayload(msg, now));
    ok ||= push.sent > 0;
    parts.push(push.total ? `Celulares: ${push.sent} de ${push.total}` : 'Ningún celular activado');
    if (push.errors.length) parts.push(push.errors.join('; '));
  }
  if (waOn) {
    const text = msg.count === 0 ? `Adaggio · Mensaje de prueba — ${fmtDateTime(now)}\nNo hay sabores con stock bajo.` : msg.text;
    whatsapp = await sendWhatsApp(settings.whatsapp_to, text, { list: msg.list || 'Ninguno', dateLabel: fmtDateTime(now) });
    ok ||= whatsapp.ok;
    parts.push(`WhatsApp: ${whatsapp.ok ? 'enviado' : whatsapp.detail}`);
  }
  const detail = parts.join(' · ').slice(0, 500);
  await query('INSERT INTO alert_log (business_date, channel, ok, detail) VALUES ($1, $2, $3, $4)', [
    bdate, force ? 'aviso_prueba' : 'aviso', ok, detail,
  ]);
  return { sent: ok, detail, text: msg.text, push, whatsapp };
}

/**
 * Revisa cada minuto si ya pasó la hora configurada (por defecto 23:00 de Argentina).
 * Si el servidor estuvo caído justo a esa hora, lo manda apenas vuelve (una sola vez por día).
 */
export function startAlertScheduler() {
  return cron.schedule(
    '* * * * *',
    async () => {
      try {
        const settings = await getSettings();
        if (localHHMM() < settings.whatsapp_time) return;
        const r = await runDailyAlert();
        console.log('[alertas]', JSON.stringify({ sent: r.sent, reason: r.reason, detail: r.detail }));
      } catch (err) {
        console.error('[alertas] error', err);
      }
    },
    { timezone: TZ },
  );
}
