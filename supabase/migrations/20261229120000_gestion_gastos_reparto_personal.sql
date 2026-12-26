-- =====================================================================
-- Gastos: el camarero también reparte (Inventario INV5b, decisión del dueño)
--
-- · gastos_por_repartir(): las facturas «Por repartir» para el personal. Al camarero solo le salen las que paga el bar
--   (no Respaldo) y que no son nóminas; el admin las ve todas.
-- · repartir_gasto(p_id, p_lineas): reparte con la misma comprobación de líneas que admin_repartir_gasto
--   (_gasto_guardar_lineas: tienen que sumar el total). El camarero solo reparte lo que está «Por repartir», del bar,
--   sin nóminas, sin zona Personal y sin categorías solo de admin. Cambiar un reparto ya hecho sigue siendo del admin.
-- · admin_repartir_gasto no cambia. Se añade, no se quita nada.
-- =====================================================================

CREATE OR REPLACE FUNCTION "public"."gastos_por_repartir"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_admin boolean;
begin
  perform public._pos_exigir_personal();
  v_admin := public.is_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', g.id, 'documento', g.documento, 'fecha', g.fecha, 'numero', g.numero, 'proveedor', p.nombre,
        'total_centimos', g.total_centimos, 'iva_centimos', g.iva_centimos, 'origen', g.origen, 'creado_at', g.creado_at,
        'creado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = g.creado_por),
        'lineas', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', l.id, 'categoria_id', l.categoria_id, 'categoria', c.nombre, 'tipo_id', c.tipo_id,
                    'zona', l.zona, 'descripcion', l.descripcion, 'importe_centimos', l.importe_centimos) order by l.orden)
                  from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
                  where l.gasto_id = g.id), '[]'::jsonb))
      order by g.fecha desc, g.creado_at desc)
    from (select * from public.gastos x
          where x.estado = 'por_repartir' and x.documento <> 'nomina' and (v_admin or x.origen = 'bar')
          order by x.fecha desc, x.creado_at desc limit 100) g
    left join public.proveedores p on p.id = g.proveedor_id
  ), '[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid     uuid := public._pos_exigir_personal();
  v_admin boolean := public.is_admin();
  g       public.gastos%rowtype;
begin
  select * into g from public.gastos where id = p_id for update;
  if g.id is null then raise exception 'GASTO_NO_EXISTE'; end if;
  if g.estado = 'anulado' then raise exception 'GASTO_ANULADO'; end if;
  if not v_admin and (g.estado <> 'por_repartir' or g.origen <> 'bar' or g.documento = 'nomina') then
    raise exception 'GASTO_SOLO_ADMIN';
  end if;

  perform public._gasto_guardar_lineas(p_id, p_lineas, g.total_centimos, v_admin, true);
  update public.gastos set estado = 'completo', actualizado_at = now() where id = p_id;
  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle) values (p_id, 'repartido', uid, p_lineas);
  perform public._gasto_validar(p_id);
  return jsonb_build_object('id', p_id, 'estado', 'completo');
end;
$$;

REVOKE ALL ON FUNCTION "public"."gastos_por_repartir"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."gastos_por_repartir"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."gastos_por_repartir"() TO "service_role";
GRANT ALL ON FUNCTION "public"."repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") TO "service_role";
