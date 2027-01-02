import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import {
  SESSION_COOKIE, checkAdminCredentials, createSession, destroySession, requireAdmin, changeAdminPassword, changeAdminAccount, adminAccount, consumeAdminTicket, createPairingCode,
} from '../auth.js';
import {
  stockOverview, toppingOverview, listLoads, createLoad, approveLoad, rejectLoad, addWaste, adjustStock, recentMovements, voidOrderAdmin,
} from '../services/stock.js';
import { runBackup, listBackups, backupStore, KEEP } from '../services/backup.js';
import {
  statsMeta, salesByFlavor, salesTimeline, vitrinaEffect, vitrinaShare, hoursHeatmap, bySize, losses, runway,
} from '../services/stats.js';
import { vapidKeys, subscribe, listSubscriptions, removeSubscription } from '../services/push.js';
import {
  createTopping, updateTopping, loadTopping, adjustTopping, recentToppingMovements, setComposition,
} from '../services/toppings.js';
import { buildReport, MODES } from '../services/report.js';
import { getDisplay, setDisplaySlots, displayLog } from '../services/display.js';
import { reportToXlsx, reportFilename } from '../services/xlsx.js';
import { runDailyAlert, buildLowStockMessage, pushPayload } from '../services/alerts.js';
import { getSettings, setSettings } from '../settings.js';
import { badRequest, notFound, unauthorized } from '../errors.js';
import { parseDate } from '../time.js';

const r = Router();

const parse = (schema, data) => {
  const out = schema.safeParse(data);
  if (!out.success) throw badRequest('DATOS_INVALIDOS', out.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return out.data;
};

const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 10, standardHeaders: true, legacyHeaders: false });

const cookieOpts = (maxAge) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict',
  path: '/',
  ...(maxAge ? { maxAge } : {}),
});

r.post('/login', loginLimiter, async (req, res) => {
  const b = parse(z.object({ user: z.string().max(100), password: z.string().max(200) }), req.body);
  if (!(await checkAdminCredentials(b.user, b.password))) throw unauthorized('CREDENCIALES_INVALIDAS', 'Usuario o contraseña incorrectos');
  const { token, maxAgeMs } = await createSession();
  res.cookie(SESSION_COOKIE, token, cookieOpts(maxAgeMs));
  res.json({ ok: true, user: (await adminAccount()).user });
});

r.post('/logout', async (req, res) => {
  await destroySession(req.cookies?.[SESSION_COOKIE]);
  res.clearCookie(SESSION_COOKIE, cookieOpts());
  res.json({ ok: true });
});

/** Minutos que dura la sesión del panel abierta desde la tablet. */
export const TABLET_SESSION_MINUTES = 30;
/** A dónde puede volver el panel: solo a la app de la tablet. */
const TABLET_BACK = ['https://localhost/', 'capacitor://localhost/', 'http://localhost/'];

