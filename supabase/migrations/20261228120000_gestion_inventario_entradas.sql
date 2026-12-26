-- =====================================================================
-- Inventario INV5a: entrada de mercancía con factura (docs/gestion/INVENTARIO.md §5)
--
-- · Registrar una factura en Gastos NO suma stock. La mercancía entra cuando alguien la recibe y la apunta aquí,
--   enlazada a la factura (INV-D15). Camareros y admins (decisión del dueño: el camarero también pone importes).
-- · Cada línea: ingrediente, cantidad (en envases o en unidad base) y, si se quiere, su importe. Con importe y
--   «actualizar precio», el precio de compra del ingrediente pasa a ser el de la factura (sin IVA) y queda en su
--   historial como origen «factura», enlazado a la entrada. Rentabilidad recalcula sola.
-- · Una factura puede tener varias entradas (entregas parciales): la segunda pide confirmar «otra entrega».
-- · Anular una entrada (admin) crea los movimientos contrarios. El precio NO se deshace (queda en el historial).
-- · Corregir la cantidad de una línea (admin): un movimiento «ajuste» por la diferencia, con motivo.
-- · Listas de control (admin): facturas de mercancía sin entrada y entradas sin factura.
-- Se añade, no se quita nada: la restricción del origen del precio se amplía a un conjunto mayor.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Historial de precios: origen «factura»
-- ---------------------------------------------------------------------

ALTER TABLE "public"."insumo_precios"
    ADD COLUMN IF NOT EXISTS "entrada_id" "uuid" REFERENCES "public"."entradas_mercancia"("id") ON DELETE RESTRICT;
ALTER TABLE "public"."insumo_precios" DROP CONSTRAINT IF EXISTS "insumo_precios_origen_check";
ALTER TABLE "public"."insumo_precios" ADD CONSTRAINT "insumo_precios_origen_check"
    CHECK ("origen" IN ('importacion', 'manual', 'factura'));

-- Igual que antes, y además: si la transacción lleva inventario.entrada_id, el origen es «factura».
CREATE OR REPLACE FUNCTION "public"."_insumo_registrar_precio"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_imp uuid := nullif(current_setting('costes.importacion_id', true), '')::uuid;
  v_ent uuid := nullif(current_setting('inventario.entrada_id', true), '')::uuid;
begin
  if tg_op = 'UPDATE'
     and (new.precio_compra_sin_iva, new.cantidad_formato, new.rendimiento_pct)
         is not distinct from (old.precio_compra_sin_iva, old.cantidad_formato, old.rendimiento_pct) then
    return null;
  end if;
  insert into public.insumo_precios (insumo_id, precio_compra_sin_iva, cantidad_formato, rendimiento_pct,
                                     coste_unitario, origen, importacion_id, entrada_id, creado_por)
  values (new.id, new.precio_compra_sin_iva, new.cantidad_formato, new.rendimiento_pct, new.coste_unitario,
          case when v_ent is not null then 'factura' when v_imp is not null then 'importacion' else 'manual' end,
          case when v_ent is null then v_imp end, v_ent, auth.uid());
  return null;
end;
$$;


-- ---------------------------------------------------------------------
-- 2. Líneas de entrada: importe y precio aplicado
-- ---------------------------------------------------------------------

ALTER TABLE "public"."entrada_lineas"
    ADD COLUMN IF NOT EXISTS "importe_centimos" integer,                 -- lo que cuesta esta línea en la factura
    ADD COLUMN IF NOT EXISTS "con_iva" boolean,                          -- el importe se escribió con IVA
    ADD COLUMN IF NOT EXISTS "precio_anterior" numeric(12,4),            -- precio de compra (por envase) antes
    ADD COLUMN IF NOT EXISTS "precio_nuevo" numeric(12,4);               -- el que se aplicó (null = no se cambió)
