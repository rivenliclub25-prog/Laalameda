-- =====================================================================
-- Inventario INV1: base del stock (docs/gestion/INVENTARIO.md)
--
-- · insumos: + controlar_stock, tipo_articulo, iva_defecto_pct, ubicacion (INV-D7, §10). Se añaden, no se quita nada.
-- · stock_movimientos: cada suma o resta, en unidad base (ml, g, ud) y con la hora en que pasó de verdad (INV-D14).
--   Nada se borra ni se cambia: anular crea el movimiento contrario (INV-D19).
-- · entradas_mercancia y entrada_lineas: en INV1 solo «entrada sin factura» (INV-D20, solo admin). El enlace a la
--   factura (gasto_id) queda preparado para INV5.
-- · Bajas con motivo (INV-D21): camareros y admins.
-- · Stock (§3): en INV1 todavía no hay recuentos (INV3), así que es la suma de los movimientos y sale «Sin contar».
-- · El valor del stock usa el precio de compra / cantidad del formato (el stock se guarda tal como se compra, sin
--   descontar la merma), no coste_unitario (que ya la descuenta).
-- · Los euros solo los ve el admin (INV-D27). RLS sin políticas: todo pasa por las funciones de abajo.
-- · Aún no resta nada al vender: eso es INV4 (disparador sobre order_items, en su propia migración).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Ingredientes: campos de inventario
-- ---------------------------------------------------------------------

ALTER TABLE "public"."insumos"
    ADD COLUMN IF NOT EXISTS "controlar_stock" boolean DEFAULT false NOT NULL,
    ADD COLUMN IF NOT EXISTS "tipo_articulo" "text" DEFAULT 'mercancia' NOT NULL,
    ADD COLUMN IF NOT EXISTS "iva_defecto_pct" numeric(4,2),
    ADD COLUMN IF NOT EXISTS "ubicacion" "text";

ALTER TABLE "public"."insumos" DROP CONSTRAINT IF EXISTS "insumos_tipo_articulo_check";
ALTER TABLE "public"."insumos" ADD CONSTRAINT "insumos_tipo_articulo_check"
    CHECK ("tipo_articulo" IN ('mercancia', 'consumible', 'menaje'));
ALTER TABLE "public"."insumos" DROP CONSTRAINT IF EXISTS "insumos_iva_defecto_check";
ALTER TABLE "public"."insumos" ADD CONSTRAINT "insumos_iva_defecto_check"
    CHECK ("iva_defecto_pct" IS NULL OR "iva_defecto_pct" IN (0, 4, 5, 10, 21));
ALTER TABLE "public"."insumos" DROP CONSTRAINT IF EXISTS "insumos_ubicacion_check";
ALTER TABLE "public"."insumos" ADD CONSTRAINT "insumos_ubicacion_check"
    CHECK ("ubicacion" IS NULL OR length(btrim("ubicacion")) BETWEEN 1 AND 60);

COMMENT ON COLUMN "public"."insumos"."controlar_stock" IS 'Inventario (INV-D7): encendido = deja movimientos de stock.';

