-- =====================================================================
-- Inventario INV3: recuentos ciegos e importación del stock (docs/gestion/INVENTARIO.md §3, §6 y §7)
--
-- · recuentos y recuento_lineas. Un solo recuento abierto o pendiente a la vez; dentro pueden contar varias
--   personas. Lo empiezan camareros y admins: todo, o por categorías y ubicaciones (parcial, INV-D25).
-- · Ciego (INV-D22): las funciones del personal nunca devuelven lo esperado. El admin revisa, pide «Volver a
--   contar» (el personal solo ve esos), quita un ingrediente si no se contó, confirma o descarta.
-- · La hora del recuento es la de empezar (INV-D26). Al confirmar, el stock de cada ingrediente contado queda en
--   lo contado a esa hora; lo que no entra en el recuento no se toca.
-- · Stock (§3, INV-D14) = último recuento confirmado + movimientos con hora efectiva posterior. Un movimiento
--   registrado tarde con hora anterior no cambia el stock de hoy: solo la pérdida de ese recuento, que por eso se
--   calcula en vivo. Al confirmar se guarda además la foto de ese momento (esperado y coste).
-- · Pérdida: sin explicar = esperado − contado; explicada = bajas del periodo; merma real % =
--   pérdida / (consumo + pérdida), con aviso si pasa del 3 % (INV-D5, INV-D6). El consumo (ventas, eventos,
--   producción) llega con INV4: hasta entonces la merma % sale vacía.
-- · Importar el stock del Excel (INV-D39): crea un recuento pendiente (origen «importacion») que el admin
--   revisa y confirma como cualquier otro. Registrado en costes_importaciones (tipo «inventario_stock»).
-- · Los euros solo los ve el admin (INV-D27).
-- =====================================================================

ALTER TABLE "public"."costes_importaciones" DROP CONSTRAINT IF EXISTS "costes_importaciones_tipo_check";
ALTER TABLE "public"."costes_importaciones" ADD CONSTRAINT "costes_importaciones_tipo_check"
    CHECK ("tipo" IN ('insumos', 'recetas', 'productos', 'inventario_catalogo', 'inventario_stock'));

-- ---------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."recuentos" (
    "id" "uuid" NOT NULL PRIMARY KEY,                                   -- lo genera el navegador: doble toque = un recuento
    "origen" "text" DEFAULT 'manual' NOT NULL,
    "estado" "text" DEFAULT 'abierto' NOT NULL,
    "empezado_at" timestamp with time zone DEFAULT "now"() NOT NULL,    -- la hora del recuento (INV-D26)
    "filtro" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,                    -- { categorias: [], ubicaciones: [] }
    "abierto_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "terminado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "terminado_at" timestamp with time zone,
    "confirmado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "confirmado_at" timestamp with time zone,
    "descartado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "descartado_at" timestamp with time zone,
    "descartado_motivo" "text",
    "importacion_id" "uuid" REFERENCES "public"."costes_importaciones"("id") ON DELETE RESTRICT,
    CONSTRAINT "recuentos_origen_check" CHECK ("origen" IN ('manual', 'importacion')),
    CONSTRAINT "recuentos_estado_check" CHECK ("estado" IN ('abierto', 'pendiente', 'confirmado', 'descartado')),
    CONSTRAINT "recuentos_confirmado_check" CHECK (("estado" = 'confirmado') = ("confirmado_at" IS NOT NULL)),
    CONSTRAINT "recuentos_descartado_check" CHECK (("estado" = 'descartado') = ("descartado_at" IS NOT NULL))
);
-- Un solo recuento abierto o pendiente a la vez.
CREATE UNIQUE INDEX IF NOT EXISTS "recuentos_uno_activo" ON "public"."recuentos" ((true)) WHERE "estado" IN ('abierto', 'pendiente');
CREATE INDEX IF NOT EXISTS "recuentos_empezado_idx" ON "public"."recuentos" ("empezado_at" DESC);

