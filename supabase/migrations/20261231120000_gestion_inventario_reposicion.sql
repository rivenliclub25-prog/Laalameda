-- Inventario INV7 (docs/gestion/INVENTARIO.md): baja por producto y motivo «Reposición».
--
-- El bar no devuelve dinero: si un producto sale mal, se le da otro al cliente sin cobrarlo. Ese producto sale del
-- stock como una baja, pero por producto (resta su receta, igual que una venta: rendimiento y merma), con el motivo
-- «Reposición (producto en mal estado)». También sirve para Invitación, Consumo del personal, Rotura, Caducado u Otro.
-- · Camarero y admin. Doble toque = una baja (mismo id). Solo restan los ingredientes con «Controlar stock».
-- · Cada ingrediente es un movimiento «baja» enlazado por baja_producto_id; anular uno anula la baja entera.
-- · En el recuento sale como pérdida explicada (es una baja); la cobertura no lo cuenta (solo ventas del TPV).
-- · El TPV y el cobro no cambian.

-- 1. Movimientos ----------------------------------------------------------------------------------------------------
ALTER TABLE "public"."stock_movimientos" ADD COLUMN IF NOT EXISTS "baja_producto_id" "uuid";
CREATE UNIQUE INDEX IF NOT EXISTS "stock_movimientos_baja_producto" ON "public"."stock_movimientos" ("baja_producto_id", "insumo_id")
  WHERE "tipo" = 'baja' AND "baja_producto_id" IS NOT NULL;

ALTER TABLE "public"."stock_movimientos" DROP CONSTRAINT IF EXISTS "stock_movimientos_baja_check";
ALTER TABLE "public"."stock_movimientos" ADD CONSTRAINT "stock_movimientos_baja_check" CHECK ("tipo" <> 'baja' OR
    ("cantidad" < 0 AND "motivo" IN ('rotura', 'caducado', 'consumo_personal', 'invitacion', 'reposicion', 'otro')));

-- 2. Lo que resta un producto ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "public"."_inventario_resta_producto"("p_product_id" integer, "p_cantidad" integer)
    RETURNS TABLE("insumo_id" integer, "nombre" "text", "unidad_base" "text", "cantidad" numeric)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  select i.id, i.nombre, i.unidad_base,
         round(sum(p_cantidad * r.cantidad / (i.rendimiento_pct / 100) / (1 - r.merma_pct / 100)), 3)
  from public.recetas r
  join public.insumos i on i.id = r.insumo_id and i.controlar_stock
  where r.product_id = p_product_id
  group by i.id, i.nombre, i.unidad_base
  having round(sum(p_cantidad * r.cantidad / (i.rendimiento_pct / 100) / (1 - r.merma_pct / 100)), 3) > 0
  order by i.nombre;
$$;

-- 3. Productos que se pueden dar de baja (con algún ingrediente controlado) -----------------------------------------
CREATE OR REPLACE FUNCTION "public"."inventario_productos_baja"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._pos_exigir_personal();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre, 'categoria', coalesce(c.nombre, p.categoria_id))
                     order by coalesce(c.orden, 999), c.nombre, p.nombre)
    from public.products p
    left join public.menu_categories c on c.id = p.categoria_id
    where p.activo
      and exists (select 1 from public.recetas r join public.insumos i on i.id = r.insumo_id and i.controlar_stock
                  where r.product_id = p.id)
  ), '[]'::jsonb);
end;
$$;

