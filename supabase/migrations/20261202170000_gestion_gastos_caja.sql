-- =====================================================================
-- Gastos G1 + Caja C2: pagar un gasto con efectivo de la caja (GASTOS.md G-D2, CAJA.md C2)
--
-- En el TPV, «Sacar efectivo → Pagar un gasto» abre el formulario de gasto (#/gasto?origen=caja).
-- Al guardar, pos_pagar_gasto_caja crea a la vez, en una transacción:
--   · la salida de caja, con la función de caja (_caja_registrar_movimiento), y
--   · el gasto con su foto, método «efectivo de la caja», enlazado a esa salida.
-- Exige la caja abierta (CAJA_NO_ABIERTA). El Respaldo no puede pagarse desde la caja (G-D13).
-- Anular el gasto no toca la salida: el dinero salió (G-D10).
-- =====================================================================

ALTER TABLE "public"."gastos"
  ADD COLUMN IF NOT EXISTS "caja_movimiento_id" "uuid" UNIQUE REFERENCES "public"."caja_movimientos"("id");

ALTER TABLE "public"."gastos" DROP CONSTRAINT IF EXISTS "gastos_caja_con_movimiento";
ALTER TABLE "public"."gastos" ADD CONSTRAINT "gastos_caja_con_movimiento"
  CHECK (("metodo_pago" = 'efectivo_caja') = ("caja_movimiento_id" IS NOT NULL));

CREATE OR REPLACE FUNCTION "public"."pos_pagar_gasto_caja"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid     uuid := public._pos_exigir_personal();
  v_total integer;
  v_prov  text := regexp_replace(btrim(coalesce(p_datos ->> 'proveedor', '')), '\s+', ' ', 'g');
  m       public.caja_movimientos%rowtype;
  v_res   jsonb;
begin
  if p_id is null or p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'SOLICITUD_INVALIDA'; end if;

  -- Doble toque: el gasto ya existe (con su salida de caja).
  if exists (select 1 from public.gastos where id = p_id) then
    return public._gasto_crear(p_id, p_datos, p_archivos, true);
  end if;

  if coalesce(nullif(p_datos ->> 'origen', ''), 'bar') <> 'bar' then raise exception 'GASTO_RESPALDO_CAJA'; end if;
  begin
    v_total := (p_datos ->> 'total_centimos')::integer;
  exception when others then
    raise exception 'SOLICITUD_INVALIDA';
  end;
  if v_total is null or v_total <= 0 or v_total >= 10000000 then raise exception 'IMPORTE_INVALIDO'; end if;
  if length(v_prov) < 1 or length(v_prov) > 120 then raise exception 'GASTO_PROVEEDOR'; end if;

  -- Primero la salida (comprueba la caja abierta) y después el gasto; si algo falla, no queda nada.
  m := public._caja_registrar_movimiento('salida', 'gasto', v_total, 'Gasto: ' || left(v_prov, 280), p_id, uid);

  -- La función de gastos pone el método «efectivo de la caja»; el enlace con la salida va en el mismo insert
  -- mediante la variable de sesión que lee el disparador de abajo.
  perform set_config('alameda.caja_movimiento', m.id::text, true);
  v_res := public._gasto_crear(p_id, p_datos, p_archivos, true);
  perform set_config('alameda.caja_movimiento', '', true);
  return v_res;
end;
$$;

-- Pone el movimiento de caja en el gasto al crearlo desde pos_pagar_gasto_caja (así se cumple la
-- restricción «efectivo de la caja ⇔ con movimiento» desde el primer momento).
CREATE OR REPLACE FUNCTION "public"."_gasto_enlazar_caja"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v text := nullif(current_setting('alameda.caja_movimiento', true), '');
begin
  if new.metodo_pago = 'efectivo_caja' and new.caja_movimiento_id is null and v is not null then
    new.caja_movimiento_id := v::uuid;
  end if;
  return new;
end;
$$;

CREATE OR REPLACE TRIGGER "gastos_enlazar_caja" BEFORE INSERT ON "public"."gastos"
  FOR EACH ROW EXECUTE FUNCTION "public"."_gasto_enlazar_caja"();

REVOKE ALL ON FUNCTION "public"."_gasto_enlazar_caja"() FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_gasto_enlazar_caja"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."pos_pagar_gasto_caja"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_pagar_gasto_caja"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."pos_pagar_gasto_caja"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") TO "service_role";

-- El panel muestra a qué jornada de caja fue la salida.
CREATE OR REPLACE FUNCTION "public"."_gasto_json"("p_id" "uuid", "p_eventos" boolean) RETURNS "jsonb"
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select to_jsonb(g) || jsonb_build_object(
    'proveedor', p.nombre,
    'proveedor_documento', p.documento_identidad,
    'creado_por_nombre', (select nullif(pf.nombre, '') from public.profiles pf where pf.id = g.creado_por),
    'caja_jornada', (select m.jornada from public.caja_movimientos m where m.id = g.caja_movimiento_id),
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

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, con la caja abierta):
--   Subir la foto a facturas/AAAA/MM/<id>/1.jpg y llamar a
--   await supabase.rpc('pos_pagar_gasto_caja', { p_id: id, p_datos: { documento: 'factura', fecha: hoy,
--     proveedor: 'Proveedor de prueba', total_centimos: 4000, lineas: [{ categoria_id: 'limpieza' }] },
--     p_archivos: [{ ruta }] })
--   → gasto con método efectivo_caja y una salida de 40 € en pos_movimientos_caja.
--   Sin foto → GASTO_SIN_FOTO y no queda ninguna salida (misma transacción).
--   El cierre: apertura + efectivo − 40 € → cuadra.
-- ---------------------------------------------------------------------
