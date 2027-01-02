-- Abrir el panel desde la tablet: la tablet pide (con la contraseña) un pase de un solo uso
-- que vence en un minuto, y con él el panel abre una sesión corta.
CREATE TABLE admin_tickets (
  token_hash text PRIMARY KEY,
  device_id  uuid REFERENCES devices(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