CREATE TABLE IF NOT EXISTS "public"."recuento_lineas" (
    "recuento_id" "uuid" NOT NULL REFERENCES "public"."recuentos"("id") ON DELETE RESTRICT,
    "insumo_id" integer NOT NULL REFERENCES "public"."insumos"("id") ON DELETE RESTRICT,
    "contado" numeric(14,3),                                            -- unidad base; null = aún sin contar
    "contado_texto" "text",                                             -- «3 × Caja 24 latas + 5 ud»
    "contado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "contado_at" timestamp with time zone,
    "volver_a_contar" boolean DEFAULT false NOT NULL,
    "esperado" numeric(14,3),                                           -- foto al confirmar
    "coste_unitario" numeric(14,6),                                     -- foto al confirmar: precio / contenido
    PRIMARY KEY ("recuento_id", "insumo_id"),
    CONSTRAINT "recuento_lineas_contado_check" CHECK ("contado" IS NULL OR ("contado" >= 0 AND "contado" < 100000000)),
    CONSTRAINT "recuento_lineas_texto_check" CHECK ("contado_texto" IS NULL OR length("contado_texto") <= 60)
);
CREATE INDEX IF NOT EXISTS "recuento_lineas_insumo_idx" ON "public"."recuento_lineas" ("insumo_id");

COMMENT ON TABLE "public"."recuentos" IS 'Inventario: recuentos ciegos (INVENTARIO.md §6).';

-- Un recuento confirmado o descartado no se cambia; ninguno se borra.
CREATE OR REPLACE FUNCTION "public"."_inventario_recuento_cerrado"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
declare
  v_estado text;
begin
  if tg_table_name = 'recuentos' then
    if tg_op = 'DELETE' or old.estado in ('confirmado', 'descartado') then
      raise exception 'INVENTARIO_INMUTABLE' using errcode = '42501';
    end if;
    return new;
  end if;
  select estado into v_estado from public.recuentos where id = coalesce(old.recuento_id, new.recuento_id);
  if v_estado in ('confirmado', 'descartado') then
    -- Única excepción: la foto que se guarda al confirmar (la pone admin_inventario_recuento_confirmar).
    if tg_op = 'UPDATE' and current_setting('inventario.confirmando', true) = 'si' then return new; end if;
    raise exception 'INVENTARIO_INMUTABLE' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

CREATE OR REPLACE TRIGGER "recuentos_cerrado" BEFORE UPDATE OR DELETE ON "public"."recuentos"
  FOR EACH ROW EXECUTE FUNCTION "public"."_inventario_recuento_cerrado"();
CREATE OR REPLACE TRIGGER "recuento_lineas_cerrado" BEFORE INSERT OR UPDATE OR DELETE ON "public"."recuento_lineas"
  FOR EACH ROW EXECUTE FUNCTION "public"."_inventario_recuento_cerrado"();

ALTER TABLE "public"."recuentos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."recuento_lineas" ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------
-- 2. Cálculo del stock (§3)
-- ---------------------------------------------------------------------

-- Base de un ingrediente: su último recuento confirmado antes de p_antes (sin contar p_excluir).
CREATE OR REPLACE FUNCTION "public"."_inventario_base"("p_insumo_id" integer, "p_antes" timestamp with time zone, "p_excluir" "uuid" DEFAULT NULL,
    OUT "base_at" timestamp with time zone, OUT "base" numeric)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select r.empezado_at, l.contado
  from public.recuento_lineas l join public.recuentos r on r.id = l.recuento_id
  where l.insumo_id = p_insumo_id and r.estado = 'confirmado' and r.empezado_at < p_antes
    and r.id is distinct from p_excluir
  order by r.empezado_at desc
  limit 1;
$$;

