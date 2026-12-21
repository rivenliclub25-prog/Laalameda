-- =====================================================================
-- Inventario INV2: catálogo de ingredientes desde el Excel de inventario (docs/gestion/INVENTARIO.md §7)
--
-- · inventario_emparejamientos: qué ingrediente de la web es cada nombre del Excel (INV-D38). La primera vez se
--   empareja por nombre (lo propone el navegador y lo confirma el admin); después, por el Id del ingrediente.
--   Lo usará también la importación del stock (INV3).
-- · admin_inventario_importar_catalogo: vista previa o aplicar, todo o nada (INV-D40). Crea los ingredientes que
--   faltan (con su precio de compra sin IVA de la hoja «Productos») y enciende «Controlar stock» donde se pida.
--   Nunca borra y nunca cambia el precio, la medida ni el contenido de un ingrediente que ya existe: eso lo
--   mandan Rentabilidad y Costes.xlsx. Si el contenido no coincide, solo avisa.
-- · Queda registrada en costes_importaciones (tipo nuevo «inventario_catalogo»); los precios de los ingredientes
--   nuevos quedan en su historial como «importación».
-- =====================================================================

ALTER TABLE "public"."costes_importaciones" DROP CONSTRAINT IF EXISTS "costes_importaciones_tipo_check";
ALTER TABLE "public"."costes_importaciones" ADD CONSTRAINT "costes_importaciones_tipo_check"
    CHECK ("tipo" IN ('insumos', 'recetas', 'productos', 'inventario_catalogo'));

CREATE TABLE IF NOT EXISTS "public"."inventario_emparejamientos" (
    "nombre_excel" "text" NOT NULL PRIMARY KEY,                         -- en minúsculas y sin espacios de más
    "insumo_id" integer NOT NULL REFERENCES "public"."insumos"("id") ON DELETE CASCADE,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    CONSTRAINT "inventario_emparejamientos_nombre_check" CHECK (length("nombre_excel") BETWEEN 1 AND 120)
);
CREATE INDEX IF NOT EXISTS "inventario_emparejamientos_insumo_idx" ON "public"."inventario_emparejamientos" ("insumo_id");

COMMENT ON TABLE "public"."inventario_emparejamientos" IS 'Inventario: nombre del Excel ↔ ingrediente (INV-D38).';

ALTER TABLE "public"."inventario_emparejamientos" ENABLE ROW LEVEL SECURITY;

-- Clave de un nombre del Excel: minúsculas, sin espacios de más.
CREATE OR REPLACE FUNCTION "public"."_inventario_clave"("p_nombre" "text") RETURNS "text"
    LANGUAGE "sql" IMMUTABLE
    SET "search_path" TO ''
    AS $$
  select lower(btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g')));
$$;

-- Los emparejamientos guardados, para que el navegador los proponga.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_emparejamientos"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('nombre_excel', e.nombre_excel, 'insumo_id', e.insumo_id))
                   from public.inventario_emparejamientos e), '[]'::jsonb);
end;
$$;