-- ---------------------------------------------------------------------
-- 2. Entradas de mercancía (INV-D15, INV-D20)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."entradas_mercancia" (
    "id" "uuid" NOT NULL PRIMARY KEY,                                   -- lo genera el navegador: doble toque = una entrada
    "gasto_id" "uuid" REFERENCES "public"."gastos"("id") ON DELETE RESTRICT,   -- INV5
    "motivo" "text",
    "recepcion_at" timestamp with time zone NOT NULL,
    "estado" "text" DEFAULT 'activa' NOT NULL,
    "notas" "text",
    "creado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "creado_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "anulada_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "anulada_at" timestamp with time zone,
    "anulada_motivo" "text",
    CONSTRAINT "entradas_mercancia_motivo_check" CHECK ("motivo" IS NULL OR "motivo" IN ('regalo', 'traspaso', 'otro')),
    CONSTRAINT "entradas_mercancia_origen_check" CHECK ("gasto_id" IS NOT NULL OR "motivo" IS NOT NULL),
    CONSTRAINT "entradas_mercancia_estado_check" CHECK ("estado" IN ('activa', 'anulada')),
    CONSTRAINT "entradas_mercancia_notas_check" CHECK ("notas" IS NULL OR length("notas") <= 300),
    CONSTRAINT "entradas_mercancia_anulada_check" CHECK (("estado" = 'anulada') = ("anulada_at" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "entradas_mercancia_gasto_idx" ON "public"."entradas_mercancia" ("gasto_id") WHERE "gasto_id" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "public"."entrada_lineas" (
    "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "entrada_id" "uuid" NOT NULL REFERENCES "public"."entradas_mercancia"("id") ON DELETE RESTRICT,
    "insumo_id" integer NOT NULL REFERENCES "public"."insumos"("id") ON DELETE RESTRICT,
    "cantidad" numeric(14,3) NOT NULL,                                  -- en la unidad elegida
    "unidad" "text" NOT NULL,                                           -- formato («3 cajas») o base («7,5 kg» → 7500 g)
    "cantidad_base" numeric(14,3) NOT NULL,                             -- lo que suma, en ml, g o ud
    "cantidad_texto" "text",                                            -- «3 cajas + 5», como lo escribió
    CONSTRAINT "entrada_lineas_cantidad_check" CHECK ("cantidad" > 0 AND "cantidad_base" > 0),
    CONSTRAINT "entrada_lineas_unidad_check" CHECK ("unidad" IN ('formato', 'base')),
    CONSTRAINT "entrada_lineas_texto_check" CHECK ("cantidad_texto" IS NULL OR length("cantidad_texto") <= 60),
    CONSTRAINT "entrada_lineas_unica" UNIQUE ("entrada_id", "insumo_id")
);

-- ---------------------------------------------------------------------
-- 3. Movimientos de stock (§4)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."stock_movimientos" (
    "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "insumo_id" integer NOT NULL REFERENCES "public"."insumos"("id") ON DELETE RESTRICT,
    "tipo" "text" NOT NULL,
    "cantidad" numeric(14,3) NOT NULL,                                  -- unidad base, con signo
    "cantidad_texto" "text",
    "efecto_at" timestamp with time zone NOT NULL,                      -- cuándo pasó de verdad (INV-D14)
    "creado_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "actor" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "motivo" "text",
    "nota" "text",
    "solicitud_id" "uuid" UNIQUE,                                       -- bajas: doble toque = una baja
    "entrada_linea_id" bigint REFERENCES "public"."entrada_lineas"("id") ON DELETE RESTRICT,
    "anula_id" bigint UNIQUE REFERENCES "public"."stock_movimientos"("id") ON DELETE RESTRICT,
    CONSTRAINT "stock_movimientos_tipo_check" CHECK ("tipo" IN
        ('venta', 'devolucion', 'entrada', 'entrada_sin_factura', 'baja', 'evento', 'anulacion', 'ajuste', 'produccion')),
    CONSTRAINT "stock_movimientos_cantidad_check" CHECK ("cantidad" <> 0),
    CONSTRAINT "stock_movimientos_texto_check" CHECK ("cantidad_texto" IS NULL OR length("cantidad_texto") <= 60),
    CONSTRAINT "stock_movimientos_nota_check" CHECK ("nota" IS NULL OR length("nota") <= 300),
    CONSTRAINT "stock_movimientos_motivo_check" CHECK ("motivo" IS NULL OR length("motivo") <= 200),
    CONSTRAINT "stock_movimientos_baja_check" CHECK ("tipo" <> 'baja' OR
        ("cantidad" < 0 AND "motivo" IN ('rotura', 'caducado', 'consumo_personal', 'invitacion', 'otro'))),
    CONSTRAINT "stock_movimientos_anulacion_check" CHECK (("tipo" = 'anulacion') = ("anula_id" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "stock_movimientos_insumo_idx" ON "public"."stock_movimientos" ("insumo_id", "efecto_at" DESC);
CREATE INDEX IF NOT EXISTS "stock_movimientos_entrada_idx" ON "public"."stock_movimientos" ("entrada_linea_id") WHERE "entrada_linea_id" IS NOT NULL;

COMMENT ON TABLE "public"."stock_movimientos" IS 'Inventario: cada suma o resta de stock (INVENTARIO.md §4). No se borra ni se cambia.';

-- Los movimientos y las líneas de entrada no se cambian ni se borran nunca (se anulan con el contrario).
CREATE OR REPLACE FUNCTION "public"."_inventario_inmutable"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  raise exception 'INVENTARIO_INMUTABLE' using errcode = '42501';
end;
$$;

CREATE OR REPLACE TRIGGER "stock_movimientos_inmutable" BEFORE UPDATE OR DELETE ON "public"."stock_movimientos"
  FOR EACH ROW EXECUTE FUNCTION "public"."_inventario_inmutable"();
CREATE OR REPLACE TRIGGER "entrada_lineas_inmutable" BEFORE UPDATE OR DELETE ON "public"."entrada_lineas"
  FOR EACH ROW EXECUTE FUNCTION "public"."_inventario_inmutable"();

-- Una entrada no se borra: se anula (estado y quién).
CREATE OR REPLACE FUNCTION "public"."_inventario_entrada_no_se_borra"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
begin
  raise exception 'INVENTARIO_INMUTABLE' using errcode = '42501';
end;
$$;

CREATE OR REPLACE TRIGGER "entradas_mercancia_no_se_borra" BEFORE DELETE ON "public"."entradas_mercancia"
  FOR EACH ROW EXECUTE FUNCTION "public"."_inventario_entrada_no_se_borra"();

ALTER TABLE "public"."entradas_mercancia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."entrada_lineas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."stock_movimientos" ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------
-- 4. Funciones internas
-- ---------------------------------------------------------------------

-- Un ingrediente con «Controlar stock» encendido (o error).
CREATE OR REPLACE FUNCTION "public"."_inventario_insumo"("p_insumo_id" integer) RETURNS "public"."insumos"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  i public.insumos;
begin
  select * into i from public.insumos where id = p_insumo_id;
  if not found then raise exception 'INVENTARIO_INGREDIENTE' using errcode = 'P0001'; end if;
  if not i.controlar_stock then raise exception 'INVENTARIO_SIN_CONTROL' using errcode = 'P0001', detail = i.nombre; end if;
  return i;
end;
$$;

-- Stock de cada ingrediente controlado. En INV1, la suma de sus movimientos (INV3 añadirá el último recuento).
CREATE OR REPLACE FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'nombre', i.nombre, 'categoria', i.categoria, 'proveedor', i.proveedor,
      'formato', i.formato, 'cantidad_formato', i.cantidad_formato, 'unidad_base', i.unidad_base,
      'ubicacion', i.ubicacion, 'tipo_articulo', i.tipo_articulo, 'activo', i.activo,
      'stock', coalesce(m.stock, 0),
      'contado', false,
      'estado', case when coalesce(m.stock, 0) < 0 then 'negativo' else 'sin_contar' end,
      'movimientos', coalesce(m.n, 0),
      'ultimo_movimiento_at', m.ultimo,
      'valor_centimos', case when p_admin
        then round(greatest(coalesce(m.stock, 0), 0) * i.precio_compra_sin_iva / i.cantidad_formato * 100)::bigint end)
    order by i.ubicacion nulls last, i.categoria nulls last, i.nombre), '[]'::jsonb)
  from public.insumos i
  left join lateral (
    select sum(s.cantidad) stock, count(*) n, max(s.efecto_at) ultimo
    from public.stock_movimientos s where s.insumo_id = i.id
  ) m on true
  where i.controlar_stock and (p_insumo_id is null or i.id = p_insumo_id);
$$;

-- Texto obligatorio para anular, como en el resto del panel.
CREATE OR REPLACE FUNCTION "public"."_inventario_motivo"("p_motivo" "text") RETURNS "text"
    LANGUAGE "plpgsql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
declare
  v text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if v is null then raise exception 'MOTIVO_OBLIGATORIO' using errcode = 'P0001'; end if;
  if length(v) > 200 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Camarero y admin: stock y bajas
-- ---------------------------------------------------------------------

-- Lista de stock. El camarero no ve euros (valor_centimos = null).
CREATE OR REPLACE FUNCTION "public"."inventario_stock"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._pos_exigir_personal();
  return public._inventario_stock_json(public.is_admin());
end;
$$;

-- Baja rápida (INV-D21): resta al momento. p_cantidad en unidad base y positiva; p_id evita el doble toque.
CREATE OR REPLACE FUNCTION "public"."inventario_registrar_baja"("p_id" "uuid", "p_insumo_id" integer, "p_cantidad" numeric,
    "p_motivo" "text", "p_cantidad_texto" "text" DEFAULT NULL, "p_nota" "text" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid  uuid := public._pos_exigir_personal();
  i    public.insumos;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_texto text := nullif(btrim(coalesce(p_cantidad_texto, '')), '');
  v_id bigint;
begin
  if p_id is null then raise exception 'INVENTARIO_SOLICITUD' using errcode = 'P0001'; end if;
  select id into v_id from public.stock_movimientos where solicitud_id = p_id;
  if found then
    return jsonb_build_object('id', v_id, 'repetido', true);
  end if;
  i := public._inventario_insumo(p_insumo_id);
  if p_cantidad is null or p_cantidad <= 0 or p_cantidad > 10000000 then
    raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001';
  end if;
  if p_motivo is null or p_motivo not in ('rotura', 'caducado', 'consumo_personal', 'invitacion', 'otro') then
    raise exception 'INVENTARIO_MOTIVO' using errcode = 'P0001';
  end if;
  if p_motivo = 'otro' and v_nota is null then raise exception 'INVENTARIO_NOTA_OBLIGATORIA' using errcode = 'P0001'; end if;
  if length(coalesce(v_nota, '')) > 300 or length(coalesce(v_texto, '')) > 60 then
    raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001';
  end if;

  insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, nota, solicitud_id)
  values (i.id, 'baja', -round(p_cantidad, 3), v_texto, now(), uid, p_motivo, v_nota, p_id)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'repetido', false,
    'stock', (select coalesce(sum(cantidad), 0) from public.stock_movimientos where insumo_id = i.id));
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Admin: ingredientes, entradas sin factura, ficha y anular
-- ---------------------------------------------------------------------

-- Todos los ingredientes con sus ajustes de inventario (pestaña Ajustes).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_ingredientes"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', i.id, 'nombre', i.nombre, 'categoria', i.categoria, 'proveedor', i.proveedor,
        'formato', i.formato, 'cantidad_formato', i.cantidad_formato, 'unidad_base', i.unidad_base,
        'activo', i.activo, 'controlar_stock', i.controlar_stock, 'tipo_articulo', i.tipo_articulo,
        'iva_defecto_pct', i.iva_defecto_pct, 'ubicacion', i.ubicacion,
        'en_recetas', (select count(*) from public.recetas r where r.insumo_id = i.id),
        'movimientos', (select count(*) from public.stock_movimientos s where s.insumo_id = i.id))
      order by i.categoria nulls last, i.nombre)
    from public.insumos i
  ), '[]'::jsonb);
