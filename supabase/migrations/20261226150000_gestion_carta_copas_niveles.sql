-- Carta: copas por nivel, productos nuevos del Excel y precios al día (2026-12-26, docs/web/WEB.md).
--
-- Solo datos de la carta (nombres y precios de venta, que ya son públicos en la web). Ningún coste.
-- Pedido por el dueño: «agrega todo lo que no está en la carta y deja los precios ajustados; las copas
-- partidas en promo, estándar, premium y deluxe (lo que en el Excel es super premium)».
--
-- Es idempotente: se puede ejecutar dos veces sin duplicar nada. Los productos se buscan por nombre
-- dentro de su categoría; si ya existen, solo se les pone la sección, el orden y el precio.

-- 1. Copas: secciones por nivel. Las de antes (ginebras, rones, whisky) se ocultan, no se borran.
INSERT INTO "public"."menu_sections" ("id", "categoria_id", "nombre", "subtitulo", "orden", "visible") VALUES
  ('copas-promo',       'copas', 'Promo universitaria', 'De jueves a domingo, de 15:00 a 23:00 · 60 ml + refresco de litro', 0, true),
  ('copas-estandar',    'copas', 'Estándar',            'Solas o con tónica/refresco', 1, true),
  ('copas-premium',     'copas', 'Premium',             'Solas o con tónica/refresco', 2, true),
  ('copas-deluxe',      'copas', 'Deluxe',              'Solas o con tónica/refresco', 3, true),
  ('copas-sin-alcohol', 'copas', 'Sin alcohol',         NULL, 4, true)
ON CONFLICT ("id") DO UPDATE SET "nombre" = excluded."nombre", "subtitulo" = excluded."subtitulo",
                                 "orden" = excluded."orden", "visible" = true;
UPDATE "public"."menu_sections" SET "orden" = 5 WHERE "id" = 'copas-otros';
UPDATE "public"."menu_sections" SET "visible" = false WHERE "id" IN ('copas-ginebras', 'copas-rones', 'copas-whisky');

-- 2. Productos: los de las copas y los demás que faltaban en la carta.
DO $$
declare
  r       record;
  v_id    integer;
  v_orden integer;
  v_prev  text := '';
  n_nuevos integer := 0;
  n_movidos integer := 0;