-- Lo que había, se dio de baja y se consumió de un ingrediente entre su base y p_hasta.
CREATE OR REPLACE FUNCTION "public"."_inventario_periodo"("p_insumo_id" integer, "p_hasta" timestamp with time zone, "p_excluir" "uuid" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  with b as (select * from public._inventario_base(p_insumo_id, p_hasta, p_excluir)),
  m as (
    select coalesce(sum(s.cantidad), 0) mov,
           coalesce(sum(case when s.tipo = 'baja' or (s.tipo = 'anulacion' and a.tipo = 'baja') then -s.cantidad else 0 end), 0) bajas,
           coalesce(sum(case when s.tipo in ('venta', 'devolucion', 'evento', 'produccion')
                               or (s.tipo = 'anulacion' and a.tipo in ('venta', 'devolucion', 'evento', 'produccion'))
                             then -s.cantidad else 0 end), 0) consumo
    from public.stock_movimientos s
    left join public.stock_movimientos a on a.id = s.anula_id
    where s.insumo_id = p_insumo_id and s.efecto_at <= p_hasta
      and s.efecto_at > coalesce((select base_at from b), '-infinity'::timestamptz)
  )
  select jsonb_build_object(
    'base_at', (select base_at from b),
    'base', (select base from b),
    'esperado', coalesce((select base from b), 0) + m.mov,
    'bajas', m.bajas,
    'consumo', m.consumo)
  from m;
$$;

-- Stock de cada ingrediente controlado (sustituye a la de INV1): último recuento + movimientos posteriores.
CREATE OR REPLACE FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'nombre', i.nombre, 'categoria', i.categoria, 'proveedor', i.proveedor,
      'formato', i.formato, 'cantidad_formato', i.cantidad_formato, 'unidad_base', i.unidad_base,
      'ubicacion', i.ubicacion, 'tipo_articulo', i.tipo_articulo, 'activo', i.activo,
      'stock', x.stock,
      'contado', b.base_at is not null,
      'ultimo_recuento_at', b.base_at,
      'estado', case when x.stock < 0 then 'negativo' when b.base_at is null then 'sin_contar' else 'bien' end,
      'movimientos', coalesce(m.n, 0),
      'ultimo_movimiento_at', m.ultimo,
      'valor_centimos', case when p_admin
        then round(greatest(x.stock, 0) * i.precio_compra_sin_iva / i.cantidad_formato * 100)::bigint end)
    order by i.ubicacion nulls last, i.categoria nulls last, i.nombre), '[]'::jsonb)
  from public.insumos i
  left join lateral public._inventario_base(i.id, 'infinity'::timestamptz) b on true
  left join lateral (
    select count(*) n, max(s.efecto_at) ultimo,
           coalesce(sum(s.cantidad) filter (where s.efecto_at > coalesce(b.base_at, '-infinity'::timestamptz)), 0) despues
    from public.stock_movimientos s where s.insumo_id = i.id
  ) m on true
  cross join lateral (select coalesce(b.base, 0) + coalesce(m.despues, 0) as stock) x
  where i.controlar_stock and (p_insumo_id is null or i.id = p_insumo_id);
$$;

-- Una línea de recuento con lo esperado y la pérdida (solo admin).
CREATE OR REPLACE FUNCTION "public"."_inventario_linea_json"("p_recuento" "public"."recuentos", "p_linea" "public"."recuento_lineas") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  i        public.insumos;
  per      jsonb := public._inventario_periodo(p_linea.insumo_id, p_recuento.empezado_at, p_recuento.id);
  v_esp    numeric := (per ->> 'esperado')::numeric;
  v_bajas  numeric := (per ->> 'bajas')::numeric;
  v_cons   numeric := (per ->> 'consumo')::numeric;
  v_sin    numeric;
  v_perd   numeric;
  v_coste  numeric;
  v_merma  numeric;
begin
  select * into i from public.insumos where id = p_linea.insumo_id;
  v_coste := coalesce(p_linea.coste_unitario, i.precio_compra_sin_iva / i.cantidad_formato);
  v_sin := case when p_linea.contado is null then null else v_esp - p_linea.contado end;
  v_perd := case when v_sin is null then null else greatest(v_bajas + v_sin, 0) end;
  v_merma := case when v_perd is not null and v_cons > 0 then round(v_perd / (v_cons + v_perd) * 100, 1) end;
  return jsonb_build_object(
    'insumo_id', i.id, 'nombre', i.nombre, 'categoria', i.categoria, 'ubicacion', i.ubicacion,
    'formato', i.formato, 'cantidad_formato', i.cantidad_formato, 'unidad_base', i.unidad_base,
    'contado', p_linea.contado, 'contado_texto', p_linea.contado_texto, 'contado_at', p_linea.contado_at,
    'contado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = p_linea.contado_por),
    'volver_a_contar', p_linea.volver_a_contar,
    'base_at', per -> 'base_at',
    'esperado', v_esp,
    'esperado_al_confirmar', p_linea.esperado,
    'diferencia', case when p_linea.contado is null then null else p_linea.contado - v_esp end,
    'bajas', v_bajas,
    'sin_explicar', v_sin,
    'consumo', v_cons,
    'merma_pct', v_merma,
    'aviso', coalesce(v_merma > 3, false),
    'valor_sin_explicar_centimos', case when v_sin is null then null else round(v_sin * v_coste * 100)::bigint end,
    'valor_perdida_centimos', case when v_perd is null then null else round(v_perd * v_coste * 100)::bigint end);
end;
$$;

-- Cabecera de un recuento.
CREATE OR REPLACE FUNCTION "public"."_inventario_recuento_cabecera"("r" "public"."recuentos") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select jsonb_build_object(
    'id', r.id, 'origen', r.origen, 'estado', r.estado, 'empezado_at', r.empezado_at, 'filtro', r.filtro,
    'abierto_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = r.abierto_por),
    'terminado_at', r.terminado_at, 'confirmado_at', r.confirmado_at,
    'confirmado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = r.confirmado_por),
    'descartado_at', r.descartado_at, 'descartado_motivo', r.descartado_motivo,
    'lineas', (select count(*) from public.recuento_lineas l where l.recuento_id = r.id),
    'contadas', (select count(*) from public.recuento_lineas l where l.recuento_id = r.id and l.contado is not null and not l.volver_a_contar));
