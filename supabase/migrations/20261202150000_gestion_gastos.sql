-- =====================================================================
-- Gastos G1: facturas y cuentas de cobro con foto (docs/gestion/GASTOS.md)
--
-- · Tablas: proveedores, gasto_tipos, gasto_categorias (con la lista de §3), gastos, gasto_lineas,
--   gasto_archivos y gasto_eventos. RLS sin políticas: todo pasa por las funciones de abajo.
-- · Bucket privado «facturas» en Storage: suben camareros y admins, solo con la ruta
--   AAAA/MM/<id del gasto>/<n>.<ext>; leen solo los admins (con enlaces temporales). Nadie borra.
-- · El id del gasto lo genera el navegador antes de subir la foto: sirve de ruta y de «doble toque = un gasto».
-- · Foto obligatoria comprobada aquí (GASTO_SIN_FOTO): el archivo tiene que estar en el bucket y haberlo
--   subido quien registra el gasto.
-- · Reglas: Mercancía nunca con Respaldo (G-D14); Respaldo y Personal solo admins (G-D5, G-D13); un gasto
--   «completo» suma exactamente el total en sus líneas. Lo comprueban disparadores al final de la transacción.
-- · El pago con efectivo de la caja (C2) va en 20261202170000_gestion_gastos_caja.sql.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Catálogo: tipos y categorías (GASTOS.md §3 y §4)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."gasto_tipos" (
    "id" "text" NOT NULL PRIMARY KEY CHECK ("id" ~ '^[a-z_]{2,30}$'),
    "nombre" "text" NOT NULL CHECK ("length"("nombre") BETWEEN 1 AND 60),
    "orden" integer DEFAULT 0 NOT NULL
);

COMMENT ON TABLE "public"."gasto_tipos" IS 'Gastos: tipos fijos de §3 de GASTOS.md (Mercancía, Consumibles…).';

