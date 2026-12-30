-- TPV sin conexión, F2 (docs/operacion/SIN-CONEXION.md, §7): la base de datos acepta operaciones atrasadas.
--
-- Una sola puerta, pos_sincronizar(p_operacion): recibe una operación de la cola del TPV (con su id, hora
-- real y quién la hizo) y la aplica con LA HORA Y LA JORNADA DE ESA OPERACIÓN. Repetirla no hace nada.
-- Si falla por una regla del negocio, no se pierde: queda «por revisar» en pos_operaciones.
--
-- Se añade antes de quitar: las funciones del TPV publicado (pos_venta_barra, pos_anadir_lineas, cobrar…)
-- no cambian. Lo único que tocan de aquí es _pos_ahora(), que fuera de la sincronización es now().

-- ---------------------------------------------------------------------
-- 1. La hora de la operación
-- ---------------------------------------------------------------------

-- Fuera de pos_sincronizar devuelve now(). Dentro, la hora real de la operación (transacción local).
CREATE OR REPLACE FUNCTION "public"."_pos_ahora"() RETURNS timestamp with time zone
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select coalesce(nullif(current_setting('alameda.hecho_at', true), '')::timestamptz, now());
$$;

REVOKE ALL ON FUNCTION "public"."_pos_ahora"() FROM PUBLIC, "anon", "authenticated";
-- Es el valor por defecto de varias columnas: quien inserta tiene que poder llamarla. Solo devuelve una hora.
GRANT EXECUTE ON FUNCTION "public"."_pos_ahora"() TO "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_pos_ahora"() TO "service_role";

-- La jornada: igual que siempre, pero «ahora» es la hora de la operación cuando se sincroniza.
-- (Quien pasa una hora concreta la recibe tal cual; el valor por defecto now() es «ahora».)
CREATE OR REPLACE FUNCTION "public"."_jornada_fecha"("p_at" timestamp with time zone DEFAULT "now"()) RETURNS "date"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select ((case when p_at = now() then public._pos_ahora() else p_at end at time zone 'Europe/Madrid')
          - case when s.hora_cierre < time '12:00' then s.hora_cierre - time '00:00' else interval '0' end
         )::date
  from public.app_settings s
  where s.id;
$$;

-- Las horas que pone la base de datos al crear cuentas, líneas, cobros, aperturas y el registro.
ALTER TABLE "public"."sales" ALTER COLUMN "cobrado_at" SET DEFAULT "public"."_pos_ahora"();
ALTER TABLE "public"."orders" ALTER COLUMN "created_at" SET DEFAULT "public"."_pos_ahora"();
ALTER TABLE "public"."order_items" ALTER COLUMN "created_at" SET DEFAULT "public"."_pos_ahora"();
ALTER TABLE "public"."pos_events" ALTER COLUMN "at" SET DEFAULT "public"."_pos_ahora"();
ALTER TABLE "public"."caja_aperturas" ALTER COLUMN "abierta_at" SET DEFAULT "public"."_pos_ahora"();

-- ¿Estamos dentro de pos_sincronizar?
CREATE OR REPLACE FUNCTION "public"."_pos_sincronizando"() RETURNS boolean
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select coalesce(current_setting('alameda.sinc', true), '') = '1';
$$;

-- Apunta un aviso de la operación que se está sincronizando (sale en «Por revisar»).
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_aviso"("p_aviso" "text") RETURNS "void"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v text := coalesce(current_setting('alameda.avisos', true), '');
begin
  if not public._pos_sincronizando() then return; end if;
  if position(p_aviso in v) = 0 then
    perform set_config('alameda.avisos', case when v = '' then p_aviso else v || '|' || p_aviso end, true);
  end if;
end;
$$;

REVOKE ALL ON FUNCTION "public"."_pos_sincronizando"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_aviso"("p_aviso" "text") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_pos_sincronizando"() TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_aviso"("p_aviso" "text") TO "service_role";

