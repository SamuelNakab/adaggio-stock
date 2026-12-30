import { createApp } from './app.js';
import { migrate } from './migrate.js';
import { closePool } from './db.js';
import { startAlertScheduler } from './services/alerts.js';
import { startBackupScheduler } from './services/backup.js';

const port = Number(process.env.PORT) || 3000;

for (const v of ['DATABASE_URL']) {
  if (!process.env[v]) {
    console.error(`Falta la variable ${v}`);
    process.exit(1);
  }
}
if (!process.env.ADMIN_USER || !process.env.ADMIN_PASSWORD) {
  console.warn('[aviso] Faltan ADMIN_USER y/o ADMIN_PASSWORD: no se va a poder entrar al panel hasta cargarlas.');
}

await migrate();
const app = createApp();
const server = app.listen(port, () => console.log(`[server] escuchando en :${port}`));
const job = process.env.DISABLE_CRON === 'true' ? null : startAlertScheduler();
const backupJob = process.env.DISABLE_CRON === 'true' ? null : startBackupScheduler();

const shutdown = async (sig) => {
  console.log(`[server] ${sig}, cerrando`);
  job?.stop();
  backupJob?.stop();
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
