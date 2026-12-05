-- =====================================================================
-- Club · Membresías M1 (docs/club/MEMBRESIAS.md): «Membresía Oficina»
--
-- · El socio paga la membresía en el TPV (producto «Membresía Oficina (30 días)», en una categoría
--   oculta de la carta) en una cuenta con el socio asignado (orders.socio_id). Al cobrar esa línea,
--   la membresía se activa sola (disparador en order_items.sale_id): no se toca ninguna función de cobro.
--   Sin socio asignado, el cobro falla con MEMBRESIA_SIN_SOCIO. Renovar = la nueva empieza el día
--   siguiente al fin de la actual.
-- · El café del día es un ticket ALA- normal de una de las 4 promos ocultas «Café socio» (obsequio a
--   0 €, con su producto dentro: el coste sale en Rentabilidad). El socio lo saca desde «Mi membresía»
--   (create_ticket) o lo pide desde la mesa; el camarero lo escanea o acepta la ronda, como cualquier
--   promo del club. Anular la línea deja el ticket libre (ya lo hace _pos_liberar_ticket).
-- · create_ticket se amplía (desde su última versión, 20261108194540_base.sql): para las promos de un
--   plan pide membresía vigente, su día, su hora y uno por jornada, y el ticket caduca a los
--   minutos del plan o al final de la franja. El resto de promos no cambia.
-- · Alta manual y cancelación, solo admins, siempre con motivo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."membresia_planes" (
    "id" "text" NOT NULL PRIMARY KEY CHECK ("id" ~ '^[a-z0-9-]+$'),
    "nombre" "text" NOT NULL CHECK ("length"("btrim"("nombre")) BETWEEN 1 AND 80),
    -- periodo: N días desde el pago · bono: N consumiciones (admitido, hoy sin lanzar)
    "tipo" "text" DEFAULT 'periodo' NOT NULL CHECK ("tipo" IN ('periodo', 'bono')),
    -- El producto que se cobra en el TPV (su precio es el de la membresía).
    "product_id" integer UNIQUE REFERENCES "public"."products"("id") ON UPDATE CASCADE ON DELETE RESTRICT,
    "dias" integer CHECK ("dias" BETWEEN 1 AND 366),
    "consumiciones" integer CHECK ("consumiciones" BETWEEN 1 AND 500),
    -- Cuándo se puede sacar el café: días (1 = lunes … 7 = domingo) y franja en hora de Madrid.
    "dias_semana" integer[] DEFAULT '{1,2,3,4,5}' NOT NULL
      CHECK ("cardinality"("dias_semana") > 0 AND "dias_semana" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]),
    "hora_desde" time NOT NULL,
    "hora_hasta" time NOT NULL,
    -- Lo que se le dice al cliente («hasta las 12»); hora_hasta deja margen.
    "hora_anunciada" time,
    "minutos_ticket" integer DEFAULT 30 NOT NULL CHECK ("minutos_ticket" BETWEEN 5 AND 240),
    "activo" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "membresia_planes_franja" CHECK ("hora_desde" < "hora_hasta"),
    CONSTRAINT "membresia_planes_tipo" CHECK (
      ("tipo" = 'periodo' AND "dias" IS NOT NULL) OR ("tipo" = 'bono' AND "consumiciones" IS NOT NULL AND "dias" IS NOT NULL))
);

COMMENT ON TABLE "public"."membresia_planes" IS 'Membresías: cada plan (precio = el de su producto, días, franja del café).';

-- Qué promos «Café socio» da cada plan (una promo pertenece como mucho a un plan).
CREATE TABLE IF NOT EXISTS "public"."membresia_plan_promos" (
    "plan_id" "text" NOT NULL REFERENCES "public"."membresia_planes"("id") ON DELETE CASCADE,
    "promo_id" "text" NOT NULL UNIQUE REFERENCES "public"."promotions"("id") ON UPDATE CASCADE ON DELETE CASCADE,
    PRIMARY KEY ("plan_id", "promo_id")
);

CREATE TABLE IF NOT EXISTS "public"."membresias" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "user_id" "uuid" NOT NULL REFERENCES "auth"."users"("id") ON DELETE CASCADE,
    "plan_id" "text" NOT NULL REFERENCES "public"."membresia_planes"("id"),
    "inicio" "date" NOT NULL,
    "fin" "date" NOT NULL,
    "estado" "text" DEFAULT 'activa' NOT NULL CHECK ("estado" IN ('activa', 'cancelada')),
    -- Pagada en el TPV: la línea cobrada (una membresía por unidad) y su venta.
    "order_item_id" "uuid" REFERENCES "public"."order_items"("id") ON DELETE SET NULL,
    "unidad" integer DEFAULT 1 NOT NULL CHECK ("unidad" BETWEEN 1 AND 99),
    "sale_id" "uuid" REFERENCES "public"."sales"("id") ON DELETE SET NULL,
    "importe_centimos" integer CHECK ("importe_centimos" >= 0),
    -- Alta manual (admin): el motivo es obligatorio.
    "motivo" "text" CHECK ("motivo" IS NULL OR "length"("btrim"("motivo")) BETWEEN 1 AND 300),
    "alta_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "cancelada_at" timestamp with time zone,
    "cancelada_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "motivo_cancelacion" "text" CHECK ("motivo_cancelacion" IS NULL OR "length"("btrim"("motivo_cancelacion")) BETWEEN 1 AND 300),
    CONSTRAINT "membresias_fechas" CHECK ("fin" >= "inicio"),
    CONSTRAINT "membresias_unidad_de_linea" UNIQUE ("order_item_id", "unidad")
);