-- La caja (C-D1): igual que siempre, pero lo que ya se cobró sin conexión no se bloquea (SC-D1 y la
-- decisión de F2: una venta de una jornada sin caja se registra igual y queda para revisar).
CREATE OR REPLACE FUNCTION "public"."_caja_exigir_abierta"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if tg_table_name = 'orders' then
    -- Solo las cuentas que abre el personal: los pedidos de socios desde la mesa entran igual,
    -- y las cuentas de evento se crean al confirmar el evento en el panel.
    if new.origen = 'evento' or not (public.is_camarero() or public.is_admin()) then return new; end if;
  end if;
  if not exists (select 1 from public.caja_aperturas where jornada = public._jornada_fecha()) then
    if public._pos_sincronizando() then
      perform public._pos_sinc_aviso('sin_caja');
      return new;
    end if;
    raise exception 'CAJA_NO_ABIERTA';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Tablas
-- ---------------------------------------------------------------------

-- Cada operación que llega de la cola del TPV. Con ella, repetir una operación no hace nada, y lo que no se
-- pudo aplicar queda guardado para el admin. Desde la web solo se lee por las funciones de abajo.
CREATE TABLE IF NOT EXISTS "public"."pos_operaciones" (
    "id" "uuid" NOT NULL PRIMARY KEY,                                   -- lo pone el TPV
    "tipo" "text" NOT NULL CHECK ("tipo" = ANY (ARRAY['abrir_caja', 'venta_rapida', 'abrir_cuenta', 'anadir', 'anular', 'servir', 'cuenta_impresa', 'cobrar'])),
    "datos" "jsonb" NOT NULL,
    "mostrado" "jsonb",                                                  -- lo que vio el camarero (nombres y precios)
    "hecha_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "enviada_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "hecha_at" timestamp with time zone NOT NULL,                       -- la que dijo el ordenador
    "aplicada_at" timestamp with time zone NOT NULL,                    -- la usada (la de llegada si era sospechosa)
    "llegada_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "jornada" "date",
    "estado" "text" NOT NULL CHECK ("estado" = ANY (ARRAY['aplicada', 'por_revisar'])),
    "avisos" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "resultado" "jsonb",
    "motivo" "text",
    "revisada_at" timestamp with time zone,
    "revisada_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "nota_revision" "text" CHECK ("nota_revision" IS NULL OR "length"("nota_revision") <= 500)
);

CREATE INDEX IF NOT EXISTS "pos_operaciones_revisar_idx" ON "public"."pos_operaciones" ("llegada_at" DESC)
  WHERE "revisada_at" IS NULL AND ("estado" = 'por_revisar' OR "avisos" <> '{}'::"text"[]);
CREATE INDEX IF NOT EXISTS "pos_operaciones_jornada_idx" ON "public"."pos_operaciones" ("jornada");

ALTER TABLE "public"."pos_operaciones" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."pos_operaciones" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."pos_operaciones" TO "service_role";

