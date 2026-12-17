import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { query } from './db.js';
import tabletRoutes from './routes/tablet.js';
import adminRoutes from './routes/admin.js';
import { HttpError } from './errors.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const panelDir = path.join(root, 'panel', 'dist');

// Orígenes de la app de la tablet (Capacitor) + los que se agreguen por variable.
const TABLET_ORIGINS = ['https://localhost', 'capacitor://localhost', 'http://localhost'];
const extraOrigins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/health', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ ok: true, version: process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) || 'local', time: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use('/api/tablet', cors({ origin: [...TABLET_ORIGINS, ...extraOrigins], maxAge: 86400 }), tabletRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NO_ENCONTRADO', 'Ruta inexistente')));

  // Panel admin (se compila en panel/dist).
  if (fs.existsSync(path.join(panelDir, 'index.html'))) {
    // Los archivos con hash se cachean mucho; index.html nunca, así cada deploy se ve al toque.
    app.use(express.static(panelDir, {
      index: false,
      setHeaders: (res, file) => {
        res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(panelDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => res.type('text').send('Adaggio — API de control de stock. El panel todavía no está publicado.'));
  }

  // Errores
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON_INVALIDO', message: 'JSON inválido' });
    console.error('[error]', err);
    res.status(500).json({ error: 'ERROR_INTERNO', message: 'Error interno' });
  });
  return app;
}
