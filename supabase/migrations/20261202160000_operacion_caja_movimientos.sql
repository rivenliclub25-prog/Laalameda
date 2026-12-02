-- =====================================================================
-- Caja C2: movimientos de caja (docs/operacion/CAJA.md; junto con G1 de docs/gestion/GASTOS.md)
--
-- · caja_movimientos: entradas y salidas de efectivo que no son ventas («Meter / Sacar efectivo»),
--   siempre con motivo (C-D5). Inmutable. Doble toque = un movimiento (client_request_id).
-- · Sin la caja de la jornada abierta no hay movimientos (CAJA_NO_ABIERTA).
-- · _caja_registrar_movimiento: la única forma de crear uno. La usan pos_movimiento_caja (TPV) y
--   pos_pagar_gasto_caja (Gastos, 20261202170000_gestion_gastos_caja.sql): caja sigue siendo la dueña
--   de sus filas (ARQUITECTURA.md §4, reglas 2 y 3).
-- · El cierre: efectivo esperado = apertura + efectivo neto + movimientos. Mismos parámetros que en C1.
-- =====================================================================

CREATE TABLE IF NOT EXISTS "public"."caja_movimientos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "jornada" "date" NOT NULL,
    "tipo" "text" NOT NULL CHECK ("tipo" IN ('entrada', 'salida')),
    -- Para qué: entrada → cambio / otro · salida → gasto / caja_fuerte / otro
    "motivo_tipo" "text" NOT NULL CHECK ("motivo_tipo" IN ('cambio', 'gasto', 'caja_fuerte', 'otro')),
    "importe_centimos" integer NOT NULL CHECK ("importe_centimos" > 0 AND "importe_centimos" < 10000000),
    "motivo" "text" NOT NULL CHECK ("length"("btrim"("motivo")) BETWEEN 1 AND 300),
    "client_request_id" "uuid" NOT NULL UNIQUE,
    "hecho_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "caja_movimientos_motivo_tipo" CHECK (
      ("tipo" = 'entrada' AND "motivo_tipo" IN ('cambio', 'otro'))
      OR ("tipo" = 'salida' AND "motivo_tipo" IN ('gasto', 'caja_fuerte', 'otro')))
);

CREATE INDEX IF NOT EXISTS "caja_movimientos_jornada" ON "public"."caja_movimientos" ("jornada", "at");

COMMENT ON TABLE "public"."caja_movimientos" IS
  'Caja C2: entradas y salidas de efectivo que no son ventas. Inmutable: un error se compensa con otro movimiento.';

ALTER TABLE "public"."caja_movimientos" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."caja_movimientos" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."caja_movimientos" TO "service_role";

CREATE OR REPLACE FUNCTION "public"."caja_movimientos_inmutable"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'DELETE' then
    raise exception 'CAJA_INMUTABLE' using errcode = '42501';
  end if;
  -- Única excepción: si se borra la cuenta de quien lo hizo, su id pasa a null.
  if (to_jsonb(new) - 'hecho_por') is distinct from (to_jsonb(old) - 'hecho_por')
     or (new.hecho_por is distinct from old.hecho_por and new.hecho_por is not null) then
    raise exception 'CAJA_INMUTABLE' using errcode = '42501';
  end if;
  return new;
end;
$$;

CREATE OR REPLACE TRIGGER "caja_movimientos_inmutable" BEFORE DELETE OR UPDATE ON "public"."caja_movimientos"
  FOR EACH ROW EXECUTE FUNCTION "public"."caja_movimientos_inmutable"();

REVOKE ALL ON FUNCTION "public"."caja_movimientos_inmutable"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."caja_movimientos_inmutable"() TO "service_role";

-- El cierre guarda los movimientos que sumó (se añade, no se quita nada).
ALTER TABLE "public"."cierres_jornada" ADD COLUMN IF NOT EXISTS "movimientos_centimos" integer;

-- ---------------------------------------------------------------------
-- Ayudantes
-- ---------------------------------------------------------------------