end;
$$;

-- Cambia los ajustes de uno o varios ingredientes. Solo cambia las claves que vienen en p_datos:
-- controlar_stock, tipo_articulo, iva_defecto_pct (null = sin definir), ubicacion (vacío = sin ubicación).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_ajustes"("p_ids" integer[], "p_datos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_n int;
begin
  perform public._exigir_admin();
  if p_ids is null or cardinality(p_ids) = 0 or cardinality(p_ids) > 2000 or jsonb_typeof(p_datos) <> 'object' then
    raise exception 'INVENTARIO_AJUSTES' using errcode = 'P0001';
  end if;
  if p_datos ? 'tipo_articulo' and coalesce(p_datos->>'tipo_articulo', '') not in ('mercancia', 'consumible', 'menaje') then
    raise exception 'INVENTARIO_AJUSTES' using errcode = 'P0001';
  end if;
  if p_datos ? 'iva_defecto_pct' and p_datos->>'iva_defecto_pct' is not null
     and (p_datos->>'iva_defecto_pct')::numeric not in (0, 4, 5, 10, 21) then
    raise exception 'INVENTARIO_IVA' using errcode = 'P0001';
  end if;
  if p_datos ? 'ubicacion' and length(btrim(coalesce(p_datos->>'ubicacion', ''))) > 60 then
    raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001';
  end if;

  update public.insumos i set
    controlar_stock = case when p_datos ? 'controlar_stock' then coalesce((p_datos->>'controlar_stock')::boolean, false) else i.controlar_stock end,
    tipo_articulo   = case when p_datos ? 'tipo_articulo' then p_datos->>'tipo_articulo' else i.tipo_articulo end,
    iva_defecto_pct = case when p_datos ? 'iva_defecto_pct' then (p_datos->>'iva_defecto_pct')::numeric else i.iva_defecto_pct end,
    ubicacion       = case when p_datos ? 'ubicacion' then nullif(btrim(coalesce(p_datos->>'ubicacion', '')), '') else i.ubicacion end
  where i.id = any (p_ids);
  get diagnostics v_n = row_count;
  if v_n <> cardinality(array(select distinct unnest(p_ids))) then
    raise exception 'INVENTARIO_INGREDIENTE' using errcode = 'P0001';
  end if;
  return public.admin_inventario_ingredientes();
