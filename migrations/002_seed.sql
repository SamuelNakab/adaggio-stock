-- Datos iniciales: categorías, 46 sabores, tamaños y configuración.

INSERT INTO categories (name, sort) VALUES
  ('Dulces', 1), ('Chocolates', 2), ('Frutos secos', 3), ('Al agua', 4), ('Cremas', 5);

INSERT INTO flavors (name, category_id, sort)
SELECT f.name, c.id, f.sort
FROM (VALUES
  ('Dulce de leche','Dulces',1),
  ('Súper dulce de leche','Dulces',2),
  ('Dulce de leche granizado','Dulces',3),
  ('Dulce de leche explosivo','Dulces',4),
  ('Dulce de leche rogel','Dulces',5),
  ('Chocotorta','Dulces',6),
  ('Dulce de leche Oreo','Dulces',7),
  ('Dulce de leche Nutella','Dulces',8),
  ('Dulce de leche c/nuez','Dulces',9),
  ('Chocolate','Chocolates',1),
  ('Chocolate Italiano','Chocolates',2),
  ('Chocolate Adaggio','Chocolates',3),
  ('Chocolate blanco','Chocolates',4),
  ('Chocolate extra','Chocolates',5),
  ('Marquise de chocolate','Chocolates',6),
  ('Mousse de chocolate','Chocolates',7),
  ('Chocolate con almendras','Chocolates',8),
  ('Pistacho','Frutos secos',1),
  ('Avellanas','Frutos secos',2),
  ('Almendra','Frutos secos',3),
  ('Snicker','Frutos secos',4),
  ('Frutilla','Al agua',1),
  ('Maracuyá','Al agua',2),
  ('Limón','Al agua',3),
  ('Frambuesa','Al agua',4),
  ('Pomelo rosado','Al agua',5),
  ('Limón c/albahaca','Al agua',6),
  ('Pera','Al agua',7),
  ('Ananá','Al agua',8),
  ('Sambayón','Cremas',1),
  ('Sambayón Adaggio','Cremas',2),
  ('Menta granizada','Cremas',3),
  ('Crema americana','Cremas',4),
  ('Tramontana','Cremas',5),
  ('Vainilla','Cremas',6),
  ('Mascarpone di bosco','Cremas',7),
  ('Frutilla a la panna','Cremas',8),
  ('Banana split','Cremas',9),
  ('Mousse de frutos rojos','Cremas',10),
  ('Adaggio Cookies','Cremas',11),
  ('Flan c/dulce de leche','Cremas',12),
  ('Cereza a la panna','Cremas',13),
  ('Lemon pie','Cremas',14),
  ('Tiramisú','Cremas',15),
  ('Chocolate Kinder','Cremas',16),
  ('Granizado','Cremas',17)
) AS f(name, cat, sort)
JOIN categories c ON c.name = f.cat;

INSERT INTO sizes (code, label, grams, extra_grams, max_flavors, is_tasting, sort) VALUES
  ('kg1',         '1 kg',        1000, 60, 4, false, 1),
  ('kg_half',     '½ kg',         500, 30, 3, false, 2),
  ('kg_quarter',  '¼ kg',         250, 20, 3, false, 3),
  ('cucurucho',   'Cucurucho',    190,  0, 2, false, 4),
  ('vaso_grande', 'Vaso grande',  120,  0, 2, false, 5),
  ('vaso_chico',  'Vaso chico',    80,  0, 2, false, 6),
  ('degustacion', 'Degustación',   30,  0, 1, true,  7);

INSERT INTO settings (key, value) VALUES
  ('cutoff_hour',       '5'),
  ('whatsapp_enabled',  'true'),
  ('whatsapp_to',       '"+5491130453310"'),
  ('whatsapp_time',     '"23:00"');
