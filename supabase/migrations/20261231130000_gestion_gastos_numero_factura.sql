-- Gastos G2a (docs/gestion/GASTOS.md, G-D19): el número de factura es obligatorio en toda factura nueva.
--
-- · _gasto_crear (formulario #/gasto, «Pagar un gasto» del TPV y la factura rápida) da GASTO_SIN_NUMERO si una
--   factura llega sin número. La cuenta de cobro y la nómina no lo piden.
-- · admin_corregir_gasto: al corregir una factura no se puede dejar sin número.
-- · Las facturas ya registradas sin número siguen siendo válidas: no hay restricción en la tabla. Se ven, se
--   reparten y se pagan igual; solo al corregirlas hay que ponerles el número.
-- Las dos funciones son las de antes con esa comprobación añadida.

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
  -- Toda factura nueva lleva su número (G-D19). La cuenta de cobro, no.
  if v_doc = 'factura' and v_numero is null then raise exception 'GASTO_SIN_NUMERO'; end if;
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
  -- Al corregir una factura no se puede dejar sin número (G-D19), aunque antes no lo tuviera.
  if v_doc = 'factura' and v_numero is null then raise exception 'GASTO_SIN_NUMERO'; end if;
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

REVOKE ALL ON FUNCTION "public"."_gasto_crear"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_desde_caja" boolean) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_gasto_crear"("p_id" "uuid", "p_datos" "jsonb", "p_archivos" "jsonb", "p_desde_caja" boolean) TO "service_role";
REVOKE ALL ON FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_corregir_gasto"("p_id" "uuid", "p_datos" "jsonb") TO "authenticated";
