import { query, tx } from '../db.js';
import { badRequest } from '../errors.js';

export const SLOTS = 12;

/** Para comparar nombres: minúsculas, sin tildes y sin espacios de más. */
export function normalizeName(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

async function matchFlavor(db, label) {
  if (!label) return null;
  const { rows } = await db.query('SELECT id, name FROM flavors');
  const n = normalizeName(label);
  return rows.find((f) => normalizeName(f.name) === n)?.id ?? null;
}

/** Estado actual de las 12 basquetas. */
export async function getDisplay(db = { query }) {
  const { rows } = await db.query(
    `SELECT d.slot, d.label, d.flavor_id, f.name AS flavor, d.updated_at
     FROM display_slots d LEFT JOIN flavors f ON f.id = d.flavor_id ORDER BY d.slot`,
  );
  return rows;
}

/** Cambia una o varias basquetas: [{ slot, label }]. Texto libre; vacío = basqueta vacía. */
export async function setDisplaySlots(changes) {
  for (const c of changes) {
    if (!Number.isInteger(c.slot) || c.slot < 1 || c.slot > SLOTS) throw badRequest('BASQUETA_INVALIDA', 'La basqueta va de 1 a 12');
  }
  return tx(async (db) => {
    for (const { slot, label } of changes) {
      const clean = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
      const { rows: [cur] } = await db.query('SELECT label FROM display_slots WHERE slot = $1 FOR UPDATE', [slot]);
      if ((cur?.label ?? null) === clean) continue; // sin cambios, no ensucia el historial
      const flavorId = await matchFlavor(db, clean);
      await db.query('UPDATE display_slots SET label = $2, flavor_id = $3, updated_at = now() WHERE slot = $1', [slot, clean, flavorId]);
      await db.query('INSERT INTO display_log (slot, label, flavor_id) VALUES ($1, $2, $3)', [slot, clean, flavorId]);
    }
    return getDisplay(db);
  });
}

/** Qué había en cada basqueta en un momento dado (según el historial). */
export async function displayAt(db, ts) {
  const { rows } = await db.query(
    `SELECT s.slot, l.label, l.flavor_id
     FROM generate_series(1, ${SLOTS}) AS s(slot)
     LEFT JOIN LATERAL (
       SELECT label, flavor_id FROM display_log
       WHERE slot = s.slot AND changed_at <= $1
       ORDER BY changed_at DESC, id DESC LIMIT 1
     ) l ON true
     ORDER BY s.slot`,
    [ts],
  );
  return rows;
}

/** ¿El sabor estaba en esa vitrina? Coincide por id o por nombre. */
export function isInDisplay(snapshot, flavorId, flavorName) {
  const n = normalizeName(flavorName);
  return snapshot.some((s) => (s.flavor_id != null && s.flavor_id === flavorId) || (s.label && normalizeName(s.label) === n));
}

/** Últimos cambios de la vitrina, con lo que había antes en esa basqueta. */
export async function displayLog(limit = 30) {
  const { rows } = await query(
    `SELECT id, slot, label, changed_at,
            LAG(label) OVER (PARTITION BY slot ORDER BY changed_at, id) AS previous
     FROM display_log
     ORDER BY changed_at DESC, id DESC
     LIMIT $1`,
    [limit],
  );
  return rows;
}
