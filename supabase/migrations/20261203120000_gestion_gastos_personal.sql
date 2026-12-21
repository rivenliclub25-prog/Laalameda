-- =====================================================================
-- Gastos G1b: personal y nóminas (docs/gestion/GASTOS.md §9, G-D17)
--
-- · personal: lista propia (no profiles), solo para admins. No se borra: se da de baja.
-- · Un recibo de nómina es un gasto con documento «nomina», sin proveedor y con la persona y el mes.
--   Los nombres del personal no van a «proveedores» (que el camarero ve al autocompletar).
-- · admin_registrar_nomina: al mes propone su importe; por hora calcula horas × tarifa. Si el importe
--   no coincide con el propuesto, nota obligatoria. Dos nóminas de la misma persona y mes: aviso que se
--   puede confirmar (anticipo y resto). Foto del recibo obligatoria (mismo bucket «facturas»).
-- · Las nóminas salen del bar (no Respaldo) y una nómina no se convierte en factura al corregirla.
-- =====================================================================

CREATE TABLE IF NOT EXISTS "public"."personal" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "nombre" "text" NOT NULL CHECK ("length"("btrim"("nombre")) BETWEEN 1 AND 120),
    "zona" "text" NOT NULL CHECK ("zona" IN ('barra', 'cocina')),
    -- 'mes': importe fijo al mes · 'hora': tarifa por hora
    "forma_pago" "text" NOT NULL CHECK ("forma_pago" IN ('mes', 'hora')),
    "importe_centimos" integer NOT NULL CHECK ("importe_centimos" > 0 AND "importe_centimos" < 10000000),
    "activo" boolean DEFAULT true NOT NULL,
    "notas" "text" CHECK ("notas" IS NULL OR "length"("notas") <= 500),
    "creado_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "personal_nombre_unico" ON "public"."personal" ("lower"("btrim"("nombre")));

COMMENT ON TABLE "public"."personal" IS 'Gastos G1b: personal con su forma de pago. Solo admins. Datos reales: nunca en el repositorio (R-D13).';

ALTER TABLE "public"."personal" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."personal" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."personal" TO "service_role";

-- Gastos: el recibo de nómina (se amplía el check: añade, no quita), la persona y el mes.
ALTER TABLE "public"."gastos" DROP CONSTRAINT IF EXISTS "gastos_documento_check";
ALTER TABLE "public"."gastos" ADD CONSTRAINT "gastos_documento_check" CHECK ("documento" IN ('factura', 'cuenta_cobro', 'nomina'));
ALTER TABLE "public"."gastos" ALTER COLUMN "proveedor_id" DROP NOT NULL;
ALTER TABLE "public"."gastos"
  ADD COLUMN IF NOT EXISTS "personal_id" "uuid" REFERENCES "public"."personal"("id"),
  ADD COLUMN IF NOT EXISTS "nomina_mes" "date" CHECK ("nomina_mes" IS NULL OR EXTRACT(DAY FROM "nomina_mes") = 1);
ALTER TABLE "public"."gastos" DROP CONSTRAINT IF EXISTS "gastos_proveedor_o_persona";
ALTER TABLE "public"."gastos" ADD CONSTRAINT "gastos_proveedor_o_persona" CHECK (
  CASE WHEN "documento" = 'nomina'
       THEN "personal_id" IS NOT NULL AND "nomina_mes" IS NOT NULL AND "proveedor_id" IS NULL
       ELSE "proveedor_id" IS NOT NULL AND "personal_id" IS NULL AND "nomina_mes" IS NULL END);

CREATE INDEX IF NOT EXISTS "gastos_personal" ON "public"."gastos" ("personal_id", "nomina_mes") WHERE "personal_id" IS NOT NULL;

ALTER TABLE "public"."gasto_lineas"
  ADD COLUMN IF NOT EXISTS "horas" numeric(6,2) CHECK ("horas" IS NULL OR ("horas" > 0 AND "horas" <= 744));

-- ---------------------------------------------------------------------
-- Personal
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."admin_personal"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(p) || jsonb_build_object(
      'ultima_nomina', (select max(g.nomina_mes) from public.gastos g where g.personal_id = p.id and g.estado <> 'anulado'))
      order by not p.activo, lower(p.nombre))
    from public.personal p
  ), '[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."admin_guardar_personal"("p_id" "uuid", "p_nombre" "text", "p_zona" "text", "p_forma_pago" "text", "p_importe_centimos" integer, "p_activo" boolean, "p_notas" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_notas  text := nullif(btrim(coalesce(p_notas, '')), '');
  v_id     uuid;