ALTER TABLE "public"."entrada_lineas" DROP CONSTRAINT IF EXISTS "entrada_lineas_importe_check";
ALTER TABLE "public"."entrada_lineas" ADD CONSTRAINT "entrada_lineas_importe_check"
    CHECK ("importe_centimos" IS NULL OR ("importe_centimos" > 0 AND "importe_centimos" <= 10000000));

CREATE INDEX IF NOT EXISTS "stock_movimientos_ajuste_entrada_idx" ON "public"."stock_movimientos" ("entrada_linea_id")
    WHERE "tipo" = 'ajuste';


-- ---------------------------------------------------------------------
-- 3. Funciones internas
-- ---------------------------------------------------------------------

-- Una factura a la que se le puede apuntar mercancía: existe, no está anulada y no es una nómina.
CREATE OR REPLACE FUNCTION "public"."_inventario_factura"("p_gasto_id" "uuid") RETURNS "public"."gastos"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  g public.gastos;
begin
  select * into g from public.gastos where id = p_gasto_id;
  if not found or g.documento = 'nomina' then raise exception 'INVENTARIO_FACTURA' using errcode = 'P0001'; end if;
  if g.estado = 'anulado' then raise exception 'INVENTARIO_FACTURA_ANULADA' using errcode = 'P0001'; end if;
  return g;
end;
$$;

-- Lo que sigue sumando una línea de entrada: la entrada, sus correcciones, menos lo anulado.
CREATE OR REPLACE FUNCTION "public"."_inventario_linea_vigente"("p_linea_id" bigint) RETURNS numeric
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select coalesce(sum(s.cantidad), 0)
  from public.stock_movimientos s
  where s.entrada_linea_id = p_linea_id
    and s.tipo in ('entrada', 'entrada_sin_factura', 'ajuste')
    and not exists (select 1 from public.stock_movimientos a where a.anula_id = s.id);
$$;

-- Resumen de una factura para elegirla: proveedor, número y cuántas entradas activas tiene.
CREATE OR REPLACE FUNCTION "public"."_inventario_factura_json"("p_gasto_id" "uuid") RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select jsonb_build_object(
    'id', g.id, 'fecha', g.fecha, 'documento', g.documento, 'numero', g.numero, 'estado', g.estado,
    'proveedor', p.nombre, 'total_centimos', g.total_centimos, 'iva_centimos', g.iva_centimos,
    'categorias', coalesce((select jsonb_agg(distinct c.nombre)
                            from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
                            where l.gasto_id = g.id and c.tipo_id = 'mercancia'), '[]'::jsonb),
    'entradas', (select count(*) from public.entradas_mercancia e where e.gasto_id = g.id and e.estado = 'activa'))
  from public.gastos g
  left join public.proveedores p on p.id = g.proveedor_id
  where g.id = p_gasto_id;
$$;


-- ---------------------------------------------------------------------
-- 4. Elegir la factura y apuntar la entrada (camareros y admins)
-- ---------------------------------------------------------------------

-- Facturas de mercancía para elegir: las de los últimos 14 días y las de cualquier fecha que no tengan entrada.
CREATE OR REPLACE FUNCTION "public"."inventario_facturas"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  perform public._pos_exigir_personal();
  return coalesce((
    select jsonb_agg(public._inventario_factura_json(x.id) order by x.fecha desc, x.creado_at desc)
    from (
      select g.id, g.fecha, g.creado_at
      from public.gastos g
      where g.estado <> 'anulado' and g.documento <> 'nomina'
        and exists (select 1 from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
                    where l.gasto_id = g.id and c.tipo_id = 'mercancia')
        and (g.fecha >= v_hoy - 14
             or not exists (select 1 from public.entradas_mercancia e where e.gasto_id = g.id and e.estado = 'activa'))
      order by g.fecha desc, g.creado_at desc
      limit 150
    ) x), '[]'::jsonb);
end;
$$;