CREATE TABLE IF NOT EXISTS "public"."gasto_categorias" (
    "id" "text" DEFAULT ("gen_random_uuid"())::"text" NOT NULL PRIMARY KEY CHECK ("length"("id") BETWEEN 2 AND 40),
    "nombre" "text" NOT NULL CHECK ("length"("btrim"("nombre")) BETWEEN 1 AND 60),
    "tipo_id" "text" NOT NULL REFERENCES "public"."gasto_tipos"("id"),
    "fijo" boolean DEFAULT false NOT NULL,
    -- null = «elegir» (no hay zona por defecto)
    "zona_defecto" "text" CHECK ("zona_defecto" IS NULL OR "zona_defecto" IN ('barra', 'cocina', 'general', 'personal')),
    "solo_admin" boolean DEFAULT false NOT NULL,
    "orden" integer DEFAULT 0 NOT NULL,
    "activa" boolean DEFAULT true NOT NULL,
    "creada_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "gasto_categorias_nombre_unico" ON "public"."gasto_categorias" ("tipo_id", "lower"("btrim"("nombre")));

COMMENT ON TABLE "public"."gasto_categorias" IS 'Gastos: categorías (§3). Se ocultan (activa = false), no se borran.';

INSERT INTO "public"."gasto_tipos" ("id", "nombre", "orden") VALUES
  ('mercancia', 'Mercancía', 10),
  ('consumibles', 'Consumibles', 20),
  ('menaje', 'Menaje y equipamiento', 30),
  ('local', 'Local y suministros', 40),
  ('mantenimiento', 'Mantenimiento', 50),
  ('servicios', 'Servicios', 60),
  ('publicidad', 'Publicidad', 70),
  ('personal', 'Personal', 80),
  ('impuestos', 'Impuestos y tasas', 90),
  ('otros', 'Otros', 100)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "public"."gasto_categorias" ("id", "nombre", "tipo_id", "fijo", "zona_defecto", "solo_admin", "orden") VALUES
  -- Mercancía (variable): bebida → Barra, comida → Cocina
  ('cerveza', 'Cerveza', 'mercancia', false, 'barra', false, 10),
  ('refrescos', 'Refrescos', 'mercancia', false, 'barra', false, 11),
  ('destilados', 'Destilados', 'mercancia', false, 'barra', false, 12),
  ('vino', 'Vino', 'mercancia', false, 'barra', false, 13),
  ('cafe', 'Café e infusiones', 'mercancia', false, 'barra', false, 14),
  ('hielo', 'Hielo', 'mercancia', false, 'barra', false, 15),
  ('carne', 'Carne', 'mercancia', false, 'cocina', false, 16),
  ('verdura_fruta', 'Verdura y fruta', 'mercancia', false, 'cocina', false, 17),
  ('pan', 'Pan', 'mercancia', false, 'cocina', false, 18),
  ('congelados', 'Congelados', 'mercancia', false, 'cocina', false, 19),
  ('despensa', 'Despensa', 'mercancia', false, 'cocina', false, 20),
  -- Consumibles (variable)
  ('limpieza', 'Limpieza', 'consumibles', false, 'general', false, 30),
  ('desechables', 'Desechables', 'consumibles', false, 'barra', false, 31),
  ('papeleria', 'Papelería y ticketera', 'consumibles', false, 'barra', false, 32),
  ('co2', 'CO₂', 'consumibles', false, 'barra', false, 33),
  -- Menaje y equipamiento (variable)
  ('copas_vasos', 'Copas y vasos', 'menaje', false, 'barra', false, 40),
  ('vajilla', 'Vajilla', 'menaje', false, NULL, false, 41),
  ('utensilios', 'Utensilios', 'menaje', false, NULL, false, 42),
  ('maquinaria', 'Maquinaria', 'menaje', false, NULL, false, 43),
  -- Local y suministros (fijo)
  ('alquiler', 'Alquiler', 'local', true, 'general', false, 50),
  ('luz', 'Luz', 'local', true, 'general', false, 51),
  ('agua', 'Agua', 'local', true, 'general', false, 52),
  ('gas', 'Gas', 'local', true, 'general', false, 53),
  ('internet', 'Internet y teléfono', 'local', true, 'general', false, 54),
  ('comunidad', 'Comunidad', 'local', true, 'general', false, 55),
  -- Mantenimiento (variable)
  ('reparaciones', 'Reparaciones', 'mantenimiento', false, NULL, false, 60),
  ('revisiones', 'Revisiones (extintores, cámara…)', 'mantenimiento', false, NULL, false, 61),
  -- Servicios (fijo)
  ('gestoria', 'Gestoría', 'servicios', true, 'general', false, 70),
  ('seguros', 'Seguros', 'servicios', true, 'general', false, 71),
  ('musica', 'Música (SGAE)', 'servicios', true, 'general', false, 72),
  ('software', 'Software', 'servicios', true, 'general', false, 73),
  ('comisiones', 'Comisiones del banco y del datáfono', 'servicios', true, 'general', false, 74),
  -- Publicidad (variable)
  ('redes', 'Redes sociales', 'publicidad', false, 'general', false, 80),
  ('carteles', 'Carteles y flyers', 'publicidad', false, 'general', false, 81),
  ('eventos_dj', 'Eventos y DJ', 'publicidad', false, 'general', false, 82),
  ('colaboraciones', 'Colaboraciones', 'publicidad', false, 'general', false, 83),
  -- Personal (fijo, solo admin)
  ('nominas', 'Nóminas', 'personal', true, 'personal', true, 90),
  ('seguridad_social', 'Seguridad Social', 'personal', true, 'personal', true, 91),
  ('extras', 'Extras', 'personal', true, 'personal', true, 92),
  ('formacion', 'Formación', 'personal', true, 'personal', true, 93),
  -- Impuestos y tasas (fijo)
  ('tasa_terraza', 'Tasa de terraza', 'impuestos', true, 'general', false, 100),
  ('ibi', 'IBI', 'impuestos', true, 'general', false, 101),
  ('basuras', 'Basuras', 'impuestos', true, 'general', false, 102),
  ('licencias', 'Licencias', 'impuestos', true, 'general', false, 103),
  -- Otros
  ('otros', 'Otros', 'otros', false, 'general', false, 110)
ON CONFLICT ("id") DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. Proveedores y gastos
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."proveedores" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "nombre" "text" NOT NULL CHECK ("length"("btrim"("nombre")) BETWEEN 1 AND 120),
    -- CIF / NIF / documento de identidad (opcional)
    "documento_identidad" "text" CHECK ("documento_identidad" IS NULL OR "length"("documento_identidad") <= 30),
    "notas" "text" CHECK ("notas" IS NULL OR "length"("notas") <= 500),
    "activo" boolean DEFAULT true NOT NULL,
    "creado_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "proveedores_nombre_unico" ON "public"."proveedores" ("lower"("btrim"("nombre")));

COMMENT ON TABLE "public"."proveedores" IS 'Gastos: a quién se compra o quién cobra. Datos reales: nunca en el repositorio (R-D13).';

CREATE TABLE IF NOT EXISTS "public"."gastos" (
    -- Lo genera el navegador antes de subir la foto (ruta del archivo y «doble toque = un gasto»).
    "id" "uuid" NOT NULL PRIMARY KEY,
    "documento" "text" NOT NULL CHECK ("documento" IN ('factura', 'cuenta_cobro')),
    "fecha" "date" NOT NULL,
    "proveedor_id" "uuid" NOT NULL REFERENCES "public"."proveedores"("id"),
    "numero" "text" CHECK ("numero" IS NULL OR "length"("numero") <= 60),
    "concepto" "text" CHECK ("concepto" IS NULL OR "length"("concepto") <= 300),
    "total_centimos" integer NOT NULL CHECK ("total_centimos" > 0 AND "total_centimos" < 100000000),
    "iva_centimos" integer CHECK ("iva_centimos" IS NULL OR ("iva_centimos" >= 0 AND "iva_centimos" <= "total_centimos")),
    "metodo_pago" "text" NOT NULL CHECK ("metodo_pago" IN
      ('tarjeta', 'transferencia', 'domiciliacion', 'efectivo_fuera', 'efectivo_caja', 'pendiente')),
    "origen" "text" DEFAULT 'bar' NOT NULL CHECK ("origen" IN ('bar', 'respaldo')),
    -- null = pendiente de pagar
    "pagado_at" timestamp with time zone,
    "estado" "text" DEFAULT 'completo' NOT NULL CHECK ("estado" IN ('por_repartir', 'completo', 'anulado')),
    "notas" "text" CHECK ("notas" IS NULL OR "length"("notas") <= 500),
    "creado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "creado_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "actualizado_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "anulado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "anulado_at" timestamp with time zone,
    "motivo_anulacion" "text" CHECK ("motivo_anulacion" IS NULL OR "length"("motivo_anulacion") <= 500),
    -- El Respaldo no sale de la caja del bar (G-D13).
    CONSTRAINT "gastos_respaldo_sin_caja" CHECK (NOT ("origen" = 'respaldo' AND "metodo_pago" = 'efectivo_caja')),
    -- Pendiente ⇔ sin fecha de pago.
    CONSTRAINT "gastos_pendiente_sin_pago" CHECK (("metodo_pago" = 'pendiente') = ("pagado_at" IS NULL)),
    CONSTRAINT "gastos_anulado_con_motivo" CHECK (("estado" = 'anulado') = ("anulado_at" IS NOT NULL AND "motivo_anulacion" IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS "gastos_fecha" ON "public"."gastos" ("fecha" DESC);
CREATE INDEX IF NOT EXISTS "gastos_creado_por" ON "public"."gastos" ("creado_por", "creado_at" DESC);
CREATE INDEX IF NOT EXISTS "gastos_proveedor" ON "public"."gastos" ("proveedor_id");

COMMENT ON TABLE "public"."gastos" IS 'Gastos: el documento (factura o cuenta de cobro). No se borra: se anula con motivo (G-D10).';

CREATE TABLE IF NOT EXISTS "public"."gasto_lineas" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "gasto_id" "uuid" NOT NULL REFERENCES "public"."gastos"("id") ON DELETE CASCADE,
    "orden" integer DEFAULT 0 NOT NULL,
    "categoria_id" "text" NOT NULL REFERENCES "public"."gasto_categorias"("id"),
    "zona" "text" NOT NULL CHECK ("zona" IN ('barra', 'cocina', 'general', 'personal')),
    "descripcion" "text" CHECK ("descripcion" IS NULL OR "length"("descripcion") <= 200),
    -- null mientras el gasto está «por repartir» (G-D6)
    "importe_centimos" integer CHECK ("importe_centimos" IS NULL OR ("importe_centimos" >= 0 AND "importe_centimos" < 100000000))
);

CREATE INDEX IF NOT EXISTS "gasto_lineas_gasto" ON "public"."gasto_lineas" ("gasto_id", "orden");

CREATE TABLE IF NOT EXISTS "public"."gasto_archivos" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL PRIMARY KEY,
    "gasto_id" "uuid" NOT NULL REFERENCES "public"."gastos"("id") ON DELETE CASCADE,
    -- Ruta dentro del bucket «facturas»
    "ruta" "text" NOT NULL UNIQUE,
    "tipo" "text" NOT NULL,
    "bytes" integer,
    "orden" integer DEFAULT 0 NOT NULL
);

CREATE INDEX IF NOT EXISTS "gasto_archivos_gasto" ON "public"."gasto_archivos" ("gasto_id", "orden");

CREATE TABLE IF NOT EXISTS "public"."gasto_eventos" (
    "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "gasto_id" "uuid" NOT NULL REFERENCES "public"."gastos"("id") ON DELETE CASCADE,
    "tipo" "text" NOT NULL CHECK ("tipo" IN ('creado', 'repartido', 'corregido', 'pagado', 'anulado')),
    "actor" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "detalle" "jsonb"
);

CREATE INDEX IF NOT EXISTS "gasto_eventos_gasto" ON "public"."gasto_eventos" ("gasto_id", "at");

-- RLS sin políticas: solo se lee y se escribe por las funciones de abajo.
ALTER TABLE "public"."gasto_tipos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."gasto_categorias" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."proveedores" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."gastos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."gasto_lineas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."gasto_archivos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."gasto_eventos" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."gasto_tipos", "public"."gasto_categorias", "public"."proveedores", "public"."gastos",
  "public"."gasto_lineas", "public"."gasto_archivos", "public"."gasto_eventos" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."gasto_tipos", "public"."gasto_categorias", "public"."proveedores", "public"."gastos",
  "public"."gasto_lineas", "public"."gasto_archivos", "public"."gasto_eventos" TO "service_role";

-- ---------------------------------------------------------------------
-- 3. Reglas que comprueba la base de datos
-- ---------------------------------------------------------------------

-- Al final de cada transacción que toca un gasto o sus líneas:
--   · Mercancía nunca con Respaldo (G-D14).
--   · «completo»: todas las líneas con importe y sumando el total exacto.
--   · Al menos una línea.
-- Las funciones de abajo la llaman también al terminar, para dar el error en el momento.
CREATE OR REPLACE FUNCTION "public"."_gasto_validar"("p_id" "uuid") RETURNS "void"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  g       public.gastos%rowtype;
  v_n     integer;
  v_nulos integer;
  v_suma  bigint;
begin
  select * into g from public.gastos where id = p_id;
  if not found then return; end if;

  select count(*), count(*) filter (where l.importe_centimos is null), coalesce(sum(l.importe_centimos), 0)
    into v_n, v_nulos, v_suma
  from public.gasto_lineas l where l.gasto_id = g.id;

  if v_n = 0 then raise exception 'GASTO_SIN_LINEAS'; end if;

  if g.origen = 'respaldo' and exists (
    select 1 from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
    where l.gasto_id = g.id and c.tipo_id = 'mercancia'
  ) then
    raise exception 'GASTO_MERCANCIA_RESPALDO';
  end if;

  if g.estado = 'completo' and (v_nulos > 0 or v_suma <> g.total_centimos) then
    raise exception 'GASTO_LINEAS_NO_SUMAN';
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION "public"."_gasto_comprobar"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if tg_table_name = 'gastos' then
    perform public._gasto_validar(new.id);
  elsif tg_op = 'DELETE' then
    perform public._gasto_validar(old.gasto_id);
  else
    perform public._gasto_validar(new.gasto_id);
  end if;
  return null;
end;
$$;

REVOKE ALL ON FUNCTION "public"."_gasto_validar"("p_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_gasto_comprobar"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_gasto_validar"("p_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_gasto_comprobar"() TO "service_role";

CREATE CONSTRAINT TRIGGER "gastos_comprobar" AFTER INSERT OR UPDATE ON "public"."gastos"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "public"."_gasto_comprobar"();
CREATE CONSTRAINT TRIGGER "gasto_lineas_comprobar" AFTER INSERT OR UPDATE OR DELETE ON "public"."gasto_lineas"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "public"."_gasto_comprobar"();

-- Los gastos no se borran: se anulan con motivo (G-D10). Solo el reinicio de PRUEBAS desactiva esto.
CREATE OR REPLACE FUNCTION "public"."gastos_no_se_borran"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  raise exception 'GASTO_NO_SE_BORRA' using errcode = '42501';
end;
$$;

REVOKE ALL ON FUNCTION "public"."gastos_no_se_borran"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."gastos_no_se_borran"() TO "service_role";

CREATE OR REPLACE TRIGGER "gastos_no_se_borran" BEFORE DELETE ON "public"."gastos"
  FOR EACH ROW EXECUTE FUNCTION "public"."gastos_no_se_borran"();

-- ---------------------------------------------------------------------
-- 4. Bucket privado de las fotos (GASTOS.md §11)
-- ---------------------------------------------------------------------

INSERT INTO "storage"."buckets" ("id", "name", "public", "file_size_limit", "allowed_mime_types")
VALUES ('facturas', 'facturas', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT ("id") DO NOTHING;

-- Subir: camareros y admins, solo con la ruta AAAA/MM/<uuid>/<n>.<ext>. Sin «upsert»: no se reemplaza nada.
DROP POLICY IF EXISTS "facturas_subir_personal" ON "storage"."objects";
CREATE POLICY "facturas_subir_personal" ON "storage"."objects" FOR INSERT TO "authenticated"
  WITH CHECK (
    "bucket_id" = 'facturas'
    AND (SELECT "public"."is_camarero"() OR "public"."is_admin"())
    AND "name" ~ '^[0-9]{4}/[0-9]{2}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]{1,2}\.(jpg|png|webp|pdf)$'
  );

-- Leer (y crear enlaces temporales): solo admins. Sin políticas de UPDATE ni DELETE: nadie las cambia.
DROP POLICY IF EXISTS "facturas_leer_admin" ON "storage"."objects";
CREATE POLICY "facturas_leer_admin" ON "storage"."objects" FOR SELECT TO "authenticated"
  USING ("bucket_id" = 'facturas' AND (SELECT "public"."is_admin"()));

-- ---------------------------------------------------------------------
-- 5. Ayudantes
-- ---------------------------------------------------------------------

-- Busca un proveedor por nombre (sin mayúsculas ni espacios de más) o lo crea.
CREATE OR REPLACE FUNCTION "public"."_gasto_proveedor"("p_nombre" "text", "p_documento" "text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_doc    text := nullif(upper(btrim(coalesce(p_documento, ''))), '');
  v_id     uuid;
begin
  if length(v_nombre) < 1 or length(v_nombre) > 120 then raise exception 'GASTO_PROVEEDOR'; end if;
  if v_doc is not null and length(v_doc) > 30 then raise exception 'GASTO_PROVEEDOR'; end if;
  select id into v_id from public.proveedores where lower(btrim(nombre)) = lower(v_nombre);
  if v_id is null then
    insert into public.proveedores (nombre, documento_identidad) values (v_nombre, v_doc)
    on conflict ((lower(btrim(nombre)))) do update set nombre = public.proveedores.nombre
    returning id into v_id;
  elsif v_doc is not null then
    update public.proveedores set documento_identidad = v_doc where id = v_id and documento_identidad is null;
  end if;
  return v_id;
end;
$$;

-- Comprueba y guarda las líneas de un gasto a partir de las categorías elegidas.
-- p_lineas: [{categoria_id, zona?, descripcion?, importe_centimos?}]. Devuelve el estado que corresponde.
CREATE OR REPLACE FUNCTION "public"."_gasto_guardar_lineas"("p_gasto" "uuid", "p_lineas" "jsonb", "p_total" integer, "p_admin" boolean, "p_repartir" boolean) RETURNS "text"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  l        jsonb;
  c        public.gasto_categorias%rowtype;
  v_zona   text;
  v_imp    integer;
  v_desc   text;
  v_n      integer := 0;
  v_suma   bigint := 0;
  v_nulos  integer := 0;
  v_vistas text[] := '{}';
begin
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'GASTO_SIN_CATEGORIA';
  end if;
  if jsonb_array_length(p_lineas) > 30 then raise exception 'GASTO_DEMASIADAS_LINEAS'; end if;

  delete from public.gasto_lineas where gasto_id = p_gasto;

  for l in select value from jsonb_array_elements(p_lineas) loop
    select * into c from public.gasto_categorias where id = l ->> 'categoria_id';
    if c.id is null or (not c.activa and not p_admin) then raise exception 'GASTO_CATEGORIA_NO_EXISTE'; end if;
    if c.solo_admin and not p_admin then raise exception 'GASTO_SOLO_ADMIN'; end if;
    -- Sin repartir (lo que manda el camarero): cada categoría una sola vez.
    if not p_repartir and c.id = any(v_vistas) then raise exception 'GASTO_CATEGORIA_REPETIDA'; end if;
    v_vistas := v_vistas || c.id;

    v_zona := coalesce(nullif(l ->> 'zona', ''), c.zona_defecto);
    if v_zona is null then raise exception 'GASTO_ZONA_OBLIGATORIA' using detail = c.nombre; end if;
    if v_zona not in ('barra', 'cocina', 'general', 'personal') then raise exception 'GASTO_ZONA_OBLIGATORIA' using detail = c.nombre; end if;
    if v_zona = 'personal' and not p_admin then raise exception 'GASTO_SOLO_ADMIN'; end if;

    v_desc := nullif(btrim(coalesce(l ->> 'descripcion', '')), '');
    if v_desc is not null and length(v_desc) > 200 then raise exception 'GASTO_DESCRIPCION_LARGA'; end if;

    v_imp := null;
    if p_repartir and l ? 'importe_centimos' and jsonb_typeof(l -> 'importe_centimos') = 'number' then
      v_imp := (l ->> 'importe_centimos')::integer;
      if v_imp < 0 then raise exception 'IMPORTE_INVALIDO'; end if;
    end if;

    v_n := v_n + 1;
    if v_imp is null then v_nulos := v_nulos + 1; else v_suma := v_suma + v_imp; end if;
    insert into public.gasto_lineas (gasto_id, orden, categoria_id, zona, descripcion, importe_centimos)
    values (p_gasto, v_n, c.id, v_zona, v_desc, v_imp);
  end loop;

  -- Una sola categoría: la línea es el total (GASTOS.md §2).
  if v_n = 1 and (not p_repartir or v_nulos = 1) then
    update public.gasto_lineas set importe_centimos = p_total where gasto_id = p_gasto;
    return 'completo';
  end if;

  if p_repartir then
    if v_nulos > 0 or v_suma <> p_total then raise exception 'GASTO_LINEAS_NO_SUMAN'; end if;
    return 'completo';
  end if;
  return 'por_repartir';
end;
$$;

-- Comprueba y enlaza los archivos ya subidos al bucket (foto obligatoria, G-D3).
-- p_archivos: [{ruta}]. El tipo y el tamaño se leen de Storage, no de lo que manda el navegador.
CREATE OR REPLACE FUNCTION "public"."_gasto_guardar_archivos"("p_gasto" "uuid", "p_archivos" "jsonb", "p_uid" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  a      jsonb;
  o      record;
  v_ruta text;
  v_n    integer := 0;
begin
  if p_archivos is null or jsonb_typeof(p_archivos) <> 'array' or jsonb_array_length(p_archivos) = 0 then
    raise exception 'GASTO_SIN_FOTO';
  end if;
  if jsonb_array_length(p_archivos) > 5 then raise exception 'GASTO_DEMASIADOS_ARCHIVOS'; end if;

  for a in select value from jsonb_array_elements(p_archivos) loop
    v_ruta := coalesce(a ->> 'ruta', '');
    -- La ruta tiene que ser de este gasto: AAAA/MM/<id>/<n>.<ext>
    if v_ruta !~ ('^[0-9]{4}/[0-9]{2}/' || p_gasto::text || '/[0-9]{1,2}\.(jpg|png|webp|pdf)$') then
      raise exception 'GASTO_SIN_FOTO';
    end if;
    select so.name, so.metadata into o from storage.objects so
    where so.bucket_id = 'facturas' and so.name = v_ruta and so.owner_id = p_uid::text;
    if not found then raise exception 'GASTO_SIN_FOTO'; end if;

    v_n := v_n + 1;
    insert into public.gasto_archivos (gasto_id, ruta, tipo, bytes, orden)
    values (p_gasto, v_ruta, coalesce(o.metadata ->> 'mimetype', 'application/octet-stream'),
            nullif(o.metadata ->> 'size', '')::integer, v_n);
  end loop;
  return v_n;
end;
$$;

-- Crea un gasto. Lo usan registrar_gasto (móvil) y pos_pagar_gasto_caja (TPV, C2).
-- Si el id ya existe y es de quien llama (doble toque), devuelve el que hay.
CREATE OR REPLACE FUNCTION "public"."_gasto_crear"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_desde_caja" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid       uuid := public._pos_exigir_personal();
  v_admin   boolean := public.is_admin();
  v_hoy     date := (now() at time zone 'Europe/Madrid')::date;
  g         public.gastos%rowtype;
  v_doc     text := p_datos ->> 'documento';
  v_fecha   date;
  v_total   integer;
  v_iva     integer;
  v_metodo  text := coalesce(p_datos ->> 'metodo_pago', '');
  v_origen  text := coalesce(nullif(p_datos ->> 'origen', ''), 'bar');
  v_prov    uuid;
  v_numero  text := nullif(btrim(coalesce(p_datos ->> 'numero', '')), '');
  v_concep  text := nullif(btrim(coalesce(p_datos ->> 'concepto', '')), '');
  v_notas   text := nullif(btrim(coalesce(p_datos ->> 'notas', '')), '');
  v_estado  text;
begin
  if p_id is null or p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'SOLICITUD_INVALIDA'; end if;

  -- Doble toque: el mismo gasto.
  select * into g from public.gastos where id = p_id;
  if g.id is not null then
    if g.creado_por is distinct from uid then raise exception 'SOLICITUD_INVALIDA'; end if;
    return jsonb_build_object('id', g.id, 'estado', g.estado, 'repetido', true);
  end if;

  if v_doc is null or v_doc not in ('factura', 'cuenta_cobro') then raise exception 'GASTO_DOCUMENTO'; end if;

  begin
    v_fecha := (p_datos ->> 'fecha')::date;
    v_total := (p_datos ->> 'total_centimos')::integer;
    v_iva := nullif(p_datos ->> 'iva_centimos', '')::integer;
  exception when others then
    raise exception 'SOLICITUD_INVALIDA';
  end;
  if v_fecha is null or v_fecha > v_hoy or v_fecha < v_hoy - 730 then raise exception 'GASTO_FECHA'; end if;
  if v_total is null or v_total <= 0 or v_total >= 100000000 then raise exception 'IMPORTE_INVALIDO'; end if;
  if v_iva is not null and (v_iva < 0 or v_iva > v_total) then raise exception 'GASTO_IVA'; end if;

  if p_desde_caja then
    v_metodo := 'efectivo_caja';
    if v_origen <> 'bar' then raise exception 'GASTO_RESPALDO_CAJA'; end if;
  else
    -- El efectivo de la caja va por el TPV (Sacar efectivo → Pagar un gasto).
    if v_metodo = 'efectivo_caja' then raise exception 'GASTO_CAJA_POR_TPV'; end if;
    if v_metodo not in ('tarjeta', 'transferencia', 'domiciliacion', 'efectivo_fuera', 'pendiente') then
      raise exception 'GASTO_METODO';
    end if;
  end if;
  if v_origen not in ('bar', 'respaldo') then raise exception 'SOLICITUD_INVALIDA'; end if;
  if v_origen = 'respaldo' and not v_admin then raise exception 'GASTO_SOLO_ADMIN'; end if;

  if v_numero is not null and length(v_numero) > 60 then raise exception 'GASTO_NUMERO'; end if;
  if v_concep is not null and length(v_concep) > 300 then raise exception 'GASTO_CONCEPTO'; end if;
  if v_notas is not null and length(v_notas) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;

  v_prov := public._gasto_proveedor(p_datos ->> 'proveedor', p_datos ->> 'proveedor_documento');

  -- Mismo proveedor, fecha y total que otro gasto sin anular: se avisa antes de guardar.
  if coalesce((p_datos ->> 'confirmar_repetido')::boolean, false) is not true and exists (
    select 1 from public.gastos x
    where x.proveedor_id = v_prov and x.fecha = v_fecha and x.total_centimos = v_total and x.estado <> 'anulado'
  ) then
    raise exception 'GASTO_REPETIDO';
  end if;

  insert into public.gastos (id, documento, fecha, proveedor_id, numero, concepto, total_centimos, iva_centimos,
                             metodo_pago, origen, pagado_at, estado, notas, creado_por)
  values (p_id, v_doc, v_fecha, v_prov, v_numero, v_concep, v_total, v_iva,
          v_metodo, v_origen, case when v_metodo = 'pendiente' then null else now() end, 'por_repartir', v_notas, uid);

  -- Desde el formulario no se reparte: con varias categorías queda «por repartir» (G-D6).
  v_estado := public._gasto_guardar_lineas(p_id, p_datos -> 'lineas', v_total, v_admin, false);
  update public.gastos set estado = v_estado where id = p_id;

  perform public._gasto_guardar_archivos(p_id, p_archivos, uid);

  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle)
  values (p_id, 'creado', uid, jsonb_build_object('metodo_pago', v_metodo, 'total_centimos', v_total));

  perform public._gasto_validar(p_id);
  return jsonb_build_object('id', p_id, 'estado', v_estado, 'repetido', false);
end;
$$;

REVOKE ALL ON FUNCTION "public"."_gasto_proveedor"("p_nombre" "text", "p_documento" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_gasto_guardar_lineas"("p_gasto" "uuid", "p_lineas" "jsonb", "p_total" integer, "p_admin" boolean, "p_repartir" boolean) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_gasto_guardar_archivos"("p_gasto" "uuid", "p_archivos" "jsonb", "p_uid" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_gasto_crear"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_desde_caja" boolean) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_gasto_proveedor"("p_nombre" "text", "p_documento" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."_gasto_guardar_lineas"("p_gasto" "uuid", "p_lineas" "jsonb", "p_total" integer, "p_admin" boolean, "p_repartir" boolean) TO "service_role";
GRANT ALL ON FUNCTION "public"."_gasto_guardar_archivos"("p_gasto" "uuid", "p_archivos" "jsonb", "p_uid" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_gasto_crear"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_desde_caja" boolean) TO "service_role";

-- ---------------------------------------------------------------------
-- 6. Registrar (camarero y admin) y lo de hoy
-- ---------------------------------------------------------------------

-- Registra un gasto desde el formulario (#/gasto). Camareros y admins (G-D1).
CREATE OR REPLACE FUNCTION "public"."registrar_gasto"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  return public._gasto_crear(p_id, p_datos, p_archivos, false);
end;
$$;

-- Lo que necesita el formulario: tipos, categorías (las de Personal solo para admins) y nombres de proveedores.
CREATE OR REPLACE FUNCTION "public"."gastos_opciones"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_admin boolean;
begin
  perform public._pos_exigir_personal();
  v_admin := public.is_admin();
  return jsonb_build_object(
    'es_admin', v_admin,
    'tipos', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'nombre', t.nombre) order by t.orden)
                       from public.gasto_tipos t where v_admin or t.id <> 'personal'), '[]'::jsonb),
    'categorias', coalesce((select jsonb_agg(jsonb_build_object(
                              'id', c.id, 'nombre', c.nombre, 'tipo_id', c.tipo_id, 'fijo', c.fijo,
                              'zona_defecto', c.zona_defecto, 'solo_admin', c.solo_admin, 'activa', c.activa, 'orden', c.orden)
                              order by c.orden, c.nombre)
                            from public.gasto_categorias c
                            where (c.activa or v_admin) and (v_admin or not c.solo_admin)), '[]'::jsonb),
    'proveedores', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre) order by p.nombre)
                             from public.proveedores p where p.activo), '[]'::jsonb)
  );