/** Entrada al panel desde la tablet con un pase de un solo uso. */
r.get('/tablet-login', async (req, res) => {
  const back = TABLET_BACK.includes(String(req.query.back || '')) ? String(req.query.back) : TABLET_BACK[0];
  if (!(await consumeAdminTicket(req.query.ticket))) {
    return res.status(401).type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<body style="font-family:sans-serif;background:#F3EBDD;color:#2B211B;display:grid;place-items:center;height:100vh;margin:0;text-align:center">
<div><h1 style="color:#73122C">El pase venció</h1><p>Volvé a la tablet y abrí el panel de nuevo desde el menú del administrador.</p>
<p><a href="${back}" style="display:inline-block;background:#73122C;color:#fff;padding:14px 24px;border-radius:12px;text-decoration:none;font-weight:600">Volver a la tablet</a></p></div></body>`);
  }
  const { token, maxAgeMs } = await createSession({ minutes: TABLET_SESSION_MINUTES });
  res.cookie(SESSION_COOKIE, token, { ...cookieOpts(maxAgeMs), sameSite: 'lax' });
  res.redirect(302, `/stock?tablet=1&back=${encodeURIComponent(back)}`);
});

r.use(requireAdmin);

r.get('/me', async (_req, res) => res.json({ user: (await adminAccount()).user }));

r.post('/password', async (req, res) => {
  const b = parse(z.object({ current: z.string().max(200), next: z.string().min(8).max(200) }), req.body);
  await changeAdminPassword(b.current, b.next);
  const { token, maxAgeMs } = await createSession();
  res.cookie(SESSION_COOKIE, token, cookieOpts(maxAgeMs));
  res.json({ ok: true });
});

/** Cambiar usuario y/o contraseña desde el panel. */
r.post('/account', async (req, res) => {
  const b = parse(z.object({
    current: z.string().max(200),
    next_password: z.string().min(8, 'La contraseña nueva tiene que tener al menos 8 caracteres').max(200).optional(),
    next_user: z.string().trim().min(3).max(60).optional(),
  }), req.body);
  if (b.next_password === undefined && b.next_user === undefined) throw badRequest('SIN_CAMBIOS', 'No hay nada para cambiar');
  await changeAdminAccount({ current: b.current, nextPassword: b.next_password, nextUser: b.next_user });
  const { token, maxAgeMs } = await createSession();
  res.cookie(SESSION_COOKIE, token, cookieOpts(maxAgeMs));
  res.json({ ok: true, user: (await adminAccount()).user });
});

// ---------- Stock ----------

r.get('/stock', async (_req, res) => {
  const flavors = await stockOverview();
  const toppings = await toppingOverview();
  const pending = await query(`SELECT COUNT(*) AS n FROM stock_loads WHERE status = 'pending'`);
  const lastAlert = await query(`SELECT sent_at, ok, detail FROM alert_log WHERE channel IN ('aviso', 'whatsapp') ORDER BY sent_at DESC LIMIT 1`);
  res.json({
    flavors,
    toppings,
    summary: {
      red: flavors.filter((f) => f.active && f.status === 'red').length,
      yellow: flavors.filter((f) => f.active && f.status === 'yellow').length,
      pending_loads: pending.rows[0].n,
      last_alert: lastAlert.rows[0] || null,
    },
  });
});

// ---------- Cargas ----------

r.get('/stock-loads', async (req, res) => {
  const status = req.query.status ? parse(z.enum(['pending', 'approved', 'rejected']), req.query.status) : undefined;
  res.json({ loads: await listLoads({ status, limit: 200 }) });
});

r.post('/stock-loads', async (req, res) => {
  const b = parse(z.object({ id: z.uuid().optional(), flavor_id: z.number().int().positive(), kg: z.number().positive().max(1000) }), req.body);
  const load = await createLoad({ id: b.id, flavorId: b.flavor_id, grams: b.kg * 1000, source: 'panel' });
  res.status(201).json({ load });
});

r.post('/stock-loads/:id/approve', async (req, res) => {
  const id = parse(z.uuid(), req.params.id);
  const b = parse(z.object({ kg: z.number().positive().max(1000).optional() }), req.body || {});
  res.json(await approveLoad(id, b.kg != null ? b.kg * 1000 : undefined));
});

r.post('/stock-loads/:id/reject', async (req, res) => {
  const id = parse(z.uuid(), req.params.id);
  res.json(await rejectLoad(id));
});

// ---------- Mermas, ajustes y movimientos ----------

r.post('/waste', async (req, res) => {
  const b = parse(z.object({
    flavor_id: z.number().int().positive(),
    grams: z.number().positive().max(100000),
    reason: z.string().max(200).optional(),
    occurred_at: z.iso.datetime({ offset: true }).optional(),
  }), req.body);
  res.status(201).json(await addWaste({ flavorId: b.flavor_id, grams: b.grams, reason: b.reason, occurredAt: b.occurred_at }));
});

r.post('/adjustments', async (req, res) => {
  const b = parse(z.object({ flavor_id: z.number().int().positive(), real_kg: z.number().min(0).max(1000), note: z.string().max(200).optional() }), req.body);
  res.status(201).json(await adjustStock({ flavorId: b.flavor_id, realGrams: b.real_kg * 1000, note: b.note }));
});

r.get('/movements', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 500);
  res.json({ movements: await recentMovements(limit) });
});

r.get('/orders', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 500);
  const { rows } = await query(
    `SELECT o.id, o.size_code, s.label AS size_label, o.occurred_at, o.business_date, o.voided_at,
            array_agg(f.name ORDER BY ofl.position) AS flavors
     FROM orders o JOIN sizes s ON s.code = o.size_code
     JOIN order_flavors ofl ON ofl.order_id = o.id JOIN flavors f ON f.id = ofl.flavor_id
     GROUP BY o.id, s.label ORDER BY o.occurred_at DESC LIMIT $1`,
    [limit],
  );
  res.json({ orders: rows });
});

r.post('/orders/:id/void', async (req, res) => {
  const id = parse(z.uuid(), req.params.id);
  res.json(await voidOrderAdmin(id));
});

// ---------- Vitrina ----------

r.get('/display', async (_req, res) => {
  res.json({ slots: await getDisplay() });
});

r.get('/display/log', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 30, 200);
  res.json({ changes: await displayLog(limit) });
});

/** Cambia una basqueta: PUT /display/3 { label: "Pistacho" } (vacío = basqueta vacía). */
r.put('/display/:slot', async (req, res) => {
  const slot = parse(z.coerce.number().int().min(1).max(12), req.params.slot);
  const b = parse(z.object({ label: z.string().max(60).nullable() }), req.body);
  res.json({ slots: await setDisplaySlots([{ slot, label: b.label }]) });
});

/** Cambia varias de una vez: PUT /display { slots: [{ slot, label }] } */
r.put('/display', async (req, res) => {
  const b = parse(z.object({
    slots: z.array(z.object({ slot: z.number().int().min(1).max(12), label: z.string().max(60).nullable() })).max(12),
  }), req.body);
  res.json({ slots: await setDisplaySlots(b.slots) });
});

// ---------- Sabores ----------

r.get('/flavors', async (_req, res) => {
  const { rows: categories } = await query('SELECT id, name FROM categories ORDER BY sort');
  res.json({ categories, flavors: await stockOverview() });
});

r.post('/flavors', async (req, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(1).max(60),
    category_id: z.number().int().positive(),
    yellow_kg: z.number().min(0).max(1000).default(3),
    red_kg: z.number().min(0).max(1000).default(1.5),
  }), req.body);
  if (b.red_kg > b.yellow_kg) throw badRequest('UMBRALES_INVALIDOS', 'El rojo tiene que ser menor o igual que el amarillo');
  const dup = await query('SELECT 1 FROM flavors WHERE lower(name) = lower($1)', [b.name]);
  if (dup.rowCount) throw badRequest('SABOR_EXISTENTE', 'Ya existe un sabor con ese nombre');
  const { rows } = await query(
    `INSERT INTO flavors (name, category_id, yellow_grams, red_grams, sort)
     VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(sort),0)+1 FROM flavors WHERE category_id = $2)) RETURNING *`,
    [b.name, b.category_id, kgToGrams(b.yellow_kg), kgToGrams(b.red_kg)],
  );
  res.status(201).json({ flavor: rows[0] });
});

r.patch('/flavors/:id', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({
    name: z.string().trim().min(1).max(60).optional(),
    category_id: z.number().int().positive().optional(),
    active: z.boolean().optional(),
    yellow_kg: z.number().min(0).max(1000).optional(),
    red_kg: z.number().min(0).max(1000).optional(),
  }), req.body);
  const { rows: [cur] } = await query('SELECT * FROM flavors WHERE id = $1', [id]);
  if (!cur) throw notFound('SABOR_NO_ENCONTRADO');
  const next = { ...cur, ...b };
  if (b.yellow_kg !== undefined) next.yellow_grams = kgToGrams(b.yellow_kg);
  if (b.red_kg !== undefined) next.red_grams = kgToGrams(b.red_kg);
  if (next.red_grams > next.yellow_grams) throw badRequest('UMBRALES_INVALIDOS', 'El rojo tiene que ser menor o igual que el amarillo');
  const { rows } = await query(
    `UPDATE flavors SET name = $2, category_id = $3, active = $4, yellow_grams = $5, red_grams = $6 WHERE id = $1 RETURNING *`,
    [id, next.name, next.category_id, next.active, next.yellow_grams, next.red_grams],
  );
  res.json({ flavor: rows[0] });
});

// ---------- Complementos y gustos con base ----------

const qtySchema = z.number().min(0).max(1000000);

r.get('/toppings', async (_req, res) => {
  const [toppings, flavors, movements] = await Promise.all([toppingOverview(), stockOverview(), recentToppingMovements(30)]);
  res.json({ toppings, flavors, movements });
});

r.post('/toppings', async (req, res) => {
  const b = parse(z.object({
    name: z.string().trim().min(1).max(60),
    unit: z.enum(['u', 'g']),
    yellow_qty: qtySchema.default(0),
    red_qty: qtySchema.default(0),
  }), req.body);
  res.status(201).json({ topping: await createTopping({ name: b.name, unit: b.unit, yellowQty: b.yellow_qty, redQty: b.red_qty }) });
});

r.patch('/toppings/:id', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({
    name: z.string().trim().min(1).max(60).optional(),
    unit: z.enum(['u', 'g']).optional(),
    yellow_qty: qtySchema.optional(),
    red_qty: qtySchema.optional(),
    active: z.boolean().optional(),
  }), req.body);
  res.json({ topping: await updateTopping(id, { name: b.name, unit: b.unit, yellowQty: b.yellow_qty, redQty: b.red_qty, active: b.active }) });
});

r.post('/toppings/:id/load', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ qty: z.number().positive().max(1000000), note: z.string().max(200).optional() }), req.body);
  res.status(201).json(await loadTopping({ id, qty: b.qty, note: b.note }));
});

r.post('/toppings/:id/adjust', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({ real_qty: qtySchema, note: z.string().max(200).optional() }), req.body);
  res.status(201).json(await adjustTopping({ id, realQty: b.real_qty, note: b.note }));
});

/** De qué balde sale un gusto y qué complementos lleva: PUT /flavors/12/composition */
r.put('/flavors/:id/composition', async (req, res) => {
  const id = parse(z.coerce.number().int().positive(), req.params.id);
  const b = parse(z.object({
    base_flavor_id: z.number().int().positive().nullable(),
    toppings: z.array(z.object({ topping_id: z.number().int().positive(), qty_per_kg: z.number().min(0).max(100000) })).max(10),
  }), req.body);
  res.json(await setComposition(id, { baseFlavorId: b.base_flavor_id, toppings: b.toppings }));
});

// ---------- Configuración ----------

r.get('/sizes', async (_req, res) => {
  const { rows } = await query('SELECT * FROM sizes WHERE active ORDER BY sort');
  res.json({ sizes: rows });
});

r.patch('/sizes/:code', async (req, res) => {
  const b = parse(z.object({
    grams: z.number().positive().max(5000).optional(),
    extra_grams: z.number().min(0).max(1000).optional(),
    max_flavors: z.number().int().min(1).max(6).optional(),
  }), req.body);
  const { rows: [cur] } = await query('SELECT * FROM sizes WHERE code = $1', [req.params.code]);
  if (!cur) throw notFound('TAMANO_NO_ENCONTRADO');
  const n = { ...cur, ...b };
  if (cur.is_tasting) n.max_flavors = 1;
  const { rows } = await query(
    'UPDATE sizes SET grams = $2, extra_grams = $3, max_flavors = $4 WHERE code = $1 RETURNING *',
    [cur.code, n.grams, n.extra_grams, n.max_flavors],
  );
  res.json({ size: rows[0] });
});

const publicSettings = (s) => ({
  cutoff_hour: s.cutoff_hour,
  push_enabled: s.push_enabled !== false,
  whatsapp_enabled: s.whatsapp_enabled,
  whatsapp_to: s.whatsapp_to,
  whatsapp_time: s.whatsapp_time,
  twilio_configured: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_WHATSAPP_FROM),
  screen_off_enabled: s.screen_off_enabled,
  screen_open_time: s.screen_open_time,
  screen_close_time: s.screen_close_time,
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:MM');

r.get('/settings', async (_req, res) => {
  res.json({ settings: publicSettings(await getSettings()) });
});

r.patch('/settings', async (req, res) => {
  const b = parse(z.object({
    cutoff_hour: z.number().int().min(0).max(12).optional(),
    push_enabled: z.boolean().optional(),
    whatsapp_enabled: z.boolean().optional(),
    whatsapp_to: z.string().regex(/^\+\d{8,15}$/, 'Formato +5491112345678').optional(),
    whatsapp_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:MM').optional(),
    screen_off_enabled: z.boolean().optional(),
    screen_open_time: hhmm.optional(),
    screen_close_time: hhmm.optional(),
  }), req.body);
  if (b.screen_open_time && b.screen_close_time && b.screen_open_time === b.screen_close_time) {
    throw badRequest('HORARIO_INVALIDO', 'La hora de apertura y la de cierre no pueden ser iguales');
  }
  await setSettings({ query }, b);
  res.json({ settings: publicSettings(await getSettings()) });
});

r.get('/whatsapp/preview', async (_req, res) => {
  const msg = await buildLowStockMessage();
  res.json({ count: msg.count, text: msg.text, push_body: pushPayload(msg).body });
});

r.post('/whatsapp/test', async (_req, res) => {
  res.json(await runDailyAlert({ force: true }));
});

// ---------- Avisos al celular (notificaciones del panel) ----------

r.get('/push/public-key', async (_req, res) => {
  res.json({ key: (await vapidKeys()).publicKey });
});

r.get('/push/subscriptions', async (_req, res) => {
  const subs = await listSubscriptions();
  res.json({ subscriptions: subs.map(({ endpoint, ...s }) => ({ ...s, endpoint_tail: endpoint.slice(-12) })) });
});

r.post('/push/subscriptions', async (req, res) => {
  const b = parse(z.object({
    subscription: z.object({
      endpoint: z.url().max(1000).refine((u) => u.startsWith('https://'), 'Tiene que ser https'),
      keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(4).max(100) }),
    }),
    label: z.string().trim().min(1).max(60),
  }), req.body);
  const sub = await subscribe({
    endpoint: b.subscription.endpoint, p256dh: b.subscription.keys.p256dh, auth: b.subscription.keys.auth,
    label: b.label, userAgent: String(req.get('user-agent') || '').slice(0, 300),
  });
  res.status(201).json({ subscription: sub });
});

r.delete('/push/subscriptions/:id', async (req, res) => {
  await removeSubscription(parse(z.coerce.number().int().positive(), req.params.id));
  res.json({ ok: true });
});

/** Aviso de prueba: lo que se mandaría ahora, a todos los celulares activados. */
r.post('/alerts/test', async (_req, res) => {
  res.json(await runDailyAlert({ force: true }));
});

// ---------- Visualización (estadísticas) ----------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha con formato AAAA-MM-DD');

r.get('/stats/meta', async (_req, res) => {
  res.json(await statsMeta());
});

r.get('/stats/by-flavor', async (req, res) => {
  const q = parse(z.object({ from: isoDate, to: isoDate }), req.query);
  res.json(await salesByFlavor(q));
});

r.get('/stats/timeline', async (req, res) => {
  const q = parse(z.object({
    from: isoDate,
    to: isoDate,
    group: z.enum(['day', 'week', 'month', 'year']),
    category_id: z.coerce.number().int().positive().optional(),
    flavor_id: z.coerce.number().int().positive().optional(),
    size: z.string().max(40).optional(),
  }), req.query);
  res.json(await salesTimeline({
    from: q.from, to: q.to, group: q.group, categoryId: q.category_id ?? null, flavorId: q.flavor_id ?? null, sizeCode: q.size ?? null,
  }));
});

const rangeQ = z.object({ from: isoDate, to: isoDate });
r.get('/stats/vitrina', async (req, res) => {
  res.json(await vitrinaEffect(parse(rangeQ, req.query)));
});
r.get('/stats/vitrina-share', async (req, res) => {
  const q = parse(rangeQ.extend({ group: z.enum(['day', 'week', 'month', 'year']) }), req.query);
  res.json(await vitrinaShare(q));
});
r.get('/stats/hours', async (req, res) => {
  res.json(await hoursHeatmap(parse(rangeQ, req.query)));
});
r.get('/stats/sizes', async (req, res) => {
  res.json(await bySize(parse(rangeQ, req.query)));
});
r.get('/stats/losses', async (req, res) => {
  res.json(await losses(parse(rangeQ, req.query)));
});
r.get('/stats/runway', async (req, res) => {
  const q = parse(z.object({ days: z.coerce.number().int().min(3).max(90).default(14) }), req.query);
  res.json(await runway(q));
});

// ---------- Copias de seguridad ----------

r.get('/backups', async (_req, res) => {
  const { rows: log } = await query('SELECT id, created_at, ok, file_key, bytes, detail FROM backup_log ORDER BY created_at DESC LIMIT 10');
  let list = { configured: false, files: [] };
  let error = null;
  try {
    list = await listBackups();
  } catch (e) {
    error = `No se pudo leer el lugar de las copias: ${e.message}`;
  }
  res.json({ configured: list.configured, files: list.files.slice(0, 30), total: list.files.length, keep: KEEP, log, error });
});

r.post('/backups', async (_req, res) => {
  res.status(201).json(await runBackup());
});

r.get('/backups/download', async (req, res) => {
  const key = parse(z.string().regex(/^copias\/adaggio-[\d-]+\.json\.gz$/), req.query.key);
  const store = backupStore();
  if (!store) throw badRequest('COPIAS_SIN_CONFIGURAR', 'Las copias de seguridad no están configuradas');
  const body = await store.get(key);
  res.set('Content-Type', 'application/gzip');
  res.set('Content-Disposition', `attachment; filename="${key.split('/')[1]}"`);
  res.send(body);
});

// ---------- Tablets ----------

r.get('/devices', async (_req, res) => {
  const { rows } = await query('SELECT id, name, created_at, last_seen_at, revoked_at FROM devices ORDER BY created_at DESC');
  res.json({ devices: rows });
});

r.post('/devices/pairing-code', async (_req, res) => {
  res.status(201).json(await createPairingCode());
});

r.delete('/devices/:id', async (req, res) => {
  const id = parse(z.uuid(), req.params.id);
  await query('UPDATE devices SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [id]);
  res.json({ ok: true });
});

// ---------- Reportes ----------

function reportParams(q) {
  const mode = parse(z.enum(MODES), q.mode || '7d');
  if (mode === 'range' && (!parseDate(q.from) || !parseDate(q.to))) throw badRequest('FECHAS_INVALIDAS', 'Fechas inválidas (usá dd/mm/aaaa)');
  return { mode, from: q.from, to: q.to };
}

r.get('/reports', async (req, res) => {
  res.json(await buildReport(reportParams(req.query)));
});

r.get('/reports.xlsx', async (req, res) => {
  const report = await buildReport({ ...reportParams(req.query), withDetail: true });
  const buf = await reportToXlsx(report);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${reportFilename(report)}"`);
  res.send(buf);
});

export default r;

function kgToGrams(kg) {
  return Math.round(kg * 1e6) / 1e3;
}