CREATE OR REPLACE FUNCTION "public"."inventario_factura"("p_gasto_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._pos_exigir_personal();
  perform public._inventario_factura(p_gasto_id);
  return public._inventario_factura_json(p_gasto_id);
end;
$$;

-- Entrada con factura. p_lineas: [{ insumo_id, cantidad, unidad: 'formato'|'base', cantidad_texto?,
--   importe_centimos?, con_iva?, actualizar_precio? }]
-- · p_vista = true: no guarda nada; devuelve lo que sumaría y los precios que cambiaría.
-- · Si la factura ya tiene una entrada activa, pide p_otra_entrega = true («es otra entrega»).
-- · Precio por envase = importe sin IVA / (cantidad en unidad base / cantidad del formato).
--   Sin IVA: si el importe se escribió con IVA, se quita con el IVA por defecto del ingrediente o, si no lo tiene,
--   con la proporción de IVA de la factura.
CREATE OR REPLACE FUNCTION "public"."inventario_entrada_con_factura"("p_id" "uuid", "p_gasto_id" "uuid",
    "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text" DEFAULT NULL,
    "p_vista" boolean DEFAULT false, "p_otra_entrega" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._pos_exigir_personal();
  g        public.gastos;
  v_notas  text := nullif(btrim(coalesce(p_notas, '')), '');
  v_at     timestamptz := least(coalesce(p_recepcion_at, now()), now());
  v_prev   integer;
  l        jsonb;
  i        public.insumos;
  v_cant   numeric;
  v_unidad text;
  v_base   numeric;
  v_texto  text;
  v_imp    integer;
  v_coniva boolean;
  v_act    boolean;
  v_sin    numeric;
  v_precio numeric;
  v_linea  bigint;
  v_vistos integer[] := '{}';
  v_res    jsonb := '[]'::jsonb;
begin
  if p_id is null then raise exception 'INVENTARIO_SOLICITUD' using errcode = 'P0001'; end if;
  if exists (select 1 from public.entradas_mercancia where id = p_id) then
    return jsonb_build_object('id', p_id, 'repetido', true);
  end if;
  g := public._inventario_factura(p_gasto_id);
  if length(coalesce(v_notas, '')) > 300 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;
  if coalesce(p_recepcion_at, now()) > now() + interval '5 minutes' or v_at < now() - interval '90 days' then
    raise exception 'INVENTARIO_FECHA' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'INVENTARIO_SIN_LINEAS' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lineas) > 100 then raise exception 'INVENTARIO_DEMASIADAS_LINEAS' using errcode = 'P0001'; end if;

  select count(*) into v_prev from public.entradas_mercancia where gasto_id = g.id and estado = 'activa';
  if v_prev > 0 and not coalesce(p_otra_entrega, false) and not coalesce(p_vista, false) then
    raise exception 'INVENTARIO_OTRA_ENTREGA' using errcode = 'P0001';
  end if;

  -- Primero se comprueba y se calcula todo; después, si no es una vista, se guarda.
  for l in select * from jsonb_array_elements(p_lineas) loop
    i := public._inventario_insumo((l->>'insumo_id')::int);
    if i.id = any(v_vistos) then raise exception 'INVENTARIO_LINEA_REPETIDA' using errcode = 'P0001', detail = i.nombre; end if;
    v_vistos := v_vistos || i.id;
    v_cant := (l->>'cantidad')::numeric;
    v_unidad := coalesce(l->>'unidad', 'base');
    v_texto := nullif(btrim(coalesce(l->>'cantidad_texto', '')), '');
    if v_cant is null or v_cant <= 0 or v_unidad not in ('formato', 'base') then
      raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001', detail = i.nombre;
    end if;
    v_base := round(case when v_unidad = 'formato' then v_cant * i.cantidad_formato else v_cant end, 3);
    if v_base <= 0 or v_base > 100000000 then raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001', detail = i.nombre; end if;
    if length(coalesce(v_texto, '')) > 60 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;

    v_imp := nullif(l->>'importe_centimos', '')::integer;
    if v_imp is not null and (v_imp <= 0 or v_imp > 10000000) then
      raise exception 'INVENTARIO_IMPORTE' using errcode = 'P0001', detail = i.nombre;
    end if;
    v_coniva := coalesce((l->>'con_iva')::boolean, false);
    v_act := v_imp is not null and coalesce((l->>'actualizar_precio')::boolean, true);
    v_precio := null;
    if v_act then
      if not v_coniva then
        v_sin := v_imp / 100.0;
      elsif i.iva_defecto_pct is not null then
        v_sin := v_imp / 100.0 / (1 + i.iva_defecto_pct / 100.0);
      elsif g.iva_centimos is not null and g.total_centimos > g.iva_centimos then
        v_sin := v_imp / 100.0 * (g.total_centimos - g.iva_centimos) / g.total_centimos;
      else
        raise exception 'INVENTARIO_SIN_IVA' using errcode = 'P0001', detail = i.nombre;
      end if;
      v_precio := round(v_sin / (v_base / i.cantidad_formato), 4);
      if v_precio <= 0 then raise exception 'INVENTARIO_IMPORTE' using errcode = 'P0001', detail = i.nombre; end if;
      if v_precio = i.precio_compra_sin_iva then v_precio := null; end if;
    end if;

    v_res := v_res || jsonb_build_object(
      'insumo_id', i.id, 'nombre', i.nombre, 'unidad', i.unidad_base, 'cantidad_base', v_base,
      'cantidad_formato', i.cantidad_formato, 'formato', i.formato,
      'precio_anterior', i.precio_compra_sin_iva, 'precio_nuevo', v_precio,
      '_cant', v_cant, '_unidad', v_unidad, '_texto', v_texto, '_imp', v_imp, '_coniva', v_coniva);
  end loop;

  if coalesce(p_vista, false) then
    return jsonb_build_object('vista', true, 'entradas_previas', v_prev, 'factura', public._inventario_factura_json(g.id),
      'lineas', (select jsonb_agg(x - '_cant' - '_unidad' - '_texto' - '_imp' - '_coniva') from jsonb_array_elements(v_res) x));
  end if;

  insert into public.entradas_mercancia (id, gasto_id, recepcion_at, notas, creado_por)
  values (p_id, g.id, v_at, v_notas, uid);

  for l in select * from jsonb_array_elements(v_res) loop
    insert into public.entrada_lineas (entrada_id, insumo_id, cantidad, unidad, cantidad_base, cantidad_texto,
                                       importe_centimos, con_iva, precio_anterior, precio_nuevo)
    values (p_id, (l->>'insumo_id')::int, (l->>'_cant')::numeric, l->>'_unidad', (l->>'cantidad_base')::numeric,
            l->>'_texto', (l->>'_imp')::integer, case when l->>'_imp' is not null then (l->>'_coniva')::boolean end,
            (l->>'precio_anterior')::numeric, (l->>'precio_nuevo')::numeric)
    returning id into v_linea;
    insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, nota, entrada_linea_id)
    values ((l->>'insumo_id')::int, 'entrada', (l->>'cantidad_base')::numeric, l->>'_texto', v_at, uid, v_notas, v_linea);

    if l->>'precio_nuevo' is not null then
      perform set_config('inventario.entrada_id', p_id::text, true);
      update public.insumos set precio_compra_sin_iva = (l->>'precio_nuevo')::numeric where id = (l->>'insumo_id')::int;
      perform set_config('inventario.entrada_id', '', true);
    end if;
  end loop;

  return jsonb_build_object('id', p_id, 'repetido', false, 'entradas_previas', v_prev,
    'lineas', (select jsonb_agg(x - '_cant' - '_unidad' - '_texto' - '_imp' - '_coniva') from jsonb_array_elements(v_res) x));