end;
$$;

-- Entrada sin factura (INV-D20): Regalo del proveedor, Traspaso u Otro (con nota). Hora de recepción pasada o ahora.
-- p_lineas: [{ insumo_id, cantidad, unidad: 'formato' | 'base', cantidad_texto? }]
CREATE OR REPLACE FUNCTION "public"."admin_inventario_entrada_sin_factura"("p_id" "uuid", "p_motivo" "text",
    "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  v_notas  text := nullif(btrim(coalesce(p_notas, '')), '');
  v_at     timestamptz := coalesce(p_recepcion_at, now());
  l        jsonb;
  i        public.insumos;
  v_cant   numeric;
  v_unidad text;
  v_base   numeric;
  v_texto  text;
  v_linea  bigint;
begin
  if p_id is null then raise exception 'INVENTARIO_SOLICITUD' using errcode = 'P0001'; end if;
  if exists (select 1 from public.entradas_mercancia where id = p_id) then
    return jsonb_build_object('id', p_id, 'repetido', true);
  end if;
  if p_motivo is null or p_motivo not in ('regalo', 'traspaso', 'otro') then
    raise exception 'INVENTARIO_MOTIVO' using errcode = 'P0001';
  end if;
  if p_motivo = 'otro' and v_notas is null then raise exception 'INVENTARIO_NOTA_OBLIGATORIA' using errcode = 'P0001'; end if;
  if length(coalesce(v_notas, '')) > 300 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '90 days' then
    raise exception 'INVENTARIO_FECHA' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'INVENTARIO_SIN_LINEAS' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 100 then raise exception 'INVENTARIO_DEMASIADAS_LINEAS' using errcode = 'P0001'; end if;

  insert into public.entradas_mercancia (id, motivo, recepcion_at, notas, creado_por)
  values (p_id, p_motivo, least(v_at, now()), v_notas, uid);

  for l in select * from jsonb_array_elements(p_lineas) loop
    i := public._inventario_insumo((l->>'insumo_id')::int);
    v_cant := (l->>'cantidad')::numeric;
    v_unidad := coalesce(l->>'unidad', 'base');
    v_texto := nullif(btrim(coalesce(l->>'cantidad_texto', '')), '');
    if v_cant is null or v_cant <= 0 or v_unidad not in ('formato', 'base') then
      raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001', detail = i.nombre;
    end if;
    v_base := round(case when v_unidad = 'formato' then v_cant * i.cantidad_formato else v_cant end, 3);
    if v_base <= 0 or v_base > 100000000 then raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001', detail = i.nombre; end if;
    if length(coalesce(v_texto, '')) > 60 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;
    if exists (select 1 from public.entrada_lineas where entrada_id = p_id and insumo_id = i.id) then
      raise exception 'INVENTARIO_LINEA_REPETIDA' using errcode = 'P0001', detail = i.nombre;
    end if;

    insert into public.entrada_lineas (entrada_id, insumo_id, cantidad, unidad, cantidad_base, cantidad_texto)
    values (p_id, i.id, v_cant, v_unidad, v_base, v_texto)
    returning id into v_linea;
    insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, nota, entrada_linea_id)
    values (i.id, 'entrada_sin_factura', v_base, v_texto, least(v_at, now()), uid, p_motivo, v_notas, v_linea);
  end loop;

  return jsonb_build_object('id', p_id, 'repetido', false, 'lineas', jsonb_array_length(p_lineas));