$$;

-- ---------------------------------------------------------------------
-- 3. Personal (camarero y admin): contar a ciegas
-- ---------------------------------------------------------------------

-- Empieza un recuento: todo lo controlado, o filtrado por categorías y ubicaciones (vacío = sin filtro).
CREATE OR REPLACE FUNCTION "public"."inventario_recuento_abrir"("p_id" "uuid", "p_categorias" "text"[] DEFAULT NULL, "p_ubicaciones" "text"[] DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid  uuid := public._pos_exigir_personal();
  v_cat text[] := nullif(coalesce(p_categorias, '{}'), '{}');
  v_ubi text[] := nullif(coalesce(p_ubicaciones, '{}'), '{}');
  v_n  int;
begin
  if p_id is null then raise exception 'INVENTARIO_SOLICITUD' using errcode = 'P0001'; end if;
  if exists (select 1 from public.recuentos where id = p_id) then
    return public.inventario_recuento_actual();
  end if;
  if exists (select 1 from public.recuentos where estado in ('abierto', 'pendiente')) then
    raise exception 'INVENTARIO_RECUENTO_ABIERTO' using errcode = 'P0001';
  end if;

  insert into public.recuentos (id, origen, estado, empezado_at, filtro, abierto_por)
  values (p_id, 'manual', 'abierto', now(),
          jsonb_build_object('categorias', coalesce(to_jsonb(v_cat), '[]'::jsonb), 'ubicaciones', coalesce(to_jsonb(v_ubi), '[]'::jsonb)), uid);
  insert into public.recuento_lineas (recuento_id, insumo_id)
  select p_id, i.id from public.insumos i
  where i.controlar_stock
    and (v_cat is null or coalesce(i.categoria, '') = any (v_cat))
    and (v_ubi is null or coalesce(i.ubicacion, '') = any (v_ubi));
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'INVENTARIO_RECUENTO_VACIO' using errcode = 'P0001'; end if;
  return public.inventario_recuento_actual();
end;
$$;

-- El recuento activo, sin lo esperado (ciego). null si no hay ninguno.
CREATE OR REPLACE FUNCTION "public"."inventario_recuento_actual"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  r public.recuentos;
begin
  perform public._pos_exigir_personal();
  select * into r from public.recuentos where estado in ('abierto', 'pendiente') limit 1;
  if not found then return null; end if;
  return jsonb_build_object(
    'recuento', public._inventario_recuento_cabecera(r),
    'lineas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'insumo_id', i.id, 'nombre', i.nombre, 'categoria', i.categoria, 'ubicacion', i.ubicacion,
          'formato', i.formato, 'cantidad_formato', i.cantidad_formato, 'unidad_base', i.unidad_base,
          'contado', l.contado, 'contado_texto', l.contado_texto, 'volver_a_contar', l.volver_a_contar,
          'contado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = l.contado_por))
        order by l.volver_a_contar desc, i.ubicacion nulls last, i.categoria nulls last, i.nombre)
      from public.recuento_lineas l join public.insumos i on i.id = l.insumo_id
      where l.recuento_id = r.id), '[]'::jsonb));
end;
$$;