-- Entradas − salidas de una jornada.
CREATE OR REPLACE FUNCTION "public"."_caja_movimientos_neto"("p_jornada" "date") RETURNS integer
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(sum(case when m.tipo = 'entrada' then m.importe_centimos else -m.importe_centimos end), 0)::integer
  from public.caja_movimientos m where m.jornada = p_jornada;
$$;

-- Los movimientos de una jornada, con el nombre de quien los hizo.
CREATE OR REPLACE FUNCTION "public"."_caja_movimientos_lista"("p_jornada" "date") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'tipo', m.tipo, 'motivo_tipo', m.motivo_tipo, 'importe_centimos', m.importe_centimos,
    'motivo', m.motivo, 'at', m.at,
    'hecho_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = m.hecho_por)) order by m.at), '[]'::jsonb)
  from public.caja_movimientos m where m.jornada = p_jornada;
$$;

-- Crea un movimiento en la jornada actual. Exige la caja abierta. Doble toque = el mismo movimiento.
CREATE OR REPLACE FUNCTION "public"."_caja_registrar_movimiento"("p_tipo" "text", "p_motivo_tipo" "text", "p_importe_centimos" integer, "p_motivo" "text", "p_client_request_id" "uuid", "p_uid" "uuid") RETURNS "public"."caja_movimientos"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  j     date := public._jornada_fecha();
  v_mot text := nullif(btrim(coalesce(p_motivo, '')), '');
  m     public.caja_movimientos%rowtype;
begin
  if p_client_request_id is null then raise exception 'SOLICITUD_INVALIDA'; end if;
  select * into m from public.caja_movimientos where client_request_id = p_client_request_id;
  if found then
    if m.hecho_por is distinct from p_uid then raise exception 'SOLICITUD_INVALIDA'; end if;
    return m;
  end if;

  if p_tipo not in ('entrada', 'salida')
     or not ((p_tipo = 'entrada' and p_motivo_tipo in ('cambio', 'otro'))
             or (p_tipo = 'salida' and p_motivo_tipo in ('gasto', 'caja_fuerte', 'otro'))) then
    raise exception 'SOLICITUD_INVALIDA';
  end if;
  if p_importe_centimos is null or p_importe_centimos <= 0 or p_importe_centimos >= 10000000 then
    raise exception 'IMPORTE_INVALIDO';
  end if;
  if v_mot is null then raise exception 'MOTIVO_OBLIGATORIO'; end if;
  if length(v_mot) > 300 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  if not exists (select 1 from public.caja_aperturas where jornada = j) then raise exception 'CAJA_NO_ABIERTA'; end if;

  insert into public.caja_movimientos (jornada, tipo, motivo_tipo, importe_centimos, motivo, client_request_id, hecho_por)
  values (j, p_tipo, p_motivo_tipo, p_importe_centimos, v_mot, p_client_request_id, p_uid)
  returning * into m;
  return m;
end;
$$;