end;
$$;

-- Ficha de un ingrediente: su stock y sus movimientos, del más reciente al más antiguo.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer DEFAULT 300) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  if not exists (select 1 from public.insumos where id = p_insumo_id) then
    raise exception 'INVENTARIO_INGREDIENTE' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'ingrediente', (select x from jsonb_array_elements(public._inventario_stock_json(true, p_insumo_id)) x limit 1),
    'movimientos', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.id, 'tipo', s.tipo, 'cantidad', s.cantidad, 'cantidad_texto', s.cantidad_texto,
          'efecto_at', s.efecto_at, 'creado_at', s.creado_at, 'motivo', s.motivo, 'nota', s.nota,
          'actor_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = s.actor),
          'entrada_id', el.entrada_id,
          'anula_id', s.anula_id,
          'anulado', exists (select 1 from public.stock_movimientos a where a.anula_id = s.id),
          'anulable', s.tipo in ('baja', 'entrada_sin_factura')
                      and not exists (select 1 from public.stock_movimientos a where a.anula_id = s.id))
        order by s.efecto_at desc, s.id desc)
      from (select * from public.stock_movimientos where insumo_id = p_insumo_id
            order by efecto_at desc, id desc limit least(greatest(coalesce(p_limite, 300), 1), 1000)) s
      left join public.entrada_lineas el on el.id = s.entrada_linea_id
    ), '[]'::jsonb));