-- Guarda lo contado de un ingrediente (unidad base, 0 si no hay). Solo con el recuento abierto.
CREATE OR REPLACE FUNCTION "public"."inventario_recuento_guardar"("p_recuento_id" "uuid", "p_insumo_id" integer, "p_contado" numeric, "p_contado_texto" "text" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._pos_exigir_personal();
  v_texto text := nullif(btrim(coalesce(p_contado_texto, '')), '');
begin
  if not exists (select 1 from public.recuentos where id = p_recuento_id and estado = 'abierto' for update) then
    raise exception 'INVENTARIO_RECUENTO_NO_ABIERTO' using errcode = 'P0001';
  end if;
  if p_contado is null or p_contado < 0 or p_contado >= 100000000 then raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001'; end if;
  if length(coalesce(v_texto, '')) > 60 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;
  update public.recuento_lineas
     set contado = round(p_contado, 3), contado_texto = v_texto, contado_por = uid, contado_at = now(), volver_a_contar = false
   where recuento_id = p_recuento_id and insumo_id = p_insumo_id;
  if not found then raise exception 'INVENTARIO_INGREDIENTE' using errcode = 'P0001'; end if;
  return jsonb_build_object('insumo_id', p_insumo_id, 'contado', round(p_contado, 3));
end;
$$;

-- Termina de contar: pasa a revisión del admin. Todo tiene que tener número (0 si no hay).
CREATE OR REPLACE FUNCTION "public"."inventario_recuento_terminar"("p_recuento_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._pos_exigir_personal();
  v_faltan int;
begin
  if not exists (select 1 from public.recuentos where id = p_recuento_id and estado = 'abierto' for update) then
    raise exception 'INVENTARIO_RECUENTO_NO_ABIERTO' using errcode = 'P0001';
  end if;
  select count(*) into v_faltan from public.recuento_lineas
  where recuento_id = p_recuento_id and (contado is null or volver_a_contar);
  if v_faltan > 0 then raise exception 'INVENTARIO_RECUENTO_INCOMPLETO' using errcode = 'P0001', detail = v_faltan::text; end if;
  update public.recuentos set estado = 'pendiente', terminado_por = uid, terminado_at = now() where id = p_recuento_id;
  return public.inventario_recuento_actual();
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Admin: revisar, volver a contar, quitar, confirmar, descartar, historial
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."admin_inventario_recuento"("p_recuento_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  r public.recuentos;
  v_lineas jsonb;
begin
  perform public._exigir_admin();
  select * into r from public.recuentos where id = p_recuento_id;
  if not found then raise exception 'INVENTARIO_RECUENTO' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(public._inventario_linea_json(r, l) order by i.ubicacion nulls last, i.categoria nulls last, i.nombre), '[]'::jsonb)
    into v_lineas
  from public.recuento_lineas l join public.insumos i on i.id = l.insumo_id
  where l.recuento_id = r.id;
  return jsonb_build_object('recuento', public._inventario_recuento_cabecera(r), 'lineas', v_lineas);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."admin_inventario_recuento_volver_a_contar"("p_recuento_id" "uuid", "p_insumos" integer[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_n int;
begin
  perform public._exigir_admin();
  if not exists (select 1 from public.recuentos where id = p_recuento_id and estado in ('abierto', 'pendiente') for update) then
    raise exception 'INVENTARIO_RECUENTO_NO_ABIERTO' using errcode = 'P0001';
  end if;
  update public.recuento_lineas set volver_a_contar = true
  where recuento_id = p_recuento_id and insumo_id = any (coalesce(p_insumos, '{}'));
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'INVENTARIO_INGREDIENTE' using errcode = 'P0001'; end if;
  update public.recuentos set estado = 'abierto', terminado_por = null, terminado_at = null where id = p_recuento_id;
  return public.admin_inventario_recuento(p_recuento_id);
end;
$$;

-- Quita un ingrediente que no se llegó a contar (su stock no se toca).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_recuento_quitar"("p_recuento_id" "uuid", "p_insumos" integer[]) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  if not exists (select 1 from public.recuentos where id = p_recuento_id and estado in ('abierto', 'pendiente') for update) then
    raise exception 'INVENTARIO_RECUENTO_NO_ABIERTO' using errcode = 'P0001';
  end if;
  delete from public.recuento_lineas where recuento_id = p_recuento_id and insumo_id = any (coalesce(p_insumos, '{}'));
  if not exists (select 1 from public.recuento_lineas where recuento_id = p_recuento_id) then
    raise exception 'INVENTARIO_RECUENTO_VACIO' using errcode = 'P0001';
  end if;
  return public.admin_inventario_recuento(p_recuento_id);
end;
$$;

-- Confirma: el stock de cada ingrediente contado queda en lo contado, a la hora de empezar.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_recuento_confirmar"("p_recuento_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._exigir_admin();
  r   public.recuentos;
begin
  select * into r from public.recuentos where id = p_recuento_id for update;
  if not found then raise exception 'INVENTARIO_RECUENTO' using errcode = 'P0001'; end if;
  if r.estado <> 'pendiente' then raise exception 'INVENTARIO_RECUENTO_NO_PENDIENTE' using errcode = 'P0001'; end if;

  update public.recuentos set estado = 'confirmado', confirmado_por = uid, confirmado_at = now() where id = r.id;
  perform set_config('inventario.confirmando', 'si', true);
  update public.recuento_lineas l
     set esperado = round((public._inventario_periodo(l.insumo_id, r.empezado_at, r.id) ->> 'esperado')::numeric, 3),
         coste_unitario = round(i.precio_compra_sin_iva / i.cantidad_formato, 6)
    from public.insumos i
   where l.recuento_id = r.id and i.id = l.insumo_id;
  perform set_config('inventario.confirmando', '', true);
  return public.admin_inventario_recuento(r.id);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."admin_inventario_recuento_descartar"("p_recuento_id" "uuid", "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._exigir_admin();
  v_motivo text := public._inventario_motivo(p_motivo);
begin
  update public.recuentos set estado = 'descartado', descartado_por = uid, descartado_at = now(), descartado_motivo = v_motivo
  where id = p_recuento_id and estado in ('abierto', 'pendiente');
  if not found then raise exception 'INVENTARIO_RECUENTO_NO_ABIERTO' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', p_recuento_id, 'estado', 'descartado');
end;
$$;

-- Historial: cada recuento con su pérdida en vivo (una entrada tardía la corrige, INV-D14).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_recuentos"("p_limite" integer DEFAULT 50) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((
    select jsonb_agg(x.j order by x.empezado_at desc)
    from (
      select r.empezado_at,
             public._inventario_recuento_cabecera(r) || coalesce((
               select jsonb_build_object(
                 'valor_sin_explicar_centimos', sum((d ->> 'valor_sin_explicar_centimos')::bigint),
                 'valor_perdida_centimos', sum((d ->> 'valor_perdida_centimos')::bigint),
                 'avisos', count(*) filter (where (d ->> 'aviso')::boolean))
               from public.recuento_lineas l, lateral public._inventario_linea_json(r, l) d
               where l.recuento_id = r.id), '{}'::jsonb) j
      from public.recuentos r
      order by r.empezado_at desc
      limit least(greatest(coalesce(p_limite, 50), 1), 200)
    ) x), '[]'::jsonb);
end;
$$;

-- Ficha de un ingrediente (sustituye a la de INV1): + sus recuentos.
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
    ), '[]'::jsonb),
    'recuentos', coalesce((
      select jsonb_agg(jsonb_build_object('recuento_id', r.id, 'origen', r.origen, 'empezado_at', r.empezado_at,
                                          'contado', l.contado, 'contado_texto', l.contado_texto, 'esperado', l.esperado)
                       order by r.empezado_at desc)
      from public.recuento_lineas l join public.recuentos r on r.id = l.recuento_id
      where l.insumo_id = p_insumo_id and r.estado = 'confirmado'
    ), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Importar el stock del Excel (INV-D39): crea un recuento pendiente
-- ---------------------------------------------------------------------

-- p_filas: [{ fila, hoja, nombre, insumo_id (null = sin pareja), valor, se_cuenta_en: 'unidades'|'envases'|'botellas',
--             ml_botella? }]. La hora del recuento: p_empezado_at (por defecto, ahora).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_importar_stock"("p_archivo" "text", "p_filas" "jsonb", "p_empezado_at" timestamp with time zone, "p_confirmar" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  rec      record;
  x        jsonb;
  i        public.insumos;
  v_fila   integer;
  v_hoja   text;
  v_nombre text;
  v_insumo integer;
  v_valor  numeric;
  v_modo   text;
  v_ml     numeric;
  v_base   numeric;
  v_motivo text;
  v_at     timestamptz := coalesce(p_empezado_at, now());
  vistos   integer[] := '{}';
  errores  jsonb := '[]'::jsonb;
  avisos   jsonb := '[]'::jsonb;
  lineas   jsonb := '[]'::jsonb;
  v_informe jsonb;
  v_imp    uuid;
  v_id     uuid := gen_random_uuid();
begin
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'IMPORTACION_VACIA' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_filas) > 2000 then raise exception 'IMPORTACION_DEMASIADO_GRANDE' using errcode = 'P0001'; end if;
  if v_at > now() + interval '5 minutes' or v_at < now() - interval '90 days' then
    raise exception 'INVENTARIO_FECHA' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.recuentos where estado in ('abierto', 'pendiente')) then
    raise exception 'INVENTARIO_RECUENTO_ABIERTO' using errcode = 'P0001';
  end if;

  for rec in select value as v, ordinality as n from jsonb_array_elements(p_filas) with ordinality loop
    x := rec.v;
    v_motivo := null;
    v_fila := case when jsonb_typeof(x -> 'fila') = 'number' then (x ->> 'fila')::numeric::integer else rec.n::integer end;
    v_hoja := left(nullif(btrim(coalesce(x ->> 'hoja', '')), ''), 60);
    v_nombre := left(btrim(coalesce(x ->> 'nombre', '')), 120);
    v_insumo := case when jsonb_typeof(x -> 'insumo_id') = 'number' then (x ->> 'insumo_id')::numeric::integer end;
    v_valor := case when jsonb_typeof(x -> 'valor') = 'number' then (x ->> 'valor')::numeric end;
    v_modo := x ->> 'se_cuenta_en';
    v_ml := case when jsonb_typeof(x -> 'ml_botella') = 'number' then (x ->> 'ml_botella')::numeric end;

    if v_insumo is null then
      v_motivo := 'No está en el catálogo de la web: importa primero el catálogo (Inventario general)';
    else
      select * into i from public.insumos where id = v_insumo;
      if not found then v_motivo := 'El ingrediente ya no existe';
      elsif v_insumo = any (vistos) then v_motivo := format('Repetido: «%s» ya está en otra fila', i.nombre);
      elsif v_valor is null or v_valor < 0 or v_valor >= 100000000 then v_motivo := 'Cantidad no válida (número de 0 en adelante)';
      elsif v_modo is null or v_modo not in ('unidades', 'envases', 'botellas') then v_motivo := 'No sé en qué se cuenta (unidades, envases o botellas)';
      end if;
    end if;

    if v_motivo is not null then
      errores := errores || jsonb_build_object('fila', v_fila, 'hoja', v_hoja, 'nombre', nullif(v_nombre, ''), 'motivo', v_motivo);
      continue;
    end if;
    vistos := vistos || v_insumo;

    if not i.controlar_stock then
      avisos := avisos || jsonb_build_object('fila', v_fila, 'hoja', v_hoja, 'nombre', i.nombre,
        'motivo', 'Tiene «Controlar stock» apagado: no se importa (enciéndelo en Ajustes y vuelve a importar)');
      continue;
    end if;
    if v_modo = 'botellas' and v_ml is not null and round(v_ml, 3) <> i.cantidad_formato then
      avisos := avisos || jsonb_build_object('fila', v_fila, 'hoja', v_hoja, 'nombre', i.nombre,
        'motivo', format('La botella es de %s ml en el Excel y de %s %s en la web: se usa la de la web',
                         trim_scale(round(v_ml, 3))::text, trim_scale(i.cantidad_formato)::text, i.unidad_base));
    end if;
    v_base := round(case when v_modo = 'unidades' and i.unidad_base = 'ud' then v_valor else v_valor * i.cantidad_formato end, 3);

    lineas := lineas || jsonb_build_object('fila', v_fila, 'hoja', v_hoja, 'insumo_id', i.id, 'nombre', i.nombre,
      'unidad_base', i.unidad_base, 'cantidad_formato', i.cantidad_formato, 'formato', i.formato,
      'valor', v_valor, 'se_cuenta_en', v_modo, 'contado', v_base,
      'texto', left(replace(trim_scale(v_valor)::text, '.', ',') || ' ' || case v_modo when 'unidades' then i.unidad_base when 'botellas' then 'botellas' else coalesce(i.formato, 'envases') end, 60));
  end loop;

  v_informe := jsonb_build_object('total', jsonb_array_length(p_filas), 'lineas', lineas, 'avisos', avisos, 'errores', errores,
                                  'empezado_at', v_at);
  if not p_confirmar or jsonb_array_length(errores) > 0 or jsonb_array_length(lineas) = 0 then
    return v_informe || jsonb_build_object('aplicada', false);
  end if;

  insert into public.costes_importaciones (tipo, nombre_archivo, filas, informe, creada_por)
  values ('inventario_stock', left(nullif(btrim(coalesce(p_archivo, '')), ''), 200), p_filas, v_informe, uid)
  returning id into v_imp;
  insert into public.recuentos (id, origen, estado, empezado_at, abierto_por, terminado_por, terminado_at, importacion_id)
  values (v_id, 'importacion', 'pendiente', v_at, uid, uid, now(), v_imp);
  insert into public.recuento_lineas (recuento_id, insumo_id, contado, contado_texto, contado_por, contado_at)
  select v_id, (l ->> 'insumo_id')::int, (l ->> 'contado')::numeric, l ->> 'texto', uid, now()
  from jsonb_array_elements(lineas) l;

  return v_informe || jsonb_build_object('aplicada', true, 'recuento_id', v_id, 'importacion_id', v_imp);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Permisos