end;
$$;


-- ---------------------------------------------------------------------
-- 5. Admin: ver una entrada, corregir una línea, anular, listas de control
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "public"."admin_inventario_entrada"("p_entrada_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  e public.entradas_mercancia;
begin
  perform public._exigir_admin();
  select * into e from public.entradas_mercancia where id = p_entrada_id;
  if not found then raise exception 'INVENTARIO_ENTRADA' using errcode = 'P0001'; end if;
  return to_jsonb(e) || jsonb_build_object(
    'creado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = e.creado_por),
    'anulada_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = e.anulada_por),
    'factura', case when e.gasto_id is not null then public._inventario_factura_json(e.gasto_id) end,
    'lineas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', el.id, 'insumo_id', el.insumo_id, 'nombre', i.nombre, 'unidad', i.unidad_base, 'formato', i.formato,
          'cantidad_formato', i.cantidad_formato, 'cantidad', el.cantidad, 'unidad_entrada', el.unidad,
          'cantidad_base', el.cantidad_base, 'cantidad_texto', el.cantidad_texto,
          'vigente', public._inventario_linea_vigente(el.id),
          'importe_centimos', el.importe_centimos, 'con_iva', el.con_iva,
          'precio_anterior', el.precio_anterior, 'precio_nuevo', el.precio_nuevo)
        order by el.id)
      from public.entrada_lineas el join public.insumos i on i.id = el.insumo_id
      where el.entrada_id = e.id), '[]'::jsonb));
