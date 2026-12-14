import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query } from './db.js';
import { getSettings, setSettings } from './settings.js';
import { unauthorized, badRequest } from './errors.js';

export const SESSION_COOKIE = 'adaggio_sesion';
const SESSION_DAYS = 30;

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Usuario y contraseña del admin: la contraseña cambiada desde el panel tiene prioridad sobre ADMIN_PASSWORD. */
export async function checkAdminCredentials(user, password) {
  const envUser = process.env.ADMIN_USER;
  const envPass = process.env.ADMIN_PASSWORD;
  if (!envUser || (!envPass && !(await getSettings()).admin_password_hash)) return false;
  if (!safeEqual(user || '', envUser)) return false;
  const { admin_password_hash: hash } = await getSettings();
  if (hash) return bcrypt.compare(password || '', hash);
  return safeEqual(password || '', envPass);
}

export async function changeAdminPassword(current, next) {
  if (!(await checkAdminCredentials(process.env.ADMIN_USER, current))) throw unauthorized('CONTRASENA_INCORRECTA', 'La contraseña actual no es correcta');
  if (!next || next.length < 8) throw badRequest('CONTRASENA_CORTA', 'La contraseña nueva tiene que tener al menos 8 caracteres');
  const hash = await bcrypt.hash(next, 12);
  await setSettings({ query }, { admin_password_hash: hash });
  await query('DELETE FROM admin_sessions'); // cierra las otras sesiones
}

export async function createSession() {
  const token = newToken();
  await query(`INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, now() + interval '${SESSION_DAYS} days')`, [sha256(token)]);
  return { token, maxAgeMs: SESSION_DAYS * 24 * 3600e3 };
}

export async function destroySession(token) {
  if (token) await query('DELETE FROM admin_sessions WHERE token_hash = $1', [sha256(token)]);
}

/** Middleware: exige sesión de admin (cookie). */
export async function requireAdmin(req, _res, next) {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) throw unauthorized('SIN_SESION', 'Iniciá sesión');
    const { rows } = await query(
      `UPDATE admin_sessions SET expires_at = now() + interval '${SESSION_DAYS} days'
       WHERE token_hash = $1 AND expires_at > now() RETURNING token_hash`,
      [sha256(token)],
    );
    if (!rows[0]) throw unauthorized('SESION_VENCIDA', 'La sesión venció, volvé a iniciar sesión');
    next();
  } catch (err) {
    next(err);
  }
}

/** Código de 6 dígitos para vincular una tablet (vale 15 minutos). */
export async function createPairingCode() {
  await query('DELETE FROM pairing_codes WHERE expires_at < now() OR used_at IS NOT NULL');
  for (let i = 0; i < 5; i++) {
    const code = String(randomInt(0, 1e6)).padStart(6, '0');
    const { rowCount } = await query(
      `INSERT INTO pairing_codes (code, expires_at) VALUES ($1, now() + interval '15 minutes') ON CONFLICT DO NOTHING`,
      [code],
    );
    if (rowCount) return { code, expires_in_minutes: 15 };
  }
  throw new Error('No se pudo generar el código');
}

export async function pairDevice(code, name) {
  const { rows } = await query(
    `UPDATE pairing_codes SET used_at = now() WHERE code = $1 AND used_at IS NULL AND expires_at > now() RETURNING code`,
    [code],
  );
  if (!rows[0]) throw unauthorized('CODIGO_INVALIDO', 'El código no es válido o venció');
  const token = newToken();
  const { rows: [d] } = await query(
    'INSERT INTO devices (name, token_hash, last_seen_at) VALUES ($1, $2, now()) RETURNING id, name',
    [name || 'Tablet del mostrador', sha256(token)],
  );
  return { token, device: d };
}

/** Middleware: exige token de tablet (Authorization: Bearer ...). */
export async function requireDevice(req, _res, next) {
  try {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    if (!m) throw unauthorized('SIN_TOKEN', 'Tablet no vinculada');
    const { rows } = await query(
      `UPDATE devices SET last_seen_at = now() WHERE token_hash = $1 AND revoked_at IS NULL RETURNING id, name`,
      [sha256(m[1])],
    );
    if (!rows[0]) throw unauthorized('TOKEN_INVALIDO', 'Tablet no vinculada o desvinculada');
    req.device = rows[0];
    next();
  } catch (err) {
    next(err);
  }
}
