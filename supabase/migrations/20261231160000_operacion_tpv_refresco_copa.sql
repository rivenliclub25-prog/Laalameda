-- =====================================================================
-- Inventario INV9, parte 2: el TPV guarda el refresco de cada copa (docs/gestion/INVENTARIO.md, INV9)
--
-- · order_items.refresco_id: el refresco elegido (vacío = sola, o un producto que no pide refresco).
-- · Cada elemento del pedido puede llevar "refresco_id" (número, o null para «Sola»). Solo lo admite una copa que
--   pide refresco (REFRESCO_NO_ADMITIDO); tiene que existir y estar activo (REFRESCO_NO_EXISTE).
--   Una copa sin "refresco_id" se guarda como sola: un TPV sin recargar sigue cobrando.
-- · La línea se llama «Ron Barceló con Coca-Cola» y su precio suma el suplemento del refresco (0 € por defecto).
--   Las líneas se agrupan también por refresco: 2 con Coca-Cola y 1 con tónica son dos líneas.
-- · Se rehacen, copiadas tal cual y añadiendo solo el refresco: pos_venta_barra, pos_anadir_lineas y
--   _socio_pedir_ronda (20261108194540_base.sql), y pos_cobrar_parte (20261110150000_pago_por_separado.sql), que
--   ahora copia el refresco al partir una línea.
-- =====================================================================

ALTER TABLE "public"."order_items" ADD COLUMN IF NOT EXISTS "refresco_id" integer REFERENCES "public"."refrescos_copa"("id");
COMMENT ON COLUMN "public"."order_items"."refresco_id" IS 'Refresco elegido con la copa (INV9). Vacío: sola o no es copa.';

-- Refresco de una línea: comprueba que se puede y devuelve el nombre y el precio de la línea.
CREATE OR REPLACE FUNCTION "public"."_pos_refresco_linea"("p_product_id" integer, "p_refresco" "text",
    OUT "refresco_id" integer, OUT "nombre" "text", OUT "precio_centimos" integer)
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  p  public.products%rowtype;
  rc public.refrescos_copa%rowtype;
begin
  select * into p from public.products where id = p_product_id;
  nombre := p.nombre;
  precio_centimos := p.precio_centimos;
  if p_refresco is null or btrim(p_refresco) = '' then
    return;   -- sola, o un producto normal
  end if;
  if not p.pide_refresco then
    raise exception 'REFRESCO_NO_ADMITIDO' using detail = p.nombre;
  end if;
  if p_refresco !~ '^[0-9]{1,9}$' then raise exception 'REFRESCO_NO_EXISTE' using detail = p.nombre; end if;
  select * into rc from public.refrescos_copa where id = p_refresco::integer and activo;
  if not found then raise exception 'REFRESCO_NO_EXISTE' using detail = p.nombre; end if;
  refresco_id := rc.id;
  nombre := left(p.nombre || ' con ' || rc.nombre, 200);
  precio_centimos := p.precio_centimos + rc.suplemento_centimos;
end;
$$;


