import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { resetDb, adminAgent, pairedTablet, app, query } from './helpers.js';
import { closePool } from '../src/db.js';

let admin;
let tab;

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
});

after(async () => {
  await closePool();
});

describe('panel desde la tablet', () => {
  test('con la contraseña la tablet recibe un pase, y el pase abre una sesión corta del panel', async () => {
    await tab.post('/api/tablet/admin-ticket').send({ password: 'mal' }).expect(401);
    const { body } = await tab.post('/api/tablet/admin-ticket').send({ password: 'clave-de-prueba' }).expect(200);
    assert.match(body.path, /^\/api\/admin\/tablet-login\?ticket=/);

    const browser = request.agent(app);
    const res = await browser.get(`${body.path}&back=${encodeURIComponent('https://localhost/')}`).expect(302);
    assert.equal(res.headers.location, `/stock?tablet=1&back=${encodeURIComponent('https://localhost/')}`);
    assert.match(res.headers['set-cookie'][0], /Max-Age=1800/);
    await browser.get('/api/admin/stock').expect(200);

    // El pase sirve una sola vez.
    await request(app).get(body.path).expect(401);
  });

  test('un pase vencido no sirve, y la vuelta solo puede ser a la app de la tablet', async () => {
    const { body } = await tab.post('/api/tablet/admin-ticket').send({ password: 'clave-de-prueba' }).expect(200);
    await query(`UPDATE admin_tickets SET expires_at = now() - interval '1 second'`);
    const r = await request(app).get(`${body.path}&back=${encodeURIComponent('https://sitio-malo.com/')}`).expect(401);
    assert.match(r.text, /El pase venció/);
    assert.ok(!r.text.includes('sitio-malo'));
    const { body: b2 } = await tab.post('/api/tablet/admin-ticket').send({ password: 'clave-de-prueba' }).expect(200);
    const ok = await request(app).get(`${b2.path}&back=${encodeURIComponent('https://sitio-malo.com/')}`).expect(302);
    assert.equal(ok.headers.location, `/stock?tablet=1&back=${encodeURIComponent('https://localhost/')}`);
  });

  test('sin tablet vinculada no hay pase', async () => {
    await request(app).post('/api/tablet/admin-ticket').send({ password: 'clave-de-prueba' }).expect(401);
  });
});