end;
$$;

-- Corregir la cantidad de una línea («eran 2 cajas, no 3»): un ajuste por la diferencia, a la hora de la entrada.
-- p_cantidad_base: lo que debe sumar la línea en total, en unidad base.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_entrada_corregir"("p_linea_id" bigint, "p_cantidad_base" numeric,
    "p_motivo" "text", "p_cantidad_texto" "text" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  v_motivo text := public._inventario_motivo(p_motivo);
  el       public.entrada_lineas;
  e        public.entradas_mercancia;
  v_texto  text := nullif(btrim(coalesce(p_cantidad_texto, '')), '');
  v_actual numeric;
  v_dif    numeric;
begin
  select * into el from public.entrada_lineas where id = p_linea_id;
  if not found then raise exception 'INVENTARIO_ENTRADA' using errcode = 'P0001'; end if;
  select * into e from public.entradas_mercancia where id = el.entrada_id for update;
  if e.estado <> 'activa' then raise exception 'INVENTARIO_YA_ANULADO' using errcode = 'P0001'; end if;
  if p_cantidad_base is null or p_cantidad_base < 0 or p_cantidad_base > 100000000 then
    raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001';
  end if;
  if length(coalesce(v_texto, '')) > 60 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;
  v_actual := public._inventario_linea_vigente(el.id);
  v_dif := round(p_cantidad_base - v_actual, 3);
  if v_dif = 0 then raise exception 'INVENTARIO_SIN_CAMBIOS' using errcode = 'P0001'; end if;

  insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, entrada_linea_id)
  values (el.insumo_id, 'ajuste', v_dif, v_texto, e.recepcion_at, uid, v_motivo, el.id);
  return jsonb_build_object('linea_id', el.id, 'antes', v_actual, 'ahora', p_cantidad_base, 'diferencia', v_dif);
end;
$$;

-- Anular: una baja, o una entrada entera (con o sin factura, con sus correcciones). El precio no se deshace.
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
  v_precio boolean := false;
