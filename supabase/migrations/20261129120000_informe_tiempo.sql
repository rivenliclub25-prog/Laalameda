-- =====================================================================
-- Informes: ventas en el tiempo (Panel → Ventas → Informes).
--
-- Una función nueva, solo de lectura y solo para admins: no cambia admin_informe ni ninguna tabla.
--   · por_dia_hora: ventas y cobrado por día de la semana × hora (para el mapa de calor).
--   · por_dia:      por día de la semana, con cuántas jornadas de ese día tiene el periodo
--                   (para comparar días aunque el periodo no tenga el mismo número de cada uno).
--   · por_semana:   cada semana (lunes a domingo) con ventas, cobrado, devuelto y neto.
--
-- Mismos criterios que el resto del panel:
--   · El día es la JORNADA del bar (la 01:30 del sábado cuenta como viernes, según hora_cierre).
--   · La hora es la del cobro, en hora de Madrid.
--   · Cobrado = total de las ventas cobradas. Las devoluciones cuentan en la semana en que se
--     devuelve el dinero (como en el cierre de jornada), así neto = cobrado − devuelto.
-- =====================================================================

CREATE OR REPLACE FUNCTION "public"."admin_informe_tiempo"("p_desde" "date", "p_hasta" "date") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO 'public', 'pg_temp'
    AS $$
declare
  v_res jsonb;
begin
  if not public.is_admin() then raise exception 'NO_ES_ADMIN' using errcode = '42501'; end if;
  if p_desde is null or p_hasta is null or p_desde > p_hasta or p_hasta - p_desde > 400 then
    raise exception 'PERIODO_INVALIDO';
  end if;

  with ventas as (
    select s.jornada,
           extract(isodow from s.jornada)::integer as dia,
           extract(hour from s.cobrado_at at time zone 'Europe/Madrid')::integer as hora,
           s.total_centimos
    from public.sales s
    where s.jornada between p_desde and p_hasta
  ),
  devoluciones as (
    select public._jornada_fecha(r.at) as jornada, r.importe_centimos
    from public.sale_refunds r
    where public._jornada_fecha(r.at) between p_desde and p_hasta
  ),
  dias as (
    select d::date as jornada, extract(isodow from d)::integer as dia
    from generate_series(p_desde::timestamp, p_hasta::timestamp, interval '1 day') d
  ),
  semanas as (
    select distinct date_trunc('week', jornada)::date as semana from dias
  )
  select jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'por_dia_hora', coalesce((
      select jsonb_agg(jsonb_build_object('dia', dia, 'hora', hora, 'ventas', n, 'cobrado_centimos', c) order by dia, hora)
      from (select dia, hora, count(*) as n, sum(total_centimos) as c from ventas group by dia, hora) x
    ), '[]'::jsonb),
    'por_dia', (
      select jsonb_agg(jsonb_build_object(
               'dia', d.dia,
               'jornadas', d.jornadas,
               'jornadas_con_ventas', coalesce(v.jornadas_con_ventas, 0),
               'ventas', coalesce(v.n, 0),
               'cobrado_centimos', coalesce(v.c, 0)
             ) order by d.dia)
      from (select gs.dia, count(dd.jornada) as jornadas
            from generate_series(1, 7) gs(dia) left join dias dd on dd.dia = gs.dia
            group by gs.dia) d
      left join (select dia, count(*) as n, sum(total_centimos) as c, count(distinct jornada) as jornadas_con_ventas
                 from ventas group by dia) v on v.dia = d.dia
    ),
    'por_semana', coalesce((
      select jsonb_agg(jsonb_build_object(
               'semana', w.semana,
               'ventas', coalesce(v.n, 0),
               'cobrado_centimos', coalesce(v.c, 0),
               'devuelto_centimos', coalesce(r.d, 0),
               'neto_centimos', coalesce(v.c, 0) - coalesce(r.d, 0)
             ) order by w.semana)
      from semanas w
      left join (select date_trunc('week', jornada)::date as semana, count(*) as n, sum(total_centimos) as c
                 from ventas group by 1) v on v.semana = w.semana
      left join (select date_trunc('week', jornada)::date as semana, sum(importe_centimos) as d
                 from devoluciones group by 1) r on r.semana = w.semana
    ), '[]'::jsonb)
  )
  into v_res;

  return v_res;
end;
$$;

COMMENT ON FUNCTION "public"."admin_informe_tiempo"("p_desde" "date", "p_hasta" "date") IS
  'Panel → Informes: ventas por día de la semana y hora, y por semana (solo admins, solo lectura).';

-- Permisos explícitos (ENTORNOS.md): nada para anon; los usuarios con sesión la pueden llamar,
-- pero la propia función rechaza a quien no es admin (NO_ES_ADMIN).
REVOKE ALL ON FUNCTION "public"."admin_informe_tiempo"("p_desde" "date", "p_hasta" "date") FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_informe_tiempo"("p_desde" "date", "p_hasta" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_informe_tiempo"("p_desde" "date", "p_hasta" "date") TO "service_role";

-- ---------------------------------------------------------------------
-- Pruebas manuales (SQL Editor de PRUEBAS, nunca en producción):
--
--   -- Como admin (desde la web): Panel → Ventas → Informes → «Ventas en el tiempo».
--   -- Sin ser admin, desde la consola del navegador con sesión de socio:
--   --   await supabase.rpc('admin_informe_tiempo', { p_desde: '2026-11-01', p_hasta: '2026-11-29' })
--   --   → error NO_ES_ADMIN.
--   -- Periodo al revés o de más de 400 días → PERIODO_INVALIDO.
--   -- La suma de cobrado_centimos de por_dia = la de por_semana = el «Cobrado» del informe del mismo periodo.
-- ---------------------------------------------------------------------