begin
  perform public._exigir_admin();
  if length(v_nombre) < 1 or length(v_nombre) > 120 then raise exception 'PERSONAL_NOMBRE'; end if;
  if p_zona is null or p_zona not in ('barra', 'cocina') then raise exception 'PERSONAL_ZONA'; end if;
  if p_forma_pago is null or p_forma_pago not in ('mes', 'hora') then raise exception 'PERSONAL_FORMA_PAGO'; end if;
  if p_importe_centimos is null or p_importe_centimos <= 0 or p_importe_centimos >= 10000000 then raise exception 'IMPORTE_INVALIDO'; end if;
  if v_notas is not null and length(v_notas) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  if exists (select 1 from public.personal where lower(btrim(nombre)) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'PERSONAL_REPETIDO';
  end if;

  if p_id is null then
    insert into public.personal (nombre, zona, forma_pago, importe_centimos, activo, notas)
    values (v_nombre, p_zona, p_forma_pago, p_importe_centimos, coalesce(p_activo, true), v_notas)
    returning id into v_id;
  else
    update public.personal set nombre = v_nombre, zona = p_zona, forma_pago = p_forma_pago,
      importe_centimos = p_importe_centimos, activo = coalesce(p_activo, activo), notas = v_notas
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'PERSONAL_NO_EXISTE'; end if;
  end if;
  return public.admin_personal();
end;
$$;

-- ---------------------------------------------------------------------
-- Registrar una nómina
-- ---------------------------------------------------------------------

-- p_datos: personal_id, mes ('AAAA-MM'), horas (si cobra por hora), importe_centimos (opcional: si no,
-- el propuesto), fecha (día del pago o del recibo), metodo_pago, notas, confirmar_repetido.
CREATE OR REPLACE FUNCTION "public"."admin_registrar_nomina"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
  p        public.personal%rowtype;
  g        public.gastos%rowtype;
  v_mes    date;
  v_horas  numeric(6,2);
  v_prop   integer;
  v_total  integer;
  v_fecha  date;
  v_metodo text := coalesce(p_datos ->> 'metodo_pago', '');
  v_notas  text := nullif(btrim(coalesce(p_datos ->> 'notas', '')), '');
  v_desc   text;
begin
  if p_id is null or p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'SOLICITUD_INVALIDA'; end if;

  -- Doble toque: la misma nómina.
  select * into g from public.gastos where id = p_id;
  if found then
    if g.creado_por is distinct from uid then raise exception 'SOLICITUD_INVALIDA'; end if;
    return public._gasto_json(p_id, true);
  end if;

  select * into p from public.personal where id = nullif(p_datos ->> 'personal_id', '')::uuid;
  if not found then raise exception 'PERSONAL_NO_EXISTE'; end if;
  if not p.activo then raise exception 'PERSONAL_DE_BAJA'; end if;

  begin
    v_mes := to_date(p_datos ->> 'mes', 'YYYY-MM');
    v_horas := nullif(p_datos ->> 'horas', '')::numeric;
    v_total := nullif(p_datos ->> 'importe_centimos', '')::integer;
    v_fecha := coalesce(nullif(p_datos ->> 'fecha', '')::date, v_hoy);
  exception when others then
    raise exception 'SOLICITUD_INVALIDA';
  end;
  if v_mes is null or v_mes > date_trunc('month', v_hoy)::date or v_mes < v_hoy - 730 then raise exception 'NOMINA_MES'; end if;
  if v_fecha > v_hoy or v_fecha < v_hoy - 730 then raise exception 'GASTO_FECHA'; end if;

  if p.forma_pago = 'hora' then
    if v_horas is null or v_horas <= 0 or v_horas > 744 then raise exception 'NOMINA_HORAS'; end if;
    v_prop := round(v_horas * p.importe_centimos)::integer;
    v_desc := replace(rtrim(to_char(v_horas, 'FM9990.99'), '.'), '.', ',') || ' h × '
              || replace(to_char(p.importe_centimos / 100.0, 'FM99990.00'), '.', ',') || ' €';
  else
    v_horas := null;
    v_prop := p.importe_centimos;
  end if;
  v_total := coalesce(v_total, v_prop);
  if v_total <= 0 or v_total >= 10000000 then raise exception 'IMPORTE_INVALIDO'; end if;
  -- Ajuste (extras, días sin trabajar): se explica (G1b).
  if v_total <> v_prop and v_notas is null then raise exception 'NOMINA_NOTA_OBLIGATORIA'; end if;
  if v_notas is not null and length(v_notas) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;

  if v_metodo not in ('tarjeta', 'transferencia', 'domiciliacion', 'efectivo_fuera', 'pendiente') then
    raise exception 'GASTO_METODO';
  end if;

  -- Otra nómina de la misma persona y mes: se avisa (puede ser un anticipo y el resto).
  if coalesce((p_datos ->> 'confirmar_repetido')::boolean, false) is not true and exists (
    select 1 from public.gastos x where x.personal_id = p.id and x.nomina_mes = v_mes and x.estado <> 'anulado'
  ) then
    raise exception 'NOMINA_REPETIDA';
  end if;

  insert into public.gastos (id, documento, fecha, proveedor_id, personal_id, nomina_mes, concepto, total_centimos,
                             metodo_pago, origen, pagado_at, estado, notas, creado_por)
  values (p_id, 'nomina', v_fecha, null, p.id, v_mes, 'Nómina ' || to_char(v_mes, 'MM/YYYY'), v_total,
          v_metodo, 'bar', case when v_metodo = 'pendiente' then null else now() end, 'completo', v_notas, uid);

  insert into public.gasto_lineas (gasto_id, orden, categoria_id, zona, descripcion, importe_centimos, horas)
  values (p_id, 1, 'nominas', p.zona, v_desc, v_total, v_horas);

  perform public._gasto_guardar_archivos(p_id, p_archivos, uid);

  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle)
  values (p_id, 'creado', uid, jsonb_build_object('nomina', true, 'propuesto_centimos', v_prop, 'total_centimos', v_total));

  perform public._gasto_validar(p_id);
  return public._gasto_json(p_id, true);
