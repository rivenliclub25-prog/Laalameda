-- =====================================================================
-- Inventario INV6: cobertura y avisos (docs/gestion/INVENTARIO.md §8 y §9, INV-D30)
--
-- · Cobertura: cuántas jornadas le quedan a cada ingrediente al consumo medio de los últimos 14 días.
--   Consumo = solo las ventas del TPV (decisión del dueño): movimientos «venta», y «devolucion» cuando llegue INV7
--   (lo que vuelve al stock resta del consumo). Ni eventos ni bajas.
--   Jornadas = días con la caja iniciada en esos 14 días (Caja C1). Días = stock ÷ consumo por jornada; semanas = días ÷ 7.
--   Con menos de 3 jornadas no se calcula («Pocos datos») para que no salte todo como «Bajo» al arrancar.
-- · Estado «Bajo» con menos de 5 días. Lo ve también el camarero (sin euros).
-- · admin_inventario_avisos(): negativos, bajos, merma > 3 % en el último recuento confirmado de cada ingrediente,
--   «Se vende sin restar stock» (productos cobrados en 14 días sin receta) e incidencias de INV4a.
-- =====================================================================

-- Consumo de cada ingrediente en los últimos 14 días y cuántas jornadas se abrió la caja.
CREATE OR REPLACE FUNCTION "public"."_inventario_cobertura"() RETURNS TABLE("insumo_id" integer, "consumo" numeric, "jornadas" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with desde as (
    select ((now() at time zone 'Europe/Madrid')::date - 13) d
  ), j as (
    select count(distinct a.jornada)::int n from public.caja_aperturas a, desde where a.jornada >= desde.d
  )
  select i.id, coalesce(-sum(s.cantidad), 0), (select n from j)
  from public.insumos i
  cross join desde
  left join public.stock_movimientos s
    on s.insumo_id = i.id and s.tipo in ('venta', 'devolucion')
   and s.efecto_at >= (desde.d::timestamp at time zone 'Europe/Madrid')
  where i.controlar_stock
  group by i.id;
$$;

-- Stock de cada ingrediente controlado: igual que en INV3, y además consumo por jornada, días que quedan y «Bajo».
CREATE OR REPLACE FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'nombre', i.nombre, 'categoria', i.categoria, 'proveedor', i.proveedor,
      'formato', i.formato, 'cantidad_formato', i.cantidad_formato, 'unidad_base', i.unidad_base,
      'ubicacion', i.ubicacion, 'tipo_articulo', i.tipo_articulo, 'activo', i.activo,
      'stock', x.stock,
      'contado', b.base_at is not null,
      'ultimo_recuento_at', b.base_at,
      'estado', case when x.stock < 0 then 'negativo' when b.base_at is null then 'sin_contar'
                     when d.dias is not null and d.dias < 5 then 'bajo' else 'bien' end,
      'movimientos', coalesce(m.n, 0),
      'ultimo_movimiento_at', m.ultimo,
      'jornadas', coalesce(c.jornadas, 0),
      'consumo_jornada', d.por_jornada,
      'dias', d.dias,
      'valor_centimos', case when p_admin
        then round(greatest(x.stock, 0) * i.precio_compra_sin_iva / i.cantidad_formato * 100)::bigint end)
    order by i.ubicacion nulls last, i.categoria nulls last, i.nombre), '[]'::jsonb)
  from public.insumos i
  left join lateral public._inventario_base(i.id, 'infinity'::timestamptz) b on true
  left join lateral (
    select count(*) n, max(s.efecto_at) ultimo,
           coalesce(sum(s.cantidad) filter (where s.efecto_at > coalesce(b.base_at, '-infinity'::timestamptz)), 0) despues
    from public.stock_movimientos s where s.insumo_id = i.id
  ) m on true
  left join public._inventario_cobertura() c on c.insumo_id = i.id
  cross join lateral (select coalesce(b.base, 0) + coalesce(m.despues, 0) as stock) x
  cross join lateral (
    select case when c.jornadas > 0 and c.consumo > 0 then round(c.consumo / c.jornadas, 3) end as por_jornada,
           case when c.jornadas >= 3 and c.consumo > 0 and x.stock >= 0 then round(x.stock / (c.consumo / c.jornadas), 1) end as dias
  ) d
  where i.controlar_stock and (p_insumo_id is null or i.id = p_insumo_id);
$$;

-- Avisos del panel (§9). Solo admin.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_avisos"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_stock jsonb;
  v_desde timestamptz := (((now() at time zone 'Europe/Madrid')::date - 13)::timestamp at time zone 'Europe/Madrid');
begin
  perform public._exigir_admin();
  v_stock := public._inventario_stock_json(true);
  return jsonb_build_object(
    'jornadas', coalesce((select (x->>'jornadas')::int from jsonb_array_elements(v_stock) x limit 1),
                         (select count(distinct a.jornada)::int from public.caja_aperturas a
                          where a.jornada >= (now() at time zone 'Europe/Madrid')::date - 13)),
    'negativos', coalesce((select jsonb_agg(x order by x->>'nombre') from jsonb_array_elements(v_stock) x where x->>'estado' = 'negativo'), '[]'::jsonb),
    'bajos', coalesce((select jsonb_agg(x order by (x->>'dias')::numeric, x->>'nombre') from jsonb_array_elements(v_stock) x where x->>'estado' = 'bajo'), '[]'::jsonb),
    -- Merma > 3 % en el último recuento confirmado de cada ingrediente controlado.
    'merma', coalesce((
      select jsonb_agg(v.j || jsonb_build_object('recuento_id', v.recuento_id, 'empezado_at', v.empezado_at)
                       order by (v.j->>'merma_pct')::numeric desc)
      from (
        select distinct on (l.insumo_id) r.id recuento_id, r.empezado_at, public._inventario_linea_json(r, l) j
        from public.recuento_lineas l
        join public.recuentos r on r.id = l.recuento_id
        join public.insumos i on i.id = l.insumo_id
        where r.estado = 'confirmado' and i.controlar_stock and l.contado is not null
        order by l.insumo_id, r.empezado_at desc
      ) v
      where coalesce((v.j->>'merma_pct')::numeric, 0) > 3
    ), '[]'::jsonb),
    -- Productos cobrados en los últimos 14 días que no tienen receta (o una promo con alguno sin receta).
    'sin_receta', coalesce((
      select jsonb_agg(jsonb_build_object('nombre', z.nombre, 'unidades', z.unidades, 'ultima', z.ultima) order by z.unidades desc, z.nombre)
      from (
        select coalesce(oi.nombre, '—') nombre, sum(coalesce(oi.cantidad, 1))::int unidades, max(sa.cobrado_at) ultima
        from public.order_items oi
        join public.sales sa on sa.id = oi.sale_id
        where sa.cobrado_at >= v_desde
          and ((oi.product_id is not null and not exists (select 1 from public.recetas re where re.product_id = oi.product_id))
               or (oi.promo_id is not null and exists (
                     select 1 from public.promotion_items pi
                     where pi.promo_id = oi.promo_id
                       and not exists (select 1 from public.recetas re where re.product_id = pi.product_id))))
        group by coalesce(oi.nombre, '—')
      ) z
    ), '[]'::jsonb),
    'incidencias', public.admin_inventario_incidencias(50));
end;
$$;

REVOKE ALL ON FUNCTION "public"."_inventario_cobertura"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_avisos"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_cobertura"() TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_avisos"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_inventario_avisos"() TO "service_role";
