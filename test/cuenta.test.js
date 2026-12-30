import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { resetDb, adminAgent, pairedTablet, app } from './helpers.js';
import { closePool } from '../src/db.js';

let admin;
let tab;
const login = (user, password) => request(app).post('/api/admin/login').send({ user, password });

before(async () => {
  await resetDb();
  admin = await adminAgent();
  tab = await pairedTablet(admin);
});

after(async () => {
  process.env.ADMIN_USER = 'admin';
  process.env.ADMIN_PASSWORD = 'clave-de-prueba';
  await closePool();
});

describe('usuario y contraseña del admin', () => {
  test('desde el panel se cambian el usuario y la contraseña', async () => {
    await admin.post('/api/admin/account').send({ current: 'mal', next_user: 'empresa' }).expect(401);
    await admin.post('/api/admin/account').send({ current: 'clave-de-prueba', next_user: 'tiene espacios' }).expect(400);
    const { body } = await admin.post('/api/admin/account').send({ current: 'clave-de-prueba', next_user: 'adaggio.admin', next_password: 'clave-empresa-1' }).expect(200);
    assert.equal(body.user, 'adaggio.admin');
    await login('admin', 'clave-de-prueba').expect(401);
    await login('adaggio.admin', 'clave-de-prueba').expect(401);
    await login('Adaggio.Admin', 'clave-empresa-1').expect(200); // el usuario no distingue mayúsculas
    const { body: me } = await admin.get('/api/admin/me').expect(200);
    assert.equal(me.user, 'adaggio.admin');
  });

  test('la tablet pide la contraseña nueva para salir del kiosco', async () => {
    await tab.post('/api/tablet/verify-admin').send({ password: 'clave-de-prueba' }).expect(401);
    await tab.post('/api/tablet/verify-admin').send({ password: 'clave-empresa-1' }).expect(200);
  });

  test('cambiar solo el usuario conserva la contraseña', async () => {
    await admin.post('/api/admin/account').send({ current: 'clave-empresa-1', next_user: 'heladeria' }).expect(200);
    await login('heladeria', 'clave-empresa-1').expect(200);
  });

  test('si después se cambian las variables en Railway, mandan las de Railway', async () => {
    process.env.ADMIN_USER = 'empresa';
    process.env.ADMIN_PASSWORD = 'nueva-de-railway';
    await login('heladeria', 'clave-empresa-1').expect(401);
    await login('empresa', 'nueva-de-railway').expect(200);
  });

  test('y si después se cambia desde el panel, vuelve a mandar el panel', async () => {
    const agent = request.agent(app);
    await agent.post('/api/admin/login').send({ user: 'empresa', password: 'nueva-de-railway' }).expect(200);
    await agent.post('/api/admin/account').send({ current: 'nueva-de-railway', next_password: 'otra-clave-99' }).expect(200);
    await login('empresa', 'nueva-de-railway').expect(401);
    await login('empresa', 'otra-clave-99').expect(200);
  });
});