CREATE INDEX IF NOT EXISTS "membresias_user_fin" ON "public"."membresias" ("user_id", "fin" DESC);
CREATE INDEX IF NOT EXISTS "membresias_fin" ON "public"."membresias" ("fin") WHERE "estado" = 'activa';

COMMENT ON TABLE "public"."membresias" IS 'Membresías de los socios. Solo por RPC. No se borran: se cancelan con motivo.';

ALTER TABLE "public"."membresia_planes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."membresia_plan_promos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."membresias" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."membresia_planes" FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON TABLE "public"."membresia_plan_promos" FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON TABLE "public"."membresias" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."membresia_planes" TO "service_role";
GRANT ALL ON TABLE "public"."membresia_plan_promos" TO "service_role";
GRANT ALL ON TABLE "public"."membresias" TO "service_role";

-- La cuenta queda unida al socio (para cobrar su membresía y ver sus visitas). La lee el personal
-- con el permiso de lectura que ya tiene orders.
ALTER TABLE "public"."orders" ADD COLUMN IF NOT EXISTS "socio_id" "uuid";
ALTER TABLE "public"."orders" DROP CONSTRAINT IF EXISTS "orders_socio_id_fkey";
ALTER TABLE "public"."orders" ADD CONSTRAINT "orders_socio_id_fkey" FOREIGN KEY ("socio_id") REFERENCES "auth"."users"("id") ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "orders_socio_id" ON "public"."orders" ("socio_id") WHERE "socio_id" IS NOT NULL;


-- ---------------------------------------------------------------------
-- 2. Ayudantes (sin permisos para nadie)
-- ---------------------------------------------------------------------

-- Por qué no puede sacar hoy su café (null = sí puede). p_at permite probar otras horas.
CREATE OR REPLACE FUNCTION "public"."_membresia_cafe_motivo"("p_user" "uuid", "p_plan" "text", "p_at" timestamp with time zone DEFAULT "now"()) RETURNS "text"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  pl        public.membresia_planes%rowtype;
  m         public.membresias%rowtype;
  v_local   timestamp := p_at at time zone 'Europe/Madrid';
  v_jornada date := public._jornada_fecha(p_at);
begin
  select * into pl from public.membresia_planes where id = p_plan;
  if not found or not pl.activo then return 'SIN_MEMBRESIA'; end if;

  select * into m from public.membresias
  where user_id = p_user and plan_id = p_plan and estado = 'activa' and v_jornada between inicio and fin
  order by inicio desc limit 1;
  if not found then
    if exists (select 1 from public.membresias
               where user_id = p_user and plan_id = p_plan and estado = 'activa' and fin < v_jornada) then
      return 'MEMBRESIA_CADUCADA';
    end if;
    return 'SIN_MEMBRESIA';
  end if;

  if pl.tipo = 'bono' and (
      select count(*) from public.tickets t
      join public.membresia_plan_promos pp on pp.promo_id = t.promo_id and pp.plan_id = p_plan
      where t.user_id = p_user and t.estado = 'canjeado'
        and public._jornada_fecha(t.canjeado_at) between m.inicio and m.fin) >= pl.consumiciones then
    return 'BONO_AGOTADO';
  end if;

  if not (extract(isodow from v_local)::integer = any (pl.dias_semana)) then return 'FUERA_DE_DIA'; end if;
  if v_local::time < pl.hora_desde or v_local::time >= pl.hora_hasta then return 'FUERA_DE_HORA'; end if;

  if exists (
    select 1 from public.tickets t
    join public.membresia_plan_promos pp on pp.promo_id = t.promo_id and pp.plan_id = p_plan
    where t.user_id = p_user and t.estado = 'canjeado' and public._jornada_fecha(t.canjeado_at) = v_jornada
  ) then
    return 'YA_CANJEADO_HOY';
  end if;
  return null;
end;
$$;

-- Lo llama create_ticket. Null si la promo no es de ningún plan (promo normal: no cambia nada).
-- Si es un café de socio: comprueba que puede, cambia el café si ya tenía otro sin usar y devuelve
-- cuándo caduca el ticket (a los minutos del plan o al final de la franja, lo primero).
CREATE OR REPLACE FUNCTION "public"."_membresia_ticket"("p_user" "uuid", "p_promo" "text") RETURNS timestamp with time zone
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  pl  public.membresia_planes%rowtype;
  t   public.tickets%rowtype;
  v_m text;
