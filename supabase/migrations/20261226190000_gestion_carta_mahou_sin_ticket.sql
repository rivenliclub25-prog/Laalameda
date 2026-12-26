-- «Cubo Mahou» sin ticket del club (2026-12-26, docs/web/WEB.md).
--
-- Pedido por el dueño: en el TPV pedía el código del ticket del socio para registrarla. Pasa a ser para todos
-- los clientes (solo_club = false), como las otras promos de barra. No cambia precio, horario ni contenido.
-- En PRUEBAS la promo no existe: no hace nada.
UPDATE "public"."promotions" SET "solo_club" = false WHERE "id" = 'cubo-mahou' AND "solo_club";