end;
$$;

-- Anula una baja o una entrada sin factura (INV-D19): crea el movimiento contrario, con la misma hora efectiva.
-- Si el movimiento es de una entrada, se anula la entrada entera (todas sus líneas).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  v_motivo text := public._inventario_motivo(p_motivo);
  m        public.stock_movimientos;
  v_entrada uuid;
  v_n      int := 0;
begin
  select * into m from public.stock_movimientos where id = p_movimiento_id for update;
  if not found then raise exception 'INVENTARIO_MOVIMIENTO' using errcode = 'P0001'; end if;
  if m.tipo not in ('baja', 'entrada_sin_factura') then raise exception 'INVENTARIO_NO_ANULABLE' using errcode = 'P0001'; end if;
  if exists (select 1 from public.stock_movimientos where anula_id = m.id) then
    raise exception 'INVENTARIO_YA_ANULADO' using errcode = 'P0001';
  end if;

  if m.entrada_linea_id is not null then
    select entrada_id into v_entrada from public.entrada_lineas where id = m.entrada_linea_id;
    update public.entradas_mercancia set estado = 'anulada', anulada_por = uid, anulada_at = now(), anulada_motivo = v_motivo
    where id = v_entrada and estado = 'activa';
    insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, anula_id)
    select s.insumo_id, 'anulacion', -s.cantidad, s.cantidad_texto, s.efecto_at, uid, v_motivo, s.id
    from public.stock_movimientos s
    join public.entrada_lineas el on el.id = s.entrada_linea_id
    where el.entrada_id = v_entrada and s.tipo = 'entrada_sin_factura'
      and not exists (select 1 from public.stock_movimientos a where a.anula_id = s.id);
    get diagnostics v_n = row_count;
  else
    insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, anula_id)
    values (m.insumo_id, 'anulacion', -m.cantidad, m.cantidad_texto, m.efecto_at, uid, v_motivo, m.id);
    v_n := 1;
  end if;

  return jsonb_build_object('anulados', v_n, 'entrada_id', v_entrada);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Permisos: nada directo sobre las tablas; solo las funciones