begin
  select p.* into pl from public.membresia_planes p
  join public.membresia_plan_promos pp on pp.plan_id = p.id
  where pp.promo_id = p_promo;
  if not found then return null; end if;

  perform pg_advisory_xact_lock(hashtext('membresia:' || p_user::text));

  v_m := public._membresia_cafe_motivo(p_user, pl.id, now());
  if v_m is not null then
    raise exception '%', v_m using detail = case v_m
      when 'MEMBRESIA_CADUCADA' then (select to_char(max(fin), 'DD/MM/YYYY') from public.membresias
                                      where user_id = p_user and plan_id = pl.id and estado = 'activa')
      when 'FUERA_DE_HORA' then to_char(pl.hora_desde, 'FMHH24:MI') || '–' || to_char(coalesce(pl.hora_anunciada, pl.hora_hasta), 'FMHH24:MI')
      else '' end;
  end if;

  -- Cambio de café: si tenía otro sin usar, ese se anula (uno al día).
  for t in
    select tk.* from public.tickets tk
    join public.membresia_plan_promos pp on pp.promo_id = tk.promo_id and pp.plan_id = pl.id
    where tk.user_id = p_user and tk.estado = 'disponible' and tk.promo_id <> p_promo
    for update of tk
  loop
    if t.order_item_id is not null then raise exception 'TICKET_EN_PEDIDO' using detail = t.promo_nombre; end if;
    update public.tickets
    set estado = 'anulado', anulado_at = now(), anulado_por = p_user,
        motivo_anulacion = 'Cambiado por otro café de la membresía'
    where id = t.id;
    insert into public.ticket_events (ticket_id, tipo, actor, detalle)
    values (t.id, 'anulado', p_user, jsonb_build_object('motivo', 'Cambiado por otro café de la membresía'));
  end loop;

  return least(now() + make_interval(mins => pl.minutos_ticket),
               ((now() at time zone 'Europe/Madrid')::date + pl.hora_hasta) at time zone 'Europe/Madrid');
end;
$$;

-- Crea una membresía. p_encadenar (al cobrar): si ya tiene una, empieza al día siguiente de su fin.
-- Sin encadenar (alta manual): si se solapa con otra activa, MEMBRESIA_SOLAPADA.
CREATE OR REPLACE FUNCTION "public"."_membresia_alta"("p_user" "uuid", "p_plan" "text", "p_inicio" "date", "p_encadenar" boolean,
    "p_item" "uuid", "p_unidad" integer, "p_sale" "uuid", "p_importe" integer, "p_actor" "uuid", "p_motivo" "text") RETURNS "public"."membresias"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  pl      public.membresia_planes%rowtype;
  v_ult   date;
  v_ini   date := p_inicio;
  nueva   public.membresias%rowtype;
begin
  select * into pl from public.membresia_planes where id = p_plan;
  if not found or not pl.activo then raise exception 'PLAN_NO_EXISTE' using detail = coalesce(p_plan, '?'); end if;
  if p_inicio is null then raise exception 'FECHA_INVALIDA'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'SOCIO_NO_EXISTE'; end if;

  perform pg_advisory_xact_lock(hashtext('membresia:' || p_user::text));

  if p_encadenar then
    select max(fin) into v_ult from public.membresias
    where user_id = p_user and plan_id = p_plan and estado = 'activa' and fin >= p_inicio;
    if v_ult is not null then v_ini := v_ult + 1; end if;
  else
    select max(fin) into v_ult from public.membresias
    where user_id = p_user and plan_id = p_plan and estado = 'activa'
      and inicio <= p_inicio + pl.dias - 1 and fin >= p_inicio;
    if v_ult is not null then raise exception 'MEMBRESIA_SOLAPADA' using detail = to_char(v_ult, 'DD/MM/YYYY'); end if;
  end if;

  insert into public.membresias (user_id, plan_id, inicio, fin, order_item_id, unidad, sale_id, importe_centimos, motivo, alta_por)
  values (p_user, p_plan, v_ini, v_ini + pl.dias - 1, p_item, coalesce(p_unidad, 1), p_sale, p_importe,
          nullif(trim(coalesce(p_motivo, '')), ''), p_actor)
  returning * into nueva;
  return nueva;
end;
$$;