-- p_filas: [{ fila, nombre, categoria, unidad_base, cantidad_formato, formato, precio, insumo_id (null = crear),
--             controlar (bool: encender «Controlar stock») }]
-- Devuelve el informe: nuevos, emparejados, encendidos, avisos, errores y si se aplicó.
CREATE OR REPLACE FUNCTION "public"."admin_inventario_importar_catalogo"("p_archivo" "text", "p_filas" "jsonb", "p_confirmar" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid        uuid := public._exigir_admin();
  rec        record;
  x          jsonb;
  v_fila     integer;
  v_nombre   text;
  v_clave    text;
  v_cat      text;
  v_formato  text;
  v_uni      text;
  v_cant     numeric;
  v_precio   numeric;
  v_insumo   integer;
  v_control  boolean;
  v_motivo   text;
  ex         public.insumos%rowtype;
  vistos     text[] := '{}';
  ids_vistos integer[] := '{}';
  errores    jsonb := '[]'::jsonb;
  avisos     jsonb := '[]'::jsonb;
  nuevos     jsonb := '[]'::jsonb;
  validas    jsonb := '[]'::jsonb;
  v_emparejados integer := 0;
  v_encender integer := 0;
  v_informe  jsonb;
  v_imp      uuid;
  v_nuevo_id integer;
begin
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) = 0 then
    raise exception 'IMPORTACION_VACIA' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_filas) > 2000 then raise exception 'IMPORTACION_DEMASIADO_GRANDE' using errcode = 'P0001'; end if;

  if p_confirmar then
    lock table public.insumos in share row exclusive mode;
  end if;

  for rec in select value as v, ordinality as n from jsonb_array_elements(p_filas) with ordinality loop
    x := rec.v;
    v_motivo := null;
    ex := null;
    v_fila := case when jsonb_typeof(x -> 'fila') = 'number' then (x ->> 'fila')::numeric::integer else rec.n::integer end;
    v_nombre := btrim(regexp_replace(coalesce(x ->> 'nombre', ''), '\s+', ' ', 'g'));
    v_clave := public._inventario_clave(v_nombre);
    v_cat := nullif(btrim(coalesce(x ->> 'categoria', '')), '');
    v_formato := nullif(btrim(coalesce(x ->> 'formato', '')), '');
    v_uni := x ->> 'unidad_base';
    v_cant := case when jsonb_typeof(x -> 'cantidad_formato') = 'number' then (x ->> 'cantidad_formato')::numeric end;
    v_precio := case when jsonb_typeof(x -> 'precio') = 'number' then (x ->> 'precio')::numeric end;
    v_insumo := case when jsonb_typeof(x -> 'insumo_id') = 'number' then (x ->> 'insumo_id')::numeric::integer end;
    v_control := coalesce((x ->> 'controlar')::boolean, false);

    if v_nombre = '' then v_motivo := 'Falta el nombre';
    elsif length(v_nombre) > 120 then v_motivo := 'Nombre demasiado largo (máximo 120)';
    elsif v_clave = any (vistos) then v_motivo := 'Repetido en el archivo';
    elsif v_uni is null or v_uni not in ('ml', 'g', 'ud') then v_motivo := 'Medida no válida (UND, ml o gr)';
    elsif v_cant is null or v_cant <= 0 or v_cant >= 1000000000 then v_motivo := 'Contenido por envase no válido';
    elsif v_cat is not null and length(v_cat) > 60 then v_motivo := 'Categoría demasiado larga (máximo 60)';
    elsif v_formato is not null and length(v_formato) > 120 then v_motivo := 'Formato demasiado largo (máximo 120)';
    end if;

    if v_motivo is null then
      if v_insumo is not null then
        select * into ex from public.insumos where id = v_insumo;
        if not found then v_motivo := 'El ingrediente elegido ya no existe';
        elsif v_insumo = any (ids_vistos) then v_motivo := format('Dos filas emparejadas con «%s»', ex.nombre);
        elsif ex.unidad_base <> v_uni then v_motivo := format('Medida distinta de la de la web (%s)', ex.unidad_base);
        end if;
      else
        if exists (select 1 from public.insumos where lower(btrim(nombre)) = v_clave) then
          v_motivo := 'Ya hay un ingrediente con ese nombre: emparéjalo con él';
        elsif v_precio is null or v_precio <= 0 or v_precio >= 100000000 then
          v_motivo := 'Sin precio de compra (hoja «Productos»): ponlo en el Excel o créalo en Rentabilidad';
        end if;
      end if;
    end if;

    if v_motivo is not null then
      errores := errores || jsonb_build_object('fila', v_fila, 'nombre', nullif(v_nombre, ''), 'motivo', v_motivo);
      continue;
    end if;
    vistos := vistos || v_clave;

    if ex.id is not null then
      ids_vistos := ids_vistos || ex.id;
      v_emparejados := v_emparejados + 1;
      if round(v_cant, 3) <> ex.cantidad_formato then
        avisos := avisos || jsonb_build_object('fila', v_fila, 'nombre', v_nombre, 'motivo',
          format('Contenido por envase distinto: en la web %s %s, en el Excel %s %s. No se cambia (se corrige en Rentabilidad).',
                 trim_scale(ex.cantidad_formato)::text, ex.unidad_base, trim_scale(round(v_cant, 3))::text, v_uni));
      end if;
      if v_control and not ex.controlar_stock then v_encender := v_encender + 1; end if;
      validas := validas || jsonb_build_object('accion', 'emparejar', 'clave', v_clave, 'id', ex.id, 'controlar', v_control);
    else
      nuevos := nuevos || jsonb_build_object('fila', v_fila, 'nombre', v_nombre, 'categoria', v_cat, 'unidad_base', v_uni,
                                             'cantidad_formato', round(v_cant, 3), 'precio', round(v_precio, 4), 'controlar', v_control);
      validas := validas || jsonb_build_object('accion', 'crear', 'clave', v_clave, 'nombre', v_nombre, 'categoria', v_cat,
                                               'formato', v_formato, 'unidad_base', v_uni, 'cantidad_formato', round(v_cant, 3),
                                               'precio', round(v_precio, 4), 'controlar', v_control);
    end if;
  end loop;

  v_informe := jsonb_build_object('total', jsonb_array_length(p_filas), 'nuevos', nuevos, 'emparejados', v_emparejados,
                                  'encender', v_encender + (select count(*) from jsonb_array_elements(nuevos) n where (n ->> 'controlar')::boolean),
                                  'avisos', avisos, 'errores', errores);
  if not p_confirmar or jsonb_array_length(errores) > 0 then
    return v_informe || jsonb_build_object('aplicada', false);
  end if;

  insert into public.costes_importaciones (tipo, nombre_archivo, filas, informe, creada_por)
  values ('inventario_catalogo', left(nullif(btrim(coalesce(p_archivo, '')), ''), 200), p_filas, v_informe, uid)
  returning id into v_imp;
  perform set_config('costes.importacion_id', v_imp::text, true);

  for x in select * from jsonb_array_elements(validas) loop
    if x ->> 'accion' = 'crear' then
      insert into public.insumos (nombre, categoria, formato, cantidad_formato, unidad_base, precio_compra_sin_iva, controlar_stock)
      values (x ->> 'nombre', x ->> 'categoria', x ->> 'formato', (x ->> 'cantidad_formato')::numeric, x ->> 'unidad_base',
              (x ->> 'precio')::numeric, (x ->> 'controlar')::boolean)
      returning id into v_nuevo_id;
    else
      v_nuevo_id := (x ->> 'id')::integer;
      if (x ->> 'controlar')::boolean then
        update public.insumos set controlar_stock = true where id = v_nuevo_id and not controlar_stock;
      end if;
    end if;
    insert into public.inventario_emparejamientos (nombre_excel, insumo_id, updated_by)
    values (x ->> 'clave', v_nuevo_id, uid)
    on conflict (nombre_excel) do update set insumo_id = excluded.insumo_id, updated_at = now(), updated_by = excluded.updated_by;
  end loop;
  perform set_config('costes.importacion_id', '', true);

  return v_informe || jsonb_build_object('aplicada', true, 'importacion_id', v_imp);
