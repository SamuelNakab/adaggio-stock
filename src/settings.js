import { query } from './db.js';

const DEFAULTS = {
  cutoff_hour: 5,
  push_enabled: true,
  whatsapp_enabled: false,
  whatsapp_to: '+5491130453310',
  whatsapp_time: '23:00',
  // Pantalla de la tablet en negro fuera del horario del local (se despierta al tocarla).
  screen_off_enabled: false,
  screen_open_time: '12:00',
  screen_close_time: '00:30',
};

export async function getSettings(db = { query }) {
  const { rows } = await db.query('SELECT key, value FROM settings');
  const out = { ...DEFAULTS };
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export async function setSettings(db, values) {
  for (const [k, v] of Object.entries(values)) {
    await db.query(
      'INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
      [k, JSON.stringify(v)],
    );
  }
}
