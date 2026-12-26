-- =====================================================================
-- Inventario INV4b: el contenido de los eventos resta al terminar (docs/gestion/INVENTARIO.md §4, INV-D12)
--
-- · No resta al pasar a «Realizado»: un evento pasa a «Realizado» solo al terminar de pagarse, y eso puede ser
--   antes de celebrarse. Lo apunta el admin en Panel → Inventario → Eventos, cuando el evento ha terminado y
--   con lo que se sirvió de verdad (lo que sobra no resta).
-- · Se propone lo acordado (evento_items): un producto de la carta resta su receta, como una venta; un concepto
--   libre se enlaza a un ingrediente con su cantidad; se pueden añadir ingredientes que no estaban en el acuerdo.
-- · Hora del movimiento: la de fin que pone el admin (no antes del inicio del evento ni en el futuro).
-- · «Sin consumo de stock»: queda apuntado sin restar. Corregir = anular el apunte entero y volver a apuntarlo.
-- · Salen los eventos confirmados o realizados de los últimos 30 días ya celebrados. Los cancelados, nunca.
-- · Solo admins. Eventos no cambia: Inventario lee sus tablas desde aquí (ARQUITECTURA.md §4, regla 2).
-- =====================================================================

CREATE TABLE IF NOT EXISTS "public"."inventario_eventos" (
    "id" "uuid" NOT NULL PRIMARY KEY,                                   -- del navegador: doble toque = un apunte
    "evento_id" "uuid" NOT NULL REFERENCES "public"."eventos"("id") ON DELETE RESTRICT,
    "estado" "text" DEFAULT 'apuntado' NOT NULL,
    "sin_consumo" boolean DEFAULT false NOT NULL,
    "fin_at" timestamp with time zone NOT NULL,
    "servido" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,                   -- lo que puso el admin (productos e ingredientes)
    "apuntado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "apuntado_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "anulado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "anulado_at" timestamp with time zone,
    "anulado_motivo" "text",
    CONSTRAINT "inventario_eventos_estado_check" CHECK ("estado" IN ('apuntado', 'anulado')),
    CONSTRAINT "inventario_eventos_anulado_check" CHECK (("estado" = 'anulado') = ("anulado_at" IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS "inventario_eventos_uno" ON "public"."inventario_eventos" ("evento_id") WHERE "estado" = 'apuntado';
ALTER TABLE "public"."inventario_eventos" ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE "public"."inventario_eventos" IS 'Inventario: lo que se sirvió en cada evento (resta al terminar, INV4b).';

-- Un apunte anulado no se cambia; ninguno se borra.
CREATE OR REPLACE FUNCTION "public"."_inventario_evento_cerrado"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'DELETE' or old.estado = 'anulado' then
    raise exception 'INVENTARIO_INMUTABLE' using errcode = '42501';
  end if;
  return new;
end;
$$;
CREATE OR REPLACE TRIGGER "inventario_eventos_cerrado" BEFORE UPDATE OR DELETE ON "public"."inventario_eventos"
  FOR EACH ROW EXECUTE FUNCTION "public"."_inventario_evento_cerrado"();

ALTER TABLE "public"."stock_movimientos" ADD COLUMN IF NOT EXISTS "evento_apunte_id" "uuid";
CREATE INDEX IF NOT EXISTS "stock_movimientos_evento_idx" ON "public"."stock_movimientos" ("evento_apunte_id") WHERE "evento_apunte_id" IS NOT NULL;

-- Hora de inicio de un evento (Madrid): su hora, o las 00:00 si no tiene.
CREATE OR REPLACE FUNCTION "public"."_inventario_evento_inicio"("ev" "public"."eventos") RETURNS timestamp with time zone
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  select (ev.fecha + coalesce(ev.hora_inicio, time '00:00')) at time zone 'Europe/Madrid';
$$;

-- Qué resta lo servido: [{product_id, cantidad}] por receta y [{insumo_id, cantidad (base)}] tal cual.
CREATE OR REPLACE FUNCTION "public"."_inventario_evento_resta"("p_productos" "jsonb", "p_ingredientes" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  x        jsonb;
  v_prod   integer;
  v_ins    integer;
  v_cant   numeric;
  vistos_p integer[] := '{}';
  vistos_i integer[] := '{}';
begin
  if coalesce(jsonb_typeof(p_productos), 'array') <> 'array' or coalesce(jsonb_typeof(p_ingredientes), 'array') <> 'array' then
    raise exception 'INVENTARIO_EVENTO_DATOS' using errcode = 'P0001';
  end if;
  if jsonb_array_length(coalesce(p_productos, '[]')) + jsonb_array_length(coalesce(p_ingredientes, '[]')) > 200 then
    raise exception 'INVENTARIO_DEMASIADAS_LINEAS' using errcode = 'P0001';
  end if;
  for x in select value from jsonb_array_elements(coalesce(p_productos, '[]')) loop
    v_prod := case when jsonb_typeof(x -> 'product_id') = 'number' then (x ->> 'product_id')::numeric::integer end;
    v_cant := case when jsonb_typeof(x -> 'cantidad') = 'number' then (x ->> 'cantidad')::numeric end;
    if v_prod is null or not exists (select 1 from public.products where id = v_prod) then
      raise exception 'INVENTARIO_EVENTO_PRODUCTO' using errcode = 'P0001';
    end if;
    if v_cant is null or v_cant < 0 or v_cant > 99999 then raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001'; end if;
    if v_prod = any (vistos_p) then raise exception 'INVENTARIO_LINEA_REPETIDA' using errcode = 'P0001'; end if;
    vistos_p := vistos_p || v_prod;
  end loop;
  for x in select value from jsonb_array_elements(coalesce(p_ingredientes, '[]')) loop
    v_ins := case when jsonb_typeof(x -> 'insumo_id') = 'number' then (x ->> 'insumo_id')::numeric::integer end;
    v_cant := case when jsonb_typeof(x -> 'cantidad') = 'number' then (x ->> 'cantidad')::numeric end;
    perform public._inventario_insumo(v_ins);   -- existe y con «Controlar stock»
    if v_cant is null or v_cant <= 0 or v_cant >= 100000000 then raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001'; end if;
    if v_ins = any (vistos_i) then raise exception 'INVENTARIO_LINEA_REPETIDA' using errcode = 'P0001'; end if;
    vistos_i := vistos_i || v_ins;
  end loop;

  return jsonb_build_object(
    'resta', coalesce((
      select jsonb_agg(jsonb_build_object('insumo_id', i.id, 'nombre', i.nombre, 'unidad_base', i.unidad_base,
                                          'cantidad_formato', i.cantidad_formato, 'formato', i.formato, 'cantidad', t.cantidad)
                       order by i.nombre)
      from (
        select u.insumo_id, round(sum(u.cantidad), 3) cantidad
        from (
          select r.insumo_id, (p ->> 'cantidad')::numeric * r.cantidad / (i2.rendimiento_pct / 100) / (1 - r.merma_pct / 100) cantidad
          from jsonb_array_elements(coalesce(p_productos, '[]')) p
          join public.recetas r on r.product_id = (p ->> 'product_id')::numeric::integer
          join public.insumos i2 on i2.id = r.insumo_id and i2.controlar_stock
          union all
          select (g ->> 'insumo_id')::numeric::integer, (g ->> 'cantidad')::numeric
          from jsonb_array_elements(coalesce(p_ingredientes, '[]')) g
        ) u
        group by u.insumo_id
      ) t
      join public.insumos i on i.id = t.insumo_id
      where t.cantidad > 0), '[]'::jsonb),
    'sin_receta', coalesce((
      select jsonb_agg(pr.nombre order by pr.nombre)
      from jsonb_array_elements(coalesce(p_productos, '[]')) p
      join public.products pr on pr.id = (p ->> 'product_id')::numeric::integer
      where (p ->> 'cantidad')::numeric > 0
        and not exists (select 1 from public.recetas r join public.insumos i on i.id = r.insumo_id and i.controlar_stock
                        where r.product_id = pr.id)), '[]'::jsonb));
end;
$$;

-- Lista: pendientes (ya celebrados, últimos 30 días, sin apuntar) y apuntados (últimos 30 días).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_eventos"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  perform public._exigir_admin();
  return jsonb_build_object(
    'pendientes', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'fecha', e.fecha, 'hora_inicio', e.hora_inicio,
                                          'personas', e.personas, 'estado', e.estado,
                                          'lineas', (select count(*) from public.evento_items it where it.evento_id = e.id))
                       order by e.fecha desc, e.hora_inicio desc nulls last)
      from public.eventos e
      where e.estado in ('confirmado', 'realizado') and e.fecha between v_hoy - 30 and v_hoy
        and public._inventario_evento_inicio(e) <= now()
        and not exists (select 1 from public.inventario_eventos a where a.evento_id = e.id and a.estado = 'apuntado')), '[]'::jsonb),
    'apuntados', coalesce((
      select jsonb_agg(jsonb_build_object('apunte_id', a.id, 'evento_id', e.id, 'nombre', e.nombre, 'fecha', e.fecha,
                                          'fin_at', a.fin_at, 'sin_consumo', a.sin_consumo, 'apuntado_at', a.apuntado_at,
                                          'apuntado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = a.apuntado_por),
                                          'movimientos', (select count(*) from public.stock_movimientos s where s.evento_apunte_id = a.id and s.tipo = 'evento'))
                       order by a.fin_at desc)
      from public.inventario_eventos a join public.eventos e on e.id = a.evento_id
      where a.estado = 'apuntado' and a.fin_at > now() - interval '30 days'), '[]'::jsonb));