begin
  select * into m from public.stock_movimientos where id = p_movimiento_id for update;
  if not found then raise exception 'INVENTARIO_MOVIMIENTO' using errcode = 'P0001'; end if;
  if m.tipo not in ('baja', 'entrada_sin_factura', 'entrada') then raise exception 'INVENTARIO_NO_ANULABLE' using errcode = 'P0001'; end if;
  if exists (select 1 from public.stock_movimientos where anula_id = m.id) then
    raise exception 'INVENTARIO_YA_ANULADO' using errcode = 'P0001';
  end if;

  if m.entrada_linea_id is not null then
    select entrada_id into v_entrada from public.entrada_lineas where id = m.entrada_linea_id;
    perform public._inventario_anular_entrada(v_entrada, uid, v_motivo);
    select count(*) into v_n from public.stock_movimientos s join public.entrada_lineas el on el.id = s.entrada_linea_id
    where el.entrada_id = v_entrada and s.tipo = 'anulacion';
    v_precio := exists (select 1 from public.entrada_lineas where entrada_id = v_entrada and precio_nuevo is not null);
  else
    insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, anula_id)
    values (m.insumo_id, 'anulacion', -m.cantidad, m.cantidad_texto, m.efecto_at, uid, v_motivo, m.id);
    v_n := 1;
  end if;

  return jsonb_build_object('anulados', v_n, 'entrada_id', v_entrada, 'precio_no_se_deshace', v_precio);
end;
$$;

-- Anula una entrada: estado y el contrario de cada movimiento suyo (entrada y correcciones) que siga vigente.
CREATE OR REPLACE FUNCTION "public"."_inventario_anular_entrada"("p_entrada_id" "uuid", "p_uid" "uuid", "p_motivo" "text") RETURNS void
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  update public.entradas_mercancia set estado = 'anulada', anulada_por = p_uid, anulada_at = now(), anulada_motivo = p_motivo
  where id = p_entrada_id and estado = 'activa';
  insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, anula_id, entrada_linea_id)
  select s.insumo_id, 'anulacion', -s.cantidad, s.cantidad_texto, s.efecto_at, p_uid, p_motivo, s.id, s.entrada_linea_id
  from public.stock_movimientos s
  join public.entrada_lineas el on el.id = s.entrada_linea_id
  where el.entrada_id = p_entrada_id and s.tipo in ('entrada', 'entrada_sin_factura', 'ajuste')
    and not exists (select 1 from public.stock_movimientos a where a.anula_id = s.id);
end;
$$;

-- Anular la entrada por su id (desde la pantalla de la entrada).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_entrada_anular"("p_entrada_id" "uuid", "p_motivo" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid      uuid := public._exigir_admin();
  v_motivo text := public._inventario_motivo(p_motivo);
  e        public.entradas_mercancia;
begin
  select * into e from public.entradas_mercancia where id = p_entrada_id for update;
  if not found then raise exception 'INVENTARIO_ENTRADA' using errcode = 'P0001'; end if;
  if e.estado <> 'activa' then raise exception 'INVENTARIO_YA_ANULADO' using errcode = 'P0001'; end if;
  perform public._inventario_anular_entrada(e.id, uid, v_motivo);
  return jsonb_build_object('entrada_id', e.id,
    'precio_no_se_deshace', exists (select 1 from public.entrada_lineas where entrada_id = e.id and precio_nuevo is not null));
end;
$$;

-- Listas de control (§5): facturas de mercancía sin entrada y entradas (con o sin factura) de los últimos días.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_entradas"("p_dias" integer DEFAULT 60) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_desde date := (now() at time zone 'Europe/Madrid')::date - least(greatest(coalesce(p_dias, 60), 1), 366);
begin
  perform public._exigir_admin();
  return jsonb_build_object(
    'facturas_sin_entrada', coalesce((
      select jsonb_agg(public._inventario_factura_json(g.id) order by g.fecha desc, g.creado_at desc)
      from public.gastos g
      where g.estado <> 'anulado' and g.documento <> 'nomina' and g.fecha >= v_desde
        and exists (select 1 from public.gasto_lineas l join public.gasto_categorias c on c.id = l.categoria_id
                    where l.gasto_id = g.id and c.tipo_id = 'mercancia')
        and not exists (select 1 from public.entradas_mercancia e where e.gasto_id = g.id and e.estado = 'activa')
    ), '[]'::jsonb),
    'entradas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', e.id, 'gasto_id', e.gasto_id, 'motivo', e.motivo, 'recepcion_at', e.recepcion_at, 'estado', e.estado,
          'notas', e.notas, 'creado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = e.creado_por),
          'proveedor', (select p.nombre from public.gastos g join public.proveedores p on p.id = g.proveedor_id where g.id = e.gasto_id),
          'numero', (select g.numero from public.gastos g where g.id = e.gasto_id),
          'lineas', (select count(*) from public.entrada_lineas el where el.entrada_id = e.id),
          'importe_centimos', (select sum(el.importe_centimos) from public.entrada_lineas el where el.entrada_id = e.id),
          'precios', (select count(*) from public.entrada_lineas el where el.entrada_id = e.id and el.precio_nuevo is not null))
        order by e.recepcion_at desc)
      from public.entradas_mercancia e
      where e.recepcion_at >= v_desde::timestamp at time zone 'Europe/Madrid'
    ), '[]'::jsonb));
