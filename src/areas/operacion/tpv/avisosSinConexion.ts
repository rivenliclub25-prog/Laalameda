// Textos de los avisos que deja la base de datos en lo que llega sin conexión (SIN-CONEXION.md §7).
// Los usan «Pendientes» en el TPV y «Por revisar» en el panel.
export const AVISOS: Record<string, string> = {
  precio_distinto: 'El precio era distinto en la carta',
  producto_no_disponible: 'Producto agotado o inactivo al llegar',
  hora_sospechosa: 'Hora del ordenador sospechosa',
  despues_del_cierre: 'Llegó después del cierre de la jornada',
  sin_caja: 'Esa jornada no tenía caja iniciada',
  caja_ya_iniciada: 'La caja ya estaba iniciada',
  mesa_ya_abierta: 'La mesa ya estaba abierta',
  quedan_lineas_sin_cobrar: 'Quedan líneas sin cobrar en la cuenta',
  lineas_no_cobradas: 'Alguna línea no se pudo cobrar',
};

/** Qué hizo la operación, en palabras del camarero. */
export const TIPOS_OPERACION: Record<string, string> = {
  abrir_caja: 'Iniciar caja',
  venta_rapida: 'Venta rápida',
  abrir_cuenta: 'Abrir cuenta',
  anadir: 'Añadir a la cuenta',
  anular: 'Anular línea',
  servir: 'Servir',
  cuenta_impresa: 'Cuenta entregada',
  cobrar: 'Cobrar cuenta',
};