-- Si el TPV abrió sin conexión una mesa que en el servidor ya tenía cuenta (p. ej. la abrió un socio), su
-- id local apunta a la cuenta que había (SC-D10). Las operaciones que vienen detrás usan esa.
CREATE TABLE IF NOT EXISTS "public"."pos_cuentas_alias" (
    "local_id" "uuid" NOT NULL PRIMARY KEY,
    "order_id" "uuid" NOT NULL REFERENCES "public"."orders"("id") ON DELETE CASCADE,
    "creado_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

ALTER TABLE "public"."pos_cuentas_alias" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."pos_cuentas_alias" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."pos_cuentas_alias" TO "service_role";

-- Precio de la carta al llegar, solo si el camarero cobró otro (SC-D4), y la operación que creó la línea.
ALTER TABLE "public"."order_items" ADD COLUMN IF NOT EXISTS "precio_carta_centimos" integer CHECK ("precio_carta_centimos" IS NULL OR "precio_carta_centimos" >= 0);
ALTER TABLE "public"."order_items" ADD COLUMN IF NOT EXISTS "op_id" "uuid";

-- ---------------------------------------------------------------------
-- 3. Ayudantes de la sincronización
-- ---------------------------------------------------------------------

-- La cuenta de verdad de un id del TPV (la misma, o la que ya había en la mesa).
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_cuenta"("p_id" "uuid") RETURNS "uuid"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce((select a.order_id from public.pos_cuentas_alias a where a.local_id = p_id), p_id);
$$;

-- Un uuid de los datos, o error.
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_uuid"("p_valor" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
begin
  if p_valor is null or p_valor !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'OPERACION_INVALIDA' using detail = coalesce(p_valor, 'sin id');
  end if;
  return p_valor::uuid;
end;
$$;

-- Crea las líneas tal como las tenía el TPV: con su id, sin agrupar y con el precio que vio el camarero.
-- Lo que ya existe (mismo id) no se vuelve a crear. Solo productos y promos sin ticket del club.
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_lineas"("p_order" "public"."orders", "p_items" "jsonb", "p_estado" "text", "p_actor" "uuid", "p_op" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  x        jsonb;
  v_id     uuid;
  v_n      integer := 0;
  v_cant   integer;
  v_notas  text;
  v_precio integer;
  v_carta  integer;
  v_nombre text;
  v_desc   integer;
  p        public.products%rowtype;
  pr       public.promotions%rowtype;
  rf       record;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'VENTA_VACIA';
  end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'CANTIDAD_INVALIDA'; end if;

  for x in select e from jsonb_array_elements(p_items) e loop
    if jsonb_typeof(x) <> 'object' or (x ? 'product_id') = (x ? 'promo_id') then raise exception 'PRODUCTO_NO_EXISTE'; end if;
    v_id := public._pos_sinc_uuid(x ->> 'id');
    if exists (select 1 from public.order_items where id = v_id) then continue; end if;

    v_cant := public._pos_cantidad(x);
    if v_cant < 1 or v_cant > 99 then raise exception 'CANTIDAD_INVALIDA'; end if;
    v_notas := nullif(trim(coalesce(x ->> 'notas', '')), '');
    if v_notas is not null and length(v_notas) > 200 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
    if x ? 'precio_centimos' and (x ->> 'precio_centimos') !~ '^[0-9]{1,7}$' then raise exception 'IMPORTE_INVALIDO'; end if;
    v_precio := (x ->> 'precio_centimos')::integer;

    if x ? 'product_id' then
      if (x ->> 'product_id') !~ '^[0-9]{1,9}$' then raise exception 'PRODUCTO_NO_EXISTE'; end if;
      select * into p from public.products pr2 where pr2.id = (x ->> 'product_id')::integer;
      if not found then raise exception 'PRODUCTO_NO_EXISTE' using detail = '#' || (x ->> 'product_id'); end if;
      -- Agotado o desactivado durante el corte: ya se sirvió, se registra igual y se avisa (SC-D4).
      if not p.activo or not p.disponible then perform public._pos_sinc_aviso('producto_no_disponible'); end if;
      select * into rf from public._pos_refresco_linea(p.id, x ->> 'refresco_id');
      v_carta := rf.precio_centimos;
      if v_precio is null and v_carta is null then raise exception 'PRODUCTO_SIN_PRECIO' using detail = p.nombre; end if;
      v_precio := coalesce(v_precio, v_carta);
      if v_carta is distinct from v_precio then perform public._pos_sinc_aviso('precio_distinto'); end if;

      insert into public.order_items (id, order_id, product_id, refresco_id, nombre, precio_unitario_centimos, precio_carta_centimos,
                                      tipo_linea, cantidad, notas, anadida_por, estado, op_id)
      values (v_id, p_order.id, p.id, rf.refresco_id, rf.nombre, v_precio,
              case when v_carta is distinct from v_precio then v_carta end,
              'producto', v_cant, v_notas, p_actor, p_estado, p_op);
      v_nombre := rf.nombre;
    else
      select * into pr from public.promotions where id = x ->> 'promo_id';
      if not found then raise exception 'PROMO_NO_EXISTE' using detail = coalesce(x ->> 'promo_id', '?'); end if;
      -- Las del club necesitan canjear un ticket: sin conexión no se pueden vender.
      if pr.solo_club then raise exception 'PROMO_CLUB_SIN_CONEXION' using detail = pr.nombre; end if;
      if not pr.activa then perform public._pos_sinc_aviso('producto_no_disponible'); end if;
      v_carta := pr.precio_centimos;
      if v_precio is null and v_carta is null then raise exception 'PROMO_SIN_PRECIO' using detail = pr.nombre; end if;
      v_precio := coalesce(v_precio, v_carta);
      if v_carta is distinct from v_precio then perform public._pos_sinc_aviso('precio_distinto'); end if;
      v_desc := public._promo_descuento_unidad(pr.id, v_precio);

      insert into public.order_items (id, order_id, promo_id, nombre, precio_unitario_centimos, precio_carta_centimos,
                                      tipo_linea, cantidad, notas, anadida_por, estado, descuento_centimos, op_id)
      values (v_id, p_order.id, pr.id, pr.nombre, v_precio,
              case when v_carta is distinct from v_precio then v_carta end,
              pr.tipo, v_cant, v_notas, p_actor, p_estado, v_desc * v_cant, p_op);
      v_nombre := pr.nombre;
    end if;

    insert into public.pos_events (order_id, item_id, tipo, actor, detalle)
    values (p_order.id, v_id, 'linea_anadida', p_actor, jsonb_strip_nulls(jsonb_build_object(
      'producto', v_nombre, 'cantidad', v_cant, 'precio_unitario_centimos', v_precio,
      'precio_carta_centimos', case when v_carta is distinct from v_precio then v_carta end,
      'notas', v_notas, 'origen', 'sin_conexion')));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$_$;

-- abrir_caja: la apertura de la jornada de la operación (SC-D1). Si ya estaba iniciada, se queda la que había.
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_abrir_caja"("p_datos" "jsonb", "p_actor" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  j       date := public._jornada_fecha();
  v_notas text := nullif(btrim(coalesce(p_datos ->> 'notas', '')), '');
begin
  if (p_datos ->> 'efectivo_centimos') is null or (p_datos ->> 'efectivo_centimos') !~ '^[0-9]{1,7}$' then
    raise exception 'IMPORTE_INVALIDO';
  end if;
  perform pg_advisory_xact_lock(hashtext('caja_apertura'), (j - date '2000-01-01'));
  if exists (select 1 from public.caja_aperturas where jornada = j) then
    perform public._pos_sinc_aviso('caja_ya_iniciada');
    return public.pos_estado_caja(j);
  end if;
  -- Sin conexión no se ve el fondo del último cierre: si no coincide, la nota lo explica (C-D7).
  perform public.pos_abrir_caja((p_datos ->> 'efectivo_centimos')::integer,
                                case when jsonb_typeof(p_datos -> 'desglose') = 'object' then p_datos -> 'desglose' end,
                                coalesce(v_notas, 'Iniciada sin conexión'));
  update public.caja_aperturas set abierta_por = p_actor where jornada = j and version = 1;
  return public.pos_estado_caja(j);
end;
$_$;

-- venta_rapida: la cuenta nace con el id del TPV, ya pagada, con sus líneas servidas y su venta.
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_order uuid := public._pos_sinc_uuid(p_datos ->> 'order_id');
  v_met   text := p_datos ->> 'metodo';
  o       public.orders%rowtype;
begin
  if v_met is null or v_met not in ('efectivo', 'tarjeta', 'otro') then raise exception 'METODO_INVALIDO'; end if;
  if exists (select 1 from public.orders where id = v_order) then return public._pos_venta_json(v_order, true); end if;

  insert into public.orders (id, origen, estado, abierta_por, jornada, client_request_id)
  values (v_order, 'barra', 'pagada', p_actor, public._jornada_fecha(), p_op)
  returning * into o;
  perform public._pos_sinc_lineas(o, p_datos -> 'items', 'servida', p_actor, p_op);
  perform public._pos_crear_venta(o, v_met, p_actor);
  return public._pos_venta_json(v_order, false);
end;
$$;

-- abrir_cuenta: mesa o puesto de barra con el id del TPV. Si la mesa ya tenía cuenta, se usa esa (SC-D10).
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_abrir_cuenta"("p_datos" "jsonb", "p_actor" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_local uuid := public._pos_sinc_uuid(p_datos ->> 'order_id');
  v_mesa  uuid := public._pos_sinc_uuid(p_datos ->> 'mesa_id');
  m       public.mesas%rowtype;
  v_order uuid;
begin
  v_order := public._pos_sinc_cuenta(v_local);
  if exists (select 1 from public.orders where id = v_order) then return jsonb_build_object('order_id', v_order); end if;

  select * into m from public.mesas where id = v_mesa;
  if not found then raise exception 'MESA_NO_EXISTE'; end if;
  if not m.activa then perform public._pos_sinc_aviso('mesa_inactiva'); end if;

  insert into public.orders (id, origen, estado, mesa_id, abierta_por, jornada)
  values (v_local, 'mesa', 'abierta', m.id, p_actor, public._jornada_fecha())
  on conflict (mesa_id) where estado = 'abierta' do nothing
  returning id into v_order;

  if v_order is null then
    -- Ya había una cuenta abierta en esa mesa: las operaciones del TPV irán a ella.
    select id into v_order from public.orders where mesa_id = m.id and estado = 'abierta';
    insert into public.pos_cuentas_alias (local_id, order_id) values (v_local, v_order) on conflict do nothing;
    perform public._pos_sinc_aviso('mesa_ya_abierta');
    return jsonb_build_object('order_id', v_order);
  end if;

  insert into public.pos_events (order_id, tipo, actor, detalle)
  values (v_order, 'abierta', p_actor, jsonb_build_object('mesa', m.nombre, 'origen', 'sin_conexion'));
  return jsonb_build_object('order_id', v_order);
end;
$$;

-- anadir: líneas a una cuenta abierta (aceptadas, como las que añade el camarero).
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  o public.orders%rowtype;
begin
  o := public._pos_cuenta_abierta(public._pos_sinc_cuenta(public._pos_sinc_uuid(p_datos ->> 'order_id')));
  return jsonb_build_object('order_id', o.id, 'lineas', public._pos_sinc_lineas(o, p_datos -> 'items', 'aceptada', p_actor, p_op));
end;
$$;

-- anular: igual que pos_anular_linea, a nombre de quien la anuló. Si ya estaba anulada, no hace nada.
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_anular"("p_datos" "jsonb", "p_actor" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_id     uuid := public._pos_sinc_uuid(p_datos ->> 'item_id');
  v_motivo text := nullif(trim(coalesce(p_datos ->> 'motivo', '')), '');
  li       public.order_items%rowtype;
begin
  if v_motivo is null then raise exception 'MOTIVO_OBLIGATORIO'; end if;
  select * into li from public.order_items where id = v_id;
  if not found then raise exception 'LINEA_NO_EXISTE'; end if;
  if li.estado = 'anulada' then return jsonb_build_object('item_id', li.id, 'ya_anulada', true); end if;
  perform public._pos_cuenta_abierta(li.order_id);
  select * into li from public.order_items where id = v_id;
  if li.estado = 'anulada' then return jsonb_build_object('item_id', li.id, 'ya_anulada', true); end if;
  if li.tipo_linea = 'evento' then raise exception 'EVENTO_DESDE_PANEL'; end if;
  if li.sale_id is not null then raise exception 'LINEA_YA_PAGADA' using detail = li.nombre; end if;

  update public.order_items set estado = 'anulada' where id = li.id;
  perform public._pos_liberar_ticket(li, p_actor, v_motivo);
  insert into public.pos_events (order_id, item_id, tipo, actor, detalle)
  values (li.order_id, li.id, 'linea_anulada', p_actor,
          jsonb_strip_nulls(jsonb_build_object('motivo', v_motivo, 'estado_anterior', li.estado, 'producto', li.nombre,
                             'cantidad', li.cantidad, 'importe_centimos', li.precio_unitario_centimos * li.cantidad,
                             'ticket', li.ticket_codigo, 'origen', 'sin_conexion')));

  if exists (select 1 from public.sales where order_id = li.order_id) and not public._pos_cuenta_pendiente(li.order_id) then
    update public.orders set estado = 'pagada' where id = li.order_id;
  end if;
  return jsonb_build_object('item_id', li.id, 'ya_anulada', false);
end;
$$;

-- servir: igual que pos_servir_lineas, a nombre de quien las sirvió.
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_servir"("p_datos" "jsonb", "p_actor" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_ids uuid[];
  n     integer;
begin
  if jsonb_typeof(p_datos -> 'item_ids') <> 'array' then raise exception 'OPERACION_INVALIDA' using detail = 'item_ids'; end if;
  select coalesce(array_agg(public._pos_sinc_uuid(e)), '{}') into v_ids from jsonb_array_elements_text(p_datos -> 'item_ids') e;
  with servidas as (
    update public.order_items oi
    set estado = 'servida'
    from public.orders o
    where oi.id = any (v_ids) and o.id = oi.order_id and o.estado = 'abierta' and oi.estado = 'aceptada'
    returning oi.id, oi.order_id
  )
  insert into public.pos_events (order_id, item_id, tipo, actor)
  select s.order_id, s.id, 'linea_servida', p_actor from servidas s;
  get diagnostics n = row_count;
  return jsonb_build_object('servidas', n);
end;
$$;

-- cuenta_impresa: «Cuenta entregada HH:MM» con la hora real.
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_cuenta_impresa"("p_datos" "jsonb", "p_actor" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  o        public.orders%rowtype;
  v_total  integer;
  v_lineas integer;
begin
  o := public._pos_cuenta_abierta(public._pos_sinc_cuenta(public._pos_sinc_uuid(p_datos ->> 'order_id')));
  select coalesce(sum(precio_unitario_centimos * cantidad), 0)::integer, count(*)::integer into v_total, v_lineas
  from public.order_items where order_id = o.id and estado in ('aceptada', 'servida') and sale_id is null;
  insert into public.pos_events (order_id, tipo, actor, detalle)
  values (o.id, 'cuenta_impresa', p_actor, jsonb_build_object('total_centimos', v_total, 'lineas', v_lineas, 'origen', 'sin_conexion'));
  return jsonb_build_object('order_id', o.id);
end;
$$;

-- cobrar: entera o por separado, siempre «estas líneas» (las que veía el TPV). Lo que el TPV no veía (una
-- ronda del socio) queda abierto: nunca se cobra ni se borra nada solo (SC-D10).
CREATE OR REPLACE FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_met   text := p_datos ->> 'metodo';
  v_pedid uuid[];
  v_items uuid[];
  v_sale  uuid;
  o       public.orders%rowtype;
begin
  if v_met is null or v_met not in ('efectivo', 'tarjeta', 'otro') then raise exception 'METODO_INVALIDO'; end if;
  if jsonb_typeof(p_datos -> 'item_ids') <> 'array' or jsonb_array_length(p_datos -> 'item_ids') = 0 then
    raise exception 'OPERACION_INVALIDA' using detail = 'item_ids';
  end if;
  select array_agg(public._pos_sinc_uuid(e)) into v_pedid from jsonb_array_elements_text(p_datos -> 'item_ids') e;

  select * into o from public.orders where id = public._pos_sinc_cuenta(public._pos_sinc_uuid(p_datos ->> 'order_id')) for update;
  if not found then raise exception 'CUENTA_NO_EXISTE'; end if;
  if o.origen = 'evento' then raise exception 'EVENTO_DESDE_PANEL'; end if;

  select array_agg(id) into v_items
  from public.order_items
  where id = any (v_pedid) and order_id = o.id and estado in ('aceptada', 'servida') and sale_id is null;
  if v_items is null then raise exception 'CUENTA_YA_COBRADA'; end if;
  if cardinality(v_items) < cardinality(v_pedid) then perform public._pos_sinc_aviso('lineas_no_cobradas'); end if;

  v_sale := public._pos_crear_venta_lineas(o, v_items, v_met, p_actor, p_op);
  if not public._pos_cuenta_pendiente(o.id) then
    update public.orders set estado = 'pagada' where id = o.id and estado = 'abierta';
  elsif coalesce((p_datos ->> 'entera')::boolean, false) then
    perform public._pos_sinc_aviso('quedan_lineas_sin_cobrar');
  end if;
  return public._pos_venta_json_sale(v_sale, false);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. La puerta: pos_sincronizar
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."pos_sincronizar"("p_operacion" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $_$
declare
  uid       uuid := public._pos_exigir_personal();
  v_id      uuid;
  v_tipo    text := p_operacion ->> 'tipo';
  v_datos   jsonb := p_operacion -> 'datos';
  v_hecha   timestamptz;
  v_at      timestamptz;
  v_actor   uuid;
  v_jornada date;
  v_res     jsonb;
  v_estado  text := 'aplicada';
  v_motivo  text;
  v_detalle text;
  v_estado_sql text;
  v_avisos  text[] := '{}';
  ya        public.pos_operaciones%rowtype;
begin
  if p_operacion is null or jsonb_typeof(p_operacion) <> 'object' or jsonb_typeof(v_datos) <> 'object' then
    raise exception 'OPERACION_INVALIDA';
  end if;
  v_id := public._pos_sinc_uuid(p_operacion ->> 'id');
  if v_tipo is null or v_tipo <> all (array['abrir_caja', 'venta_rapida', 'abrir_cuenta', 'anadir', 'anular', 'servir', 'cuenta_impresa', 'cobrar']) then
    raise exception 'OPERACION_INVALIDA' using detail = coalesce(v_tipo, 'sin tipo');
  end if;
  if length(p_operacion::text) > 100000 then raise exception 'OPERACION_INVALIDA' using detail = 'demasiado grande'; end if;

  -- La misma operación dos veces (reintento, dos pestañas): la segunda espera y devuelve lo mismo.
  perform pg_advisory_xact_lock(hashtext('pos_operacion'), hashtext(v_id::text));
  select * into ya from public.pos_operaciones where id = v_id;
  if found then
    return jsonb_build_object('id', ya.id, 'estado', ya.estado, 'avisos', to_jsonb(ya.avisos), 'resultado', ya.resultado,
                              'motivo', ya.motivo, 'repetida', true);
  end if;

  -- Quién la hizo: personal del bar (SC-D8). Si no viene, quien la envía.
  v_actor := coalesce(public._pos_sinc_uuid(coalesce(p_operacion ->> 'hecha_por', uid::text)), uid);
  if not exists (select 1 from public.profiles pf where pf.id = v_actor and (pf.es_camarero or pf.role = 'admin')) then
    raise exception 'OPERACION_INVALIDA' using detail = 'hecha_por';
  end if;

  -- La hora real, con límites (SC-D5): de 72 h atrás a 5 min adelante. Si no, la de llegada.
  begin
    v_hecha := (p_operacion ->> 'hecha_at')::timestamptz;
  exception when others then
    v_hecha := null;
  end;
  if v_hecha is null then raise exception 'OPERACION_INVALIDA' using detail = 'hecha_at'; end if;
  v_at := v_hecha;
  if v_hecha > now() + interval '5 minutes' or v_hecha < now() - interval '72 hours' then
    v_at := now();
    v_avisos := array_append(v_avisos, 'hora_sospechosa');
  end if;
  v_jornada := public._jornada_fecha(v_at);

  perform set_config('alameda.hecho_at', v_at::text, true);
  perform set_config('alameda.sinc', '1', true);
  perform set_config('alameda.avisos', '', true);

  begin
    v_res := case v_tipo
      when 'abrir_caja'     then public._pos_sinc_abrir_caja(v_datos, v_actor)
      when 'venta_rapida'   then public._pos_sinc_venta_rapida(v_datos, v_actor, v_id)
      when 'abrir_cuenta'   then public._pos_sinc_abrir_cuenta(v_datos, v_actor)
      when 'anadir'         then public._pos_sinc_anadir(v_datos, v_actor, v_id)
      when 'anular'         then public._pos_sinc_anular(v_datos, v_actor)
      when 'servir'         then public._pos_sinc_servir(v_datos, v_actor)
      when 'cuenta_impresa' then public._pos_sinc_cuenta_impresa(v_datos, v_actor)
      when 'cobrar'         then public._pos_sinc_cobrar(v_datos, v_actor, v_id)
    end;
    v_avisos := v_avisos || coalesce(string_to_array(nullif(current_setting('alameda.avisos', true), ''), '|'), '{}');
  exception when others then
    get stacked diagnostics v_estado_sql = returned_sqlstate, v_detalle = pg_exception_detail;
    -- Permisos, bloqueos o conflictos de la base de datos: no es culpa de la operación, se reintenta.
    if v_estado_sql = '42501' or left(v_estado_sql, 2) in ('40', '53', '55', '57', '58') then raise; end if;
    v_estado := 'por_revisar';
    v_motivo := left(sqlerrm || coalesce(' · ' || nullif(v_detalle, ''), ''), 500);
    v_res := null;
  end;

  -- Lo cobrado en una jornada que ya se cerró: el cierre guardado no cambia (SC-D7).
  if v_estado = 'aplicada' and v_tipo in ('venta_rapida', 'cobrar')
     and exists (select 1 from public.cierres_jornada c where c.jornada = v_jornada) then
    v_avisos := array_append(v_avisos, 'despues_del_cierre');
  end if;

  perform set_config('alameda.sinc', '', true);
  perform set_config('alameda.hecho_at', '', true);

  insert into public.pos_operaciones (id, tipo, datos, mostrado, hecha_por, enviada_por, hecha_at, aplicada_at, jornada,
                                      estado, avisos, resultado, motivo)
  values (v_id, v_tipo, v_datos, p_operacion -> 'mostrado', v_actor, uid, v_hecha, v_at, v_jornada,
          v_estado, v_avisos, v_res, v_motivo);

  return jsonb_build_object('id', v_id, 'estado', v_estado, 'avisos', to_jsonb(v_avisos), 'resultado', v_res,
                            'motivo', v_motivo, 'repetida', false);
end;
$_$;

-- ---------------------------------------------------------------------
-- 5. Para el admin (las pantallas llegan en F5)
-- ---------------------------------------------------------------------

-- Lo que hay que revisar (por_revisar o con avisos, sin revisar), o todo desde una fecha.
CREATE OR REPLACE FUNCTION "public"."admin_pos_operaciones"("p_solo_revisar" boolean DEFAULT true, "p_desde" "date" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', op.id, 'tipo', op.tipo, 'estado', op.estado, 'avisos', to_jsonb(op.avisos), 'motivo', op.motivo,
      'datos', op.datos, 'mostrado', op.mostrado, 'resultado', op.resultado,
      'hecha_at', op.hecha_at, 'aplicada_at', op.aplicada_at, 'llegada_at', op.llegada_at, 'jornada', op.jornada,
      'hecha_por', coalesce(ph.nombre, uh.email), 'enviada_por', coalesce(pe.nombre, ue.email),
      'revisada_at', op.revisada_at, 'nota_revision', op.nota_revision
    ) order by op.llegada_at desc)
    from (
      select * from public.pos_operaciones o
      where (not p_solo_revisar or (o.revisada_at is null and (o.estado = 'por_revisar' or o.avisos <> '{}')))
        and (p_desde is null or o.jornada >= p_desde)
      order by o.llegada_at desc
      limit 500
    ) op
    left join public.profiles ph on ph.id = op.hecha_por
    left join public.profiles pe on pe.id = op.enviada_por
    left join auth.users uh on uh.id = op.hecha_por
    left join auth.users ue on ue.id = op.enviada_por
  ), '[]'::jsonb);