-- pos_venta_barra (venta rápida) --------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."pos_venta_barra"("p_items" "jsonb", "p_metodo" "text", "p_client_request_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  uid        uuid := auth.uid();
  o          public.orders%rowtype;
  v_order    uuid;
  r          record;
  e          jsonb;
  p          public.products%rowtype;
  rf       record;
begin
  if not public.is_camarero() then
    raise exception 'NO_ES_CAMARERO' using errcode = '42501';
  end if;
  if p_client_request_id is null then raise exception 'SOLICITUD_INVALIDA'; end if;
  if p_metodo is null or p_metodo not in ('efectivo', 'tarjeta', 'otro') then raise exception 'METODO_INVALIDO'; end if;

  -- ¿Ya se cobró este mismo intento? Entonces se devuelve esa venta.
  select id into v_order from public.orders where client_request_id = p_client_request_id;
  if found then return public._pos_venta_json(v_order, true); end if;

  perform public._pos_items_validos(p_items);

  insert into public.orders (origen, estado, abierta_por, jornada, client_request_id)
  values ('barra', 'pagada', uid, public._jornada_fecha(), p_client_request_id)
  on conflict (client_request_id) do nothing
  returning id into v_order;
  if v_order is null then
    select id into v_order from public.orders where client_request_id = p_client_request_id;
    return public._pos_venta_json(v_order, true);
  end if;

  -- Productos: se agrupan y el precio sale de la tabla products.
  for r in
    select x ->> 'product_id' as pid_txt, x ->> 'refresco_id' as rf_txt, sum(public._pos_cantidad(x)) as cantidad,
           bool_or(public._pos_cantidad(x) < 0) as cantidad_mala
    from jsonb_array_elements(p_items) x
    where x ? 'product_id'
    group by 1, 2
  loop
    if r.pid_txt is null or r.pid_txt !~ '^[0-9]{1,9}$' then raise exception 'PRODUCTO_NO_EXISTE'; end if;
    if r.cantidad_mala or r.cantidad < 1 or r.cantidad > 99 then raise exception 'CANTIDAD_INVALIDA'; end if;
    select * into p from public.products pr where pr.id = r.pid_txt::integer;
    if not found or not p.activo then
      raise exception 'PRODUCTO_NO_EXISTE' using detail = coalesce(p.nombre, '#' || r.pid_txt);
    end if;
    if not p.disponible then raise exception 'PRODUCTO_AGOTADO' using detail = p.nombre; end if;
    if p.precio_centimos is null then raise exception 'PRODUCTO_SIN_PRECIO' using detail = p.nombre; end if;
    select * into rf from public._pos_refresco_linea(p.id, r.rf_txt);

    insert into public.order_items (order_id, product_id, refresco_id, nombre, precio_unitario_centimos, tipo_linea, cantidad, anadida_por, estado)
    values (v_order, p.id, rf.refresco_id, rf.nombre, rf.precio_centimos, 'producto', r.cantidad, uid, 'servida');
  end loop;

  -- Promos: una línea por elemento (las de club, con su ticket).
  for e in select x from jsonb_array_elements(p_items) x where x ? 'promo_id' loop
    perform public._pos_linea_promo(v_order, e ->> 'promo_id', public._pos_cantidad(e), null,
                                    e ->> 'ticket_codigo', 'servida', uid, false, null, null);
  end loop;

  select * into o from public.orders where id = v_order;
  perform public._pos_crear_venta(o, p_metodo, uid);
  return public._pos_venta_json(v_order, false);
end;
$_$;

-- pos_anadir_lineas (añadir a una cuenta) -----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."pos_anadir_lineas"("p_order_id" "uuid", "p_items" "jsonb", "p_client_request_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  uid     uuid := public._pos_exigir_camarero();
  o       public.orders%rowtype;
  v_req   uuid;
  v_item  uuid;
  v_n     integer := 0;
  r       record;
  e       jsonb;
  p       public.products%rowtype;
  rf       record;
begin
  if p_client_request_id is null then raise exception 'SOLICITUD_INVALIDA'; end if;
  o := public._pos_cuenta_abierta(p_order_id);

  insert into public.pos_solicitudes (id) values (p_client_request_id)
  on conflict (id) do nothing
  returning id into v_req;
  if v_req is null then
    return jsonb_build_object('repetida', true, 'lineas', 0);
  end if;

  perform public._pos_items_validos(p_items);

  for r in
    select x ->> 'product_id' as pid_txt,
           x ->> 'refresco_id' as rf_txt,
           nullif(trim(coalesce(x ->> 'notas', '')), '') as notas,
           sum(public._pos_cantidad(x)) as cantidad,
           bool_or(public._pos_cantidad(x) < 0) as cantidad_mala
    from jsonb_array_elements(p_items) x
    where x ? 'product_id'
    group by 1, 2, 3
  loop
    if r.pid_txt is null or r.pid_txt !~ '^[0-9]{1,9}$' then raise exception 'PRODUCTO_NO_EXISTE'; end if;
    if r.cantidad_mala or r.cantidad < 1 or r.cantidad > 99 then raise exception 'CANTIDAD_INVALIDA'; end if;
    if r.notas is not null and length(r.notas) > 200 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
    select * into p from public.products pr where pr.id = r.pid_txt::integer;
    if not found or not p.activo then
      raise exception 'PRODUCTO_NO_EXISTE' using detail = coalesce(p.nombre, '#' || r.pid_txt);
    end if;
    if not p.disponible then raise exception 'PRODUCTO_AGOTADO' using detail = p.nombre; end if;
    if p.precio_centimos is null then raise exception 'PRODUCTO_SIN_PRECIO' using detail = p.nombre; end if;
    select * into rf from public._pos_refresco_linea(p.id, r.rf_txt);

    insert into public.order_items (order_id, product_id, refresco_id, nombre, precio_unitario_centimos, tipo_linea, cantidad, notas, anadida_por, estado)
    values (o.id, p.id, rf.refresco_id, rf.nombre, rf.precio_centimos, 'producto', r.cantidad, r.notas, uid, 'aceptada')
    returning id into v_item;

    insert into public.pos_events (order_id, item_id, tipo, actor, detalle)
    values (o.id, v_item, 'linea_anadida', uid,
            jsonb_build_object('producto', rf.nombre, 'cantidad', r.cantidad, 'precio_unitario_centimos', rf.precio_centimos, 'notas', r.notas));
    v_n := v_n + 1;
  end loop;

  for e in select x from jsonb_array_elements(p_items) x where x ? 'promo_id' loop
    perform public._pos_linea_promo(o.id, e ->> 'promo_id', public._pos_cantidad(e),
                                    nullif(trim(coalesce(e ->> 'notas', '')), ''),
                                    e ->> 'ticket_codigo', 'aceptada', uid, false, null, null);
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('repetida', false, 'lineas', v_n);
end;
$_$;

-- _socio_pedir_ronda (pedido del socio desde la mesa) -----------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."_socio_pedir_ronda"("p_mesa_id" "uuid", "p_items" "jsonb", "p_client_request_id" "uuid", "p_a_mano" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  max_rondas_pendientes constant integer := 2;    -- ← límites (se pueden cambiar)
  max_unidades_ronda    constant integer := 20;
  uid      uuid := auth.uid();
  m        public.mesas%rowtype;
  v_req    uuid;
  v_order  uuid;
  v_nombre text;
  v_total  integer := 0;
  v_n      integer := 0;
  v_item   uuid;
  r        record;
  e        jsonb;
  p        public.products%rowtype;
  rf       record;
begin
  if uid is null then raise exception 'NO_AUTENTICADO' using errcode = '42501'; end if;
  if p_client_request_id is null then raise exception 'SOLICITUD_INVALIDA'; end if;

  select * into m from public.mesas where id = p_mesa_id;
  if not found then raise exception 'MESA_NO_EXISTE'; end if;
  if not m.activa then raise exception 'MESA_INACTIVA'; end if;

  -- ¿Ya se envió esta misma ronda? (doble toque o reintento)
  insert into public.pos_solicitudes (id) values (p_client_request_id)
  on conflict (id) do nothing
  returning id into v_req;
  if v_req is null then
    return jsonb_build_object('repetida', true, 'ronda', p_client_request_id);
  end if;

  if p_items is not null and jsonb_typeof(p_items) = 'array' and jsonb_array_length(p_items) > max_unidades_ronda then
    raise exception 'RONDA_DEMASIADO_GRANDE';
  end if;
  perform public._pos_items_validos(p_items);
  if exists (select 1 from jsonb_array_elements(p_items) x where x ? 'ticket_codigo') then
    raise exception 'SOLICITUD_INVALIDA';   -- el socio no elige ticket: se usa el suyo
  end if;

  select coalesce(sum(greatest(public._pos_cantidad(x), 0)), 0) into v_total from jsonb_array_elements(p_items) x;
  if v_total > max_unidades_ronda then raise exception 'RONDA_DEMASIADO_GRANDE'; end if;

  if (select count(distinct oi.ronda)
      from public.order_items oi
      join public.orders o on o.id = oi.order_id
      where oi.pedido_por = uid and oi.estado = 'pendiente' and o.estado = 'abierta') >= max_rondas_pendientes then
    raise exception 'RONDAS_PENDIENTES_MAX';
  end if;

  -- Cuenta abierta de la mesa (se abre si no hay).
  select id into v_order from public.orders where mesa_id = m.id and estado = 'abierta';
  if not found then
    insert into public.orders (origen, estado, mesa_id, abierta_por, jornada)
    values ('mesa', 'abierta', m.id, uid, public._jornada_fecha())
    on conflict (mesa_id) where estado = 'abierta' do nothing
    returning id into v_order;
    if v_order is null then
      select id into v_order from public.orders where mesa_id = m.id and estado = 'abierta';
    else
      insert into public.pos_events (order_id, tipo, actor, detalle)
      values (v_order, 'abierta', uid, jsonb_build_object('mesa', m.nombre, 'origen', 'socio', 'mesa_a_mano', p_a_mano));
    end if;
  end if;
  perform 1 from public.orders where id = v_order for update;

  select nullif(split_part(trim(coalesce(pf.nombre, '')), ' ', 1), '') into v_nombre
  from public.profiles pf where pf.id = uid;

  for r in
    select x ->> 'product_id' as pid_txt,
           x ->> 'refresco_id' as rf_txt,
           nullif(trim(coalesce(x ->> 'notas', '')), '') as notas,
           sum(public._pos_cantidad(x)) as cantidad,
           bool_or(public._pos_cantidad(x) < 0) as cantidad_mala
    from jsonb_array_elements(p_items) x
    where x ? 'product_id'
    group by 1, 2, 3
  loop
    if r.pid_txt is null or r.pid_txt !~ '^[0-9]{1,9}$' then raise exception 'PRODUCTO_NO_EXISTE'; end if;
    if r.cantidad_mala or r.cantidad < 1 then raise exception 'CANTIDAD_INVALIDA'; end if;
    if r.notas is not null and length(r.notas) > 200 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
    select * into p from public.products pr where pr.id = r.pid_txt::integer;
    if not found or not p.activo then
      raise exception 'PRODUCTO_NO_EXISTE' using detail = coalesce(p.nombre, '#' || r.pid_txt);
    end if;
    if not p.disponible then raise exception 'PRODUCTO_AGOTADO' using detail = p.nombre; end if;
    if p.precio_centimos is null then raise exception 'PRODUCTO_SIN_PRECIO' using detail = p.nombre; end if;
    select * into rf from public._pos_refresco_linea(p.id, r.rf_txt);

    insert into public.order_items (order_id, product_id, refresco_id, nombre, precio_unitario_centimos, tipo_linea, cantidad, notas,
                                    pedido_por, pedido_por_nombre, anadida_por, estado, ronda)
    values (v_order, p.id, rf.refresco_id, rf.nombre, rf.precio_centimos, 'producto', r.cantidad, r.notas,
            uid, v_nombre, null, 'pendiente', p_client_request_id)
    returning id into v_item;

    insert into public.pos_events (order_id, item_id, tipo, actor, detalle)
    values (v_order, v_item, 'linea_anadida', uid,
            jsonb_build_object('producto', rf.nombre, 'cantidad', r.cantidad, 'notas', r.notas, 'origen', 'socio',
                               'ronda', p_client_request_id));
    v_n := v_n + 1;
  end loop;

  for e in select x from jsonb_array_elements(p_items) x where x ? 'promo_id' loop
    perform public._pos_linea_promo(v_order, e ->> 'promo_id', public._pos_cantidad(e),
                                    nullif(trim(coalesce(e ->> 'notas', '')), ''),
                                    null, 'pendiente', uid, true, v_nombre, p_client_request_id);
    v_n := v_n + 1;
  end loop;

  -- Mesa elegida a mano (sin QR): el camarero lo ve para comprobar que el socio está ahí.
  if p_a_mano then
    update public.order_items set mesa_a_mano = true where order_id = v_order and ronda = p_client_request_id;
  end if;

  return jsonb_build_object('repetida', false, 'ronda', p_client_request_id, 'lineas', v_n, 'mesa', m.nombre);
end;
$_$;

-- pos_cobrar_parte (cobrar por separado) ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."pos_cobrar_parte"("p_order_id" "uuid", "p_items" "jsonb", "p_metodo" "text", "p_client_request_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid       uuid := public._pos_exigir_camarero();
  o         public.orders%rowtype;
  li        public.order_items%rowtype;
  e         jsonb;
  v_id      uuid;
  v_cant    integer;
  v_desc    integer;
  v_nuevo   uuid;
  v_items   uuid[] := '{}';
  v_sale    uuid;
begin
  if p_client_request_id is null then raise exception 'SOLICITUD_INVALIDA'; end if;
  if p_metodo is null or p_metodo not in ('efectivo', 'tarjeta', 'otro') then raise exception 'METODO_INVALIDO'; end if;

  -- ¿Ya se cobró este mismo intento? (doble toque o reintento)
  select id into v_sale from public.sales where client_request_id = p_client_request_id;
  if found then return public._pos_venta_json_sale(v_sale, true); end if;

  o := public._pos_cuenta_abierta(p_order_id);   -- bloquea la cuenta (otro camarero espera)
  -- Repetido mientras se esperaba el bloqueo.
  select id into v_sale from public.sales where client_request_id = p_client_request_id;
  if found then return public._pos_venta_json_sale(v_sale, true); end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'VENTA_VACIA';
  end if;
  if (select count(distinct x ->> 'item_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'LINEA_REPETIDA';
  end if;

  for e in select x from jsonb_array_elements(p_items) x loop
    begin
      v_id := (e ->> 'item_id')::uuid;
    exception when others then
      raise exception 'LINEA_NO_EXISTE';
    end;
    v_cant := public._pos_cantidad(e);

    select * into li from public.order_items where id = v_id and order_id = o.id for update;
    if not found then raise exception 'LINEA_NO_EXISTE'; end if;
    if li.estado not in ('aceptada', 'servida') then raise exception 'LINEA_NO_COBRABLE' using detail = li.nombre; end if;
    if li.sale_id is not null then raise exception 'LINEA_YA_PAGADA' using detail = li.nombre; end if;
    if v_cant < 1 or v_cant > li.cantidad then raise exception 'CANTIDAD_INVALIDA' using detail = li.nombre; end if;

    if v_cant = li.cantidad then
      v_items := v_items || li.id;
    else
      -- Se parte la línea: lo que se paga ahora pasa a una línea nueva.
      v_desc := case when li.descuento_centimos is null then null
                     else round(li.descuento_centimos::numeric * v_cant / li.cantidad)::integer end;
      update public.order_items
      set cantidad = li.cantidad - v_cant,
          descuento_centimos = case when v_desc is null then null else li.descuento_centimos - v_desc end
      where id = li.id;
      insert into public.order_items (order_id, product_id, promo_id, nombre, precio_unitario_centimos, tipo_linea, cantidad,
                                      notas, pedido_por, anadida_por, estado, descuento_centimos, created_at,
                                      ronda, pedido_por_nombre, mesa_a_mano, refresco_id)
      values (li.order_id, li.product_id, li.promo_id, li.nombre, li.precio_unitario_centimos, li.tipo_linea, v_cant,
              li.notas, li.pedido_por, li.anadida_por, li.estado, v_desc, li.created_at,
              li.ronda, li.pedido_por_nombre, li.mesa_a_mano, li.refresco_id)
      returning id into v_nuevo;
      v_items := v_items || v_nuevo;
    end if;
  end loop;

  begin
    v_sale := public._pos_crear_venta_lineas(o, v_items, p_metodo, uid, p_client_request_id);
  exception when unique_violation then
    -- Otro envío con el mismo id se cobró a la vez: se devuelve ese.
    select id into v_sale from public.sales where client_request_id = p_client_request_id;
    return public._pos_venta_json_sale(v_sale, true);
  end;

  if not public._pos_cuenta_pendiente(o.id) then
    update public.orders set estado = 'pagada' where id = o.id;
  end if;
  return public._pos_venta_json_sale(v_sale, false);
end;
$$;

REVOKE ALL ON FUNCTION "public"."_pos_refresco_linea"("p_product_id" integer, "p_refresco" "text") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_pos_refresco_linea"("p_product_id" integer, "p_refresco" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."pos_venta_barra"("p_items" "jsonb", "p_metodo" "text", "p_client_request_id" "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."pos_venta_barra"("p_items" "jsonb", "p_metodo" "text", "p_client_request_id" "uuid") TO "authenticated", "service_role";
REVOKE ALL ON FUNCTION "public"."pos_anadir_lineas"("p_order_id" "uuid", "p_items" "jsonb", "p_client_request_id" "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."pos_anadir_lineas"("p_order_id" "uuid", "p_items" "jsonb", "p_client_request_id" "uuid") TO "authenticated", "service_role";
REVOKE ALL ON FUNCTION "public"."_socio_pedir_ronda"("p_mesa_id" "uuid", "p_items" "jsonb", "p_client_request_id" "uuid", "p_a_mano" boolean) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_socio_pedir_ronda"("p_mesa_id" "uuid", "p_items" "jsonb", "p_client_request_id" "uuid", "p_a_mano" boolean) TO "service_role";
REVOKE ALL ON FUNCTION "public"."pos_cobrar_parte"("p_order_id" "uuid", "p_items" "jsonb", "p_metodo" "text", "p_client_request_id" "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."pos_cobrar_parte"("p_order_id" "uuid", "p_items" "jsonb", "p_metodo" "text", "p_client_request_id" "uuid") TO "authenticated", "service_role";
