-- Gastos G2a (docs/gestion/GASTOS.md, G-D19 a G-D24): factura rápida con reparto y entrada de mercancía.
--
-- Un camarero registra desde el móvil la factura que llega con la mercancía, ya repartida por líneas y con lo que
-- toque sumado al inventario, con un solo botón. Cada línea se escribe una vez: producto, categoría, zona, valor y,
-- si es Mercancía, «Sumar al inventario» (ingrediente y cantidad).
--
-- registrar_factura_rapida(p_id, p_datos, p_archivos, p_entrada_id), camarero y admin, en UNA transacción:
--   1. comprueba las líneas y calcula el total (suma de las líneas + el IVA si se escribió aparte);
--   2. crea el gasto con las categorías sin repetir (_gasto_crear, o pos_pagar_gasto_caja con «Efectivo de la caja»,
--      que crea antes la salida y exige la caja abierta);
--   3. guarda el reparto completo, una línea por producto (_gasto_guardar_lineas en modo reparto);
--   4. crea la entrada con las líneas marcadas (inventario_entrada_con_factura).
--   Si algo falla, no queda nada: ni gasto, ni entrada, ni salida de caja.
--
-- p_datos: { fecha, proveedor, proveedor_documento?, numero, metodo_pago, iva_incluido (bool),
--            iva_centimos (si iva_incluido = false; 0 vale), notas?, confirmar_repetido?,
--            lineas: [{ descripcion, categoria_id, zona?, importe_centimos,
--                       inventario?: { insumo_id, cantidad, unidad: 'formato'|'base', cantidad_texto? } }] }
-- IVA (G-D22): las líneas del gasto suman el total CON IVA. Con «sin IVA», el IVA de la factura se reparte entre
-- las líneas en proporción a su valor (los céntimos sobrantes, a la línea mayor) y la entrada recibe el valor tal
-- como se escribió (sin IVA). Con «con IVA», la entrada recibe el valor con IVA; si el ingrediente no tiene IVA por
-- defecto, suma el stock pero no cambia el precio (aviso «sin_precio»), sin suponer el tipo ni bloquear.
-- Doble toque: mismo p_id → el mismo gasto y la misma entrada. Siempre factura, siempre del bar (no Respaldo).
-- Errores nuevos: GASTO_SIN_PRODUCTO, INVENTARIO_SOLO_MERCANCIA (y GASTO_SIN_NUMERO, de la migración anterior).

CREATE OR REPLACE FUNCTION "public"."registrar_factura_rapida"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb",
    "p_entrada_id" "uuid" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid       uuid := public._pos_exigir_personal();
  v_admin   boolean := public.is_admin();
  g         public.gastos%rowtype;
  l         jsonb;
  inv       jsonb;
  c         public.gasto_categorias%rowtype;
  i         public.insumos%rowtype;
  v_incl    boolean;
  v_iva     integer;
  v_imp     integer;
  v_desc    text;
  v_suma    bigint := 0;
  v_total   integer;
  v_n       integer;
  v_k       integer := 0;
  v_mayor   integer := 1;
  v_max     integer := -1;
  v_ivas    integer[] := '{}';
  v_resto   integer;
  v_lin     jsonb := '[]'::jsonb;   -- líneas comprobadas: {categoria_id, zona, descripcion, imp, inv}
  v_cats    jsonb := '[]'::jsonb;   -- categorías sin repetir, para crear el gasto
  v_vistas  text[] := '{}';
  v_reparto jsonb := '[]'::jsonb;
  v_entrada jsonb := '[]'::jsonb;
  v_sinprec jsonb := '[]'::jsonb;
  v_datos   jsonb;
  v_res     jsonb;
  v_ent     jsonb := null;
  v_estado  text;