end;
$$;

-- Lo que ha registrado quien llama hoy (G-D8): para no repetir un documento. Sin totales ni fotos.
CREATE OR REPLACE FUNCTION "public"."mis_gastos_hoy"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid     uuid := public._pos_exigir_personal();
  v_desde timestamptz := ((now() at time zone 'Europe/Madrid')::date)::timestamp at time zone 'Europe/Madrid';
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', g.id, 'documento', g.documento, 'fecha', g.fecha, 'proveedor', p.nombre,
      'total_centimos', g.total_centimos, 'metodo_pago', g.metodo_pago, 'estado', g.estado, 'creado_at', g.creado_at,
      'categorias', (select jsonb_agg(c.nombre order by l.orden) from public.gasto_lineas l
                     join public.gasto_categorias c on c.id = l.categoria_id where l.gasto_id = g.id),
      'archivos', (select count(*) from public.gasto_archivos a where a.gasto_id = g.id))
      order by g.creado_at desc)
    from public.gastos g join public.proveedores p on p.id = g.proveedor_id
    where g.creado_por = uid and g.creado_at >= v_desde
  ), '[]'::jsonb);
end;
$$;

REVOKE ALL ON FUNCTION "public"."registrar_gasto"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."gastos_opciones"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."mis_gastos_hoy"() FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."registrar_gasto"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."gastos_opciones"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."mis_gastos_hoy"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."registrar_gasto"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."gastos_opciones"() TO "service_role";
GRANT ALL ON FUNCTION "public"."mis_gastos_hoy"() TO "service_role";