end;
$$;

-- Marcar como revisada (con una nota). Lo demás de la operación no cambia nunca.
CREATE OR REPLACE FUNCTION "public"."admin_pos_operacion_revisada"("p_id" "uuid", "p_nota" "text" DEFAULT NULL) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
begin
  perform public._exigir_admin();
  if v_nota is not null and length(v_nota) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  update public.pos_operaciones set revisada_at = now(), revisada_por = auth.uid(), nota_revision = v_nota
  where id = p_id and revisada_at is null;
  if not found then raise exception 'OPERACION_NO_EXISTE'; end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Permisos
-- ---------------------------------------------------------------------

REVOKE ALL ON FUNCTION "public"."_pos_sinc_cuenta"("p_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_uuid"("p_valor" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_lineas"("p_order" "public"."orders", "p_items" "jsonb", "p_estado" "text", "p_actor" "uuid", "p_op" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_abrir_caja"("p_datos" "jsonb", "p_actor" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_abrir_cuenta"("p_datos" "jsonb", "p_actor" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_anular"("p_datos" "jsonb", "p_actor" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_servir"("p_datos" "jsonb", "p_actor" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_cuenta_impresa"("p_datos" "jsonb", "p_actor" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_sincronizar"("p_operacion" "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_pos_operaciones"("p_solo_revisar" boolean, "p_desde" "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_pos_operacion_revisada"("p_id" "uuid", "p_nota" "text") FROM PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."pos_sincronizar"("p_operacion" "jsonb") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_pos_operaciones"("p_solo_revisar" boolean, "p_desde" "date") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_pos_operacion_revisada"("p_id" "uuid", "p_nota" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."_pos_sinc_cuenta"("p_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_uuid"("p_valor" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_lineas"("p_order" "public"."orders", "p_items" "jsonb", "p_estado" "text", "p_actor" "uuid", "p_op" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_abrir_caja"("p_datos" "jsonb", "p_actor" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_venta_rapida"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_abrir_cuenta"("p_datos" "jsonb", "p_actor" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_anadir"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_anular"("p_datos" "jsonb", "p_actor" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_servir"("p_datos" "jsonb", "p_actor" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_cuenta_impresa"("p_datos" "jsonb", "p_actor" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_pos_sinc_cobrar"("p_datos" "jsonb", "p_actor" "uuid", "p_op" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."pos_sincronizar"("p_operacion" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_pos_operaciones"("p_solo_revisar" boolean, "p_desde" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_pos_operacion_revisada"("p_id" "uuid", "p_nota" "text") TO "service_role";