end;
$$;

-- Ficha de un ingrediente: igual que en INV3; ahora una entrada con factura también se puede anular.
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
          'gasto_id', (select e.gasto_id from public.entradas_mercancia e where e.id = el.entrada_id),
          'anula_id', s.anula_id,
          'anulado', exists (select 1 from public.stock_movimientos a where a.anula_id = s.id),
          'anulable', s.tipo in ('baja', 'entrada_sin_factura', 'entrada')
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
-- 6. Permisos
-- ---------------------------------------------------------------------

REVOKE ALL ON FUNCTION "public"."_inventario_factura"("p_gasto_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_linea_vigente"("p_linea_id" bigint) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_factura_json"("p_gasto_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_anular_entrada"("p_entrada_id" "uuid", "p_uid" "uuid", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_factura"("p_gasto_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_linea_vigente"("p_linea_id" bigint) TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_factura_json"("p_gasto_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_anular_entrada"("p_entrada_id" "uuid", "p_uid" "uuid", "p_motivo" "text") TO "service_role";

REVOKE ALL ON FUNCTION "public"."inventario_facturas"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_factura"("p_gasto_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_entrada_con_factura"("p_id" "uuid", "p_gasto_id" "uuid", "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text", "p_vista" boolean, "p_otra_entrega" boolean) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_entrada"("p_entrada_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_entrada_corregir"("p_linea_id" bigint, "p_cantidad_base" numeric, "p_motivo" "text", "p_cantidad_texto" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_entrada_anular"("p_entrada_id" "uuid", "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_entradas"("p_dias" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_insumo_registrar_precio"() FROM PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."inventario_facturas"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."inventario_factura"("p_gasto_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."inventario_entrada_con_factura"("p_id" "uuid", "p_gasto_id" "uuid", "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text", "p_vista" boolean, "p_otra_entrega" boolean) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_entrada"("p_entrada_id" "uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_entrada_corregir"("p_linea_id" bigint, "p_cantidad_base" numeric, "p_motivo" "text", "p_cantidad_texto" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_entrada_anular"("p_entrada_id" "uuid", "p_motivo" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_entradas"("p_dias" integer) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) TO "authenticated";

GRANT ALL ON FUNCTION "public"."inventario_facturas"() TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_factura"("p_gasto_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_entrada_con_factura"("p_id" "uuid", "p_gasto_id" "uuid", "p_recepcion_at" timestamp with time zone, "p_lineas" "jsonb", "p_notas" "text", "p_vista" boolean, "p_otra_entrega" boolean) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_entrada"("p_entrada_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_entrada_corregir"("p_linea_id" bigint, "p_cantidad_base" numeric, "p_motivo" "text", "p_cantidad_texto" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_entrada_anular"("p_entrada_id" "uuid", "p_motivo" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_entradas"("p_dias" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_movimientos"("p_insumo_id" integer, "p_limite" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."_insumo_registrar_precio"() TO "service_role";
