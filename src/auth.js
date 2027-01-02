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

/**
 * Usuario y contraseña del admin.
 * Se pueden cambiar desde el panel o desde Railway (ADMIN_USER / ADMIN_PASSWORD): vale el último cambio.
 * Al cambiarlos desde el panel se guarda una huella de las variables de Railway de ese momento;
 * si después alguien cambia las variables en Railway, la huella deja de coincidir y mandan las de Railway.
 */
const envFingerprint = () => sha256(`${process.env.ADMIN_USER || ''}\n${process.env.ADMIN_PASSWORD || ''}`);

export async function adminAccount() {
  const s = await getSettings();
  // Sin huella = contraseña cambiada desde el panel con una versión anterior: sigue valiendo.
  const panelValid = s.admin_env_fingerprint ? s.admin_env_fingerprint === envFingerprint() : Boolean(s.admin_password_hash);
  return {
    user: (panelValid && s.admin_user) || process.env.ADMIN_USER || null,
    hash: panelValid ? s.admin_password_hash || null : null,
    envPass: process.env.ADMIN_PASSWORD || null,
  };
}

export async function checkAdminCredentials(user, password) {
  const a = await adminAccount();
  if (!a.user || (!a.hash && !a.envPass)) return false;
  if (!safeEqual(String(user || '').trim().toLowerCase(), a.user.trim().toLowerCase())) return false;
  if (a.hash) return bcrypt.compare(password || '', a.hash);
  return safeEqual(password || '', a.envPass);
}

/** Cambia el usuario y/o la contraseña desde el panel (pide la contraseña actual). */
export async function changeAdminAccount({ current, nextPassword, nextUser }) {
  const a = await adminAccount();
  if (!(await checkAdminCredentials(a.user, current))) throw unauthorized('CONTRASENA_INCORRECTA', 'La contraseña actual no es correcta');
  if (nextPassword !== undefined && nextPassword.length < 8) throw badRequest('CONTRASENA_CORTA', 'La contraseña nueva tiene que tener al menos 8 caracteres');
  if (nextUser !== undefined && !/^[\w.@-]{3,60}$/.test(nextUser)) throw badRequest('USUARIO_INVALIDO', 'El usuario tiene que tener entre 3 y 60 letras, números, puntos, guiones o @, sin espacios');
  const hash = nextPassword !== undefined ? await bcrypt.hash(nextPassword, 12) : a.hash || (a.envPass ? await bcrypt.hash(a.envPass, 12) : null);
  await setSettings({ query }, {
    admin_user: nextUser !== undefined ? nextUser : a.user,
    admin_password_hash: hash,
    admin_env_fingerprint: envFingerprint(),
  });
  await query('DELETE FROM admin_sessions'); // cierra las otras sesiones
}

export async function changeAdminPassword(current, next) {
  return changeAdminAccount({ current, nextPassword: next });
}

/** Sesión del panel. Por defecto dura 30 días; desde la tablet, unos minutos. */
export async function createSession({ minutes } = {}) {
  const token = newToken();
  const mins = minutes || SESSION_DAYS * 24 * 60;
  await query(`INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, now() + make_interval(mins => $2))`, [sha256(token), mins]);
  return { token, maxAgeMs: mins * 60e3 };
}

/** Pase de un solo uso (vence en 60 segundos) para abrir el panel desde la tablet. */
export async function createAdminTicket(deviceId) {
  const token = newToken();
  await query('DELETE FROM admin_tickets WHERE expires_at < now() - interval \'1 day\'');
  await query(`INSERT INTO admin_tickets (token_hash, device_id, expires_at) VALUES ($1, $2, now() + interval '60 seconds')`, [sha256(token), deviceId]);
  return token;
}

/** Usa el pase: devuelve true una sola vez, y solo si no venció. */
export async function consumeAdminTicket(token) {
  if (!token) return false;
  const { rowCount } = await query(
    'UPDATE admin_tickets SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()',
    [sha256(String(token))],
  );
  return rowCount === 1;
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