-- ---------------------------------------------------------------------

REVOKE ALL ON TABLE "public"."entradas_mercancia" FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON TABLE "public"."entrada_lineas" FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON TABLE "public"."stock_movimientos" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."entradas_mercancia" TO "service_role";
GRANT ALL ON TABLE "public"."entrada_lineas" TO "service_role";
GRANT ALL ON TABLE "public"."stock_movimientos" TO "service_role";
REVOKE ALL ON SEQUENCE "public"."entrada_lineas_id_seq" FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON SEQUENCE "public"."stock_movimientos_id_seq" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON SEQUENCE "public"."entrada_lineas_id_seq" TO "service_role";
GRANT ALL ON SEQUENCE "public"."stock_movimientos_id_seq" TO "service_role";

REVOKE ALL ON FUNCTION "public"."_inventario_inmutable"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_entrada_no_se_borra"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_insumo"("p_insumo_id" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_motivo"("p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_inmutable"() TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_entrada_no_se_borra"() TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_insumo"("p_insumo_id" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_motivo"("p_motivo" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."inventario_stock"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_registrar_baja"("p_id" "uuid", "p_insumo_id" integer, "p_cantidad" numeric, "p_motivo" "text", "p_cantidad_texto" "text", "p_nota" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_ingredientes"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_ajustes"("p_ids" integer[], "p_datos" "jsonb") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_entrada_sin_factura"("p_id" "uuid", "p_motivo" "text", "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."inventario_stock"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."inventario_registrar_baja"("p_id" "uuid", "p_insumo_id" integer, "p_cantidad" numeric, "p_motivo" "text", "p_cantidad_texto" "text", "p_nota" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_ingredientes"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_ajustes"("p_ids" integer[], "p_datos" "jsonb") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_entrada_sin_factura"("p_id" "uuid", "p_motivo" "text", "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") TO "authenticated";

GRANT ALL ON FUNCTION "public"."inventario_stock"() TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_registrar_baja"("p_id" "uuid", "p_insumo_id" integer, "p_cantidad" numeric, "p_motivo" "text", "p_cantidad_texto" "text", "p_nota" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_ingredientes"() TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_ajustes"("p_ids" integer[], "p_datos" "jsonb") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_entrada_sin_factura"("p_id" "uuid", "p_motivo" "text", "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") TO "service_role";

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, desde la consola del navegador):
--
--   (admin) await supabase.rpc('admin_inventario_ajustes', { p_ids: [<id Coca-Cola>], p_datos: { controlar_stock: true } })
--   (admin) await supabase.rpc('admin_inventario_entrada_sin_factura', { p_id: crypto.randomUUID(), p_motivo: 'regalo',
--     p_recepcion_at: new Date().toISOString(), p_lineas: [{ insumo_id: <id>, cantidad: 3, unidad: 'formato' }] })  → +72
--   (camarero) await supabase.rpc('inventario_registrar_baja', { p_id: crypto.randomUUID(), p_insumo_id: <id>,
--     p_cantidad: 1, p_motivo: 'rotura' })                                                                  → stock 71
--   (camarero) await supabase.rpc('inventario_stock')                                    → valor_centimos: null
--   (camarero) admin_inventario_entrada_sin_factura                                       → NO_ES_ADMIN
--   Con controlar_stock apagado                                                           → INVENTARIO_SIN_CONTROL
-- ---------------------------------------------------------------------