end;
$$;

REVOKE ALL ON FUNCTION "public"."admin_personal"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_guardar_personal"("p_id" "uuid", "p_nombre" "text", "p_zona" "text", "p_forma_pago" "text", "p_importe_centimos" integer, "p_activo" boolean, "p_notas" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_registrar_nomina"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_personal"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_guardar_personal"("p_id" "uuid", "p_nombre" "text", "p_zona" "text", "p_forma_pago" "text", "p_importe_centimos" integer, "p_activo" boolean, "p_notas" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_registrar_nomina"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_personal"() TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_guardar_personal"("p_id" "uuid", "p_nombre" "text", "p_zona" "text", "p_forma_pago" "text", "p_importe_centimos" integer, "p_activo" boolean, "p_notas" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_registrar_nomina"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") TO "service_role";

-- ---------------------------------------------------------------------
-- Lo que ya existía, con las nóminas
-- ---------------------------------------------------------------------

-- El gasto entero: en una nómina, «proveedor» es el nombre de la persona.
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
              from public.gasto_eventos e where e.gasto_id = g.id), '[]'::jsonb) else null end)
  from public.gastos g
  left join public.proveedores p on p.id = g.proveedor_id
  left join public.personal pe on pe.id = g.personal_id
  where g.id = p_id;
$$;

-- Corregir: una nómina sigue siendo nómina (sin proveedor, sin Respaldo) y una factura no pasa a nómina.
CREATE OR REPLACE FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  g        public.gastos%rowtype;
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
  v_nomina boolean;
  v_doc    text;
  v_fecha  date;
  v_total  integer;
  v_iva    integer;
  v_origen text;
  v_prov   uuid;
  v_numero text := nullif(btrim(coalesce(p_datos ->> 'numero', '')), '');
  v_concep text := nullif(btrim(coalesce(p_datos ->> 'concepto', '')), '');
  v_notas  text := nullif(btrim(coalesce(p_datos ->> 'notas', '')), '');
  v_n      integer;