-- ---------------------------------------------------------------------
-- 7. Panel → Gastos (solo admins)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."_exigir_admin"() RETURNS "uuid"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  if not public.is_admin() then raise exception 'NO_ES_ADMIN' using errcode = '42501'; end if;
  return auth.uid();
end;
$$;

REVOKE ALL ON FUNCTION "public"."_exigir_admin"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_exigir_admin"() TO "service_role";

-- Un gasto entero, como lo usa el panel.
CREATE OR REPLACE FUNCTION "public"."_gasto_json"("p_id" "uuid", "p_eventos" boolean) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select to_jsonb(g) || jsonb_build_object(
    'proveedor', p.nombre,
    'proveedor_documento', p.documento_identidad,
    'creado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = g.creado_por),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object(
                'id', l.id, 'categoria_id', l.categoria_id, 'categoria', c.nombre, 'tipo_id', c.tipo_id, 'fijo', c.fijo,
                'zona', l.zona, 'descripcion', l.descripcion, 'importe_centimos', l.importe_centimos) order by l.orden)
              from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
              where l.gasto_id = g.id), '[]'::jsonb),
    'archivos', coalesce((select jsonb_agg(jsonb_build_object('ruta', a.ruta, 'tipo', a.tipo, 'bytes', a.bytes) order by a.orden)
              from public.gasto_archivos a where a.gasto_id = g.id), '[]'::jsonb),
    'eventos', case when p_eventos then coalesce((select jsonb_agg(jsonb_build_object(
                'tipo', e.tipo, 'at', e.at, 'detalle', e.detalle,
                'actor_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = e.actor)) order by e.at)
              from public.gasto_eventos e where e.gasto_id = g.id), '[]'::jsonb) else null end)
  from public.gastos g join public.proveedores p on p.id = g.proveedor_id
  where g.id = p_id;
$$;

REVOKE ALL ON FUNCTION "public"."_gasto_json"("p_id" "uuid", "p_eventos" boolean) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_gasto_json"("p_id" "uuid", "p_eventos" boolean) TO "service_role";

-- Gastos de un periodo (por fecha del documento), más los que siguen por repartir o pendientes de pagar.
CREATE OR REPLACE FUNCTION "public"."admin_gastos_listar"("p_desde" "date", "p_hasta" "date") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then
    raise exception 'RANGO_INVALIDO';
  end if;
  return coalesce((
    select jsonb_agg(public._gasto_json(g.id, false) order by g.fecha desc, g.creado_at desc)
    from public.gastos g
    where (g.fecha between p_desde and p_hasta)
       or (g.estado = 'por_repartir')
       or (g.metodo_pago = 'pendiente' and g.estado <> 'anulado')
  ), '[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."admin_gasto_detalle"("p_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v jsonb;
begin
  perform public._exigir_admin();
  v := public._gasto_json(p_id, true);
  if v is null then raise exception 'GASTO_NO_EXISTE'; end if;
  return v;
end;
$$;

-- Reparte el total entre categorías (G-D6): las líneas tienen que sumar el total exacto.
CREATE OR REPLACE FUNCTION "public"."admin_repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._exigir_admin();
  g   public.gastos%rowtype;
begin
  select * into g from public.gastos where id = p_id for update;
  if g.id is null then raise exception 'GASTO_NO_EXISTE'; end if;
  if g.estado = 'anulado' then raise exception 'GASTO_ANULADO'; end if;

  perform public._gasto_guardar_lineas(p_id, p_lineas, g.total_centimos, true, true);
  update public.gastos set estado = 'completo', actualizado_at = now() where id = p_id;
  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle) values (p_id, 'repartido', uid, p_lineas);
  perform public._gasto_validar(p_id);
  return public._gasto_json(p_id, true);
end;
$$;

-- Corrige los datos del documento. Si cambia el total de un gasto repartido en varias líneas,
-- vuelve a «por repartir». El total de un gasto pagado con la caja no se cambia (G-D10).
CREATE OR REPLACE FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  g        public.gastos%rowtype;
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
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

  v_doc := coalesce(p_datos ->> 'documento', g.documento);
  if v_doc not in ('factura', 'cuenta_cobro') then raise exception 'GASTO_DOCUMENTO'; end if;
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
  if v_origen = 'respaldo' and g.metodo_pago = 'efectivo_caja' then raise exception 'GASTO_RESPALDO_CAJA'; end if;
  if v_numero is not null and length(v_numero) > 60 then raise exception 'GASTO_NUMERO'; end if;
  if v_concep is not null and length(v_concep) > 300 then raise exception 'GASTO_CONCEPTO'; end if;
  if v_notas is not null and length(v_notas) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;

  v_prov := case when nullif(btrim(coalesce(p_datos ->> 'proveedor', '')), '') is null then g.proveedor_id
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

-- Marca como pagado un gasto pendiente, con cómo se pagó (el efectivo de la caja solo por el TPV).
CREATE OR REPLACE FUNCTION "public"."admin_marcar_pagado"("p_id" "uuid", "p_metodo" "text", "p_fecha" "date" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._exigir_admin();
  g   public.gastos%rowtype;
  v_at timestamptz;
begin
  select * into g from public.gastos where id = p_id for update;
  if g.id is null then raise exception 'GASTO_NO_EXISTE'; end if;
  if g.estado = 'anulado' then raise exception 'GASTO_ANULADO'; end if;
  if g.metodo_pago <> 'pendiente' then raise exception 'GASTO_YA_PAGADO'; end if;
  if p_metodo is null or p_metodo not in ('tarjeta', 'transferencia', 'domiciliacion', 'efectivo_fuera') then
    raise exception 'GASTO_METODO';
  end if;
  if p_fecha is not null and p_fecha > (now() at time zone 'Europe/Madrid')::date then raise exception 'GASTO_FECHA'; end if;
  v_at := case when p_fecha is null or p_fecha = (now() at time zone 'Europe/Madrid')::date then now()
               else (p_fecha + time '12:00') at time zone 'Europe/Madrid' end;

  update public.gastos set metodo_pago = p_metodo, pagado_at = v_at, actualizado_at = now() where id = p_id;
  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle)
  values (p_id, 'pagado', uid, jsonb_build_object('metodo_pago', p_metodo, 'pagado_at', v_at));
  return public._gasto_json(p_id, true);
end;
$$;

-- Anula un gasto con motivo (no se borra). Si se pagó con la caja, la salida de caja se queda (G-D10).
CREATE OR REPLACE FUNCTION "public"."admin_anular_gasto"("p_id" "uuid", "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid   uuid := public._exigir_admin();
  g     public.gastos%rowtype;
  v_mot text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if v_mot is null then raise exception 'MOTIVO_OBLIGATORIO'; end if;
  if length(v_mot) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  select * into g from public.gastos where id = p_id for update;
  if g.id is null then raise exception 'GASTO_NO_EXISTE'; end if;
  if g.estado = 'anulado' then raise exception 'GASTO_ANULADO'; end if;

  update public.gastos set estado = 'anulado', anulado_por = uid, anulado_at = now(), motivo_anulacion = v_mot,
                           actualizado_at = now()
  where id = p_id;
  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle) values (p_id, 'anulado', uid, jsonb_build_object('motivo', v_mot));
  return public._gasto_json(p_id, true);
end;
$$;

-- Proveedores: lista completa (con cuántos gastos tienen) y guardar uno.
CREATE OR REPLACE FUNCTION "public"."admin_proveedores"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((
    select jsonb_agg(to_jsonb(p) || jsonb_build_object(
      'gastos', (select count(*) from public.gastos g where g.proveedor_id = p.id and g.estado <> 'anulado')) order by lower(p.nombre))
    from public.proveedores p
  ), '[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."admin_guardar_proveedor"("p_id" "uuid", "p_nombre" "text", "p_documento" "text", "p_notas" "text", "p_activo" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_doc    text := nullif(upper(btrim(coalesce(p_documento, ''))), '');
  v_notas  text := nullif(btrim(coalesce(p_notas, '')), '');
  v_id     uuid;
begin
  perform public._exigir_admin();
  if length(v_nombre) < 1 or length(v_nombre) > 120 then raise exception 'GASTO_PROVEEDOR'; end if;
  if v_doc is not null and length(v_doc) > 30 then raise exception 'GASTO_PROVEEDOR'; end if;
  if v_notas is not null and length(v_notas) > 500 then raise exception 'NOTAS_DEMASIADO_LARGAS'; end if;
  if exists (select 1 from public.proveedores where lower(btrim(nombre)) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'GASTO_PROVEEDOR_REPETIDO';
  end if;
  if p_id is null then
    insert into public.proveedores (nombre, documento_identidad, notas, activo)
    values (v_nombre, v_doc, v_notas, coalesce(p_activo, true)) returning id into v_id;
  else
    update public.proveedores set nombre = v_nombre, documento_identidad = v_doc, notas = v_notas, activo = coalesce(p_activo, activo)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'GASTO_PROVEEDOR'; end if;
  end if;
  return public.admin_proveedores();
end;
$$;

-- Categorías: añadir, renombrar u ocultar (no se borran).
CREATE OR REPLACE FUNCTION "public"."admin_guardar_categoria"("p_id" "text", "p_nombre" "text", "p_tipo_id" "text", "p_fijo" boolean, "p_zona_defecto" "text", "p_activa" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_zona   text := nullif(p_zona_defecto, '');
  v_orden  integer;
  v_id     text;
begin
  perform public._exigir_admin();
  if length(v_nombre) < 1 or length(v_nombre) > 60 then raise exception 'GASTO_CATEGORIA_NOMBRE'; end if;
  if not exists (select 1 from public.gasto_tipos where id = p_tipo_id) then raise exception 'GASTO_CATEGORIA_NOMBRE'; end if;
  if v_zona is not null and v_zona not in ('barra', 'cocina', 'general', 'personal') then raise exception 'GASTO_ZONA_OBLIGATORIA'; end if;
  if exists (select 1 from public.gasto_categorias where tipo_id = p_tipo_id and lower(btrim(nombre)) = lower(v_nombre)
             and id is distinct from p_id) then
    raise exception 'GASTO_CATEGORIA_REPETIDA';
  end if;
  if p_id is null then
    select coalesce(max(orden), 0) + 1 into v_orden from public.gasto_categorias where tipo_id = p_tipo_id;
    insert into public.gasto_categorias (nombre, tipo_id, fijo, zona_defecto, solo_admin, orden, activa)
    values (v_nombre, p_tipo_id, coalesce(p_fijo, false), v_zona, p_tipo_id = 'personal', v_orden, coalesce(p_activa, true))
    returning id into v_id;
  else
    -- El tipo no se cambia (cambiaría el sentido de los gastos ya registrados).
    update public.gasto_categorias set nombre = v_nombre, fijo = coalesce(p_fijo, fijo), zona_defecto = v_zona,
                                       activa = coalesce(p_activa, activa)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'GASTO_CATEGORIA_NO_EXISTE'; end if;
  end if;
  return public.gastos_opciones();
end;
$$;

-- Espacio usado por las fotos (el plan gratuito da 1 GB, GASTOS.md §12).
CREATE OR REPLACE FUNCTION "public"."admin_gastos_espacio"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return (select jsonb_build_object('archivos', count(*), 'bytes', coalesce(sum(nullif(o.metadata ->> 'size', '')::bigint), 0))
          from storage.objects o where o.bucket_id = 'facturas');
end;
$$;

REVOKE ALL ON FUNCTION "public"."admin_gastos_listar"("p_desde" "date", "p_hasta" "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_gasto_detalle"("p_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_marcar_pagado"("p_id" "uuid", "p_metodo" "text", "p_fecha" "date") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_anular_gasto"("p_id" "uuid", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_proveedores"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_guardar_proveedor"("p_id" "uuid", "p_nombre" "text", "p_documento" "text", "p_notas" "text", "p_activo" boolean) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_guardar_categoria"("p_id" "text", "p_nombre" "text", "p_tipo_id" "text", "p_fijo" boolean, "p_zona_defecto" "text", "p_activa" boolean) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_gastos_espacio"() FROM PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."admin_gastos_listar"("p_desde" "date", "p_hasta" "date") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_gasto_detalle"("p_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_marcar_pagado"("p_id" "uuid", "p_metodo" "text", "p_fecha" "date") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_anular_gasto"("p_id" "uuid", "p_motivo" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_proveedores"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_guardar_proveedor"("p_id" "uuid", "p_nombre" "text", "p_documento" "text", "p_notas" "text", "p_activo" boolean) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_guardar_categoria"("p_id" "text", "p_nombre" "text", "p_tipo_id" "text", "p_fijo" boolean, "p_zona_defecto" "text", "p_activa" boolean) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_gastos_espacio"() TO "authenticated";

GRANT ALL ON FUNCTION "public"."admin_gastos_listar"("p_desde" "date", "p_hasta" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_gasto_detalle"("p_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_repartir_gasto"("p_id" "uuid", "p_lineas" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_marcar_pagado"("p_id" "uuid", "p_metodo" "text", "p_fecha" "date") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_anular_gasto"("p_id" "uuid", "p_motivo" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_proveedores"() TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_guardar_proveedor"("p_id" "uuid", "p_nombre" "text", "p_documento" "text", "p_notas" "text", "p_activo" boolean) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_guardar_categoria"("p_id" "text", "p_nombre" "text", "p_tipo_id" "text", "p_fijo" boolean, "p_zona_defecto" "text", "p_activa" boolean) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_gastos_espacio"() TO "service_role";

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, desde la consola del navegador con sesión de camarero):
--
--   const id = crypto.randomUUID();
--   await supabase.rpc('registrar_gasto', { p_id: id, p_datos: { documento: 'factura', fecha: '2026-12-02',
--     proveedor: 'Proveedor de prueba', total_centimos: 2340, metodo_pago: 'tarjeta',
--     lineas: [{ categoria_id: 'limpieza' }] }, p_archivos: [] })           → GASTO_SIN_FOTO
--   … con ruta inventada (sin subir el archivo)                            → GASTO_SIN_FOTO
--   … origen: 'respaldo' (camarero)                                         → GASTO_SOLO_ADMIN
--   … (admin) origen: 'respaldo' con lineas [{categoria_id:'cerveza'}]       → GASTO_MERCANCIA_RESPALDO
--   Dos veces con el mismo id y su foto                                     → un solo gasto (repetido: true)
--   await supabase.storage.from('facturas').list('2026')  (camarero)       → vacío: no puede leer
-- ---------------------------------------------------------------------
