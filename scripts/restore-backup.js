// Restaura una copia de seguridad en la base de DATABASE_URL.
// Uso: DATABASE_URL=... node scripts/restore-backup.js copias/adaggio-2026-12-30-0530.json.gz
// ¡Borra los datos actuales de la base! Primero aplica las migraciones para que existan las tablas.
import { readFileSync } from 'node:fs';
import { migrate } from '../src/migrate.js';
import { restoreDatabase } from '../src/services/backup.js';
import { closePool } from '../src/db.js';

const file = process.argv[2];
if (!file || !process.env.DATABASE_URL) {
  console.error('Uso: DATABASE_URL=... node scripts/restore-backup.js <archivo.json.gz>');
  process.exit(1);
}
await migrate();
const out = await restoreDatabase(readFileSync(file));
console.log(`Listo: ${out.tables} tablas, ${out.rows} filas (copia del ${out.meta.created_at}).`);
await closePool();
