import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { resetDb, adminAgent, flavorId, query } from './helpers.js';
import { closePool } from '../src/db.js';
import { setPushSender } from '../src/services/push.js';
import { runDailyAlert } from '../src/services/alerts.js';

let admin;
const sent = [];
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/celu-${n}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });

before(async () => {
  await resetDb();
  admin = await adminAgent();
  setPushSender(async (s, payload) => {
    if (s.endpoint.endsWith('viejo')) {
      const e = new Error('Gone');
      e.statusCode = 410;
      throw e;
    }
    sent.push({ endpoint: s.endpoint, payload });
  });
});

after(async () => {
  setPushSender(null);
  await closePool();
});

describe('avisos al celular', () => {
  test('hay clave pública para suscribirse y siempre es la misma', async () => {
    const a = (await admin.get('/api/admin/push/public-key').expect(200)).body.key;
    const b = (await admin.get('/api/admin/push/public-key').expect(200)).body.key;
    assert.ok(a.length > 60);
    assert.equal(a, b);
    const { body } = await admin.get('/api/admin/settings').expect(200);
    assert.ok(!JSON.stringify(body).includes('vapid'));
  });

  test('activar dos celulares (el mismo dos veces no se duplica)', async () => {
    await admin.post('/api/admin/push/subscriptions').send({ subscription: sub(1), label: 'Celu del dueño' }).expect(201);
    await admin.post('/api/admin/push/subscriptions').send({ subscription: sub(1), label: 'Celu del dueño' }).expect(201);
    await admin.post('/api/admin/push/subscriptions').send({ subscription: sub(2), label: 'Encargado' }).expect(201);
    await admin.post('/api/admin/push/subscriptions').send({ subscription: { ...sub(3), endpoint: 'http://inseguro' }, label: 'x' }).expect(400);
    const { body } = await admin.get('/api/admin/push/subscriptions').expect(200);
    assert.equal(body.subscriptions.length, 2);
    assert.ok(!('endpoint' in body.subscriptions[0]));
  });

  test('el aviso de la noche llega a los celulares con poco y muy poco', async () => {
    const mar = await flavorId('Maracuyá');
    const pis = await flavorId('Pistacho');
    for (const [f, kg] of [[mar, 1], [pis, 2.5]]) {
      const { body: l } = await admin.post('/api/admin/stock-loads').send({ flavor_id: f, kg }).expect(201);
      await admin.post(`/api/admin/stock-loads/${l.load.id}/approve`).send({}).expect(200);
    }
    const r = await runDailyAlert({ now: new Date('2026-12-31T02:00:00Z') });
    assert.equal(r.sent, true);
    assert.equal(sent.length, 2);
    const p = sent[0].payload;
    assert.equal(p.title, 'Adaggio · Stock bajo (30/12)');
    assert.match(p.body, /Muy poco: .*Maracuyá/);
    assert.match(p.body, /Poco: .*Pistacho/);
    assert.equal(p.url, '/stock');
    const again = await runDailyAlert({ now: new Date('2026-12-31T02:30:00Z') });
    assert.equal(again.reason, 'ya enviado hoy');
    const { body } = await admin.get('/api/admin/stock').expect(200);
    assert.equal(body.summary.last_alert.ok, true);
  });

  test('un celular que ya no existe se desactiva solo', async () => {
    await admin.post('/api/admin/push/subscriptions').send({ subscription: { ...sub(9), endpoint: 'https://fcm.googleapis.com/fcm/send/viejo' }, label: 'Celu viejo' }).expect(201);
    const { body: r } = await admin.post('/api/admin/alerts/test').expect(200);
    assert.equal(r.push.total, 3);
    assert.equal(r.push.sent, 2);
    const { rows } = await query(`SELECT disabled_at FROM push_subscriptions WHERE label = 'Celu viejo'`);
    assert.ok(rows[0].disabled_at);
  });

  test('borrar un celular', async () => {
    const { body } = await admin.get('/api/admin/push/subscriptions').expect(200);
    await admin.delete(`/api/admin/push/subscriptions/${body.subscriptions[0].id}`).expect(200);
    const { body: after2 } = await admin.get('/api/admin/push/subscriptions').expect(200);
    assert.equal(after2.subscriptions.length, body.subscriptions.length - 1);
  });

  test('WhatsApp arranca apagado y el aviso por celular prendido', async () => {
    const { body } = await admin.get('/api/admin/settings').expect(200);
    assert.equal(body.settings.whatsapp_enabled, false);
    assert.equal(body.settings.push_enabled, true);
  });
});
