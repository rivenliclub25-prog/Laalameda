-- TPV sin conexión, F4 (docs/operacion/SIN-CONEXION.md, «F4 hecha»).
--
-- Cobrar por separado UNA PARTE de una línea sin conexión («mis 2 cañas de las 3»). La operación
-- «cobrar» de la cola (pos_sincronizar → _pos_sinc_cobrar) acepta, además de líneas enteras
-- (item_ids), unidades sueltas:
--   partes: [{ item_id, cantidad, nuevo_id }]
-- Igual que pos_cobrar_parte con red: lo que se paga pasa a una línea nueva y la original se queda con
-- el resto. La línea nueva lleva el id que puso el ordenador (nuevo_id), para que el TPV la conozca sin
-- esperar al servidor. Lo que ya hacía con item_ids no cambia. Permisos: los mismos (función interna).

CREATE OR REPLACE FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_met   text := p_datos ->> 'metodo';
  v_pedid uuid[] := '{}';
  v_items uuid[];
  v_sale  uuid;
  v_id    uuid;
  v_nuevo uuid;
  v_cant  integer;
  v_desc  integer;
  e       jsonb;
  li      public.order_items%rowtype;
  o       public.orders%rowtype;
begin
  if v_met is null or v_met not in ('efectivo', 'tarjeta', 'otro') then raise exception 'METODO_INVALIDO'; end if;
  if jsonb_typeof(coalesce(p_datos -> 'item_ids', '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_datos -> 'partes', '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_datos -> 'item_ids', '[]'::jsonb)) + jsonb_array_length(coalesce(p_datos -> 'partes', '[]'::jsonb)) = 0 then
    raise exception 'OPERACION_INVALIDA' using detail = 'item_ids';
  end if;
  select coalesce(array_agg(public._pos_sinc_uuid(x)), '{}') into v_pedid
  from jsonb_array_elements_text(coalesce(p_datos -> 'item_ids', '[]'::jsonb)) x;

  select * into o from public.orders where id = public._pos_sinc_cuenta(public._pos_sinc_uuid(p_datos ->> 'order_id')) for update;
  if not found then raise exception 'CUENTA_NO_EXISTE'; end if;
  if o.origen = 'evento' then raise exception 'EVENTO_DESDE_PANEL'; end if;

  -- Unidades sueltas: se parte la línea (como pos_cobrar_parte), con el id del ordenador.
  for e in select x from jsonb_array_elements(coalesce(p_datos -> 'partes', '[]'::jsonb)) x loop
    v_id := public._pos_sinc_uuid(e ->> 'item_id');
    v_nuevo := public._pos_sinc_uuid(e ->> 'nuevo_id');
    v_cant := public._pos_cantidad(e);
    if exists (select 1 from public.order_items where id = v_nuevo) then
      v_pedid := v_pedid || v_nuevo; -- ya partida antes
      continue;
    end if;
    select * into li from public.order_items where id = v_id and order_id = o.id for update;
    if not found or li.estado not in ('aceptada', 'servida') or li.sale_id is not null then
      continue; -- no se puede cobrar: lo avisa la comprobación de abajo
    end if;
    if v_cant >= li.cantidad then
      v_pedid := v_pedid || li.id;
    else
      v_desc := case when li.descuento_centimos is null then null
                     else round(li.descuento_centimos::numeric * v_cant / li.cantidad)::integer end;
      update public.order_items
      set cantidad = li.cantidad - v_cant,
          descuento_centimos = case when v_desc is null then null else li.descuento_centimos - v_desc end
      where id = li.id;
      insert into public.order_items (id, order_id, product_id, promo_id, nombre, precio_unitario_centimos, tipo_linea, cantidad,
                                      notas, pedido_por, anadida_por, estado, descuento_centimos, created_at,
                                      ronda, pedido_por_nombre, mesa_a_mano, refresco_id, precio_carta_centimos, op_id)
      values (v_nuevo, li.order_id, li.product_id, li.promo_id, li.nombre, li.precio_unitario_centimos, li.tipo_linea, v_cant,
              li.notas, li.pedido_por, li.anadida_por, li.estado, v_desc, li.created_at,
              li.ronda, li.pedido_por_nombre, li.mesa_a_mano, li.refresco_id, li.precio_carta_centimos, li.op_id);
      v_pedid := v_pedid || v_nuevo;
    end if;
  end loop;

  select array_agg(id) into v_items
  from public.order_items
  where id = any (v_pedid) and order_id = o.id and estado in ('aceptada', 'servida') and sale_id is null;
  if v_items is null then raise exception 'CUENTA_YA_COBRADA'; end if;
  if cardinality(v_items) < jsonb_array_length(coalesce(p_datos -> 'item_ids', '[]'::jsonb)) + jsonb_array_length(coalesce(p_datos -> 'partes', '[]'::jsonb)) then
    perform public._pos_sinc_aviso('lineas_no_cobradas');
  end if;

  v_sale := public._pos_crear_venta_lineas(o, v_items, v_met, p_actor, p_op);
  if not public._pos_cuenta_pendiente(o.id) then
    update public.orders set estado = 'pagada' where id = o.id and estado = 'abierta';
  elsif coalesce((p_datos ->> 'entera')::boolean, false) then
    perform public._pos_sinc_aviso('quedan_lineas_sin_cobrar');
  end if;
  return public._pos_venta_json_sale(v_sale, false);
end;
$$;

REVOKE ALL ON FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM "authenticated";
GRANT ALL ON FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") TO "service_role";

-- ---------------------------------------------------------------------
-- «Añadir» que empezó con red y se cortó: el TPV lo repite por la cola con el MISMO id que usó con red
-- (pos_anadir_lineas lo apunta en pos_solicitudes). Si aquel envío sí llegó, no se añade otra vez.
-- Y al revés: lo que añade la cola queda apuntado, por si después llega también por el camino de siempre.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  o     public.orders%rowtype;
  v_req uuid;
begin
  o := public._pos_cuenta_abierta(public._pos_sinc_cuenta(public._pos_sinc_uuid(p_datos ->> 'order_id')));
  insert into public.pos_solicitudes (id) values (p_op)
  on conflict (id) do nothing
  returning id into v_req;
  if v_req is null then
    return jsonb_build_object('order_id', o.id, 'repetida', true, 'lineas', 0);
  end if;
  return jsonb_build_object('order_id', o.id, 'lineas', public._pos_sinc_lineas(o, p_datos -> 'items', 'aceptada', p_actor, p_op));
end;
$$;

REVOKE ALL ON FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM "authenticated";
GRANT ALL ON FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") TO "service_role";