-- ---------------------------------------------------------------------

REVOKE ALL ON TABLE "public"."recuentos" FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON TABLE "public"."recuento_lineas" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."recuentos" TO "service_role";
GRANT ALL ON TABLE "public"."recuento_lineas" TO "service_role";

REVOKE ALL ON FUNCTION "public"."_inventario_recuento_cerrado"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_base"("p_insumo_id" integer, "p_antes" timestamp with time zone, "p_excluir" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_periodo"("p_insumo_id" integer, "p_hasta" timestamp with time zone, "p_excluir" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_linea_json"("p_recuento" "public"."recuentos", "p_linea" "public"."recuento_lineas") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_recuento_cabecera"("r" "public"."recuentos") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_recuento_cerrado"() TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_base"("p_insumo_id" integer, "p_antes" timestamp with time zone, "p_excluir" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_periodo"("p_insumo_id" integer, "p_hasta" timestamp with time zone, "p_excluir" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_stock_json"("p_admin" boolean, "p_insumo_id" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_linea_json"("p_recuento" "public"."recuentos", "p_linea" "public"."recuento_lineas") TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_recuento_cabecera"("r" "public"."recuentos") TO "service_role";

REVOKE ALL ON FUNCTION "public"."inventario_recuento_abrir"("p_id" "uuid", "p_categorias" "text"[], "p_ubicaciones" "text"[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_recuento_actual"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_recuento_guardar"("p_recuento_id" "uuid", "p_insumo_id" integer, "p_contado" numeric, "p_contado_texto" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_recuento_terminar"("p_recuento_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_recuento"("p_recuento_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_recuento_volver_a_contar"("p_recuento_id" "uuid", "p_insumos" integer[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_recuento_quitar"("p_recuento_id" "uuid", "p_insumos" integer[]) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_recuento_confirmar"("p_recuento_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_recuento_descartar"("p_recuento_id" "uuid", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_recuentos"("p_limite" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_importar_stock"("p_archivo" "text", "p_filas" "jsonb", "p_empezado_at" timestamp with time zone, "p_confirmar" boolean) FROM PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."inventario_recuento_abrir"("p_id" "uuid", "p_categorias" "text"[], "p_ubicaciones" "text"[]) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."inventario_recuento_actual"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."inventario_recuento_guardar"("p_recuento_id" "uuid", "p_insumo_id" integer, "p_contado" numeric, "p_contado_texto" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."inventario_recuento_terminar"("p_recuento_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_recuento"("p_recuento_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_recuento_volver_a_contar"("p_recuento_id" "uuid", "p_insumos" integer[]) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_recuento_quitar"("p_recuento_id" "uuid", "p_insumos" integer[]) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_recuento_confirmar"("p_recuento_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_recuento_descartar"("p_recuento_id" "uuid", "p_motivo" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_recuentos"("p_limite" integer) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_importar_stock"("p_archivo" "text", "p_filas" "jsonb", "p_empezado_at" timestamp with time zone, "p_confirmar" boolean) TO "authenticated";

GRANT ALL ON FUNCTION "public"."inventario_recuento_abrir"("p_id" "uuid", "p_categorias" "text"[], "p_ubicaciones" "text"[]) TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_recuento_actual"() TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_recuento_guardar"("p_recuento_id" "uuid", "p_insumo_id" integer, "p_contado" numeric, "p_contado_texto" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_recuento_terminar"("p_recuento_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_recuento"("p_recuento_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_recuento_volver_a_contar"("p_recuento_id" "uuid", "p_insumos" integer[]) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_recuento_quitar"("p_recuento_id" "uuid", "p_insumos" integer[]) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_recuento_confirmar"("p_recuento_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_recuento_descartar"("p_recuento_id" "uuid", "p_motivo" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_recuentos"("p_limite" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_importar_stock"("p_archivo" "text", "p_filas" "jsonb", "p_empezado_at" timestamp with time zone, "p_confirmar" boolean) TO "service_role";

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS):
--
--   (camarero) inventario_recuento_abrir(<uuid>, '{Refrescos}', null)         → solo los refrescos, sin «esperado»
--   (camarero) inventario_recuento_guardar(<id>, <Coca-Cola>, 17)              → guardado
--   (camarero) inventario_recuento_terminar(<id>)                               → pendiente (o INCOMPLETO)
--   (admin)    admin_inventario_recuento(<id>)                                  → esperado, diferencia, pérdida y €
--   (admin)    admin_inventario_recuento_volver_a_contar(<id>, '{<Coca-Cola>}') → el camarero solo ve esa
--   (admin)    admin_inventario_recuento_confirmar(<id>)                        → el stock queda en lo contado
--   Otro inventario_recuento_abrir con uno abierto                              → INVENTARIO_RECUENTO_ABIERTO
-- ---------------------------------------------------------------------
