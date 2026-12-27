-- Carta y promos al día con el Excel de costes del 2026-12-27 (docs/web/WEB.md).
--
-- Horario pedido por el dueño: las promos de mañana, todos los días hasta las 13:00; el resto de packs,
-- todos los días desde las 14:00 hasta el cierre. Las universitarias siguen de jueves a domingo, 18:00-23:00.
-- No toca los obsequios del club (Cafecito, Chupito), los cafés de la membresía ni las promos con fecha.
-- Las promos nuevas son para todos los clientes (sin ticket del club), publicadas y activas.
-- Cuando un pack deja elegir, se guarda la primera opción para el coste; en barra se sirve la que pida el cliente.

-- 1. Franjas que usan las promos: tienen que existir y verse.
INSERT INTO "public"."promo_segments" ("id", "nombre", "publico", "orden", "visible")
VALUES ('mananas', '☕ Mañanas', 'Vecinos y trabajadores', 1, true),
       ('tarde', '🍺 Tarde', 'Parejas y compañeros', 2, true),
       ('noche', '🌙 Noche', 'Grupos', 3, true)
ON CONFLICT ("id") DO UPDATE SET "visible" = true;

-- 2. Productos.
UPDATE "public"."products" SET "precio_centimos" = 200
WHERE "categoria_id" = 'pinchos' AND lower(trim("nombre")) = 'tortilla de patatas' AND "precio_centimos" = 150;

UPDATE "public"."products" SET "nombre" = 'Nestea', "descripcion" = 'Lata'
WHERE "categoria_id" = 'refrescos' AND lower(trim("nombre")) = 'nestie';

UPDATE "public"."products" SET "descripcion" = 'Casera, en base de pan'
WHERE "categoria_id" = 'pinchos' AND lower(trim("nombre")) = 'croqueta de jamón' AND "descripcion" IS NULL;

INSERT INTO "public"."products" ("categoria_id", "nombre", "descripcion", "precio_centimos", "activo", "disponible", "orden")
SELECT v.cat, v.nombre, v.descripcion, v.precio, true, true,
       coalesce((SELECT max(p."orden") FROM "public"."products" p WHERE p."categoria_id" = v.cat), 0) + v.paso
FROM (VALUES ('pinchos', 'Morro', 'Ración de 5 nuggets de morro rebozado', 200, 10),
             ('cafeteria', 'Churro', NULL, 50, 10),
             ('cafeteria', 'Donut', NULL, 150, 20)) v(cat, nombre, descripcion, precio, paso)
WHERE NOT EXISTS (SELECT 1 FROM "public"."products" p WHERE p."categoria_id" = v.cat AND lower(trim(p."nombre")) = lower(v.nombre));

-- 3. Promos nuevas.
INSERT INTO "public"."promotions" ("id", "nombre", "descuento_texto", "solo_club", "activa", "publicada", "tipo",
                                   "precio_centimos", "descripcion", "contenidos", "personas", "max_usos", "ventana_usos", "orden")
VALUES
  ('desayuno-dulce', 'Desayuno dulce', 'Café con leche + donut o 2 churros', false, true, true, 'pack',
   250, 'Para empezar el día con algo dulce.', ARRAY['Café con leche', 'Donut o 2 churros'], NULL, NULL, 'dia', 1),
  ('desayuno-alameda', 'Desayuno Alameda', 'Café con leche + montadito de bacon y queso', false, true, true, 'pack',
   350, 'El desayuno de la casa.', ARRAY['Café con leche', 'Montadito de bacon y queso'], NULL, NULL, 'dia', 2),
  ('cana-y-pincho', 'Caña y pincho', 'Caña + empanada o tosta de jamón', false, true, true, 'pack',
   350, 'Una caña con un pincho de la casa.', ARRAY['Caña', 'Empanada o tosta de jamón'], NULL, NULL, 'dia', 5),
  ('ronda-3-copas', 'Ronda de 3 copas', '3 copas estándar', false, true, true, 'pack',
   1800, 'Tres copas estándar para la mesa.', ARRAY['3 copas estándar'], 3, NULL, 'dia', 40),
  ('cubo-mahou-chichas', 'Cubo Mahou + chichas', '6 quintos Mahou + ración de chichas', false, true, true, 'pack',
   1000, 'Para compartir.', ARRAY['6 quintos Mahou', 'Ración de chichas'], NULL, NULL, 'dia', 50),
  ('cubo-mahou-xl-chichas', 'Cubo Mahou XL + chichas', '10 quintos Mahou + ración de chichas', false, true, true, 'pack',
   1500, 'Para el grupo.', ARRAY['10 quintos Mahou', 'Ración de chichas'], NULL, NULL, 'dia', 51),
  ('cubo-estrella', 'Cubo Estrella', '6 botellines Estrella Galicia', false, true, true, 'pack',
   1000, 'Para compartir.', ARRAY['6 botellines Estrella Galicia'], NULL, NULL, 'dia', 52)
