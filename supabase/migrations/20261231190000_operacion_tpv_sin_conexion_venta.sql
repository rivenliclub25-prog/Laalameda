-- TPV sin conexión, F3 (docs/operacion/SIN-CONEXION.md, «F3 hecha»).
--
-- Venta rápida que empezó con red y se cortó a mitad: el TPV la guarda en la cola con el MISMO id
-- que usó al cobrar (pos_venta_barra, p_client_request_id). Si aquel cobro sí llegó al servidor, la
-- cuenta ya existe con ese client_request_id: se devuelve esa venta (repetida) en vez de intentar
-- crear otra (que chocaría con la restricción única y quedaría «por revisar»).
-- Solo cambia _pos_sinc_venta_rapida (interna, la llama pos_sincronizar). Permisos: los mismos.

CREATE OR REPLACE FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_order uuid := public._pos_sinc_uuid(p_datos ->> 'order_id');
  v_met   text := p_datos ->> 'metodo';
  v_prev  uuid;
  o       public.orders%rowtype;
begin
  if v_met is null or v_met not in ('efectivo', 'tarjeta', 'otro') then raise exception 'METODO_INVALIDO'; end if;
  if exists (select 1 from public.orders where id = v_order) then return public._pos_venta_json(v_order, true); end if;
  -- El mismo cobro ya llegó por el camino de siempre (con red) antes de cortarse.
  select id into v_prev from public.orders where client_request_id = p_op;
  if v_prev is not null then return public._pos_venta_json(v_prev, true); end if;

  insert into public.orders (id, origen, estado, abierta_por, jornada, client_request_id)
  values (v_order, 'barra', 'pagada', p_actor, public._jornada_fecha(), p_op)
  returning * into o;
  perform public._pos_sinc_lineas(o, p_datos -> 'items', 'servida', p_actor, p_op);
  perform public._pos_crear_venta(o, v_met, p_actor);
  return public._pos_venta_json(v_order, false);
end;
$$;

REVOKE ALL ON FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM "authenticated";
GRANT ALL ON FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") TO "service_role";