end;
$$;

REVOKE ALL ON TABLE "public"."inventario_emparejamientos" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."inventario_emparejamientos" TO "service_role";

REVOKE ALL ON FUNCTION "public"."_inventario_clave"("p_nombre" "text") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_clave"("p_nombre" "text") TO "service_role";
REVOKE ALL ON FUNCTION "public"."admin_inventario_emparejamientos"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_importar_catalogo"("p_archivo" "text", "p_filas" "jsonb", "p_confirmar" boolean) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_emparejamientos"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_importar_catalogo"("p_archivo" "text", "p_filas" "jsonb", "p_confirmar" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_inventario_emparejamientos"() TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_importar_catalogo"("p_archivo" "text", "p_filas" "jsonb", "p_confirmar" boolean) TO "service_role";

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, Panel → Inventario → Importar / Exportar, o desde la consola con sesión de admin):
--
--   admin_inventario_importar_catalogo('x.xlsx', '[{"fila":4,"nombre":"Tónica","unidad_base":"ud",
--     "cantidad_formato":24,"precio":12,"controlar":true}]', false)       → nuevos: 1, aplicada: false
--   … con true                                                             → crea el ingrediente con el control encendido
--   … otra vez sin insumo_id                                               → error «Ya hay un ingrediente con ese nombre»
--   … con "insumo_id" y otro contenido (12)                                → aviso, no cambia nada
--   … sin precio                                                           → error «Sin precio de compra»
-- ---------------------------------------------------------------------