begin
  if p_id is null or p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'SOLICITUD_INVALIDA'; end if;

  -- Doble toque: el mismo gasto (y su entrada, que se crearon juntos).
  select * into g from public.gastos where id = p_id;
  if g.id is not null then
    if g.creado_por is distinct from uid then raise exception 'SOLICITUD_INVALIDA'; end if;
    return jsonb_build_object('id', g.id, 'estado', g.estado, 'repetido', true,
      'entrada_id', (select e.id from public.entradas_mercancia e where e.gasto_id = g.id order by e.creado_at limit 1));
  end if;

  -- 1. Líneas
  if jsonb_typeof(p_datos -> 'lineas') <> 'array' or jsonb_array_length(p_datos -> 'lineas') = 0 then
    raise exception 'GASTO_SIN_CATEGORIA';
  end if;
  if jsonb_array_length(p_datos -> 'lineas') > 30 then raise exception 'GASTO_DEMASIADAS_LINEAS'; end if;

  for l in select value from jsonb_array_elements(p_datos -> 'lineas') loop
    select * into c from public.gasto_categorias where id = l ->> 'categoria_id';
    if c.id is null then raise exception 'GASTO_CATEGORIA_NO_EXISTE'; end if;
    begin
      v_imp := (l ->> 'importe_centimos')::integer;
    exception when others then
      raise exception 'IMPORTE_INVALIDO';
    end;
    if v_imp is null or v_imp <= 0 or v_imp >= 10000000 then raise exception 'IMPORTE_INVALIDO'; end if;
    v_desc := nullif(btrim(coalesce(l ->> 'descripcion', '')), '');
    inv := case when jsonb_typeof(l -> 'inventario') = 'object' then l -> 'inventario' end;
    if inv is not null then
      if c.tipo_id <> 'mercancia' then raise exception 'INVENTARIO_SOLO_MERCANCIA' using detail = c.nombre; end if;
      if nullif(inv ->> 'insumo_id', '') is null then raise exception 'INVENTARIO_INGREDIENTE' using errcode = 'P0001'; end if;
      i := public._inventario_insumo((inv ->> 'insumo_id')::int);
      if nullif(inv ->> 'cantidad', '') is null or (inv ->> 'cantidad')::numeric <= 0 then
        raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001', detail = i.nombre;
      end if;
      v_desc := coalesce(v_desc, i.nombre);
    end if;
    if v_desc is null then raise exception 'GASTO_SIN_PRODUCTO'; end if;
    v_k := v_k + 1;
    v_suma := v_suma + v_imp;
    if v_imp > v_max then v_max := v_imp; v_mayor := v_k; end if;
    v_lin := v_lin || jsonb_build_object('categoria_id', c.id, 'zona', nullif(l ->> 'zona', ''), 'descripcion', v_desc,
                                         'imp', v_imp, 'inv', inv);
    if not c.id = any(v_vistas) then
      v_vistas := v_vistas || c.id;
      v_cats := v_cats || jsonb_build_object('categoria_id', c.id, 'zona', nullif(l ->> 'zona', ''));
    end if;
  end loop;

  -- 2. IVA y total
  v_incl := coalesce((p_datos ->> 'iva_incluido')::boolean, true);
  if v_incl then
    v_iva := null;
    v_total := v_suma;
  else
    begin
      v_iva := (p_datos ->> 'iva_centimos')::integer;
    exception when others then
      raise exception 'GASTO_IVA';
    end;
    if v_iva is null or v_iva < 0 or v_iva >= 10000000 then raise exception 'GASTO_IVA'; end if;
    v_total := v_suma + v_iva;
  end if;
  if v_total <= 0 or v_total >= 100000000 then raise exception 'IMPORTE_INVALIDO'; end if;

  -- Reparto del IVA en proporción al valor; los céntimos sobrantes, a la línea mayor.
  v_resto := coalesce(v_iva, 0);
  for v_n in 1 .. v_k loop
    v_ivas := v_ivas || case when v_iva is null or v_suma = 0 then 0
                             else floor(v_iva::numeric * ((v_lin -> (v_n - 1)) ->> 'imp')::integer / v_suma)::integer end;
    v_resto := v_resto - v_ivas[v_n];
  end loop;
  v_ivas[v_mayor] := v_ivas[v_mayor] + v_resto;

  for v_n in 1 .. v_k loop
    l := v_lin -> (v_n - 1);
    v_reparto := v_reparto || jsonb_build_object('categoria_id', l ->> 'categoria_id', 'zona', l ->> 'zona',
                   'descripcion', l ->> 'descripcion', 'importe_centimos', (l ->> 'imp')::integer + v_ivas[v_n]);
    if jsonb_typeof(l -> 'inv') = 'object' then
      i := public._inventario_insumo(((l -> 'inv') ->> 'insumo_id')::int);
      v_entrada := v_entrada || jsonb_build_object(
        'insumo_id', i.id, 'cantidad', (l -> 'inv') -> 'cantidad', 'unidad', coalesce((l -> 'inv') ->> 'unidad', 'base'),
        'cantidad_texto', (l -> 'inv') ->> 'cantidad_texto', 'importe_centimos', (l ->> 'imp')::integer,
        'con_iva', v_incl, 'actualizar_precio', not (v_incl and i.iva_defecto_pct is null));
      if v_incl and i.iva_defecto_pct is null then v_sinprec := v_sinprec || to_jsonb(i.nombre); end if;
    end if;
  end loop;
  if jsonb_array_length(v_entrada) > 0 and p_entrada_id is null then
    raise exception 'INVENTARIO_SOLICITUD' using errcode = 'P0001';
  end if;

  -- 3. El gasto (con su salida de caja si se paga con el efectivo de la caja) y el reparto completo.
  v_datos := (p_datos - 'lineas' - 'iva_incluido') || jsonb_build_object(
    'documento', 'factura', 'origen', 'bar', 'total_centimos', v_total, 'iva_centimos', v_iva, 'lineas', v_cats);
  if p_datos ->> 'metodo_pago' = 'efectivo_caja' then
    v_res := public.pos_pagar_gasto_caja(p_id, v_datos, p_archivos);
  else
    v_res := public._gasto_crear(p_id, v_datos, p_archivos, false);
  end if;
  v_estado := public._gasto_guardar_lineas(p_id, v_reparto, v_total, v_admin, true);
  update public.gastos set estado = v_estado, actualizado_at = now() where id = p_id;
  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle)
  values (p_id, 'repartido', uid, jsonb_build_object('lineas', v_k, 'factura_rapida', true));
  perform public._gasto_validar(p_id);

  -- 4. La entrada de mercancía, con la hora de ahora (la mercancía llega con su factura).
  if jsonb_array_length(v_entrada) > 0 then
    v_ent := public.inventario_entrada_con_factura(p_entrada_id, p_id, now(), v_entrada, null, false, false);
  end if;

  return jsonb_build_object(
    'id', p_id, 'estado', v_estado, 'repetido', false, 'total_centimos', v_total,
    'entrada_id', case when v_ent is not null then p_entrada_id end,
    -- El camarero no recibe costes: solo qué se sumó y si cambió el precio.
    'entrada', case when v_ent is null then null else (
      select jsonb_agg(case when v_admin then x
                            else jsonb_build_object('insumo_id', x -> 'insumo_id', 'nombre', x -> 'nombre', 'unidad', x -> 'unidad',
                                   'cantidad_base', x -> 'cantidad_base', 'cantidad_formato', x -> 'cantidad_formato',
                                   'formato', x -> 'formato', 'precio_cambiado', x -> 'precio_nuevo' <> 'null'::jsonb) end)
      from jsonb_array_elements(v_ent -> 'lineas') x) end,
    'sin_precio', v_sinprec);
end;
$$;

REVOKE ALL ON FUNCTION "public"."registrar_factura_rapida"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_entrada_id" "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."registrar_factura_rapida"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_entrada_id" "uuid") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."registrar_factura_rapida"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_entrada_id" "uuid") TO "authenticated";