ON CONFLICT ("id") DO NOTHING;

-- La Previa Alameda ya existía (apagada): pasa a la del Excel, para 4 personas.
INSERT INTO "public"."promotions" ("id", "nombre", "descuento_texto", "solo_club", "activa", "publicada", "tipo",
                                   "precio_centimos", "descripcion", "contenidos", "personas", "ventana_usos", "orden")
VALUES ('previa-alameda', 'Previa Alameda', '4 cañones + 2 empanadas + 2 tostas de jamón', false, true, true, 'pack',
        1600, 'La previa para 4.', ARRAY['4 cañones Estrella', '2 empanadas', '2 tostas de jamón'], 4, 'dia', 53)
ON CONFLICT ("id") DO UPDATE SET
  "nombre" = EXCLUDED."nombre", "descuento_texto" = EXCLUDED."descuento_texto", "solo_club" = false,
  "activa" = true, "publicada" = true, "precio_centimos" = EXCLUDED."precio_centimos", "descuento_pct" = NULL,
  "descripcion" = EXCLUDED."descripcion", "contenidos" = EXCLUDED."contenidos", "personas" = 4, "max_usos" = NULL;
DELETE FROM "public"."promotion_items" WHERE "promo_id" = 'previa-alameda';

-- 4. Franja de cada promo (el Cubo Mahou estaba solo en «Fin de semana», que no se ve: pasa también a «Noche»).
INSERT INTO "public"."promotion_segments" ("promo_id", "segment_id")
SELECT v.promo, v.seg
FROM (VALUES ('desayuno-dulce', 'mananas'), ('desayuno-alameda', 'mananas'), ('cana-y-pincho', 'tarde'),
             ('ronda-3-copas', 'noche'), ('cubo-mahou-chichas', 'noche'), ('cubo-mahou-xl-chichas', 'noche'),
             ('cubo-estrella', 'noche'), ('previa-alameda', 'noche'), ('cubo-mahou', 'noche')) v(promo, seg)
WHERE EXISTS (SELECT 1 FROM "public"."promotions" p WHERE p."id" = v.promo)
  AND NOT EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = v.promo AND s."segment_id" = v.seg);

-- 5. Productos de cada pack (para el coste y el TPV), buscados por nombre dentro de su categoría.
INSERT INTO "public"."promotion_items" ("promo_id", "product_id", "cantidad")
SELECT v.promo, min(p."id"), v.cantidad
FROM (VALUES ('desayuno-dulce', 'cafeteria', 'con leche', 1), ('desayuno-dulce', 'cafeteria', 'donut', 1),
             ('desayuno-alameda', 'cafeteria', 'con leche', 1), ('desayuno-alameda', 'montaditos', 'bacon y queso', 1),
             ('cana-y-pincho', 'cervezas', 'caña', 1), ('cana-y-pincho', 'pinchos', 'empanadas', 1),
             ('cubo-mahou-chichas', 'cervezas', 'quinto mahou', 6), ('cubo-mahou-chichas', 'pinchos', 'chichas', 1),
             ('cubo-mahou-xl-chichas', 'cervezas', 'quinto mahou', 10), ('cubo-mahou-xl-chichas', 'pinchos', 'chichas', 1),
             ('cubo-estrella', 'cervezas', 'botellín', 6),
             ('previa-alameda', 'cervezas', 'cañón', 4), ('previa-alameda', 'pinchos', 'empanadas', 2),
             ('previa-alameda', 'pinchos', 'tosta de jamon', 2)) v(promo, cat, nombre, cantidad)
JOIN "public"."products" p ON p."categoria_id" = v.cat AND lower(trim(p."nombre")) = v.nombre
WHERE NOT EXISTS (SELECT 1 FROM "public"."promotion_items" i WHERE i."promo_id" = v.promo)
GROUP BY v.promo, v.cantidad, v.cat, v.nombre;

-- 6. Horarios. Promos de mañana (franja «Mañanas»): todos los días, 08:00-13:00.
UPDATE "public"."promotions" p
SET "dias_semana" = NULL, "hora_inicio" = '08:00', "hora_fin" = '13:00', "texto_horario" = 'Todos los días · hasta las 13:00'
WHERE p."tipo" = 'pack' AND p."visible_hasta" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "public"."membresia_plan_promos" mp WHERE mp."promo_id" = p."id")
  AND EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" = 'mananas');

-- El resto de packs (salvo los solo de universitarios): todos los días, de 14:00 al cierre (03:00).
UPDATE "public"."promotions" p
SET "dias_semana" = NULL, "hora_inicio" = '14:00', "hora_fin" = '03:00', "texto_horario" = 'Todos los días · desde las 14:00'
WHERE p."tipo" = 'pack' AND p."visible_hasta" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "public"."membresia_plan_promos" mp WHERE mp."promo_id" = p."id")
  AND NOT EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" = 'mananas')
  AND NOT (
    EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" = 'universitarios')
    AND NOT EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" <> 'universitarios')
  );
