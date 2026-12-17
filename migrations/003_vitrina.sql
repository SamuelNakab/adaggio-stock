-- Vitrina: 12 basquetas (6 de ancho x 2 de alto).
-- Cada basqueta tiene un texto libre; si coincide con un sabor, se guarda también el id.

CREATE TABLE display_slots (
  slot       int PRIMARY KEY CHECK (slot BETWEEN 1 AND 12),
  label      text,
  flavor_id  int REFERENCES flavors(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO display_slots (slot) SELECT generate_series(1, 12);

-- Historial de cada cambio, para saber qué había en la vitrina en cualquier momento.
CREATE TABLE display_log (
  id         bigserial PRIMARY KEY,
  slot       int NOT NULL CHECK (slot BETWEEN 1 AND 12),
  label      text,
  flavor_id  int REFERENCES flavors(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX display_log_slot_time_idx ON display_log (slot, changed_at DESC);

-- Cada fila de venta por sabor guarda si el sabor estaba en la vitrina
-- y la vitrina completa en ese momento (12 posiciones, vacías = NULL).
ALTER TABLE order_flavors
  ADD COLUMN in_display      boolean NOT NULL DEFAULT false,
  ADD COLUMN display_flavors text[];
