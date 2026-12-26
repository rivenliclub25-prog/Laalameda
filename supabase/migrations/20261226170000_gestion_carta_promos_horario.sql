-- Promos todos los días y copas universitarias de jueves a domingo, de 18:00 a 23:00 (2026-12-26, docs/web/WEB.md).
--
-- Pedido por el dueño: «déjalas todos los días las promos, y las de universitarios de jueves a domingo de
-- 6 pm a 11 pm». Solo cambia el horario: no enciende ni publica ninguna promo (eso sigue en Panel → Promos).
-- No toca los cafés de la membresía (su horario es el del plan) ni las promos con fecha de fin (Halloween, El Clásico).

-- 1. Las promos de universitarios (solo en la franja «Universitarios»): de jueves a domingo, de 18:00 a 23:00.
UPDATE "public"."promotions" p
SET "dias_semana" = '{4,5,6,7}', "hora_inicio" = '18:00', "hora_fin" = '23:00', "texto_horario" = 'J-D · 18:00-23:00'
WHERE p."visible_hasta" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "public"."membresia_plan_promos" mp WHERE mp."promo_id" = p."id")
  AND EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" = 'universitarios')
  AND NOT EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" <> 'universitarios');

-- 2. Las demás: todos los días, a cualquier hora.
UPDATE "public"."promotions" p
SET "dias_semana" = NULL, "hora_inicio" = NULL, "hora_fin" = NULL, "texto_horario" = 'Todos los días'
WHERE p."visible_hasta" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "public"."membresia_plan_promos" mp WHERE mp."promo_id" = p."id")
  AND NOT (
    EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" = 'universitarios')
    AND NOT EXISTS (SELECT 1 FROM "public"."promotion_segments" s WHERE s."promo_id" = p."id" AND s."segment_id" <> 'universitarios')
  );

-- 3. Copas de la Promo universitaria (son productos, sin horario propio): el horario va en el subtítulo.
UPDATE "public"."menu_sections"
SET "subtitulo" = 'De jueves a domingo, de 18:00 a 23:00 · 60 ml + refresco de litro'
WHERE "id" = 'copas-promo';