end;
$$;

-- Un evento con lo acordado, para apuntar lo servido.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_evento"("p_evento_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  ev public.eventos;
begin
  perform public._exigir_admin();
  select * into ev from public.eventos where id = p_evento_id;
  if not found then raise exception 'INVENTARIO_EVENTO' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'evento', jsonb_build_object('id', ev.id, 'nombre', ev.nombre, 'fecha', ev.fecha, 'hora_inicio', ev.hora_inicio,
                                 'personas', ev.personas, 'estado', ev.estado, 'inicio_at', public._inventario_evento_inicio(ev)),
    'acordado', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', it.id, 'product_id', it.product_id, 'concepto', it.concepto, 'cantidad', it.cantidad,
          'nombre', coalesce(pr.nombre, it.concepto),
          'con_receta', it.product_id is not null and exists (
            select 1 from public.recetas r join public.insumos i on i.id = r.insumo_id and i.controlar_stock where r.product_id = it.product_id))
        order by it.orden, it.id)
      from public.evento_items it left join public.products pr on pr.id = it.product_id
      where it.evento_id = ev.id), '[]'::jsonb),
    'apunte', (
      select jsonb_build_object('id', a.id, 'fin_at', a.fin_at, 'sin_consumo', a.sin_consumo, 'servido', a.servido)
      from public.inventario_eventos a where a.evento_id = ev.id and a.estado = 'apuntado'));
