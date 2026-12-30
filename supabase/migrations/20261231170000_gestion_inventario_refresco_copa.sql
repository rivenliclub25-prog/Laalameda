-- =====================================================================
-- Inventario INV9, parte 3: la copa resta también su refresco (docs/gestion/INVENTARIO.md, INV9)
--
-- · Copia de _inventario_restar_linea (20261226120000_gestion_inventario_ventas.sql) con una fuente más: el
--   refresco elegido en la línea resta 1 ud de su ingrediente por copa (con el rendimiento del ingrediente),
--   si ese ingrediente tiene «Controlar stock».
-- · Se suma por ingrediente: si la receta de la copa ya llevaba ese refresco, sale un solo movimiento.
-- · El disparador no cambia: sigue sin poder bloquear un cobro (INV-D29).
-- =====================================================================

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
    select z.insumo_id, s.cobrado_at, s.cobrado_por, oi.id order_item_id,
           left(format('%s × %s', oi.cantidad, oi.nombre), 300) nota,
           round(sum(z.q), 3) resta
    from public.order_items oi
    join public.sales s on s.id = oi.sale_id
    cross join lateral (
      -- La receta del producto, o la de cada producto de la promo.
      select r.insumo_id, x.n * r.cantidad / (i.rendimiento_pct / 100) / (1 - r.merma_pct / 100) q
      from (
        select oi.product_id pid, oi.cantidad::numeric n where oi.product_id is not null
        union all
        select pi.product_id, (oi.cantidad * pi.cantidad)::numeric
        from public.promotion_items pi where oi.promo_id is not null and pi.promo_id = oi.promo_id
      ) x
      join public.recetas r on r.product_id = x.pid
      join public.insumos i on i.id = r.insumo_id and i.controlar_stock
      union all
      -- El refresco de la copa: 1 ud entera por copa.
      select i.id, oi.cantidad::numeric / (i.rendimiento_pct / 100)
      from public.refrescos_copa rc
      join public.insumos i on i.id = rc.insumo_id and i.controlar_stock
      where oi.refresco_id is not null and rc.id = oi.refresco_id
    ) z
    where oi.id = p_order_item_id and oi.estado <> 'anulada'
    group by z.insumo_id, s.cobrado_at, s.cobrado_por, oi.id, oi.cantidad, oi.nombre
  ) y
  where y.resta > 0
  on conflict ("order_item_id", "insumo_id") where "tipo" = 'venta' do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

REVOKE ALL ON FUNCTION "public"."_inventario_restar_linea"("p_order_item_id" "uuid") FROM PUBLIC, "anon", "authenticated";
GRANT ALL ON FUNCTION "public"."_inventario_restar_linea"("p_order_item_id" "uuid") TO "service_role";
