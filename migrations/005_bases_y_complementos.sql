-- Gustos que salen del balde de otro gusto (base) y llevan complementos.
-- Ej.: Sambayón Adaggio = balde de Sambayón + cerezas + almendras caramelizadas.
-- El stock de un gusto con base es el del balde de la base; además se marca
-- si se está terminando alguno de sus complementos.

ALTER TABLE flavors ADD COLUMN base_flavor_id int REFERENCES flavors(id);
ALTER TABLE flavors ADD CONSTRAINT flavors_base_distinta CHECK (base_flavor_id IS NULL OR base_flavor_id <> id);

-- Complementos: se cuentan en unidades ('u') o en gramos ('g').
CREATE TABLE toppings (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  unit        text NOT NULL CHECK (unit IN ('u', 'g')),
  yellow_qty  numeric(12,3) NOT NULL DEFAULT 0 CHECK (yellow_qty >= 0),
  red_qty     numeric(12,3) NOT NULL DEFAULT 0 CHECK (red_qty >= 0),
  active      boolean NOT NULL DEFAULT true,
  sort        int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (red_qty <= yellow_qty)
);

-- Qué complementos lleva cada gusto y cuánto se descuenta por kg servido de ese gusto.
CREATE TABLE flavor_toppings (
  flavor_id   int NOT NULL REFERENCES flavors(id) ON DELETE CASCADE,
  topping_id  int NOT NULL REFERENCES toppings(id) ON DELETE CASCADE,
  qty_per_kg  numeric(12,3) NOT NULL DEFAULT 0 CHECK (qty_per_kg >= 0),
  PRIMARY KEY (flavor_id, topping_id)
);

-- Libro de movimientos de complementos: load (+), use (-, por pedido), adjust (+/-).
CREATE TABLE topping_movements (
  id          bigserial PRIMARY KEY,
  topping_id  int NOT NULL REFERENCES toppings(id),
  kind        text NOT NULL CHECK (kind IN ('load', 'use', 'adjust')),
  qty         numeric(12,3) NOT NULL,
  order_id    uuid REFERENCES orders(id) ON DELETE CASCADE,
  note        text,
  occurred_at timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX topping_movements_topping_idx ON topping_movements (topping_id, occurred_at);
CREATE INDEX topping_movements_order_idx ON topping_movements (order_id);

-- Complementos iniciales (los umbrales se cambian desde el panel).
INSERT INTO toppings (name, unit, yellow_qty, red_qty, sort) VALUES
  ('Cerezas', 'u', 10, 3, 1),
  ('Nueces', 'u', 20, 5, 2),
  ('Almendras caramelizadas', 'g', 300, 100, 3);

-- Bases (se buscan por nombre sin tildes ni mayúsculas; si un nombre no existe, se saltea).
WITH n AS (
  SELECT id, translate(lower(name), 'áéíóúü', 'aeiouu') AS k FROM flavors
),
pairs(combo, base) AS (
  VALUES ('dulce de leche c/nuez', 'dulce de leche'),
         ('dulce de leche con nuez', 'dulce de leche'),
         ('sambayon adaggio', 'sambayon'),
         ('chocolate con almendras', 'chocolate')
)
UPDATE flavors f SET base_flavor_id = b.id
FROM pairs p JOIN n c ON c.k = p.combo JOIN n b ON b.k = p.base
WHERE f.id = c.id;

-- Complementos de cada gusto (el consumo por kg lo carga el dueño desde el panel).
WITH n AS (
  SELECT id, translate(lower(name), 'áéíóúü', 'aeiouu') AS k FROM flavors
),
pairs(combo, topping) AS (
  VALUES ('dulce de leche c/nuez', 'Nueces'),
         ('dulce de leche con nuez', 'Nueces'),
         ('sambayon adaggio', 'Cerezas'),
         ('sambayon adaggio', 'Almendras caramelizadas'),
         ('chocolate con almendras', 'Almendras caramelizadas')
)
INSERT INTO flavor_toppings (flavor_id, topping_id, qty_per_kg)
SELECT c.id, t.id, 0
FROM pairs p JOIN n c ON c.k = p.combo JOIN toppings t ON t.name = p.topping
ON CONFLICT DO NOTHING;
