import * as webpush from 'web-push';
import { query } from '../db.js';
import { getSettings, setSettings } from '../settings.js';

/** Claves VAPID del servidor: se generan solas la primera vez y quedan guardadas en la base. */
export async function vapidKeys() {
  const s = await getSettings();
  if (s.vapid_public_key && s.vapid_private_key) return { publicKey: s.vapid_public_key, privateKey: s.vapid_private_key };
  const k = webpush.generateVAPIDKeys();
  await setSettings({ query }, { vapid_public_key: k.publicKey, vapid_private_key: k.privateKey });
  return k;
}

let senderOverride = null;
/** Para los tests: reemplaza el envío real. */
export function setPushSender(fn) {
  senderOverride = fn;
}

async function deliver(sub, payload) {
  if (senderOverride) return senderOverride(sub, payload);
  const keys = await vapidKeys();
  return webpush.sendNotification(
    { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
    JSON.stringify(payload),
    {
      TTL: 12 * 3600, // si el celu está apagado, el aviso espera hasta 12 horas
      urgency: 'high',
      vapidDetails: { subject: 'mailto:avisos@adaggio.app', publicKey: keys.publicKey, privateKey: keys.privateKey },
    },
  );
}

export async function subscribe({ endpoint, p256dh, auth, label, userAgent }) {
  const { rows } = await query(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, label, user_agent)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, label = EXCLUDED.label,
       user_agent = EXCLUDED.user_agent, disabled_at = NULL, last_error = NULL
     RETURNING id, label, created_at`,
    [endpoint, p256dh, auth, label, userAgent || null],
  );
  return rows[0];
}

export async function listSubscriptions() {
  const { rows } = await query(
    `SELECT id, label, endpoint, created_at, last_ok_at, last_error, disabled_at
     FROM push_subscriptions ORDER BY disabled_at NULLS FIRST, created_at DESC`,
  );
  return rows;
}

export async function removeSubscription(id) {
  await query('DELETE FROM push_subscriptions WHERE id = $1', [id]);
}

/** Manda la notificación a todos los celulares activos. Los que ya no existen se desactivan solos. */
export async function sendPushAll(payload) {
  const { rows: subs } = await query('SELECT * FROM push_subscriptions WHERE disabled_at IS NULL');
  let sent = 0;
  const errors = [];
  for (const s of subs) {
    try {
      await deliver(s, payload);
      sent++;
      await query('UPDATE push_subscriptions SET last_ok_at = now(), last_error = NULL WHERE id = $1', [s.id]);
    } catch (err) {
      const gone = err.statusCode === 404 || err.statusCode === 410;
      const msg = gone ? 'El celular ya no acepta avisos (se desactivó)' : `Error ${err.statusCode || ''} ${err.body || err.message}`.trim().slice(0, 200);
      errors.push(`${s.label}: ${msg}`);
      await query(`UPDATE push_subscriptions SET last_error = $2${gone ? ', disabled_at = now()' : ''} WHERE id = $1`, [s.id, msg]);
    }
  }
  return { total: subs.length, sent, errors };
}
