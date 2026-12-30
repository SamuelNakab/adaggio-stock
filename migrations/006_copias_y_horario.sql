-- Registro de copias de seguridad diarias.
CREATE TABLE backup_log (
  id         bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  ok         boolean NOT NULL,
  file_key   text,
  bytes      int,
  detail     text
);
CREATE INDEX backup_log_created_idx ON backup_log (created_at DESC);
