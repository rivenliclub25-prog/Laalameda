-- =====================================================================
-- Inventario INV4a: las ventas restan stock al cobrar (docs/gestion/INVENTARIO.md §3 y §4)
--
-- · Disparador sobre order_items.sale_id (como la membresía): cuando una línea pasa a estar cobrada, resta sus
--   ingredientes. El TPV no cambia ni sabe que existe Inventario (INV-D33, ARQUITECTURA.md §4, regla 2).
-- · Producto → su receta; promo → sus productos (promotion_items) → sus recetas, «Café socio» incluido (INV-D11).
--   Los obsequios y sorteos del club también restan: se sirven.
-- · Resta = cantidad × receta / (rendimiento / 100) / (1 − merma / 100) (INV-D2), solo en ingredientes con
--   «Controlar stock». Se guarda la cantidad de ese momento (INV-D13) y la hora del cobro (INV-D14).
-- · Cobro por separado: cada pago resta solo sus líneas. Los plazos de un evento no tienen producto: no restan.
-- · Nunca bloquea el cobro (INV-D29): stock a 0 o negativo, producto sin receta, o un fallo inesperado. Un fallo
--   queda en inventario_incidencias para el admin.
-- · Cada movimiento queda enlazado a su línea: una línea nunca resta dos veces, y una devolución (INV7) sabrá
--   exactamente qué devolver.
-- · No resta hacia atrás lo cobrado antes de esta migración: el stock parte del recuento.
-- =====================================================================

ALTER TABLE "public"."stock_movimientos" ADD COLUMN IF NOT EXISTS "order_item_id" "uuid";
-- Sin clave foránea: los movimientos no se cambian (un ON DELETE chocaría con _inventario_inmutable).
CREATE UNIQUE INDEX IF NOT EXISTS "stock_movimientos_venta_linea" ON "public"."stock_movimientos" ("order_item_id", "insumo_id") WHERE "tipo" = 'venta';

CREATE TABLE IF NOT EXISTS "public"."inventario_incidencias" (
    "id" bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    "creado_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "order_item_id" "uuid",
    "sale_id" "uuid",
    "nombre" "text",
    "error" "text" NOT NULL
);
ALTER TABLE "public"."inventario_incidencias" ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE "public"."inventario_incidencias" IS 'Inventario: líneas cobradas que no pudieron restar stock (el cobro siguió).';

-- Resta los ingredientes de una línea cobrada. Devuelve cuántos movimientos ha creado.
CREATE OR REPLACE FUNCTION "public"."_inventario_restar_linea"("p_order_item_id" "uuid") RETURNS integer
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
declare
  v_n integer;
begin
  insert into public.stock_movimientos (insumo_id, tipo, cantidad, efecto_at, actor, nota, order_item_id)
  select y.insumo_id, 'venta', -y.resta, y.cobrado_at, y.cobrado_por, y.nota, y.order_item_id
  from (
    select r.insumo_id, s.cobrado_at, s.cobrado_por, oi.id order_item_id,
           left(format('%s × %s', oi.cantidad, oi.nombre), 300) nota,
           round(sum(x.n * r.cantidad / (i.rendimiento_pct / 100) / (1 - r.merma_pct / 100)), 3) resta
    from public.order_items oi
    join public.sales s on s.id = oi.sale_id
    cross join lateral (
      select oi.product_id pid, oi.cantidad::numeric n where oi.product_id is not null
      union all
      select pi.product_id, (oi.cantidad * pi.cantidad)::numeric
      from public.promotion_items pi where oi.promo_id is not null and pi.promo_id = oi.promo_id
    ) x
    join public.recetas r on r.product_id = x.pid
    join public.insumos i on i.id = r.insumo_id and i.controlar_stock
    where oi.id = p_order_item_id and oi.estado <> 'anulada'
    group by r.insumo_id, s.cobrado_at, s.cobrado_por, oi.id, oi.cantidad, oi.nombre
  ) y
  where y.resta > 0
  on conflict ("order_item_id", "insumo_id") where "tipo" = 'venta' do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- El disparador: nunca deja que Inventario rompa un cobro.
CREATE OR REPLACE FUNCTION "public"."_inventario_al_cobrar"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  begin
    perform public._inventario_restar_linea(new.id);
  exception when others then
    begin
      insert into public.inventario_incidencias (order_item_id, sale_id, nombre, error)
      values (new.id, new.sale_id, left(new.nombre, 120), left(sqlerrm, 300));
    exception when others then
      null;   -- ni siquiera el aviso puede parar el cobro
    end;
  end;
  return null;
end;
$$;

CREATE OR REPLACE TRIGGER "order_items_inventario_al_cobrar" AFTER UPDATE OF "sale_id" ON "public"."order_items"
  FOR EACH ROW WHEN ("old"."sale_id" IS NULL AND "new"."sale_id" IS NOT NULL AND ("new"."product_id" IS NOT NULL OR "new"."promo_id" IS NOT NULL))
  EXECUTE FUNCTION "public"."_inventario_al_cobrar"();

-- Las incidencias, para el admin (las más recientes primero).
CREATE OR REPLACE FUNCTION "public"."admin_inventario_incidencias"("p_limite" integer DEFAULT 50) RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
begin
  perform public._exigir_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'creado_at', x.creado_at, 'nombre', x.nombre, 'error', x.error, 'sale_id', x.sale_id)
                     order by x.creado_at desc)
    from (select * from public.inventario_incidencias order by creado_at desc
          limit least(greatest(coalesce(p_limite, 50), 1), 200)) x
  ), '[]'::jsonb);
end;
$$;

-- Permisos
REVOKE ALL ON TABLE "public"."inventario_incidencias" FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON TABLE "public"."inventario_incidencias" TO "service_role";

REVOKE ALL ON FUNCTION "public"."_inventario_restar_linea"("p_order_item_id" "uuid") FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."_inventario_al_cobrar"() FROM PUBLIC, "anon", "authenticated";
REVOKE ALL ON FUNCTION "public"."admin_inventario_incidencias"("p_limite" integer) FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_restar_linea"("p_order_item_id" "uuid") TO "service_role";
GRANT ALL ON FUNCTION "public"."_inventario_al_cobrar"() TO "service_role";
GRANT ALL ON FUNCTION "public"."admin_inventario_incidencias"("p_limite" integer) TO "service_role";
GRANT EXECUTE ON FUNCTION "public"."admin_inventario_incidencias"("p_limite" integer) TO "authenticated";

-- ---------------------------------------------------------------------
-- Pruebas (en PRUEBAS), con «Controlar stock» encendido en el ingrediente:
--   Cobrar 1 Caña (receta 200 ml, barril con rendimiento 90 %)  → Venta −222,2 ml en la ficha del barril
--   Cobrar 1 Bravas (250 g, merma 20 %)                         → −312,5 g de patata
--   Cobrar la promo «Caña + bravas»                              → las dos cosas
--   Cobrar por separado 2 de 4 cañas                             → −444,4 ml; el resto, al cobrarlo
--   Cobrar un plazo de un evento                                 → nada
--   Cobrar con el stock a 0, o un producto sin receta            → se cobra igual
-- ---------------------------------------------------------------------
