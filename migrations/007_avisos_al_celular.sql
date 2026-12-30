-- Avisos al celular por notificaciones del panel (web push).
CREATE TABLE push_subscriptions (
  id           serial PRIMARY KEY,
  endpoint     text NOT NULL UNIQUE,
  p256dh       text NOT NULL,
  auth         text NOT NULL,
  label        text NOT NULL,
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_ok_at   timestamptz,
  last_error   text,
  disabled_at  timestamptz
);

-- El aviso principal pasa a ser la notificación del panel; WhatsApp queda apagado (se puede volver a prender).
INSERT INTO settings (key, value) VALUES ('push_enabled', 'true') ON CONFLICT (key) DO NOTHING;
INSERT INTO settings (key, value) VALUES ('whatsapp_enabled', 'false') ON CONFLICT (key) DO UPDATE SET value = 'false';