REVOKE ALL ON FUNCTION "public"."_caja_movimientos_neto"("p_jornada" "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_caja_movimientos_lista"("p_jornada" "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_caja_registrar_movimiento"("p_tipo" "text", "p_motivo_tipo" "text", "p_importe_centimos" integer, "p_motivo" "text", "p_client_request_id" "uuid", "p_uid" "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_caja_movimientos_neto"("p_jornada" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."_caja_movimientos_lista"("p_jornada" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."_caja_registrar_movimiento"("p_tipo" "text", "p_motivo_tipo" "text", "p_importe_centimos" integer, "p_motivo" "text", "p_client_request_id" "uuid", "p_uid" "uuid") TO "service_role";

-- ---------------------------------------------------------------------
-- TPV: meter o sacar efectivo y ver los movimientos
-- ---------------------------------------------------------------------

-- «Meter efectivo» (cambio / otro) o «Sacar efectivo» (caja fuerte / otro). Pagar un gasto va por
-- pos_pagar_gasto_caja, que crea a la vez el gasto con su foto (G-D2).
CREATE OR REPLACE FUNCTION "public"."pos_movimiento_caja"("p_tipo" "text", "p_motivo_tipo" "text", "p_importe_centimos" integer, "p_motivo" "text", "p_client_request_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._pos_exigir_personal();
  m   public.caja_movimientos%rowtype;
begin
  if p_motivo_tipo = 'gasto' then raise exception 'CAJA_GASTO_CON_FOTO'; end if;
  m := public._caja_registrar_movimiento(p_tipo, p_motivo_tipo, p_importe_centimos, p_motivo, p_client_request_id, uid);
  return public.pos_movimientos_caja(m.jornada);
end;
$$;

-- Movimientos de una jornada (null = la actual) y su neto.
CREATE OR REPLACE FUNCTION "public"."pos_movimientos_caja"("p_jornada" "date" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  j date := coalesce(p_jornada, public._jornada_fecha());
begin
  perform public._pos_exigir_personal();
  if j > public._jornada_fecha() then raise exception 'JORNADA_INVALIDA'; end if;
  return jsonb_build_object(
    'jornada', j,
    'neto_centimos', public._caja_movimientos_neto(j),
    'movimientos', public._caja_movimientos_lista(j));
end;
$$;

REVOKE ALL ON FUNCTION "public"."pos_movimiento_caja"("p_tipo" "text", "p_motivo_tipo" "text", "p_importe_centimos" integer, "p_motivo" "text", "p_client_request_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_movimientos_caja"("p_jornada" "date") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_movimiento_caja"("p_tipo" "text", "p_motivo_tipo" "text", "p_importe_centimos" integer, "p_motivo" "text", "p_client_request_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_movimientos_caja"("p_jornada" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."pos_movimiento_caja"("p_tipo" "text", "p_motivo_tipo" "text", "p_importe_centimos" integer, "p_motivo" "text", "p_client_request_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."pos_movimientos_caja"("p_jornada" "date") TO "service_role";

-- ---------------------------------------------------------------------
-- Cierre de jornada con los movimientos (mismos parámetros que en C1)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."pos_cerrar_jornada"("p_jornada" "date", "p_efectivo_contado_centimos" integer, "p_notas" "text", "p_fondo_siguiente_centimos" integer DEFAULT NULL) RETURNS "public"."cierres_jornada"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._pos_exigir_personal();
  v_res    jsonb;
  v_mesas  text;
  v_ef     integer;
  v_ap     integer;
  v_mov    integer;
  v_ver    integer;
  nuevo    public.cierres_jornada%rowtype;
begin
  if p_jornada is null or p_jornada > public._jornada_fecha() then raise exception 'JORNADA_INVALIDA'; end if;
  -- C-D6: el efectivo contado es obligatorio.
  if p_efectivo_contado_centimos is null then raise exception 'EFECTIVO_CONTADO_OBLIGATORIO'; end if;
  if p_efectivo_contado_centimos < 0 then raise exception 'IMPORTE_INVALIDO'; end if;
  if p_fondo_siguiente_centimos is not null
     and (p_fondo_siguiente_centimos < 0 or p_fondo_siguiente_centimos > p_efectivo_contado_centimos) then
    raise exception 'CAJA_FONDO_INVALIDO';
  end if;
  if p_notas is not null and length(trim(p_notas)) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;

  -- Dos cierres a la vez de la misma jornada: el segundo espera al primero.
  perform pg_advisory_xact_lock(hashtext('cierre_jornada'), (p_jornada - date '2000-01-01'));

  -- EV-D14: las cuentas de evento no bloquean el cierre.
  select string_agg(coalesce(m.nombre, 'Barra'), ', ' order by m.orden, m.nombre) into v_mesas
  from public.orders o left join public.mesas m on m.id = o.mesa_id
  where o.estado = 'abierta' and o.jornada <= p_jornada and o.origen <> 'evento';
  if v_mesas is not null then raise exception 'MESAS_ABIERTAS' using detail = v_mesas; end if;

  v_res := public._resumen_caja(p_jornada, p_jornada);
  v_ef := (v_res -> 'por_metodo' -> 'efectivo' ->> 'neto_centimos')::integer;
  v_ap := (public._caja_apertura(p_jornada)).efectivo_centimos;   -- null en jornadas sin apertura (C-D9)
  v_mov := public._caja_movimientos_neto(p_jornada);
  select coalesce(max(version), 0) + 1 into v_ver from public.cierres_jornada where jornada = p_jornada;

  insert into public.cierres_jornada (
    jornada, version, cerrado_por, ventas, cobrado_centimos, descuentos_centimos, devuelto_centimos,
    neto_centimos, efectivo_neto_centimos, efectivo_contado_centimos, descuadre_centimos, notas, resumen,
    apertura_centimos, fondo_siguiente_centimos, movimientos_centimos)
  values (
    p_jornada, v_ver, uid, (v_res ->> 'ventas')::integer, (v_res ->> 'cobrado_centimos')::integer,
    (v_res ->> 'descuentos_centimos')::integer, (v_res ->> 'devuelto_centimos')::integer,
    (v_res ->> 'neto_centimos')::integer, v_ef, p_efectivo_contado_centimos,
    p_efectivo_contado_centimos - (coalesce(v_ap, 0) + v_ef + v_mov), nullif(trim(coalesce(p_notas, '')), ''), v_res,
    v_ap, p_fondo_siguiente_centimos, v_mov)
  returning * into nuevo;
  return nuevo;
end;
$$;

-- El estado de la jornada añade los movimientos. Resto igual que en C1.
CREATE OR REPLACE FUNCTION "public"."pos_estado_jornada"("p_jornada" "date") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  c        public.cierres_jornada%rowtype;
  v_res    jsonb;
  v_mesas  text[];
  a        public.caja_aperturas%rowtype;
  v_mov    integer;
begin
  perform public._pos_exigir_personal();
  if p_jornada is null or p_jornada > public._jornada_fecha() then raise exception 'JORNADA_INVALIDA'; end if;

  v_res := public._resumen_caja(p_jornada, p_jornada);
  select coalesce(array_agg(coalesce(m.nombre, 'Barra') order by m.orden, m.nombre), '{}') into v_mesas
  from public.orders o left join public.mesas m on m.id = o.mesa_id
  where o.estado = 'abierta' and o.jornada <= p_jornada and o.origen <> 'evento';

  select * into c from public.cierres_jornada
  where jornada = p_jornada order by version desc limit 1;

  a := public._caja_apertura(p_jornada);
  v_mov := public._caja_movimientos_neto(p_jornada);

  return jsonb_build_object(
    'jornada', p_jornada,
    'actual', p_jornada = public._jornada_fecha(),
    'resumen', v_res,
    'mesas_abiertas', to_jsonb(v_mesas),
    'ultimo_cierre', case when c.id is null then null else to_jsonb(c) end,
    'ventas_despues_del_cierre', case when c.id is null then 0 else
      (v_res ->> 'ventas')::integer - c.ventas end,
    'neto_despues_del_cierre_centimos', case when c.id is null then 0 else
      (v_res ->> 'neto_centimos')::integer - c.neto_centimos end,
    'apertura_centimos', a.efectivo_centimos,
    'movimientos_centimos', v_mov,
    'movimientos', public._caja_movimientos_lista(p_jornada),
    'movimientos_despues_del_cierre_centimos', case when c.id is null then 0 else
      v_mov - coalesce(c.movimientos_centimos, 0) end
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, consola del navegador con sesión de camarero y la caja abierta con 150 €):
--
--   await supabase.rpc('pos_movimiento_caja', { p_tipo: 'salida', p_motivo_tipo: 'caja_fuerte',
--     p_importe_centimos: 10000, p_motivo: 'A la caja fuerte', p_client_request_id: crypto.randomUUID() })
--   Repetir con el mismo client_request_id                                → un solo movimiento
--   p_motivo_tipo: 'gasto'                                                → CAJA_GASTO_CON_FOTO
--   Sin la caja abierta                                                   → CAJA_NO_ABIERTA
--   Venta de 620 € en efectivo y salida de 40 €: el cierre espera 150 + 620 − 40 = 730 €.
-- ---------------------------------------------------------------------
