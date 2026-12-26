-- =====================================================================
-- Gastos: marca «Con entrada / Sin entrada» en las facturas de mercancía (Inventario INV5a, INVENTARIO.md §5)
--
-- · Registrar una factura no suma stock: la mercancía entra cuando se recibe (Inventario → Entrada con factura).
-- · _gasto_json añade:
--     es_mercancia  la factura tiene alguna línea de una categoría de tipo «Mercancía» (y no es una nómina)
--     entradas      cuántas entradas de mercancía activas la usan
--   Así Gastos enseña la marca y el filtro sin importar nada del módulo de Inventario (la unión es la base de datos).
-- · Lo demás de _gasto_json queda igual que en 20261203120000_gestion_gastos_personal.sql.
-- =====================================================================

CREATE OR REPLACE FUNCTION "public"."_gasto_json"("p_id" "uuid", "p_eventos" boolean) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select to_jsonb(g) || jsonb_build_object(
    'proveedor', coalesce(p.nombre, pe.nombre),
    'proveedor_documento', p.documento_identidad,
    'personal_nombre', pe.nombre,
    'creado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = g.creado_por),
    'caja_jornada', (select m.jornada from public.caja_movimientos m where m.id = g.caja_movimiento_id),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object(
                'id', l.id, 'categoria_id', l.categoria_id, 'categoria', c.nombre, 'tipo_id', c.tipo_id, 'fijo', c.fijo,
                'zona', l.zona, 'descripcion', l.descripcion, 'importe_centimos', l.importe_centimos, 'horas', l.horas) order by l.orden)
              from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
              where l.gasto_id = g.id), '[]'::jsonb),
    'archivos', coalesce((select jsonb_agg(jsonb_build_object('ruta', a.ruta, 'tipo', a.tipo, 'bytes', a.bytes) order by a.orden)
              from public.gasto_archivos a where a.gasto_id = g.id), '[]'::jsonb),
    'eventos', case when p_eventos then coalesce((select jsonb_agg(jsonb_build_object(
                'tipo', e.tipo, 'at', e.at, 'detalle', e.detalle,
                'actor_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = e.actor)) order by e.at)
              from public.gasto_eventos e where e.gasto_id = g.id), '[]'::jsonb) else null end,
    'es_mercancia', g.documento <> 'nomina' and exists (
                select 1 from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
                where l.gasto_id = g.id and c.tipo_id = 'mercancia'),
    'entradas', (select count(*) from public.entradas_mercancia en where en.gasto_id = g.id and en.estado = 'activa'))
  from public.gastos g
  left join public.proveedores p on p.id = g.proveedor_id
  left join public.personal pe on pe.id = g.personal_id
  where g.id = p_id;
$$;

REVOKE ALL ON FUNCTION "public"."_gasto_json"("p_id" "uuid", "p_eventos" boolean) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_gasto_json"("p_id" "uuid", "p_eventos" boolean) TO "service_role";
