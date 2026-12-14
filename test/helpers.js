import request from 'supertest';
import { randomUUID } from 'node:crypto';

process.env.DATABASE_URL ||= 'postgres://postgres@localhost:5433/adaggio_test?host=/tmp';
process.env.ADMIN_USER = 'admin';
process.env.ADMIN_PASSWORD = 'clave-de-prueba';
delete process.env.TWILIO_ACCOUNT_SID;
delete process.env.TWILIO_AUTH_TOKEN;
delete process.env.TWILIO_WHATSAPP_FROM;

const { getPool, query } = await import('../src/db.js');
const { migrate } = await import('../src/migrate.js');
const { createApp } = await import('../src/app.js');

export { query, randomUUID };

export async function resetDb() {
  await getPool().query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate();
}

export const app = createApp();

export async function adminAgent() {
  const agent = request.agent(app);
  const res = await agent.post('/api/admin/login').send({ user: 'admin', password: 'clave-de-prueba' });
  if (res.status !== 200) throw new Error('login falló ' + res.status);
  return agent;
}

export async function pairedTablet(admin) {
  const { body } = await admin.post('/api/admin/devices/pairing-code').expect(201);
  const res = await request(app).post('/api/tablet/pair').send({ code: body.code, name: 'Tablet test' }).expect(201);
  const token = res.body.token;
  const t = (method, url) => request(app)[method](url).set('Authorization', `Bearer ${token}`);
  return { token, device: res.body.device, get: (u) => t('get', u), post: (u) => t('post', u) };
}

export async function flavorId(name) {
  const { rows } = await query('SELECT id FROM flavors WHERE name = $1', [name]);
  return rows[0].id;
}

export async function stockOf(name) {
  const { rows } = await query(
    'SELECT COALESCE(SUM(m.grams),0) AS s FROM flavors f LEFT JOIN stock_movements m ON m.flavor_id = f.id WHERE f.name = $1 GROUP BY f.id',
    [name],
  );
  return rows[0].s;
}

export { request };
