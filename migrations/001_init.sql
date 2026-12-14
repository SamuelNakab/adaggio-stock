-- Esquema inicial del control de stock de Adaggio.
-- Todas las cantidades de helado se guardan en gramos.

CREATE TABLE categories (
  id          serial PRIMARY KEY,
  name        text NOT NULL UNIQUE,
  sort        int  NOT NULL DEFAULT 0
);

CREATE TABLE flavors (
  id              serial PRIMARY KEY,
  name            text NOT NULL UNIQUE,
  category_id     int  NOT NULL REFERENCES categories(id),
  active          boolean NOT NULL DEFAULT true,
  -- Umbrales en % del stock que quedó después de la última carga validada.
  yellow_pct      numeric(5,2) NOT NULL DEFAULT 50 CHECK (yellow_pct BETWEEN 0 AND 100),
  red_pct         numeric(5,2) NOT NULL DEFAULT 10 CHECK (red_pct BETWEEN 0 AND 100),
  reference_grams numeric(12,3),
  sort            int  NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sizes (
  code        text PRIMARY KEY,
  label       text NOT NULL,
  grams       numeric(10,3) NOT NULL CHECK (grams >= 0),
  extra_grams numeric(10,3) NOT NULL DEFAULT 0 CHECK (extra_grams >= 0),
  max_flavors int  NOT NULL CHECK (max_flavors BETWEEN 1 AND 6),
  is_tasting  boolean NOT NULL DEFAULT false,
  sort        int  NOT NULL DEFAULT 0
);

CREATE TABLE devices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  revoked_at   timestamptz
);

CREATE TABLE pairing_codes (
  code       text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);

CREATE TABLE orders (
  id            uuid PRIMARY KEY,               -- lo genera la tablet (idempotencia)
  device_id     uuid REFERENCES devices(id),
  size_code     text NOT NULL REFERENCES sizes(code),
  flavor_count  int  NOT NULL,
  occurred_at   timestamptz NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  business_date date NOT NULL,
  voided_at     timestamptz
);
CREATE INDEX orders_occurred_idx ON orders (occurred_at);
CREATE INDEX orders_device_idx ON orders (device_id, occurred_at DESC);

CREATE TABLE order_flavors (
  order_id  uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  flavor_id int  NOT NULL REFERENCES flavors(id),
  position  int  NOT NULL,
  PRIMARY KEY (order_id, flavor_id)
);

CREATE TABLE stock_loads (
  id           uuid PRIMARY KEY,
  flavor_id    int  NOT NULL REFERENCES flavors(id),
  grams        numeric(12,3) NOT NULL CHECK (grams > 0),   -- lo cargado
  approved_grams numeric(12,3),                             -- lo aprobado (puede corregirse)
  source       text NOT NULL CHECK (source IN ('tablet','panel')),
  device_id    uuid REFERENCES devices(id),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz
);
CREATE INDEX stock_loads_status_idx ON stock_loads (status, created_at);

-- Libro de movimientos: el stock de un sabor es la suma de grams.
-- load (+), sale (-), extra (-), tasting (-), waste (-), adjust (+/-)
CREATE TABLE stock_movements (
  id            bigserial PRIMARY KEY,
  flavor_id     int  NOT NULL REFERENCES flavors(id),
  kind          text NOT NULL CHECK (kind IN ('load','sale','extra','tasting','waste','adjust')),
  grams         numeric(12,3) NOT NULL,
  order_id      uuid REFERENCES orders(id) ON DELETE CASCADE,
  load_id       uuid REFERENCES stock_loads(id),
  note          text,
  occurred_at   timestamptz NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_movements_flavor_idx ON stock_movements (flavor_id, occurred_at);
CREATE INDEX stock_movements_occurred_idx ON stock_movements (occurred_at);

CREATE TABLE settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

CREATE TABLE admin_sessions (
  token_hash text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE alert_log (
  id            bigserial PRIMARY KEY,
  business_date date NOT NULL,
  sent_at       timestamptz NOT NULL DEFAULT now(),
  channel       text NOT NULL,
  ok            boolean NOT NULL,
  detail        text
);
