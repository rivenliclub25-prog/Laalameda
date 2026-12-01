-- =====================================================================
-- Caja C1: apertura de caja (docs/operacion/CAJA.md)
--
-- · caja_aperturas: con cuánto efectivo empieza cada jornada. Inmutable; una corrección del admin es
--   otra fila con versión nueva (C-D4).
-- · Sin la caja de la jornada actual abierta no se puede (C-D1), comprobado en la base de datos:
--     - cobrar nada (insertar en sales: venta rápida, cobrar cuenta, cobrar parte, eventos),
--     - abrir una cuenta de mesa o de barra desde el TPV (los pedidos de socios desde la mesa sí entran),
--     - aceptar una ronda pedida desde la mesa.
--   Se hace con disparadores para no reescribir las funciones de cobro (EV-D13).
-- · El cierre: efectivo esperado = apertura + efectivo neto; contado obligatorio (C-D6); guarda el fondo
--   que se deja para mañana (C-D7), que la apertura siguiente propone.
-- · Jornadas anteriores (C-D9): sin apertura, su cierre no cambia (apertura 0).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabla
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."caja_aperturas" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "jornada" "date" NOT NULL,
    "version" integer DEFAULT 1 NOT NULL CHECK ("version" > 0),
    "efectivo_centimos" integer NOT NULL CHECK ("efectivo_centimos" >= 0 AND "efectivo_centimos" < 10000000),
    "desglose" "jsonb" CHECK ("desglose" IS NULL OR "jsonb_typeof"("desglose") = 'object'),
    "fondo_anterior_centimos" integer,
    "notas" "text" CHECK ("notas" IS NULL OR "length"("notas") <= 500),
    "abierta_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "abierta_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    UNIQUE ("jornada", "version")
);

COMMENT ON TABLE "public"."caja_aperturas" IS
  'Caja C1: efectivo con el que empieza cada jornada. Inmutable: una corrección es otra versión.';

ALTER TABLE "public"."caja_aperturas" ENABLE ROW LEVEL SECURITY;
-- Sin políticas: solo se lee y se escribe por las funciones de abajo.
REVOKE ALL ON TABLE "public"."caja_aperturas" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."caja_aperturas" TO "service_role";

CREATE OR REPLACE FUNCTION "public"."caja_aperturas_inmutable"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  if tg_op = 'DELETE' then
    raise exception 'CAJA_INMUTABLE' using errcode = '42501';
  end if;
  -- Única excepción (como en cierres_jornada): si se borra la cuenta de quien abrió, su id pasa a null.
  if (to_jsonb(new) - 'abierta_por') is distinct from (to_jsonb(old) - 'abierta_por')
     or (new.abierta_por is distinct from old.abierta_por and new.abierta_por is not null) then
    raise exception 'CAJA_INMUTABLE' using errcode = '42501';
  end if;
  return new;
end;
$$;

CREATE OR REPLACE TRIGGER "caja_aperturas_inmutable" BEFORE DELETE OR UPDATE ON "public"."caja_aperturas"
  FOR EACH ROW EXECUTE FUNCTION "public"."caja_aperturas_inmutable"();

REVOKE ALL ON FUNCTION "public"."caja_aperturas_inmutable"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."caja_aperturas_inmutable"() TO "service_role";

-- El cierre guarda con cuánto se abrió y cuánto se deja para mañana (se añade, no se quita nada).
ALTER TABLE "public"."cierres_jornada"
  ADD COLUMN IF NOT EXISTS "apertura_centimos" integer,
  ADD COLUMN IF NOT EXISTS "fondo_siguiente_centimos" integer
    CHECK ("fondo_siguiente_centimos" IS NULL OR "fondo_siguiente_centimos" >= 0);

-- ---------------------------------------------------------------------
-- 2. Ayudantes
-- ---------------------------------------------------------------------