end;
$$;

-- Ver qué resta (p_confirmar = false) o apuntarlo.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_evento_apuntar"("p_id" "uuid", "p_evento_id" "uuid", "p_fin_at" timestamp with time zone,
    "p_productos" "jsonb", "p_ingredientes" "jsonb", "p_sin_consumo" boolean, "p_confirmar" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid  uuid := public._exigir_admin();
  ev   public.eventos;
  res  jsonb;
  v_n  integer;
begin
  if p_id is null then raise exception 'INVENTARIO_SOLICITUD' using errcode = 'P0001'; end if;
  if exists (select 1 from public.inventario_eventos where id = p_id) then
    return jsonb_build_object('aplicada', true, 'repetido', true, 'apunte_id', p_id);
  end if;
  select * into ev from public.eventos where id = p_evento_id for update;
  if not found then raise exception 'INVENTARIO_EVENTO' using errcode = 'P0001'; end if;
  if ev.estado not in ('confirmado', 'realizado') then raise exception 'INVENTARIO_EVENTO_ESTADO' using errcode = 'P0001'; end if;
  if exists (select 1 from public.inventario_eventos where evento_id = ev.id and estado = 'apuntado') then
    raise exception 'INVENTARIO_EVENTO_APUNTADO' using errcode = 'P0001';
  end if;
  if p_fin_at is null or p_fin_at > now() + interval '5 minutes' or p_fin_at < public._inventario_evento_inicio(ev) then
    raise exception 'INVENTARIO_EVENTO_FIN' using errcode = 'P0001';
  end if;

  if coalesce(p_sin_consumo, false) then
    res := jsonb_build_object('resta', '[]'::jsonb, 'sin_receta', '[]'::jsonb);
  else
    res := public._inventario_evento_resta(p_productos, p_ingredientes);
    if jsonb_array_length(res -> 'resta') = 0 then raise exception 'INVENTARIO_EVENTO_VACIO' using errcode = 'P0001'; end if;
  end if;
  if not coalesce(p_confirmar, false) then return res || jsonb_build_object('aplicada', false); end if;

  insert into public.inventario_eventos (id, evento_id, sin_consumo, fin_at, servido, apuntado_por)
  values (p_id, ev.id, coalesce(p_sin_consumo, false), p_fin_at,
          case when coalesce(p_sin_consumo, false) then '{}'::jsonb
               else jsonb_build_object('productos', coalesce(p_productos, '[]'), 'ingredientes', coalesce(p_ingredientes, '[]')) end,
          uid);
  insert into public.stock_movimientos (insumo_id, tipo, cantidad, efecto_at, actor, nota, evento_apunte_id)
  select (r ->> 'insumo_id')::integer, 'evento', -(r ->> 'cantidad')::numeric, p_fin_at, uid, left('Evento · ' || ev.nombre, 300), p_id
  from jsonb_array_elements(res -> 'resta') r;
  get diagnostics v_n = row_count;
  return res || jsonb_build_object('aplicada', true, 'apunte_id', p_id, 'movimientos', v_n);