-- Todo lo de un socio y su membresía en un JSON. p_privado añade el pago, el historial y las visitas
-- (para el propio socio y el admin).
CREATE OR REPLACE FUNCTION "public"."_membresia_resumen"("p_user" "uuid", "p_privado" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  hoy     date := public._jornada_fecha();
  m       public.membresias%rowtype;
  sig     public.membresias%rowtype;
  pl      public.membresia_planes%rowtype;
  v_ult   date;
  v_plan  text;
  v_out   jsonb;
  v_hoy   jsonb;
  v_t     public.tickets%rowtype;
begin
  select * into m from public.membresias
  where user_id = p_user and estado = 'activa' and hoy between inicio and fin order by inicio desc limit 1;
  select * into sig from public.membresias
  where user_id = p_user and estado = 'activa' and inicio > hoy order by inicio limit 1;
  select max(fin) into v_ult from public.membresias where user_id = p_user and estado = 'activa' and fin < hoy;
  v_plan := coalesce(m.plan_id, sig.plan_id,
                     (select plan_id from public.membresias where user_id = p_user order by fin desc limit 1));
  select * into pl from public.membresia_planes where id = v_plan;

  v_out := jsonb_build_object(
    'socio_id', p_user,
    'nombre', (select nullif(trim(coalesce(pf.nombre, '')), '') from public.profiles pf where pf.id = p_user),
    'membresia', case when m.id is null then null else jsonb_build_object(
      'id', m.id, 'inicio', m.inicio, 'fin', m.fin,
      'dias_total', m.fin - m.inicio + 1, 'dias_restantes', m.fin - hoy + 1) end,
    'siguiente', case when sig.id is null then null else jsonb_build_object('inicio', sig.inicio, 'fin', sig.fin) end,
    'caducada_el', case when m.id is null and sig.id is null then v_ult end,
    'plan', case when pl.id is null then null else jsonb_build_object(
      'id', pl.id, 'nombre', pl.nombre, 'tipo', pl.tipo, 'dias_semana', to_jsonb(pl.dias_semana),
      'hora_desde', to_char(pl.hora_desde, 'FMHH24:MI'), 'hora_hasta', to_char(pl.hora_hasta, 'FMHH24:MI'),
      'hora_anunciada', to_char(coalesce(pl.hora_anunciada, pl.hora_hasta), 'FMHH24:MI'),
      'minutos_ticket', pl.minutos_ticket) end,
    'cafes', coalesce((
      select jsonb_agg(jsonb_build_object('promo_id', pr.id, 'nombre', pr.nombre,
                                          'producto', (select string_agg(p.nombre, ' + ' order by p.id)
                                                       from public.promotion_items pi join public.products p on p.id = pi.product_id
                                                       where pi.promo_id = pr.id))
                       order by pr.orden, pr.id)
      from public.membresia_plan_promos pp join public.promotions pr on pr.id = pp.promo_id
      where pp.plan_id = pl.id and pr.activa), '[]'::jsonb));

  if pl.id is null then return v_out; end if;

  -- Hoy: si puede sacar el café, su ticket sin usar o el café que ya tomó.
  v_hoy := jsonb_build_object('motivo', public._membresia_cafe_motivo(p_user, pl.id, now()));
  select tk.* into v_t from public.tickets tk
  join public.membresia_plan_promos pp on pp.promo_id = tk.promo_id and pp.plan_id = pl.id
  where tk.user_id = p_user and tk.estado = 'disponible' and tk.expires_at > now()
  order by tk.created_at desc limit 1;
  if found then
    v_hoy := v_hoy || jsonb_build_object('ticket', jsonb_build_object(
      'id', v_t.id, 'codigo', v_t.codigo, 'promo_id', v_t.promo_id, 'nombre', v_t.promo_nombre,
      'expires_at', v_t.expires_at, 'en_pedido', v_t.order_item_id is not null));
  end if;
  select tk.* into v_t from public.tickets tk
  join public.membresia_plan_promos pp on pp.promo_id = tk.promo_id and pp.plan_id = pl.id
  where tk.user_id = p_user and tk.estado = 'canjeado' and public._jornada_fecha(tk.canjeado_at) = hoy
  order by tk.canjeado_at desc limit 1;
  if found then
    v_hoy := v_hoy || jsonb_build_object('tomado', jsonb_build_object('nombre', v_t.promo_nombre, 'at', v_t.canjeado_at));
  end if;
  v_out := v_out || jsonb_build_object('hoy', v_hoy);

  if p_privado and m.id is not null then
    v_out := v_out || jsonb_build_object(
      'pago', jsonb_build_object(
        'at', coalesce((select s.cobrado_at from public.sales s where s.id = m.sale_id), m.created_at),
        'ticket_numero', (select s.numero from public.sales s where s.id = m.sale_id),
        'importe_centimos', m.importe_centimos,
        'manual', m.order_item_id is null and m.sale_id is null,
        'motivo', m.motivo),
      'historial', coalesce((
        select jsonb_agg(jsonb_build_object('at', h.canjeado_at, 'nombre', h.promo_nombre) order by h.canjeado_at desc)
        from (select tk.canjeado_at, tk.promo_nombre from public.tickets tk
              join public.membresia_plan_promos pp on pp.promo_id = tk.promo_id and pp.plan_id = pl.id
              where tk.user_id = p_user and tk.estado = 'canjeado'
                and public._jornada_fecha(tk.canjeado_at) between m.inicio and m.fin
              order by tk.canjeado_at desc limit 60) h), '[]'::jsonb),
      'tomados', (select count(*) from public.tickets tk
                  join public.membresia_plan_promos pp on pp.promo_id = tk.promo_id and pp.plan_id = pl.id
                  where tk.user_id = p_user and tk.estado = 'canjeado'
                    and public._jornada_fecha(tk.canjeado_at) between m.inicio and m.fin),
      -- Visitas: jornadas con una cuenta suya (asignada o con su café) dentro del periodo.
      'visitas', (select count(distinct o.jornada) from public.orders o
                  where o.socio_id = p_user and o.estado <> 'cancelada' and o.jornada between m.inicio and m.fin));
  end if;
  return v_out;
end;
$$;

REVOKE ALL ON FUNCTION "public"."_membresia_cafe_motivo"("p_user" "uuid", "p_plan" "text", "p_at" timestamp with time zone) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_membresia_ticket"("p_user" "uuid", "p_promo" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_membresia_alta"("p_user" "uuid", "p_plan" "text", "p_inicio" "date", "p_encadenar" boolean, "p_item" "uuid", "p_unidad" integer, "p_sale" "uuid", "p_importe" integer, "p_actor" "uuid", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_membresia_resumen"("p_user" "uuid", "p_privado" boolean) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_membresia_cafe_motivo"("p_user" "uuid", "p_plan" "text", "p_at" timestamp with time zone) TO "service_role";
GRANT ALL ON FUNCTION "public"."_membresia_ticket"("p_user" "uuid", "p_promo" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."_membresia_alta"("p_user" "uuid", "p_plan" "text", "p_inicio" "date", "p_encadenar" boolean, "p_item" "uuid", "p_unidad" integer, "p_sale" "uuid", "p_importe" integer, "p_actor" "uuid", "p_motivo" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."_membresia_resumen"("p_user" "uuid", "p_privado" boolean) TO "service_role";


-- ---------------------------------------------------------------------
-- 3. Disparadores
-- ---------------------------------------------------------------------

-- Al cobrar la línea del producto de un plan, se crea la membresía (una por unidad).
CREATE OR REPLACE FUNCTION "public"."_membresia_al_cobrar"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  pl      public.membresia_planes%rowtype;
  v_socio uuid;
  v_jorn  date;
  i       integer;
begin
  select * into pl from public.membresia_planes where product_id = new.product_id and activo;
  if not found then return new; end if;

  select o.socio_id into v_socio from public.orders o where o.id = new.order_id;
  if v_socio is null then raise exception 'MEMBRESIA_SIN_SOCIO' using detail = new.nombre; end if;
  select s.jornada into v_jorn from public.sales s where s.id = new.sale_id;

  for i in 1 .. new.cantidad loop
    perform public._membresia_alta(v_socio, pl.id, coalesce(v_jorn, public._jornada_fecha()), true,
                                   new.id, i, new.sale_id, new.precio_unitario_centimos, auth.uid(), null);
  end loop;
  return new;
end;
$$;

CREATE OR REPLACE TRIGGER "order_items_membresia_al_cobrar" AFTER UPDATE OF "sale_id" ON "public"."order_items"
  FOR EACH ROW WHEN ("old"."sale_id" IS NULL AND "new"."sale_id" IS NOT NULL AND "new"."product_id" IS NOT NULL)
  EXECUTE FUNCTION "public"."_membresia_al_cobrar"();

-- Al canjear un café de socio, la cuenta queda unida al socio (si no tenía otro).
CREATE OR REPLACE FUNCTION "public"."_membresia_cuenta_del_socio"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if exists (select 1 from public.membresia_plan_promos where promo_id = new.promo_id) then
    update public.orders o set socio_id = new.user_id
    from public.order_items oi
    where oi.id = new.order_item_id and o.id = oi.order_id and o.socio_id is null;
  end if;
  return new;
end;
$$;

CREATE OR REPLACE TRIGGER "tickets_membresia_cuenta" AFTER UPDATE OF "estado" ON "public"."tickets"
  FOR EACH ROW WHEN ("new"."estado" = 'canjeado' AND "old"."estado" IS DISTINCT FROM 'canjeado' AND "new"."order_item_id" IS NOT NULL)
  EXECUTE FUNCTION "public"."_membresia_cuenta_del_socio"();

REVOKE ALL ON FUNCTION "public"."_membresia_al_cobrar"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_membresia_cuenta_del_socio"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_membresia_al_cobrar"() TO "service_role";
GRANT ALL ON FUNCTION "public"."_membresia_cuenta_del_socio"() TO "service_role";


-- ---------------------------------------------------------------------
-- 4. create_ticket: su última versión (20261108194540_base.sql) + las dos líneas de membresía
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."create_ticket"("p_promo_id" "text") RETURNS "public"."tickets"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := auth.uid();
  p        public.promotions%rowtype;
  usados   integer;
  margen   integer;
  caduca   timestamptz;
  nuevo    public.tickets%rowtype;
  intento  integer := 0;
  restr    text;
  caduca_m timestamptz;
begin
  if uid is null then
    raise exception 'NO_AUTENTICADO' using errcode = '42501';
  end if;

  -- Antes de nada, se ponen al día sus tickets caducados.
  perform public._caducar_tickets(uid);

  select * into p from public.promotions where id = p_promo_id;
  if not found then raise exception 'PROMO_NO_EXISTE'; end if;
  if not p.solo_club then raise exception 'PROMO_NO_CLUB'; end if;
  if not p.activa then raise exception 'PROMO_INACTIVA'; end if;
  if not public.promo_activa(p.id) then raise exception 'PROMO_FUERA_DE_HORARIO'; end if;

  -- Membresías: el café del socio pide membresía vigente, su día, su hora y uno por jornada.
  caduca_m := public._membresia_ticket(uid, p.id);

  if exists (
    select 1 from public.tickets t
    where t.user_id = uid and t.promo_id = p.id and t.estado = 'disponible'
  ) then
    raise exception 'TICKET_YA_DISPONIBLE';
  end if;

  -- Límite de usos: cuentan los canjeados dentro de la ventana.
  if p.max_usos is not null then
    select count(*) into usados
    from public.tickets t
    where t.user_id = uid
      and t.promo_id = p.id
      and t.estado in ('canjeado', 'disponible')
      and t.created_at >= public._inicio_ventana_usos(p.ventana_usos);
    if usados >= p.max_usos then
      raise exception 'LIMITE_USOS';
    end if;
  end if;

  -- Caducidad: lo primero que llegue entre el fin de la franja, el fin
  -- de la promo y el cierre de la jornada, más el margen de cortesía.
  select s.margen_cortesia_min into margen from public.app_settings s where s.id;
  caduca := least(public._fin_franja(p.id), p.fin, public._cierre_jornada())
            + make_interval(mins => coalesce(margen, 0));
  -- Café de socio: a los minutos del plan o al final de su franja (sin margen).
  if caduca_m is not null then caduca := caduca_m; end if;

  -- Inserta con un código nuevo; si coincide con uno existente, reintenta.
  loop
    intento := intento + 1;
    begin
      insert into public.tickets (codigo, user_id, promo_id, promo_nombre, promo_descuento, expires_at)
      values (public._generar_codigo_ticket(), uid, p.id, p.nombre, p.descuento_texto, caduca)
      returning * into nuevo;
      exit;
    exception when unique_violation then
      get stacked diagnostics restr = constraint_name;
      if restr = 'tickets_un_disponible_por_promo' then
        raise exception 'TICKET_YA_DISPONIBLE';   -- dos peticiones a la vez
      end if;
      if intento >= 20 then
        raise;
      end if;
    end;
  end loop;

  insert into public.ticket_events (ticket_id, tipo, actor, detalle)
  values (nuevo.id, 'creado', uid, jsonb_build_object('expires_at', nuevo.expires_at));

  return nuevo;
end;
$$;

-- Mismos permisos que tenía (create or replace los conserva; se repiten por claridad).
REVOKE ALL ON FUNCTION "public"."create_ticket"("p_promo_id" "text") FROM PUBLIC, "anon";
GRANT ALL ON FUNCTION "public"."create_ticket"("p_promo_id" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."create_ticket"("p_promo_id" "text") TO "service_role";


-- ---------------------------------------------------------------------
-- 5. Funciones para la web
-- ---------------------------------------------------------------------

-- TPV: buscar un socio por nombre o teléfono (solo nombre y las 3 últimas cifras del teléfono).
CREATE OR REPLACE FUNCTION "public"."pos_buscar_socio"("p_q" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_q   text := lower(trim(coalesce(p_q, '')));
  v_dig text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
  hoy   date := public._jornada_fecha();
begin
  perform public._pos_exigir_personal();
  if length(v_q) < 2 then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(x order by x ->> 'nombre')
    from (
      select jsonb_build_object(
        'id', pf.id,
        'nombre', coalesce(nullif(trim(pf.nombre), ''), 'Sin nombre'),
        'telefono_fin', nullif(right(regexp_replace(coalesce(pf.telefono, ''), '\D', '', 'g'), 3), ''),
        'membresia_fin', (select max(m.fin) from public.membresias m
                          where m.user_id = pf.id and m.estado = 'activa' and m.fin >= hoy)) as x
      from public.profiles pf
      where not pf.es_camarero
        and (lower(coalesce(pf.nombre, '')) like '%' || v_q || '%'
             or (length(v_dig) >= 3 and regexp_replace(coalesce(pf.telefono, ''), '\D', '', 'g') like '%' || v_dig || '%'))
      order by pf.nombre
      limit 10
    ) s), '[]'::jsonb);
end;
$$;

-- TPV: unir (o quitar, con null) el socio a una cuenta abierta. Devuelve su estado.
CREATE OR REPLACE FUNCTION "public"."pos_asignar_socio"("p_order_id" "uuid", "p_socio_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  o public.orders%rowtype;
begin
  perform public._pos_exigir_personal();
  o := public._pos_cuenta_abierta(p_order_id);
  if p_socio_id is not null and not exists (select 1 from public.profiles where id = p_socio_id) then
    raise exception 'SOCIO_NO_EXISTE';
  end if;
  update public.orders set socio_id = p_socio_id where id = o.id;
  if p_socio_id is null then return null; end if;
  return public._membresia_resumen(p_socio_id, false);
end;
$$;

-- TPV: estado de la membresía de un socio (cabecera de la cuenta).
CREATE OR REPLACE FUNCTION "public"."pos_membresia_estado"("p_socio_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._pos_exigir_personal();
  if p_socio_id is null then return null; end if;
  return public._membresia_resumen(p_socio_id, false);
end;
$$;

-- TPV: los planes que se pueden vender (botón «Vender membresía»; el producto está en una categoría oculta).
CREATE OR REPLACE FUNCTION "public"."pos_membresia_planes"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._pos_exigir_personal();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', pl.id, 'nombre', pl.nombre, 'dias', pl.dias,
                                        'product_id', pl.product_id, 'precio_centimos', p.precio_centimos)
                     order by pl.nombre)
    from public.membresia_planes pl join public.products p on p.id = pl.product_id
    where pl.activo and p.activo), '[]'::jsonb);
end;
$$;

-- TPV: los socios con la membresía vigente hoy, con su café de hoy.
CREATE OR REPLACE FUNCTION "public"."pos_membresias"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  hoy date := public._jornada_fecha();
begin
  perform public._pos_exigir_personal();
  return coalesce((
    select jsonb_agg(public._membresia_resumen(u.user_id, false) order by u.nombre)
    from (select distinct m.user_id, coalesce(pf.nombre, '') as nombre
          from public.membresias m left join public.profiles pf on pf.id = m.user_id
          where m.estado = 'activa' and hoy between m.inicio and m.fin) u), '[]'::jsonb);
end;
$$;

-- Socio: su membresía (null si no tiene ni ha tenido una en los últimos 30 días).
CREATE OR REPLACE FUNCTION "public"."socio_mi_membresia"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'NO_AUTENTICADO' using errcode = '42501'; end if;
  if not exists (select 1 from public.membresias
                 where user_id = uid and estado = 'activa' and fin >= public._jornada_fecha() - 30) then
    return null;
  end if;
  return public._membresia_resumen(uid, true);
end;
$$;

-- Admin: todas las membresías (las canceladas y caducadas también).
CREATE OR REPLACE FUNCTION "public"."admin_membresias"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  hoy date := public._jornada_fecha();
begin
  if not public.is_admin() then raise exception 'NO_ES_ADMIN' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'socio_id', m.user_id, 'nombre', pf.nombre, 'telefono', pf.telefono,
      'acepta_whatsapp', pf.acepta_whatsapp,
      'plan_id', m.plan_id, 'plan', pl.nombre, 'inicio', m.inicio, 'fin', m.fin, 'estado', m.estado,
      'dias_restantes', case when m.estado = 'activa' and hoy between m.inicio and m.fin then m.fin - hoy + 1 end,
      'importe_centimos', m.importe_centimos,
      'ticket_numero', (select s.numero from public.sales s where s.id = m.sale_id),
      'pagada_at', (select s.cobrado_at from public.sales s where s.id = m.sale_id),
      'motivo', m.motivo, 'created_at', m.created_at,
      'alta_por', (select a.nombre from public.profiles a where a.id = m.alta_por),
      'cancelada_at', m.cancelada_at, 'motivo_cancelacion', m.motivo_cancelacion,
      'tomados', (select count(*) from public.tickets tk
                  join public.membresia_plan_promos pp on pp.promo_id = tk.promo_id and pp.plan_id = m.plan_id
                  where tk.user_id = m.user_id and tk.estado = 'canjeado'
                    and public._jornada_fecha(tk.canjeado_at) between m.inicio and m.fin))
      order by m.fin desc, pf.nombre)
    from public.membresias m
    join public.membresia_planes pl on pl.id = m.plan_id
    left join public.profiles pf on pf.id = m.user_id), '[]'::jsonb);
