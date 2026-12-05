-- =====================================================================
-- Gastos: pagar con el efectivo de la caja también desde el formulario y al marcar como pagado
-- (docs/gestion/GASTOS.md, ampliación de G-D2; docs/operacion/CAJA.md, C2)
--
-- · El formulario de gasto (#/gasto, móvil del camarero o del admin) ofrece «Efectivo de la caja» y usa
--   pos_pagar_gasto_caja, como el TPV. La salida se apunta siempre en la jornada abierta, así que solo vale
--   para el efectivo que sale hoy: la fecha del gasto tiene que ser la de la jornada actual (o la de hoy,
--   pasada la medianoche). Si no, GASTO_CAJA_FECHA.
-- · admin_pagar_gasto_caja: un gasto «Pendiente de pagar» que se paga hoy con el efectivo de la caja.
--   Crea la salida (función de caja) y marca el gasto como pagado, en una transacción.
-- =====================================================================

CREATE OR REPLACE FUNCTION "public"."pos_pagar_gasto_caja"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid     uuid := public._pos_exigir_personal();
  v_total integer;
  v_fecha date;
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
    v_fecha := (p_datos ->> 'fecha')::date;
  exception when others then
    raise exception 'SOLICITUD_INVALIDA';
  end;
  if v_total is null or v_total <= 0 or v_total >= 10000000 then raise exception 'IMPORTE_INVALIDO'; end if;
  -- El efectivo sale hoy de la caja abierta: la fecha del gasto es la de la jornada (o la de hoy).
  if v_fecha is null or v_fecha not in (public._jornada_fecha(), (now() at time zone 'Europe/Madrid')::date) then
    raise exception 'GASTO_CAJA_FECHA';
  end if;
  if length(v_prov) < 1 or length(v_prov) > 120 then raise exception 'GASTO_PROVEEDOR'; end if;

  -- Primero la salida (comprueba la caja abierta) y después el gasto; si algo falla, no queda nada.
  m := public._caja_registrar_movimiento('salida', 'gasto', v_total, 'Gasto: ' || left(v_prov, 280), p_id, uid);

  perform set_config('alameda.caja_movimiento', m.id::text, true);
  v_res := public._gasto_crear(p_id, p_datos, p_archivos, true);
  perform set_config('alameda.caja_movimiento', '', true);
  return v_res;
end;
$$;

-- Pagar hoy con el efectivo de la caja un gasto pendiente (solo admins, desde Panel → Gastos).
CREATE OR REPLACE FUNCTION "public"."admin_pagar_gasto_caja"("p_id" "uuid") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid    uuid := public._exigir_admin();
  g      public.gastos%rowtype;
  v_quien text;
  m      public.caja_movimientos%rowtype;
begin
  select * into g from public.gastos where id = p_id for update;
  if not found then raise exception 'GASTO_NO_EXISTE'; end if;
  if g.estado = 'anulado' then raise exception 'GASTO_ANULADO'; end if;
  if g.metodo_pago <> 'pendiente' then raise exception 'GASTO_YA_PAGADO'; end if;
  if g.origen <> 'bar' then raise exception 'GASTO_RESPALDO_CAJA'; end if;
  if g.total_centimos >= 10000000 then raise exception 'IMPORTE_INVALIDO'; end if;

  select coalesce(p.nombre, pe.nombre) into v_quien
  from public.gastos x
  left join public.proveedores p on p.id = x.proveedor_id
  left join public.personal pe on pe.id = x.personal_id
  where x.id = p_id;

  -- El id del gasto sirve de «doble toque = un movimiento» (este gasto no tenía salida).
  m := public._caja_registrar_movimiento('salida', 'gasto', g.total_centimos, 'Gasto: ' || left(coalesce(v_quien, 'sin nombre'), 280), p_id, uid);

  update public.gastos set metodo_pago = 'efectivo_caja', caja_movimiento_id = m.id, pagado_at = now(), actualizado_at = now()
  where id = p_id;
  insert into public.gasto_eventos (gasto_id, tipo, actor, detalle)
  values (p_id, 'pagado', uid, jsonb_build_object('metodo_pago', 'efectivo_caja', 'caja_jornada', m.jornada));
  return public._gasto_json(p_id, true);
end;
$$;

REVOKE ALL ON FUNCTION "public"."admin_pagar_gasto_caja"("p_id" "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_pagar_gasto_caja"("p_id" "uuid") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_pagar_gasto_caja"("p_id" "uuid") TO "service_role";

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS, con la caja abierta con 120 €):
--   #/gasto → «Efectivo de la caja», Mercadona, 20 € con foto → salida de 20 €; el cierre espera 100 €.
--   pos_pagar_gasto_caja con fecha de ayer → GASTO_CAJA_FECHA
--   Un gasto pendiente → Panel → Gastos → Marcar como pagado → Efectivo de la caja → salida en la jornada.
-- ---------------------------------------------------------------------
