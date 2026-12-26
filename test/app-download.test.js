import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from './helpers.js';

test('la app de la tablet se descarga desde /app y su versión está publicada', async () => {
  const v = await request(app).get('/api/tablet/app-version');
  assert.equal(v.status, 200);
  assert.ok(v.body.versionCode >= 1);
  assert.equal(v.body.url, '/app');

  const apk = await request(app).get('/app').buffer(true).parse((res, cb) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.equal(apk.status, 200);
  assert.match(apk.headers['content-type'], /android\.package-archive/);
  assert.equal(apk.body.subarray(0, 2).toString(), 'PK');
});