begin
  select * into g from public.gastos where id = p_id for update;
  if g.id is null then raise exception 'GASTO_NO_EXISTE'; end if;
  if g.estado = 'anulado' then raise exception 'GASTO_ANULADO'; end if;
  v_nomina := g.documento = 'nomina';

  v_doc := coalesce(p_datos ->> 'documento', g.documento);
  if v_nomina and v_doc <> 'nomina' then raise exception 'NOMINA_NO_SE_CONVIERTE'; end if;
  if not v_nomina and v_doc not in ('factura', 'cuenta_cobro') then raise exception 'GASTO_DOCUMENTO'; end if;
  begin
    v_fecha := coalesce((p_datos ->> 'fecha')::date, g.fecha);
    v_total := coalesce((p_datos ->> 'total_centimos')::integer, g.total_centimos);
    v_iva := nullif(p_datos ->> 'iva_centimos', '')::integer;
  exception when others then
    raise exception 'SOLICITUD_INVALIDA';
  end;
  if v_fecha > v_hoy or v_fecha < v_hoy - 3650 then raise exception 'GASTO_FECHA'; end if;
  if v_total <= 0 or v_total >= 100000000 then raise exception 'IMPORTE_INVALIDO'; end if;
  if v_iva is not null and (v_iva < 0 or v_iva > v_total) then raise exception 'GASTO_IVA'; end if;
  if g.metodo_pago = 'efectivo_caja' and v_total <> g.total_centimos then raise exception 'GASTO_CAJA_IMPORTE'; end if;
  v_origen := coalesce(nullif(p_datos ->> 'origen', ''), g.origen);
  if v_origen not in ('bar', 'respaldo') then raise exception 'SOLICITUD_INVALIDA'; end if;
  if v_nomina then v_origen := 'bar'; end if;
  if v_origen = 'respaldo' and g.metodo_pago = 'efectivo_caja' then raise exception 'GASTO_RESPALDO_CAJA'; end if;
  if v_numero is not null and length(v_numero) > 60 then raise exception 'GASTO_NUMERO'; end if;
  if v_concep is not null and length(v_concep) > 300 then raise exception 'GASTO_CONCEPTO'; end if;
  if v_notas is not null and length(v_notas) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;

  v_prov := case when v_nomina then null
                 when nullif(btrim(coalesce(p_datos ->> 'proveedor', '')), '') is null then g.proveedor_id
                 else public._gasto_proveedor(p_datos ->> 'proveedor', p_datos ->> 'proveedor_documento') end;

  update public.gastos set
    documento = v_doc, fecha = v_fecha, proveedor_id = v_prov, numero = v_numero, concepto = v_concep,
    total_centimos = v_total, iva_centimos = v_iva, origen = v_origen, notas = v_notas, actualizado_at = now()
  where id = p_id;

  if v_total <> g.total_centimos then
    select count(*) into v_n from public.gasto_lineas where gasto_id = p_id;
    if v_n = 1 then
      update public.gasto_lineas set importe_centimos = v_total where gasto_id = p_id;
    else
      update public.gastos set estado = 'por_repartir' where id = p_id;
    end if;
  end if;

  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle)
  values (p_id, 'corregido', uid, jsonb_build_object('antes', jsonb_build_object(
    'documento', g.documento, 'fecha', g.fecha, 'proveedor_id', g.proveedor_id, 'numero', g.numero, 'concepto', g.concepto,
    'total_centimos', g.total_centimos, 'iva_centimos', g.iva_centimos, 'origen', g.origen, 'notas', g.notas)));
  perform public._gasto_validar(p_id);
  return public._gasto_json(p_id, true);
end;
$$;

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, consola del navegador):
--   Admin: admin_guardar_personal(null, 'Persona de prueba', 'barra', 'hora', 950, true, null)
--   Subir el recibo a facturas/AAAA/MM/<id>/1.jpg y
--   admin_registrar_nomina(id, { personal_id, mes: '2026-11', horas: 42, fecha, metodo_pago: 'transferencia' }, [{ ruta }])
--     → total 39900 (42 h × 9,50 €)
--   Con importe_centimos distinto y sin notas → NOMINA_NOTA_OBLIGATORIA
--   Otra del mismo mes → NOMINA_REPETIDA (con confirmar_repetido: true, se guarda)
--   Camarero: admin_personal() → NO_ES_ADMIN
-- ---------------------------------------------------------------------
