import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { unauthorized } from '../errors.js';
import { pairDevice, requireDevice, checkAdminCredentials, adminAccount, createAdminTicket } from '../auth.js';
import { createOrder, lastOrder, voidLastOrder, createLoad, listLoads, stockOverview } from '../services/stock.js';
import { getDisplay, isInDisplay } from '../services/display.js';
import { badRequest } from '../errors.js';
import { getSettings } from '../settings.js';
import { TZ } from '../time.js';

const r = Router();

const parse = (schema, data) => {
  const out = schema.safeParse(data);
  if (!out.success) throw badRequest('DATOS_INVALIDOS', out.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return out.data;
};

const pairLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 20, standardHeaders: true, legacyHeaders: false });

/** Vincular la tablet con el código que se genera en el panel. */
r.post('/pair', pairLimiter, async (req, res) => {
  const body = parse(z.object({ code: z.string().regex(/^\d{6}$/), name: z.string().max(60).optional() }), req.body);
  const { token, device } = await pairDevice(body.code, body.name);
  res.status(201).json({ token, device });
});

r.use(requireDevice);

/** Todo lo que la tablet necesita para mostrar: tamaños y sabores con su color. */
r.get('/catalog', async (req, res) => {
  const { rows: sizes } = await query('SELECT code, label, grams, extra_grams, max_flavors, is_tasting FROM sizes WHERE active ORDER BY sort');
  const flavors = await stockOverview({ query }, { onlyActive: true });
  const display = await getDisplay();
  const categories = [];
  const byCat = new Map();
  for (const f of flavors) {
    if (!byCat.has(f.category_id)) {
      const c = { id: f.category_id, name: f.category, flavors: [] };
      byCat.set(f.category_id, c);
      categories.push(c);
    }
    byCat.get(f.category_id).flavors.push({ id: f.id, name: f.name, status: f.status, in_display: isInDisplay(display, f.id, f.name) });
  }
  const st = await getSettings();
  const screen = { off_enabled: Boolean(st.screen_off_enabled), open_time: st.screen_open_time, close_time: st.screen_close_time, tz: TZ };
  res.json({ device: req.device, sizes, categories, screen, server_time: new Date().toISOString() });
});

const orderSchema = z.object({
  id: z.uuid(),
  size: z.string().min(1),
  flavors: z.array(z.number().int().positive()).min(1).max(6),
  occurred_at: z.iso.datetime({ offset: true }).optional(),
});

/** Registrar un pedido. Se puede reenviar el mismo id sin duplicar (para la cola sin conexión). */
r.post('/orders', async (req, res) => {
  const b = parse(orderSchema, req.body);
  const out = await createOrder({ id: b.id, deviceId: req.device.id, sizeCode: b.size, flavorIds: b.flavors, occurredAt: b.occurred_at });
  res.status(out.duplicate ? 200 : 201).json(out);
});

/** Envío en lote de la cola sin conexión. Devuelve el resultado de cada uno. */
r.post('/orders/batch', async (req, res) => {
  const items = parse(z.array(orderSchema).max(500), req.body?.orders);
  const results = [];
  for (const b of items) {
    try {
      const out = await createOrder({ id: b.id, deviceId: req.device.id, sizeCode: b.size, flavorIds: b.flavors, occurredAt: b.occurred_at });
      results.push({ id: b.id, ok: true, duplicate: out.duplicate });
    } catch (err) {
      results.push({ id: b.id, ok: false, error: err.code || 'ERROR' });
    }
  }
  res.json({ results });
});

r.get('/orders/last', async (req, res) => {
  res.json({ order: await lastOrder(req.device.id) });
});

r.post('/orders/:id/void', async (req, res) => {
  const id = parse(z.uuid(), req.params.id);
  res.json(await voidLastOrder(req.device.id, id));
});

/** Carga de stock desde la tablet: queda pendiente de validación. */
r.post('/stock-loads', async (req, res) => {
  const b = parse(z.object({ id: z.uuid(), flavor_id: z.number().int().positive(), kg: z.number().positive().max(1000) }), req.body);
  const load = await createLoad({ id: b.id, flavorId: b.flavor_id, grams: b.kg * 1000, source: 'tablet', deviceId: req.device.id });
  res.status(201).json({ load });
});

r.get('/stock-loads/pending', async (_req, res) => {
  const loads = await listLoads({ status: 'pending' });
  res.json({ loads: loads.map((l) => ({ id: l.id, flavor: l.flavor, kg: l.grams / 1000, created_at: l.created_at })) });
});

const kioskLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 10, standardHeaders: true, legacyHeaders: false });

/** Para salir del modo kiosco: verifica la contraseña del admin. */
r.post('/verify-admin', kioskLimiter, async (req, res) => {
  const b = parse(z.object({ password: z.string().min(1).max(200) }), req.body);
  const ok = await checkAdminCredentials((await adminAccount()).user, b.password);
  res.status(ok ? 200 : 401).json({ ok });
});

/** Abrir el panel desde la tablet: con la contraseña, devuelve la dirección para entrar sin volver a loguearse. */
r.post('/admin-ticket', kioskLimiter, async (req, res) => {
  const b = parse(z.object({ password: z.string().min(1).max(200) }), req.body);
  if (!(await checkAdminCredentials((await adminAccount()).user, b.password))) {
    throw unauthorized('CONTRASENA_INCORRECTA', 'Contraseña incorrecta');
  }
  const ticket = await createAdminTicket(req.device.id);
  res.json({ ok: true, path: `/api/admin/tablet-login?ticket=${encodeURIComponent(ticket)}` });
});

export default r;