end;
$$;

-- Anula un apunte entero: crea los movimientos contrarios (con la misma hora). Luego se puede volver a apuntar.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_evento_anular"("p_apunte_id" "uuid", "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  v_motivo text := public._inventario_motivo(p_motivo);
  v_n      integer;
begin
  update public.inventario_eventos set estado = 'anulado', anulado_por = uid, anulado_at = now(), anulado_motivo = v_motivo
  where id = p_apunte_id and estado = 'apuntado';
  if not found then raise exception 'INVENTARIO_YA_ANULADO' using errcode = 'P0001'; end if;
  insert into public.stock_movimientos (insumo_id, tipo, cantidad, efecto_at, actor, motivo, anula_id, evento_apunte_id)
  select s.insumo_id, 'anulacion', -s.cantidad, s.efecto_at, uid, v_motivo, s.id, p_apunte_id
  from public.stock_movimientos s
  where s.evento_apunte_id = p_apunte_id and s.tipo = 'evento'
    and not exists (select 1 from public.stock_movimientos a where a.anula_id = s.id);
  get diagnostics v_n = row_count;
  return jsonb_build_object('anulados', v_n);
end;
$$;

-- Permisos
REVOKE ALL ON TABLE "public"."inventario_eventos" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."inventario_eventos" TO "service_role";

REVOKE ALL ON FUNCTION "public"."_inventario_evento_cerrado"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_evento_inicio"("ev" "public"."eventos") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_evento_resta"("p_productos" "jsonb", "p_ingredientes" "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_eventos"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_evento"("p_evento_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_evento_apuntar"("p_id" "uuid", "p_evento_id" "uuid", "p_fin_at" timestamp with time zone, "p_productos" "jsonb", "p_ingredientes" "jsonb", "p_sin_consumo" boolean, "p_confirmar" boolean) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_evento_anular"("p_apunte_id" "uuid", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_evento_cerrado"() TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_evento_inicio"("ev" "public"."eventos") TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_evento_resta"("p_productos" "jsonb", "p_ingredientes" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_eventos"() TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_evento"("p_evento_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_evento_apuntar"("p_id" "uuid", "p_evento_id" "uuid", "p_fin_at" timestamp with time zone, "p_productos" "jsonb", "p_ingredientes" "jsonb", "p_sin_consumo" boolean, "p_confirmar" boolean) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_evento_anular"("p_apunte_id" "uuid", "p_motivo" "text") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_eventos"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_evento"("p_evento_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_evento_apuntar"("p_id" "uuid", "p_evento_id" "uuid", "p_fin_at" timestamp with time zone, "p_productos" "jsonb", "p_ingredientes" "jsonb", "p_sin_consumo" boolean, "p_confirmar" boolean) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_evento_anular"("p_apunte_id" "uuid", "p_motivo" "text") TO "authenticated";

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS): un evento confirmado de hoy o de los últimos 30 días, ya empezado.
--   admin_inventario_eventos()                       → sale en «pendientes»
--   apuntar 35 de 40 cañas, p_confirmar = false      → resta 35 × 222,2 ml, sin crear nada
--   apuntar con p_confirmar = true                   → movimientos «Evento · nombre» a la hora de fin
--   apuntarlo otra vez                               → INVENTARIO_EVENTO_APUNTADO
--   admin_inventario_evento_anular(<apunte>, 'x')    → el stock vuelve; se puede apuntar de nuevo
-- ---------------------------------------------------------------------
