-- TPV sin conexión, F5 (docs/operacion/SIN-CONEXION.md, «F5 hecha»).
--
-- 1. El TPV informa de cuántas operaciones tiene por enviar (pos_dispositivos): así un admin que
--    cierra la jornada desde otro dispositivo ve el aviso (SC-D6). Solo informa; no bloquea nada.
-- 2. admin_pos_despues_cierre: por jornada, lo cobrado sin conexión que llegó después del último
--    cierre (SC-D7). El cierre guardado no cambia; el admin puede cerrar otra vez (versión nueva).
-- Se añade sin tocar nada de lo que ya existe.

-- ---------------------------------------------------------------------
-- 1. Lo que tiene pendiente cada TPV
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "public"."pos_dispositivos" (
    "id" "uuid" NOT NULL PRIMARY KEY,                                   -- lo genera el ordenador
    "pendientes" integer NOT NULL DEFAULT 0 CHECK ("pendientes" >= 0),
    "por_revisar" integer NOT NULL DEFAULT 0 CHECK ("por_revisar" >= 0),
    "mas_antigua_at" timestamp with time zone,                           -- hora de la operación pendiente más antigua
    "informado_por" "uuid" REFERENCES "auth"."users"("id") ON DELETE SET NULL,
    "informado_at" timestamp with time zone NOT NULL DEFAULT "now"()
);

ALTER TABLE "public"."pos_dispositivos" OWNER TO "postgres";
ALTER TABLE "public"."pos_dispositivos" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."pos_dispositivos" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."pos_dispositivos" TO "service_role";

CREATE OR REPLACE FUNCTION "public"."pos_informar_pendientes"("p_dispositivo" "uuid", "p_pendientes" integer, "p_por_revisar" integer, "p_mas_antigua_at" timestamp with time zone) RETURNS "void"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid uuid := public._pos_exigir_personal();
begin
  if p_dispositivo is null or coalesce(p_pendientes, -1) < 0 or coalesce(p_por_revisar, -1) < 0
     or p_pendientes > 100000 then
    raise exception 'OPERACION_INVALIDA';
  end if;
  insert into public.pos_dispositivos (id, pendientes, por_revisar, mas_antigua_at, informado_por, informado_at)
  values (p_dispositivo, p_pendientes, p_por_revisar, case when p_pendientes > 0 then p_mas_antigua_at end, uid, now())
  on conflict (id) do update
    set pendientes = excluded.pendientes, por_revisar = excluded.por_revisar, mas_antigua_at = excluded.mas_antigua_at,
        informado_por = excluded.informado_por, informado_at = excluded.informado_at;
end;
$$;

ALTER FUNCTION "public"."pos_informar_pendientes"("p_dispositivo" "uuid", "p_pendientes" integer, "p_por_revisar" integer, "p_mas_antigua_at" timestamp with time zone) OWNER TO "postgres";

-- Los TPV de los últimos 14 días, con lo que tenían por enviar y su último contacto (para el aviso
-- al cerrar: un TPV que no se conecta desde hace rato pudo trabajar sin red). Lo ve cualquiera del
-- personal: el cierre también se hace desde el TPV.
CREATE OR REPLACE FUNCTION "public"."pos_pendientes_tpv"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._pos_exigir_personal();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'pendientes', d.pendientes, 'por_revisar', d.por_revisar, 'desde_jornada', case when d.mas_antigua_at is not null then public._jornada_fecha(d.mas_antigua_at) end, 'informado_at', d.informado_at,
      'informado_por', coalesce(p.nombre, u.email)
    ) order by d.informado_at desc)
    from public.pos_dispositivos d
    left join public.profiles p on p.id = d.informado_por
    left join auth.users u on u.id = d.informado_por
    where d.informado_at > now() - interval '14 days'
  ), '[]'::jsonb);
end;
$$;

ALTER FUNCTION "public"."pos_pendientes_tpv"() OWNER TO "postgres";

-- ---------------------------------------------------------------------
-- 2. Lo que llegó después del cierre
-- ---------------------------------------------------------------------

-- Por jornada: cobros sin conexión que llegaron después del último cierre de esa jornada.
CREATE OR REPLACE FUNCTION "public"."admin_pos_despues_cierre"("p_desde" "date" DEFAULT NULL) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('jornada', x.jornada, 'ventas', x.ventas, 'total_centimos', x.total) order by x.jornada desc)
    from (
      select op.jornada, count(*) as ventas, sum(coalesce((op.resultado ->> 'total_centimos')::integer, 0)) as total
      from public.pos_operaciones op
      join lateral (
        select max(c.cerrado_at) as cerrado_at from public.cierres_jornada c where c.jornada = op.jornada
      ) ult on ult.cerrado_at is not null
      where op.tipo in ('venta_rapida', 'cobrar')
        and op.estado = 'aplicada'
        and not coalesce((op.resultado ->> 'repetida')::boolean, false)
        and op.llegada_at > ult.cerrado_at
        and (p_desde is null or op.jornada >= p_desde)
      group by op.jornada
    ) x
  ), '[]'::jsonb);
end;
$$;

ALTER FUNCTION "public"."admin_pos_despues_cierre"("p_desde" "date") OWNER TO "postgres";

-- ---------------------------------------------------------------------
-- 3. Permisos
-- ---------------------------------------------------------------------

REVOKE ALL ON FUNCTION "public"."pos_informar_pendientes"("p_dispositivo" "uuid", "p_pendientes" integer, "p_por_revisar" integer, "p_mas_antigua_at" timestamp with time zone) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."pos_pendientes_tpv"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_pos_despues_cierre"("p_desde" "date") FROM PUBLIC, "anon", "authenticated";

GRANT EXECUTE ON FUNCTION "public"."pos_informar_pendientes"("p_dispositivo" "uuid", "p_pendientes" integer, "p_por_revisar" integer, "p_mas_antigua_at" timestamp with time zone) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."pos_pendientes_tpv"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_pos_despues_cierre"("p_desde" "date") TO "authenticated";
GRANT ALL ON FUNCTION "public"."pos_informar_pendientes"("p_dispositivo" "uuid", "p_pendientes" integer, "p_por_revisar" integer, "p_mas_antigua_at" timestamp with time zone) TO "service_role";
GRANT ALL ON FUNCTION "public"."pos_pendientes_tpv"() TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_pos_despues_cierre"("p_desde" "date") TO "service_role";
