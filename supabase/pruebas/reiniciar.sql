-- =====================================================================
--  Reiniciar PRUEBAS (ENTORNOS.md, fase E4). NUNCA en producción.
--
--  Lo ejecuta SOLO el workflow «Datos de PRUEBAS» (acción reiniciar), que
--  antes comprueba que la conexión es la de PRUEBAS y se niega si es la de
--  producción. No pegar en el SQL Editor.
--
--  Vacía: ventas, cuentas y líneas, devoluciones, cierres, registro del
--  TPV, aperturas y movimientos de caja, gastos, proveedores y personal, stock (movimientos y
--  entradas de mercancía), solicitudes, tickets y su registro. Reinicia la numeración. Las fotos de los gastos se quedan en el bucket «facturas»
--  (Supabase no deja borrarlas con SQL).
--  Rehace: las mesas 1–4 (con QR nuevos) y los ajustes (seed.sql, a
--  continuación en la misma transacción).
--  Conserva: la carta, las promos, los ingredientes (con sus ajustes de inventario), las categorías
--  de gastos y los usuarios.
-- =====================================================================

-- Ventas, devoluciones y cierres están protegidos contra borrados: se quita
-- la protección solo mientras dura esta transacción.
alter table public.sales           disable trigger sales_inmutable;
alter table public.sale_refunds    disable trigger sale_refunds_inmutable;
alter table public.cierres_jornada disable trigger cierres_jornada_inmutable;
alter table public.caja_aperturas  disable trigger caja_aperturas_inmutable;
alter table public.caja_movimientos disable trigger caja_movimientos_inmutable;
alter table public.gastos          disable trigger gastos_no_se_borran;
alter table public.stock_movimientos  disable trigger stock_movimientos_inmutable;
alter table public.entrada_lineas     disable trigger entrada_lineas_inmutable;
alter table public.entradas_mercancia disable trigger entradas_mercancia_no_se_borra;
alter table public.recuentos          disable trigger recuentos_cerrado;
alter table public.inventario_eventos disable trigger inventario_eventos_cerrado;
alter table public.recuento_lineas    disable trigger recuento_lineas_cerrado;
alter table public.insumo_precios     disable trigger insumo_precios_inmutable;

-- Inventario (INVENTARIO.md): antes que los gastos (una entrada puede apuntar a su factura).
delete from public.inventario_incidencias;
delete from public.inventario_eventos;
delete from public.recuento_lineas;
delete from public.recuentos;
delete from public.stock_movimientos;
delete from public.entrada_lineas;
-- El historial de precios se queda (es de Rentabilidad); solo se suelta de la entrada que lo cambió (INV5a).
update public.insumo_precios set entrada_id = null where entrada_id is not null;
delete from public.entradas_mercancia;

-- Gastos (GASTOS.md): líneas, archivos y registro se borran con su gasto.
delete from public.gastos;
delete from public.proveedores;
delete from public.personal;
delete from public.caja_movimientos;
delete from public.cierres_jornada;
delete from public.caja_aperturas;
delete from public.pos_operaciones;     -- TPV sin conexión (SIN-CONEXION.md, F2)
delete from public.pos_dispositivos;    -- TPV sin conexión (SIN-CONEXION.md, F5)
delete from public.pos_cuentas_alias;
delete from public.pos_events;
delete from public.sale_refunds;
update public.tickets set sale_id = null, order_item_id = null
  where sale_id is not null or order_item_id is not null;
delete from public.membresias;
delete from public.sales;
delete from public.order_items;
delete from public.orders;
delete from public.pos_solicitudes;
delete from public.ticket_events;
delete from public.tickets;
delete from public.mesas;

alter table public.sales         alter column numero restart with 1;
alter table public.pos_events    alter column id     restart with 1;
alter table public.ticket_events alter column id     restart with 1;

alter table public.sales           enable trigger sales_inmutable;
alter table public.sale_refunds    enable trigger sale_refunds_inmutable;
alter table public.cierres_jornada enable trigger cierres_jornada_inmutable;
alter table public.caja_aperturas  enable trigger caja_aperturas_inmutable;
alter table public.caja_movimientos enable trigger caja_movimientos_inmutable;
alter table public.gastos          enable trigger gastos_no_se_borran;
alter table public.stock_movimientos  enable trigger stock_movimientos_inmutable;
alter table public.entrada_lineas     enable trigger entrada_lineas_inmutable;
alter table public.entradas_mercancia enable trigger entradas_mercancia_no_se_borra;
alter table public.recuentos          enable trigger recuentos_cerrado;
alter table public.inventario_eventos enable trigger inventario_eventos_cerrado;
alter table public.recuento_lineas    enable trigger recuento_lineas_cerrado;
alter table public.insumo_precios     enable trigger insumo_precios_inmutable;