begin
  for r in
    select * from (values
      -- (categoría, sección, nombre en la carta, otro nombre con el que ya puede estar, tipo, precio en céntimos)
      -- Promo universitaria
      ('copas', 'copas-promo', 'Gordon''s (uni)', null, 'Ginebra', 450),
      ('copas', 'copas-promo', 'Larios (uni)', null, 'Ginebra', 450),
      ('copas', 'copas-promo', 'Rives Pink (uni)', null, 'Ginebra', 450),
      ('copas', 'copas-promo', 'Arehucas (uni)', null, 'Ron', 450),
      ('copas', 'copas-promo', 'Cachaça (uni)', null, 'Ron', 450),
      ('copas', 'copas-promo', 'Caney (uni)', null, 'Ron', 450),
      ('copas', 'copas-promo', '100 Pipers (uni)', null, 'Whisky', 450),
      ('copas', 'copas-promo', 'DYC (uni)', null, 'Whisky', 450),
      ('copas', 'copas-promo', 'White Label (uni)', null, 'Whisky', 450),
      ('copas', 'copas-promo', 'William Lawson''s (uni)', null, 'Whisky', 450),
      -- Estándar
      ('copas', 'copas-estandar', 'Beefeater', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Gordon''s', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Larios', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Larios 12', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Master''s Pink', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Puerto de Indias Pink', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Rives Pink', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Rives Special', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Seagram''s', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Tann''s', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Tanqueray', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Tanqueray Sevilla', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Zeeland', null, 'Ginebra', 700),
      ('copas', 'copas-estandar', 'Arehucas', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Bacardi Carta Blanca', 'Bacardi', 'Ron', 700),
      ('copas', 'copas-estandar', 'Barceló', 'Barcelo', 'Ron', 700),
      ('copas', 'copas-estandar', 'Brugal', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Cachaça', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Cacique', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Caney', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Capitán Morgan', 'Captain Morgan', 'Ron', 700),
      ('copas', 'copas-estandar', 'Havana 3', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Legendario 7', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Legendario Elixir', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Legendario Rose', null, 'Ron', 700),
      ('copas', 'copas-estandar', 'Pampero', null, 'Ron', 700),
      ('copas', 'copas-estandar', '100 Pipers', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'Ballantine''s', 'Ballantines', 'Whisky', 700),
      ('copas', 'copas-estandar', 'Cutty Sark', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'DYC', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'Four Roses', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'JB', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'Jim Beam', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'Red Label', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'Tullamore Dew', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'White Label', null, 'Whisky', 700),
      ('copas', 'copas-estandar', 'William Lawson''s', null, 'Whisky', 700),
      -- Premium
      ('copas', 'copas-premium', '5th', null, 'Ginebra', 800),
      ('copas', 'copas-premium', '5th Floral', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Beefeater Black', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Berry Pickers', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Bombay', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Hendrick''s', 'Hendricks', 'Ginebra', 800),
      ('copas', 'copas-premium', 'Ish Limão', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Jinzu', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Jodhpur', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Magellan', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Master''s', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'MOM', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Plymouth', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Puerto de Indias', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Saffron', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Sipsmith', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Wint & Lila', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Wint & Lila Sevilla', null, 'Ginebra', 800),
      ('copas', 'copas-premium', 'Cacique 500', null, 'Ron', 800),
      ('copas', 'copas-premium', 'Matusalem', null, 'Ron', 800),
      ('copas', 'copas-premium', 'Ballantine''s 12', null, 'Whisky', 800),
      ('copas', 'copas-premium', 'Black Label', null, 'Whisky', 800),
      ('copas', 'copas-premium', 'Cardhu', null, 'Whisky', 800),
      ('copas', 'copas-premium', 'Dimple 15', null, 'Whisky', 800),
      ('copas', 'copas-premium', 'DYC 8 años', 'DYC 8', 'Whisky', 800),
      ('copas', 'copas-premium', 'Gentleman Jack', null, 'Whisky', 800),
      ('copas', 'copas-premium', 'Lang''s', null, 'Whisky', 800),
      ('copas', 'copas-premium', 'Old Virginia', null, 'Whisky', 800),
      -- Deluxe (en el Excel, «Copa Super premium»)
      ('copas', 'copas-deluxe', 'BW', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Fifty Pounds', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Gold 999,9', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'G''Vine', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Nº3', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Nouaison', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Oxley', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Santamanía', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Tanqueray Ten', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'The London Nº1', null, 'Ginebra', 1000),
      ('copas', 'copas-deluxe', 'Zacapa', null, 'Ron', 1000),
      ('copas', 'copas-deluxe', 'Glenfiddich', null, 'Whisky', 1000),
      ('copas', 'copas-deluxe', 'Glengoyne', null, 'Whisky', 1000),
      ('copas', 'copas-deluxe', 'Knockando', null, 'Whisky', 1000),
      -- Sin alcohol
      ('copas', 'copas-sin-alcohol', 'Beefeater 0.0', null, 'Ginebra', 600),
      -- Otros que faltaban (sin sección)
      ('cervezas', null, 'Quinto Mahou', null, null, 200),
      ('cafeteria', null, 'Té negro', 'te negro', null, 150),
      ('cafeteria', null, 'Té verde', 'te verde', null, 150),
      ('cafeteria', null, 'Té menta poleo', 'te menta poleo', null, 150)
    ) v(categoria, seccion, nombre, alias, tipo, precio)
  loop
    -- Orden dentro de cada sección: el de la lista, de 10 en 10.
    if coalesce(r.seccion, r.categoria) <> v_prev then
      v_prev := coalesce(r.seccion, r.categoria);
      v_orden := case when r.seccion is null
                      then coalesce((select max(p.orden) from public.products p where p.categoria_id = r.categoria), 0)
                      else 0 end;
    end if;
    v_orden := v_orden + 10;

    select p.id into v_id from public.products p
    where p.categoria_id = r.categoria
      and lower(trim(p.nombre)) in (lower(r.nombre), lower(coalesce(r.alias, r.nombre)))
    order by p.activo desc, p.id
    limit 1;

    if v_id is null then
      insert into public.products (categoria_id, seccion_id, nombre, descripcion, precio_centimos, activo, disponible, orden)
      values (r.categoria, r.seccion, r.nombre, r.tipo, r.precio, true, true, v_orden);
      n_nuevos := n_nuevos + 1;
    else
      update public.products p
      set seccion_id = coalesce(r.seccion, p.seccion_id),
          orden = case when r.seccion is null then p.orden else v_orden end,
          precio_centimos = r.precio,
          descripcion = coalesce(p.descripcion, r.tipo),
          activo = true
      where p.id = v_id;
      n_movidos := n_movidos + 1;
    end if;
  end loop;
  raise notice 'Carta: % productos nuevos, % ya existían (sección y precio al día).', n_nuevos, n_movidos;
end;
$$;

-- 3. Precios de las hamburguesas, redondeados como en el Excel. Solo si siguen con el precio de antes.
UPDATE "public"."products" SET "precio_centimos" = 900  WHERE "categoria_id" = 'hamburguesas' AND lower("nombre") = 'burguer mix' AND "precio_centimos" = 895;
UPDATE "public"."products" SET "precio_centimos" = 1100 WHERE "categoria_id" = 'hamburguesas' AND lower("nombre") = 'la completa' AND "precio_centimos" = 1095;
UPDATE "public"."products" SET "precio_centimos" = 1500 WHERE "categoria_id" = 'hamburguesas' AND lower("nombre") = 'kratos' AND "precio_centimos" = 1495;

-- 4. Promos: ninguna queda «exclusiva». «Cafecito Gratis» lo era y ocultaba todas las demás (p. ej. la de Mahou).
UPDATE "public"."promotions" SET "exclusiva" = false WHERE "exclusiva";