end;
$$;

-- Admin: los planes (para el alta manual).
CREATE OR REPLACE FUNCTION "public"."admin_membresia_planes"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not public.is_admin() then raise exception 'NO_ES_ADMIN' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', pl.id, 'nombre', pl.nombre, 'dias', pl.dias, 'activo', pl.activo,
                                        'product_id', pl.product_id,
                                        'precio_centimos', (select p.precio_centimos from public.products p where p.id = pl.product_id))
                     order by pl.nombre)
    from public.membresia_planes pl), '[]'::jsonb);
end;
$$;

-- Admin: alta manual (sin cobro en el TPV), con motivo.
CREATE OR REPLACE FUNCTION "public"."admin_membresia_alta"("p_socio_id" "uuid", "p_plan_id" "text", "p_inicio" "date", "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  nueva public.membresias%rowtype;
begin
  if not public.is_admin() then raise exception 'NO_ES_ADMIN' using errcode = '42501'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'MOTIVO_OBLIGATORIO'; end if;
  if length(trim(p_motivo)) > 300 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  nueva := public._membresia_alta(p_socio_id, p_plan_id, coalesce(p_inicio, public._jornada_fecha()), false,
                                  null, 1, null, null, auth.uid(), p_motivo);
  return jsonb_build_object('id', nueva.id, 'inicio', nueva.inicio, 'fin', nueva.fin);
end;
$$;

-- Admin: cancelar con motivo (no se borra).
CREATE OR REPLACE FUNCTION "public"."admin_membresia_cancelar"("p_id" "uuid", "p_motivo" "text") RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not public.is_admin() then raise exception 'NO_ES_ADMIN' using errcode = '42501'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'MOTIVO_OBLIGATORIO'; end if;
  if length(trim(p_motivo)) > 300 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  update public.membresias
  set estado = 'cancelada', cancelada_at = now(), cancelada_por = auth.uid(), motivo_cancelacion = trim(p_motivo)
  where id = p_id and estado = 'activa';
  if not found then raise exception 'MEMBRESIA_NO_EXISTE'; end if;
end;
$$;

REVOKE ALL ON FUNCTION "public"."pos_buscar_socio"("p_q" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_asignar_socio"("p_order_id" "uuid", "p_socio_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_membresia_estado"("p_socio_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_membresia_planes"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_membresias"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."socio_mi_membresia"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_membresias"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_membresia_planes"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_membresia_alta"("p_socio_id" "uuid", "p_plan_id" "text", "p_inicio" "date", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_membresia_cancelar"("p_id" "uuid", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_buscar_socio"("p_q" "text") TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."pos_asignar_socio"("p_order_id" "uuid", "p_socio_id" "uuid") TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."pos_membresia_estado"("p_socio_id" "uuid") TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."pos_membresia_planes"() TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."pos_membresias"() TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."socio_mi_membresia"() TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_membresias"() TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_membresia_planes"() TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_membresia_alta"("p_socio_id" "uuid", "p_plan_id" "text", "p_inicio" "date", "p_motivo" "text") TO "authenticated", "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_membresia_cancelar"("p_id" "uuid", "p_motivo" "text") TO "authenticated", "service_role";


-- ---------------------------------------------------------------------
-- 6. Datos: la «Membresía Oficina» (se puede ejecutar más de una vez)
--    Los cafés se buscan por id y se comprueba el nombre: si en esta base de datos no son los
--    mismos, la migración se para (no se enlaza el café equivocado).
-- ---------------------------------------------------------------------

INSERT INTO "public"."menu_categories" ("id", "nombre", "orden", "visible")
VALUES ('membresias', 'Membresías', 99, false)
ON CONFLICT ("id") DO NOTHING;

DO $$
declare
  v_pid  integer;
  c      record;
begin
  for c in
    select * from (values (1, 'solo', 'socio-cafe-solo', 'Café socio · Solo', 1),
                          (2, 'con leche', 'socio-cafe-con-leche', 'Café socio · Con leche', 2),
                          (3, 'cortado', 'socio-cortado', 'Café socio · Cortado', 3),
                          (73, 'té', 'socio-te', 'Café socio · Té', 4)) v(pid, nombre, promo, titulo, orden)
  loop
    if not exists (select 1 from public.products p where p.id = c.pid and lower(trim(p.nombre)) = c.nombre) then
      raise exception 'MEMBRESIAS: el producto % no es «%». Revisa los ids de los cafés antes de aplicar.', c.pid, c.nombre;
    end if;
  end loop;

  select id into v_pid from public.products where categoria_id = 'membresias' and nombre = 'Membresía Oficina (30 días)';
  if v_pid is null then
    insert into public.products (categoria_id, nombre, descripcion, precio_centimos, activo, disponible)
    values ('membresias', 'Membresía Oficina (30 días)',
            '1 café al día de lunes a viernes de 10 a 12 h durante 30 días. Se cobra con el socio asignado a la cuenta.',
            1000, true, true)
    returning id into v_pid;
  end if;

  insert into public.membresia_planes (id, nombre, tipo, product_id, dias, dias_semana, hora_desde, hora_hasta, hora_anunciada, minutos_ticket)
  values ('oficina-30d', 'Membresía Oficina', 'periodo', v_pid, 30, '{1,2,3,4,5}', '10:00', '13:00', '12:00', 30)
  on conflict (id) do nothing;

  for c in
    select * from (values (1, 'socio-cafe-solo', 'Café socio · Solo', 'Café solo', 901),
                          (2, 'socio-cafe-con-leche', 'Café socio · Con leche', 'Café con leche', 902),
                          (3, 'socio-cortado', 'Café socio · Cortado', 'Cortado', 903),
                          (73, 'socio-te', 'Café socio · Té', 'Té', 904)) v(pid, promo, titulo, contenido, orden)
  loop
    insert into public.promotions (id, nombre, descuento_texto, solo_club, activa, publicada, tipo, precio_centimos,
                                   descripcion, contenidos, orden, max_usos, ventana_usos)
    values (c.promo, c.titulo, 'Membresía', true, true, false, 'obsequio', 0,
            'Café del día de la Membresía Oficina. No se publica: lo saca el socio desde «Mi membresía».',
            array['1 × ' || c.contenido], c.orden, null, 'dia')
    on conflict (id) do nothing;
    insert into public.promotion_items (promo_id, product_id, cantidad)
    select c.promo, c.pid, 1
    where not exists (select 1 from public.promotion_items where promo_id = c.promo);
    insert into public.membresia_plan_promos (plan_id, promo_id) values ('oficina-30d', c.promo)
    on conflict do nothing;
  end loop;
end;
$$;
