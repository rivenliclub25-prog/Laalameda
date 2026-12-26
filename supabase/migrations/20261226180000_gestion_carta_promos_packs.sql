-- Tres promos nuevas para todos los clientes, todos los días y a cualquier hora (2026-12-26, docs/web/WEB.md):
-- «IPA y pincho» 4,50 €, «Radler + chichas» 3,00 € y «Merienda Alameda» 4,00 €.
--
-- Abiertas a todos (solo_club = false): se piden en el TPV sin ticket del club y sin límite de usos.
-- Van en la franja «Tarde», publicadas y activas. Los productos se buscan por nombre; si alguno no está
-- (las chichas no existen en PRUEBAS) se crea con el precio de la carta.
-- Cuando el pack deja elegir («empanada o tosta», «sándwich o empanada») se guarda la primera opción
-- para el coste; en barra se sirve la que pida el cliente.

-- 1. La franja «Tarde» tiene que existir y verse.
INSERT INTO "public"."promo_segments" ("id", "nombre", "publico", "orden", "visible")
VALUES ('tarde', '🍺 Tarde', 'Parejas y compañeros', 2, true)
ON CONFLICT ("id") DO UPDATE SET "visible" = true;

-- 2. Chichas en la carta de pinchos (en producción ya está; en PRUEBAS no).
INSERT INTO "public"."products" ("categoria_id", "nombre", "precio_centimos", "activo", "disponible", "orden")
SELECT 'pinchos', 'chichas', 200, true, true, coalesce((SELECT max("orden") FROM "public"."products" WHERE "categoria_id" = 'pinchos'), 0) + 10
WHERE NOT EXISTS (SELECT 1 FROM "public"."products" WHERE lower(trim("nombre")) = 'chichas');

-- 3. Las promos.
INSERT INTO "public"."promotions" ("id", "nombre", "descuento_texto", "solo_club", "activa", "publicada", "tipo",
                                   "precio_centimos", "descuento_pct", "descripcion", "contenidos",
                                   "dias_semana", "hora_inicio", "hora_fin", "texto_horario", "max_usos", "ventana_usos", "orden")
VALUES
  ('ipa-y-pincho', 'IPA y pincho', 'IPA + empanada o tosta de jamón', false, true, true, 'pack',
   450, 18, 'Nuestra IPA con un pincho de la casa.', ARRAY['IPA', 'Empanada o tosta de jamón'],
   NULL, NULL, NULL, 'Todos los días', NULL, 'dia', 10),
  ('radler-chichas', 'Radler + chichas', 'Lemon Radler + ración de chichas', false, true, true, 'pack',
   300, 40, 'Refrescante y con su picoteo.', ARRAY['Lemon Radler', 'Chichas'],
   NULL, NULL, NULL, 'Todos los días', NULL, 'dia', 20),
  ('merienda-alameda', 'Merienda Alameda', 'Nestea + sándwich o empanada', false, true, true, 'pack',
   400, 11, 'Tu merienda de la tarde.', ARRAY['Nestea', 'Sándwich o empanada'],
   NULL, NULL, NULL, 'Todos los días', NULL, 'dia', 30)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "public"."promotion_segments" ("promo_id", "segment_id")
SELECT v.promo, 'tarde'
FROM (VALUES ('ipa-y-pincho'), ('radler-chichas'), ('merienda-alameda')) v(promo)
WHERE NOT EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = v.promo AND s."segment_id" = 'tarde');

-- 4. Productos de cada pack (para el coste y el TPV).
INSERT INTO "public"."promotion_items" ("promo_id", "product_id", "cantidad")
SELECT v.promo, (SELECT p."id" FROM "public"."products" p WHERE lower(trim(p."nombre")) = v.nombre ORDER BY p."activo" DESC, p."id" LIMIT 1), 1
FROM (VALUES ('ipa-y-pincho', 'premium ipa'), ('ipa-y-pincho', 'empanadas'),
             ('radler-chichas', 'radler'), ('radler-chichas', 'chichas'),
             ('merienda-alameda', 'nestie'), ('merienda-alameda', 'sandwich')) v(promo, nombre)
WHERE EXISTS (SELECT 1 FROM "public"."products" p WHERE lower(trim(p."nombre")) = v.nombre)
  AND NOT EXISTS (SELECT 1 FROM "public"."promotion_items" i WHERE i."promo_id" = v.promo);