-- La última versión de la apertura de una jornada (null si no se abrió).
CREATE OR REPLACE FUNCTION "public"."_caja_apertura"("p_jornada" "date") RETURNS "public"."caja_aperturas"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select * from public.caja_aperturas where jornada = p_jornada order by version desc limit 1;
$$;

-- Lo que se dejó de fondo en el último cierre anterior a la jornada (lo que la apertura propone).
CREATE OR REPLACE FUNCTION "public"."_caja_fondo_anterior"("p_jornada" "date") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select jsonb_build_object('centimos', c.fondo_siguiente_centimos, 'jornada', c.jornada)
  from public.cierres_jornada c
  where c.jornada < p_jornada
  order by c.jornada desc, c.version desc
  limit 1;
$$;

REVOKE ALL ON FUNCTION "public"."_caja_apertura"("p_jornada" "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_caja_fondo_anterior"("p_jornada" "date") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_caja_apertura"("p_jornada" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."_caja_fondo_anterior"("p_jornada" "date") TO "service_role";

-- ---------------------------------------------------------------------
-- 3. Estado, apertura y corrección
-- ---------------------------------------------------------------------

-- Estado de la caja de una jornada (null = la actual). Personal del bar.
CREATE OR REPLACE FUNCTION "public"."pos_estado_caja"("p_jornada" "date" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  j       date := coalesce(p_jornada, public._jornada_fecha());
  a       public.caja_aperturas%rowtype;
  v_fondo jsonb;
begin
  perform public._pos_exigir_personal();
  if j > public._jornada_fecha() then raise exception 'JORNADA_INVALIDA'; end if;

  a := public._caja_apertura(j);
  v_fondo := public._caja_fondo_anterior(j);

  return jsonb_build_object(
    'jornada', j,
    'actual', j = public._jornada_fecha(),
    'abierta', a.id is not null,
    'apertura', case when a.id is null then null else jsonb_build_object(
      'efectivo_centimos', a.efectivo_centimos,
      'version', a.version,
      'desglose', a.desglose,
      'fondo_anterior_centimos', a.fondo_anterior_centimos,
      'notas', a.notas,
      'abierta_por', a.abierta_por,
      'abierta_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = a.abierta_por),
      'abierta_at', a.abierta_at) end,
    'fondo_propuesto_centimos', (v_fondo ->> 'centimos')::integer,
    'fondo_jornada', v_fondo ->> 'jornada'
  );
end;
$$;

-- Abre la caja de la jornada actual. Cualquier camarero o admin (C-D2); una vez por jornada (C-D10).
CREATE OR REPLACE FUNCTION "public"."pos_abrir_caja"("p_efectivo_centimos" integer, "p_desglose" "jsonb" DEFAULT NULL, "p_notas" "text" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid     uuid := public._pos_exigir_personal();
  j       date := public._jornada_fecha();
  v_fondo integer;
  v_notas text := nullif(btrim(coalesce(p_notas, '')), '');
begin
  if p_efectivo_centimos is null or p_efectivo_centimos < 0 or p_efectivo_centimos >= 10000000 then
    raise exception 'IMPORTE_INVALIDO';
  end if;
  if v_notas is not null and length(v_notas) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  if p_desglose is not null and (jsonb_typeof(p_desglose) <> 'object' or length(p_desglose::text) > 2000) then
    raise exception 'CAJA_DESGLOSE_INVALIDO';
  end if;

  -- Dos aperturas a la vez: la segunda espera y encuentra la caja ya abierta.
  perform pg_advisory_xact_lock(hashtext('caja_apertura'), (j - date '2000-01-01'));
  if exists (select 1 from public.caja_aperturas where jornada = j) then raise exception 'CAJA_YA_ABIERTA'; end if;

  v_fondo := (public._caja_fondo_anterior(j) ->> 'centimos')::integer;
  -- Si no coincide con lo que se dejó en el último cierre, hay que explicarlo (C-D7).
  if v_fondo is not null and v_fondo <> p_efectivo_centimos and v_notas is null then
    raise exception 'CAJA_NOTA_OBLIGATORIA';
  end if;

  insert into public.caja_aperturas (jornada, version, efectivo_centimos, desglose, fondo_anterior_centimos, notas, abierta_por)
  values (j, 1, p_efectivo_centimos, p_desglose, v_fondo, v_notas, uid);

  return public.pos_estado_caja(j);
end;
$$;

-- Corrige la apertura de una jornada: solo admins, con motivo; la versión anterior se conserva (C-D4).
CREATE OR REPLACE FUNCTION "public"."admin_corregir_apertura"("p_jornada" "date", "p_efectivo_centimos" integer, "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  a       public.caja_aperturas%rowtype;
  v_mot   text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if not public.is_admin() then raise exception 'NO_ES_ADMIN' using errcode = '42501'; end if;
  if p_jornada is null or p_jornada > public._jornada_fecha() then raise exception 'JORNADA_INVALIDA'; end if;
  if p_efectivo_centimos is null or p_efectivo_centimos < 0 or p_efectivo_centimos >= 10000000 then
    raise exception 'IMPORTE_INVALIDO';
  end if;
  if v_mot is null then raise exception 'MOTIVO_OBLIGATORIO'; end if;
  if length(v_mot) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;

  perform pg_advisory_xact_lock(hashtext('caja_apertura'), (p_jornada - date '2000-01-01'));
  a := public._caja_apertura(p_jornada);
  if a.id is null then raise exception 'CAJA_NO_ABIERTA'; end if;

  insert into public.caja_aperturas (jornada, version, efectivo_centimos, desglose, fondo_anterior_centimos, notas, abierta_por)
  values (p_jornada, a.version + 1, p_efectivo_centimos, null, a.fondo_anterior_centimos,
          'Corrección: ' || v_mot, auth.uid());

  return public.pos_estado_caja(p_jornada);
end;
$$;

REVOKE ALL ON FUNCTION "public"."pos_estado_caja"("p_jornada" "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_abrir_caja"("p_efectivo_centimos" integer, "p_desglose" "jsonb", "p_notas" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_corregir_apertura"("p_jornada" "date", "p_efectivo_centimos" integer, "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_estado_caja"("p_jornada" "date") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_abrir_caja"("p_efectivo_centimos" integer, "p_desglose" "jsonb", "p_notas" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_corregir_apertura"("p_jornada" "date", "p_efectivo_centimos" integer, "p_motivo" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."pos_estado_caja"("p_jornada" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."pos_abrir_caja"("p_efectivo_centimos" integer, "p_desglose" "jsonb", "p_notas" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_corregir_apertura"("p_jornada" "date", "p_efectivo_centimos" integer, "p_motivo" "text") TO "service_role";

-- ---------------------------------------------------------------------
-- 4. Bloqueo sin caja abierta (C-D1)
-- ---------------------------------------------------------------------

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
    raise exception 'CAJA_NO_ABIERTA';
  end if;
  return new;
end;
$$;

REVOKE ALL ON FUNCTION "public"."_caja_exigir_abierta"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_caja_exigir_abierta"() TO "service_role";

-- Todo cobro pasa por un insert en sales.
CREATE OR REPLACE TRIGGER "sales_exige_caja" BEFORE INSERT ON "public"."sales"
  FOR EACH ROW EXECUTE FUNCTION "public"."_caja_exigir_abierta"();

-- Abrir una cuenta de mesa o de barra (y la venta rápida, que crea su cuenta ya pagada).
CREATE OR REPLACE TRIGGER "orders_exige_caja" BEFORE INSERT ON "public"."orders"
  FOR EACH ROW EXECUTE FUNCTION "public"."_caja_exigir_abierta"();

-- Aceptar una ronda pedida desde la mesa.
CREATE OR REPLACE TRIGGER "order_items_aceptar_exige_caja" BEFORE UPDATE OF "estado" ON "public"."order_items"
  FOR EACH ROW WHEN (OLD."estado" = 'pendiente' AND NEW."estado" = 'aceptada')
  EXECUTE FUNCTION "public"."_caja_exigir_abierta"();

-- ---------------------------------------------------------------------
-- 5. Cierre de jornada con la apertura
-- ---------------------------------------------------------------------

-- Mismos parámetros que antes más uno opcional (la web publicada sigue llamando con tres).
-- Se quita la versión de tres para que la llamada no sea ambigua; la nueva la sustituye en la misma migración.
DROP FUNCTION IF EXISTS "public"."pos_cerrar_jornada"("p_jornada" "date", "p_efectivo_contado_centimos" integer, "p_notas" "text");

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
  select coalesce(max(version), 0) + 1 into v_ver from public.cierres_jornada where jornada = p_jornada;

  insert into public.cierres_jornada (
    jornada, version, cerrado_por, ventas, cobrado_centimos, descuentos_centimos, devuelto_centimos,
    neto_centimos, efectivo_neto_centimos, efectivo_contado_centimos, descuadre_centimos, notas, resumen,
    apertura_centimos, fondo_siguiente_centimos)
  values (
    p_jornada, v_ver, uid, (v_res ->> 'ventas')::integer, (v_res ->> 'cobrado_centimos')::integer,
    (v_res ->> 'descuentos_centimos')::integer, (v_res ->> 'devuelto_centimos')::integer,
    (v_res ->> 'neto_centimos')::integer, v_ef, p_efectivo_contado_centimos,
    p_efectivo_contado_centimos - (coalesce(v_ap, 0) + v_ef), nullif(trim(coalesce(p_notas, '')), ''), v_res,
    v_ap, p_fondo_siguiente_centimos)
  returning * into nuevo;
  return nuevo;
end;
$$;

REVOKE ALL ON FUNCTION "public"."pos_cerrar_jornada"("p_jornada" "date", "p_efectivo_contado_centimos" integer, "p_notas" "text", "p_fondo_siguiente_centimos" integer) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_cerrar_jornada"("p_jornada" "date", "p_efectivo_contado_centimos" integer, "p_notas" "text", "p_fondo_siguiente_centimos" integer) TO "authenticated";
GRANT ALL ON FUNCTION "public"."pos_cerrar_jornada"("p_jornada" "date", "p_efectivo_contado_centimos" integer, "p_notas" "text", "p_fondo_siguiente_centimos" integer) TO "service_role";

-- El estado de la jornada (lo que enseña «Cerrar jornada») añade la apertura. Resto igual que en eventos.sql.
CREATE OR REPLACE FUNCTION "public"."pos_estado_jornada"("p_jornada" "date") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  c        public.cierres_jornada%rowtype;
  v_res    jsonb;
  v_mesas  text[];
  a        public.caja_aperturas%rowtype;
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
    'apertura_centimos', a.efectivo_centimos
  );
end;
$$;

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, desde la web o la consola del navegador con sesión de camarero):
--
--   Sin abrir caja:
--     await supabase.rpc('pos_venta_barra', {...})            → CAJA_NO_ABIERTA
--     await supabase.rpc('pos_abrir_mesa', { p_mesa_id })      → CAJA_NO_ABIERTA
--   await supabase.rpc('pos_abrir_caja', { p_efectivo_centimos: 15000 })   → abierta: true
--   Otra vez                                                   → CAJA_YA_ABIERTA
--   Venta rápida de 620 € en efectivo; cerrar con contado 77000 → descuadre 0 (cuadra).
--   Al día siguiente: pos_estado_caja → fondo_propuesto = el fondo que se dejó al cerrar;
--   abrir con otro importe sin notas → CAJA_NOTA_OBLIGATORIA.
-- ---------------------------------------------------------------------