-- 4. Registrar (o ver qué resta) ------------------------------------------------------------------------------------
-- Errores: INVENTARIO_PRODUCTO (no existe o no resta nada), INVENTARIO_CANTIDAD (1 a 50), INVENTARIO_MOTIVO,
-- INVENTARIO_NOTA_OBLIGATORIA (con «Otro»).
CREATE OR REPLACE FUNCTION "public"."inventario_registrar_baja_producto"("p_id" "uuid", "p_product_id" integer,
    "p_cantidad" integer, "p_motivo" "text", "p_nota" "text" DEFAULT NULL, "p_vista" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  uid     uuid := public._pos_exigir_personal();
  v_nota  text := nullif(btrim(coalesce(p_nota, '')), '');
  v_prod  text;
  v_lin   jsonb;
  v_texto text;
begin
  if p_id is null then raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001'; end if;
  if exists (select 1 from public.stock_movimientos where baja_producto_id = p_id) and not coalesce(p_vista, false) then
    return jsonb_build_object('creado', false, 'lineas', (
      select jsonb_agg(jsonb_build_object('insumo_id', s.insumo_id, 'nombre', i.nombre, 'unidad_base', i.unidad_base, 'cantidad', -s.cantidad))
      from public.stock_movimientos s join public.insumos i on i.id = s.insumo_id where s.baja_producto_id = p_id));
  end if;

  select nombre into v_prod from public.products where id = p_product_id;
  if v_prod is null then raise exception 'INVENTARIO_PRODUCTO' using errcode = 'P0001'; end if;
  if p_cantidad is null or p_cantidad < 1 or p_cantidad > 50 then raise exception 'INVENTARIO_CANTIDAD' using errcode = 'P0001'; end if;
  if p_motivo is null or p_motivo not in ('reposicion', 'invitacion', 'consumo_personal', 'rotura', 'caducado', 'otro') then
    raise exception 'INVENTARIO_MOTIVO' using errcode = 'P0001';
  end if;
  if p_motivo = 'otro' and v_nota is null then raise exception 'INVENTARIO_NOTA_OBLIGATORIA' using errcode = 'P0001'; end if;
  if v_nota is not null and length(v_nota) > 200 then raise exception 'INVENTARIO_TEXTO_LARGO' using errcode = 'P0001'; end if;

  select jsonb_agg(jsonb_build_object('insumo_id', x.insumo_id, 'nombre', x.nombre, 'unidad_base', x.unidad_base, 'cantidad', x.cantidad))
  into v_lin from public._inventario_resta_producto(p_product_id, p_cantidad) x;
  if v_lin is null then raise exception 'INVENTARIO_PRODUCTO' using errcode = 'P0001', detail = v_prod; end if;
  if coalesce(p_vista, false) then return jsonb_build_object('creado', false, 'vista', true, 'lineas', v_lin); end if;

  v_texto := left(format('%s × %s', p_cantidad, v_prod), 60);
  insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, nota, baja_producto_id)
  select x.insumo_id, 'baja', -x.cantidad, v_texto, now(), uid, p_motivo,
         left(v_texto || coalesce(' · ' || v_nota, ''), 200), p_id
  from public._inventario_resta_producto(p_product_id, p_cantidad) x
  on conflict ("baja_producto_id", "insumo_id") where "tipo" = 'baja' and "baja_producto_id" is not null do nothing;

  return jsonb_build_object('creado', true, 'lineas', v_lin);
end;
$$;

-- 5. Anular: una baja por producto se anula entera ------------------------------------------------------------------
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
  elsif m.baja_producto_id is not null then
    insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, anula_id)
    select s.insumo_id, 'anulacion', -s.cantidad, s.cantidad_texto, s.efecto_at, uid, v_motivo, s.id
    from public.stock_movimientos s
    where s.baja_producto_id = m.baja_producto_id and s.tipo = 'baja'
      and not exists (select 1 from public.stock_movimientos a where a.anula_id = s.id);
    get diagnostics v_n = row_count;
  else
    insert into public.stock_movimientos (insumo_id, tipo, cantidad, cantidad_texto, efecto_at, actor, motivo, anula_id)
    values (m.insumo_id, 'anulacion', -m.cantidad, m.cantidad_texto, m.efecto_at, uid, v_motivo, m.id);
    v_n := 1;
  end if;

  return jsonb_build_object('anulados', v_n, 'entrada_id', v_entrada, 'precio_no_se_deshace', v_precio);
end;
$$;

-- 6. Permisos -------------------------------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION "public"."_inventario_resta_producto"("p_product_id" integer, "p_cantidad" integer) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_productos_baja"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."inventario_registrar_baja_producto"("p_id" "uuid", "p_product_id" integer, "p_cantidad" integer, "p_motivo" "text", "p_nota" "text", "p_vista" boolean) FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") FROM PUBLIC, "anon", "authenticated";

GRANT ALL ON FUNCTION "public"."_inventario_resta_producto"("p_product_id" integer, "p_cantidad" integer) TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_productos_baja"() TO "service_role";
GRANT ALL ON FUNCTION "public"."inventario_registrar_baja_producto"("p_id" "uuid", "p_product_id" integer, "p_cantidad" integer, "p_motivo" "text", "p_nota" "text", "p_vista" boolean) TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."inventario_productos_baja"() TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."inventario_registrar_baja_producto"("p_id" "uuid", "p_product_id" integer, "p_cantidad" integer, "p_motivo" "text", "p_nota" "text", "p_vista" boolean) TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_anular"("p_movimiento_id" bigint, "p_motivo" "text") TO "authenticated";
