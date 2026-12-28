-- Umbrales fijos en gramos (un balde lleno tiene 6 kg). Reemplazan a los porcentajes,
-- que quedan en la tabla sin uso.
ALTER TABLE flavors
  ADD COLUMN yellow_grams numeric(12,3) NOT NULL DEFAULT 3000 CHECK (yellow_grams >= 0),
  ADD COLUMN red_grams    numeric(12,3) NOT NULL DEFAULT 1500 CHECK (red_grams >= 0);

-- Sabores que se piden menos: los baldes no vienen llenos. Amarillo con 1,5 kg o menos, rojo con 1 kg o menos.
UPDATE flavors SET yellow_grams = 1500, red_grams = 1000
WHERE translate(lower(name), 'áéíóúü', 'aeiouu') IN (
  'chocolate blanco', 'chocolate italiano', 'avellanas', 'almendra', 'snicker', 'pomelo rosado',
  'limon c/albahaca', 'menta granizada', 'tiramisu', 'cereza a la panna', 'flan c/dulce de leche',
  'granizado', 'pera', 'anana', 'dulce de leche nutella'
);

-- Degustación dividida en dos: vasito (20 g, va de regalo con el café) y cucharita (10 g).
-- La degustación vieja (30 g) deja de ofrecerse pero se conserva por los pedidos que ya la usaron.
ALTER TABLE sizes ADD COLUMN active boolean NOT NULL DEFAULT true;
UPDATE sizes SET active = false WHERE code = 'degustacion';
INSERT INTO sizes (code, label, grams, extra_grams, max_flavors, is_tasting, sort)
SELECT 'degustacion_vasito', 'Degustación vasito', 20, 0, 1, true, COALESCE(MAX(sort), 0) + 1 FROM sizes
ON CONFLICT (code) DO NOTHING;
INSERT INTO sizes (code, label, grams, extra_grams, max_flavors, is_tasting, sort)
SELECT 'degustacion_cucharita', 'Degustación cucharita', 10, 0, 1, true, COALESCE(MAX(sort), 0) + 1 FROM sizes
ON CONFLICT (code) DO NOTHING;
