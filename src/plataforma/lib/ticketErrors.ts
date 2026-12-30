import type { PostgrestError } from '@supabase/supabase-js';

/** Códigos que devuelven las funciones de supabase/tickets.sql, traducidos para el socio y el camarero. */
const messages: Record<string, string> = {
  NO_AUTENTICADO: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  NO_ES_ADMIN: 'Esta acción es solo para administradores.',
  // Rentabilidad (20261118120000_costes_insumos.sql)
  IMPORTACION_VACIA: 'El archivo no tiene ingredientes que importar.',
  IMPORTACION_DEMASIADO_GRANDE: 'El archivo tiene demasiadas filas (máximo 2.000).',
  HISTORICO_INMUTABLE: 'El histórico de precios no se puede modificar.',
  RECETA_INVALIDA: 'La receta no es válida.',
  RECETA_DEMASIADO_LARGA: 'Una receta puede tener como máximo 50 ingredientes.',
  INSUMO_NO_EXISTE: 'Uno de los ingredientes ya no existe. Recarga la página.',
  INSUMO_REPETIDO: 'Hay un ingrediente repetido en la receta.',
  MERMA_INVALIDA: 'La merma va de 0 a 99 %.',
  NOTA_DEMASIADO_LARGA: 'La nota es demasiado larga (máximo 200 caracteres).',
  // Eventos (20261124120000_eventos.sql)
  EVENTO_DATOS_INVALIDOS: 'Los datos del evento no son válidos.',
  EVENTO_NOMBRE: 'Escribe el nombre del evento (máximo 120 caracteres).',
  EVENTO_FECHA: 'La fecha o la hora del evento no son válidas.',
  EVENTO_PERSONAS: 'El número de personas no es válido.',
  EVENTO_PRECIO: 'Escribe el precio cerrado del evento.',
  EVENTO_SOCIO_NO_EXISTE: 'Ese socio no existe.',
  EVENTO_ITEM_INVALIDO: 'Revisa el contenido: cada fila es un producto de la carta o un concepto, con cantidad de 1 a 9999.',
  EVENTO_PLAZO_INVALIDO: 'Revisa los plazos: cada uno con nombre e importe mayor que 0.',
  EVENTO_SIN_PLAZOS: 'Añade al menos un plazo de pago.',
  EVENTO_PLAZOS_NO_SUMAN: 'Los plazos tienen que sumar el precio cerrado.',
  EVENTO_NO_EXISTE: 'Ese evento no existe.',
  EVENTO_NO_EDITABLE: 'Este evento ya no se puede cambiar (está realizado o cancelado).',
  EVENTO_CANCELADO: 'Este evento está cancelado.',
  EVENTO_PLAZO_COBRADO: 'Ese plazo ya está cobrado: no se puede cambiar ni quitar.',
  EVENTO_PRECIO_MENOR_QUE_COBRADO: 'El precio no puede bajar de lo ya cobrado (si hace falta, haz una devolución).',
  EVENTO_DESDE_PANEL: 'Los plazos de un evento se cambian o cancelan desde Panel → Eventos.',
  PERIODO_INVALIDO: 'Elige un periodo válido (como mucho 400 días).',
  EMPAREJAMIENTOS_INVALIDOS: 'El emparejamiento con la carta no es válido. Vuelve a elegir el archivo.',
  NO_ES_CAMARERO: 'Solo el personal del bar puede canjear tickets.',
  PROMO_NO_EXISTE: 'Esta promo ya no existe.',
  PROMO_NO_CLUB: 'Esta promo no necesita ticket: pídela directamente en la barra.',
  PROMO_INACTIVA: 'Esta promo no está activa ahora mismo.',
  PROMO_FUERA_DE_HORARIO: 'Esta promo no está disponible a esta hora. Mira su horario en la tarjeta.',
  LIMITE_USOS: 'Ya has disfrutado esta promo todas las veces permitidas. ¡Te esperamos la próxima!',
  TICKET_YA_DISPONIBLE: 'Ya tienes un ticket de esta promo listo para usar.',
  TICKET_NO_EXISTE: 'No encontramos ningún ticket con ese código.',
  TICKET_YA_CANJEADO: 'Este ticket ya se ha canjeado.',
  TICKET_CADUCADO: 'Este ticket ha caducado.',
  TICKET_ANULADO: 'Este ticket está anulado.',
  TICKET_PROPIO: 'No puedes canjear un ticket tuyo.',
  TICKET_NO_VALIDO: 'Este ticket no es válido.',
  TICKET_NO_DISPONIBLE: 'Este ticket ya no está disponible.',
  TICKET_NO_CANJEADO: 'Este ticket no está canjeado.',
  MOTIVO_OBLIGATORIO: 'Indica un motivo.',
  IMPORTE_INVALIDO: 'El importe no es válido.',
  USUARIO_NO_EXISTE: 'Ese usuario no existe.',
  // POS (pos.sql)
  SOLICITUD_INVALIDA: 'No se ha podido enviar la venta. Inténtalo de nuevo.',
  METODO_INVALIDO: 'Elige cómo ha pagado: efectivo, tarjeta u otro.',
  VENTA_VACIA: 'Añade al menos un producto.',
  CANTIDAD_INVALIDA: 'Hay una cantidad no válida (de 1 a 99 por producto).',
  PRODUCTO_NO_EXISTE: 'Un producto ya no está en la carta. Recarga la página',
  PRODUCTO_AGOTADO: 'Hay un producto agotado',
  PRODUCTO_SIN_PRECIO: 'Un producto no tiene precio en la carta',
  VENTA_INMUTABLE: 'Las ventas cobradas no se pueden modificar.',
  // POS: mesas (pos-mesas.sql)
  MESA_NO_EXISTE: 'Esa mesa no existe.',
  MESA_INACTIVA: 'Esa mesa está desactivada.',
  MESA_OCUPADA: 'Esa mesa ya tiene una cuenta abierta.',
  CUENTA_NO_EXISTE: 'Esa cuenta no existe.',
  // TPV sin conexión (docs/operacion/SIN-CONEXION.md, F2)
  OPERACION_INVALIDA: 'La operación guardada sin conexión no es válida.',
  OPERACION_NO_EXISTE: 'Esa operación ya está revisada o no existe.',
  PROMO_CLUB_SIN_CONEXION: 'Las promos del club necesitan Internet para comprobar el ticket.',
  CUENTA_YA_COBRADA: 'Esas líneas ya estaban cobradas.',
  CUENTA_CERRADA: 'Esa cuenta ya está cerrada (cobrada o cancelada). Actualiza la pantalla.',
  CUENTA_VACIA: 'La cuenta no tiene nada que cobrar.',
  CUENTA_CON_SERVIDAS: 'Hay consumiciones servidas: anúlalas con su motivo o cobra la cuenta.',
  PEDIDOS_PENDIENTES: 'Hay pedidos pendientes de aceptar.',
  LINEA_NO_EXISTE: 'Esa línea ya no existe.',
  LINEA_YA_ANULADA: 'Esa línea ya estaba anulada.',
  // Pago por separado (20261110150000_pago_por_separado.sql)
  LINEA_YA_PAGADA: 'Eso ya está pagado. Si hay que devolverlo, hazlo desde Panel → Ventas.',
  LINEA_NO_COBRABLE: 'Eso no se puede cobrar todavía (está pendiente o anulado). Actualiza la pantalla.',
  LINEA_REPETIDA: 'Hay una línea repetida en el pago.',
  NOTAS_DEMASIADO_LARGAS: 'La nota es demasiado larga (máximo 200 caracteres).',
  VENTA_NO_EXISTE: 'Esa venta no existe.',
  IMPORTE_SUPERA_VENTA: 'No se puede devolver más de lo que queda por devolver.',
  // Pedido desde la mesa (pos-pedidos.sql)
  RONDAS_PENDIENTES_MAX: 'Ya tienes 2 rondas esperando al camarero. Cuando las acepte, podrás pedir más.',
  RONDA_DEMASIADO_GRANDE: 'Una ronda puede tener como máximo 20 unidades. Divide el pedido en dos.',
  // Promos y tickets en las ventas (pos-promos.sql)
  PROMO_SIN_PRECIO: 'Esta promo no tiene precio: ponle uno en Panel → Promos antes de venderla.',
  PROMO_CLUB_DE_UNA_EN_UNA: 'Las promos del club van de una en una: cada una lleva su ticket.',
  TICKET_OBLIGATORIO: 'Esta promo es del club: escanea o escribe el ticket del socio.',
  TICKET_OTRA_PROMO: 'Este ticket es de otra promo',
  TICKET_EN_PEDIDO: 'Este ticket está en un pedido pendiente desde la mesa. Acepta o rechaza esa ronda.',
  // Cierre de jornada e informes (pos-informes.sql)
  MESAS_ABIERTAS: 'Hay mesas con la cuenta abierta (cóbralas o cancélalas antes de cerrar)',
  JORNADA_INVALIDA: 'Esa jornada no se puede cerrar todavía.',
  RANGO_INVALIDO: 'Revisa las fechas: «desde» debe ir antes que «hasta» (máximo 400 días).',
  CIERRE_INMUTABLE: 'Los cierres de jornada no se pueden modificar.',
  // Caja (20261201120000_operacion_caja_apertura.sql, docs/operacion/CAJA.md)
  CAJA_NO_ABIERTA: 'La caja de hoy no está abierta: inicia la caja con el efectivo que hay antes de vender.',
  CAJA_YA_ABIERTA: 'La caja de hoy ya está abierta.',
  CAJA_NOTA_OBLIGATORIA: 'El efectivo no coincide con el fondo que se dejó en el último cierre: explica la diferencia en la nota.',
  CAJA_DESGLOSE_INVALIDO: 'El recuento por billetes y monedas no es válido. Vuelve a contarlo.',
  CAJA_FONDO_INVALIDO: 'El fondo para mañana no puede ser mayor que el efectivo contado.',
  CAJA_INMUTABLE: 'Las aperturas de caja no se pueden modificar: un admin puede corregirlas.',
  EFECTIVO_CONTADO_OBLIGATORIO: 'Cuenta el efectivo de la caja y escríbelo para cerrar.',
  // Caja C2 (20261202160000_operacion_caja_movimientos.sql)
  CAJA_GASTO_CON_FOTO: 'Para pagar un gasto con la caja usa «Pagar un gasto»: lleva la foto de la factura.',
  // Gastos (20261202150000_gestion_gastos.sql, docs/gestion/GASTOS.md)
  // Gastos G2a (20261231130000_gestion_gastos_numero_factura.sql, 20261231140000_gestion_gastos_factura_rapida.sql)
  GASTO_SIN_NUMERO: 'Escribe el número de la factura (en un ticket del súper, el número del ticket).',
  GASTO_SIN_PRODUCTO: 'Escribe qué es cada línea (el producto).',
  INVENTARIO_SOLO_MERCANCIA: 'Solo la mercancía (comida y bebida) se suma al inventario.',
  // Inventario (20261221120000_gestion_inventario_base.sql, docs/gestion/INVENTARIO.md)
  INVENTARIO_SIN_CONTROL: 'Este ingrediente no tiene «Controlar stock» encendido (se enciende en Panel → Inventario → Ajustes).',
  INVENTARIO_INGREDIENTE: 'Ese ingrediente ya no existe. Recarga la página.',
  INVENTARIO_CANTIDAD: 'Escribe una cantidad mayor que 0.',
  INVENTARIO_MOTIVO: 'Elige el motivo.',
  INVENTARIO_PRODUCTO: 'Ese producto no resta stock: no tiene receta con ingredientes que tengan «Controlar stock». Usa «Por ingrediente».',
  INVENTARIO_NOTA_OBLIGATORIA: 'Con «Otro», escribe qué ha pasado.',
  INVENTARIO_TEXTO_LARGO: 'El texto es demasiado largo.',
  INVENTARIO_FECHA: 'La hora no puede ser futura ni de hace más de 90 días.',
  INVENTARIO_SIN_LINEAS: 'Añade al menos un ingrediente.',
  INVENTARIO_DEMASIADAS_LINEAS: 'Demasiadas líneas (máximo 100).',
  INVENTARIO_LINEA_REPETIDA: 'Hay un ingrediente repetido: júntalo en una sola línea.',
  INVENTARIO_SOLICITUD: 'Falta el identificador de la operación. Recarga la página.',
  INVENTARIO_AJUSTES: 'Ajustes no válidos. Recarga la página.',
  INVENTARIO_IVA: 'El IVA por defecto tiene que ser 0, 4, 5, 10 o 21 %.',
  INVENTARIO_MOVIMIENTO: 'Ese movimiento ya no existe. Recarga la página.',
  INVENTARIO_NO_ANULABLE: 'Este movimiento no se puede anular desde aquí.',
  INVENTARIO_YA_ANULADO: 'Ese movimiento ya estaba anulado.',
  INVENTARIO_INMUTABLE: 'Los movimientos de stock no se cambian ni se borran: se anulan.',
  INVENTARIO_RECUENTO: 'Ese recuento ya no existe. Recarga la página.',
  INVENTARIO_RECUENTO_ABIERTO: 'Ya hay un recuento en marcha o por revisar: cuenta en ese o espera a que el admin lo cierre.',
  INVENTARIO_RECUENTO_VACIO: 'No hay ningún ingrediente con «Controlar stock» en lo elegido.',
  INVENTARIO_RECUENTO_NO_ABIERTO: 'Este recuento ya no está abierto (lo han terminado, confirmado o descartado). Recarga la página.',
  INVENTARIO_RECUENTO_NO_PENDIENTE: 'Solo se confirma un recuento terminado: primero hay que acabar de contar.',
  INVENTARIO_EVENTO: 'Ese evento ya no existe. Recarga la página.',
  INVENTARIO_EVENTO_ESTADO: 'Solo se apunta un evento confirmado o realizado (no uno en borrador o cancelado).',
  INVENTARIO_EVENTO_APUNTADO: 'Este evento ya está apuntado. Para corregirlo, anula el apunte y vuelve a apuntarlo.',
  INVENTARIO_EVENTO_FIN: 'La hora de fin no puede ser antes del inicio del evento ni en el futuro.',
  INVENTARIO_EVENTO_VACIO: 'Con esto no resta nada del stock. Si no se sirvió nada que se controle, marca «Sin consumo de stock».',
  INVENTARIO_EVENTO_PRODUCTO: 'Uno de los productos ya no existe. Recarga la página.',
  INVENTARIO_EVENTO_DATOS: 'Datos no válidos. Recarga la página.',
  INVENTARIO_FACTURA: 'Esa factura ya no existe o no es de mercancía. Recarga la página.',
  INVENTARIO_FACTURA_ANULADA: 'Esa factura está anulada: no se le puede apuntar mercancía.',
  INVENTARIO_OTRA_ENTREGA: 'Esta factura ya tiene una entrada. Confirma que es otra entrega.',
  INVENTARIO_IMPORTE: 'revisa el importe (mayor que 0).',
  INVENTARIO_SIN_IVA: 'el importe lleva IVA pero no se sabe cuál: ponle el IVA por defecto en Inventario → Ajustes, o escribe el importe sin IVA.',
  INVENTARIO_ENTRADA: 'Esa entrada ya no existe. Recarga la página.',
  INVENTARIO_SIN_CAMBIOS: 'Es la misma cantidad que ya tiene: no hay nada que corregir.',
  INVENTARIO_RECUENTO_INCOMPLETO: 'Faltan ingredientes por contar (pon 0 si no queda nada).',
  GASTO_SIN_FOTO: 'Falta la foto del justificante (o no se terminó de subir). Vuelve a hacerla.',
  GASTO_DOCUMENTO: 'Elige qué es: factura o cuenta de cobro.',
  GASTO_FECHA: 'La fecha no es válida (no puede ser futura ni de hace más de dos años).',
  GASTO_IVA: 'El IVA no puede ser mayor que el total.',
  GASTO_METODO: 'Elige cómo se pagó.',
  GASTO_CAJA_POR_TPV: 'Para pagar con el efectivo de la caja, elige «Efectivo de la caja» como forma de pago.',
  GASTO_CAJA_FECHA: 'Con el efectivo de la caja, la fecha del gasto tiene que ser la de hoy (sale de la caja abierta).',
  GASTO_RESPALDO_CAJA: 'Un gasto del Respaldo no puede pagarse con el efectivo de la caja.',
  GASTO_SOLO_ADMIN: 'Personal y Respaldo solo los registra un administrador.',
  GASTO_MERCANCIA_RESPALDO: 'La mercancía (comida y bebida) siempre la paga el bar, nunca el Respaldo.',
  GASTO_LINEAS_NO_SUMAN: 'Las líneas tienen que sumar exactamente el total.',
  GASTO_SIN_LINEAS: 'Elige al menos una categoría.',
  GASTO_SIN_CATEGORIA: 'Elige en qué se ha gastado (al menos una categoría).',
  GASTO_DEMASIADAS_LINEAS: 'Demasiadas líneas (máximo 30).',
  GASTO_DEMASIADOS_ARCHIVOS: 'Como mucho 5 fotos o PDF por gasto.',
  GASTO_CATEGORIA_NO_EXISTE: 'Una categoría ya no existe. Recarga la página.',
  GASTO_CATEGORIA_REPETIDA: 'Esa categoría ya existe (o está repetida).',
  GASTO_CATEGORIA_NOMBRE: 'Escribe el nombre de la categoría (máximo 60 caracteres) y elige su tipo.',
  GASTO_ZONA_OBLIGATORIA: 'Elige la zona (barra, cocina o general)',
  GASTO_DESCRIPCION_LARGA: 'La descripción es demasiado larga (máximo 200 caracteres).',
  GASTO_PROVEEDOR: 'Escribe el proveedor o quién cobra (máximo 120 caracteres).',
  GASTO_PROVEEDOR_REPETIDO: 'Ya hay un proveedor con ese nombre.',
  GASTO_NUMERO: 'El número de factura es demasiado largo (máximo 60 caracteres).',
  GASTO_CONCEPTO: 'El concepto es demasiado largo (máximo 300 caracteres).',
  GASTO_REPETIDO: 'Ya hay un gasto de ese proveedor con la misma fecha y el mismo total.',
  GASTO_NO_EXISTE: 'Ese gasto no existe.',
  GASTO_ANULADO: 'Ese gasto está anulado.',
  GASTO_YA_PAGADO: 'Ese gasto ya está pagado.',
  GASTO_CAJA_IMPORTE: 'El total de un gasto pagado con la caja no se cambia: anúlalo y, si hace falta, mete la diferencia en la caja desde el TPV.',
  GASTO_NO_SE_BORRA: 'Los gastos no se borran: se anulan con motivo.',
  // Personal y nóminas (20261203120000_gestion_gastos_personal.sql)
  PERSONAL_NOMBRE: 'Escribe el nombre (máximo 120 caracteres).',
  PERSONAL_ZONA: 'Elige la zona: barra o cocina.',
  PERSONAL_FORMA_PAGO: 'Elige si cobra al mes o por hora.',
  PERSONAL_REPETIDO: 'Ya hay una persona con ese nombre en el personal.',
  PERSONAL_NO_EXISTE: 'Esa persona no está en el personal. Recarga la página.',
  PERSONAL_DE_BAJA: 'Esa persona está de baja: vuelve a darla de alta para registrar su nómina.',
  NOMINA_MES: 'Elige el mes trabajado (no puede ser futuro ni de hace más de dos años).',
  NOMINA_HORAS: 'Escribe las horas trabajadas (por ejemplo 42 o 42,5).',
  NOMINA_NOTA_OBLIGATORIA: 'El importe no coincide con el calculado: explica el ajuste en la nota (extras, días sin trabajar…).',
  NOMINA_REPETIDA: 'Ya hay una nómina de esa persona para ese mes.',
  NOMINA_NO_SE_CONVIERTE: 'Un recibo de nómina no se puede cambiar a factura o cuenta de cobro.',
  TICKET_EN_VENTA: 'Este ticket se usó en el TPV: anula su línea en la cuenta (vuelve solo a disponible) o, si ya se cobró, haz una devolución.',
  // Membresías (20261204120000_club_membresias.sql, docs/club/MEMBRESIAS.md)
  SIN_MEMBRESIA: 'No tienes una membresía activa. Puedes hacerte socio en la barra.',
  MEMBRESIA_CADUCADA: 'Tu membresía ya no está vigente: renuévala en la barra. Terminó el',
  BONO_AGOTADO: 'Ya has gastado todas las consumiciones de tu bono.',
  FUERA_DE_DIA: 'El café de socio es de lunes a viernes.',
  FUERA_DE_HORA: 'Ahora no es horario del café de socio',
  YA_CANJEADO_HOY: 'Ya has tomado tu café de socio hoy. ¡Te esperamos mañana!',
  MEMBRESIA_SIN_SOCIO: 'Asigna antes el socio a la cuenta (botón «Socio») para cobrar la membresía.',
  MEMBRESIA_SOLAPADA: 'Este socio ya tiene una membresía en esas fechas, vigente hasta',
  MEMBRESIA_NO_EXISTE: 'Esa membresía no existe o ya está cancelada.',
  PLAN_NO_EXISTE: 'Ese plan de membresía no existe o está desactivado.',
  SOCIO_NO_EXISTE: 'Ese socio no existe.',
  FECHA_INVALIDA: 'La fecha no es válida.',
  // Refrescos de las copas (INV9: 20261231150000_nucleo_catalogo_refrescos.sql y 20261231160000_operacion_tpv_refresco_copa.sql)
  REFRESCO_NO_ADMITIDO: 'Este producto no se sirve con refresco. Recarga el TPV.',
  REFRESCO_NO_EXISTE: 'Ese refresco ya no está en la lista. Recarga el TPV y elígelo otra vez.',
  REFRESCO_LISTA: 'La lista de refrescos no es válida. Recarga la página.',
  REFRESCO_NOMBRE: 'Escribe el nombre de cada refresco (máximo 40 letras).',
  REFRESCO_INGREDIENTE: 'El ingrediente de ese refresco no vale: tiene que estar activo y contarse por unidades (lata o botella).',
  REFRESCO_REPETIDO: 'Ese ingrediente ya está en la lista de refrescos.',
  REFRESCO_SUPLEMENTO: 'El suplemento tiene que estar entre 0 y 10 €.',
};

/** Errores donde el detalle es la promo o el ticket: se pone delante («Pack Partido»: …). */
const detailFirst = new Set([
  'INVENTARIO_SIN_CONTROL',
  'INVENTARIO_SOLO_MERCANCIA',
  'INVENTARIO_PRODUCTO',
  'INVENTARIO_CANTIDAD',
  'INVENTARIO_LINEA_REPETIDA',
  'INVENTARIO_IMPORTE',
  'INVENTARIO_SIN_IVA',
  'LINEA_YA_PAGADA',
  'LINEA_NO_COBRABLE',
  'PROMO_INACTIVA',
  'PROMO_FUERA_DE_HORARIO',
  'PROMO_SIN_PRECIO',
  'PROMO_CLUB_DE_UNA_EN_UNA',
  'LIMITE_USOS',
  'TICKET_OBLIGATORIO',
  'TICKET_YA_DISPONIBLE',
  'TICKET_NO_EXISTE',
  'TICKET_YA_CANJEADO',
  'TICKET_CADUCADO',
  'TICKET_ANULADO',
  'TICKET_PROPIO',
  'TICKET_NO_VALIDO',
  'TICKET_EN_PEDIDO',
  'MEMBRESIA_SIN_SOCIO',
  'REFRESCO_NO_ADMITIDO',
  'REFRESCO_NO_EXISTE',
  'REFRESCO_INGREDIENTE',
  'REFRESCO_REPETIDO',
  'REFRESCO_SUPLEMENTO',
]);

const fallback = 'Algo ha salido mal. Inténtalo de nuevo en unos minutos.';

/** Extrae el código estable (p. ej. "LIMITE_USOS") de un error de Supabase. */
export function ticketErrorCode(error: PostgrestError | null): string | null {
  const code = error?.message?.trim();
  return code && code in messages ? code : null;
}

export function translateTicketCode(code: string | null | undefined): string {
  return (code && messages[code]) || fallback;
}

export function translateTicketError(error: PostgrestError): string {
  console.error('[club] Error de tickets:', error);
  const code = ticketErrorCode(error);
  let text = code ? messages[code] : fallback;
  // Algunos errores traen el nombre del producto (p. ej. PRODUCTO_AGOTADO → "Patatas"), de la promo o el ticket.
  if (code && error.details && detailFirst.has(code)) text = `«${error.details}»: ${text}`;
  else if (code && error.details) text = `${text.replace(/\.$/, '')}: ${error.details}.`;
  else if (code && !text.endsWith('.')) text += '.';
  if (!code && /fetch|network/i.test(error.message)) {
    text = 'No hemos podido conectar. Revisa tu conexión a internet.';
  }
  if (import.meta.env.DEV && !code) {
    text += ` [${error.code ?? '-'} · ${error.message}]`;
  }
  return text;
}

/** Errores de tablas (no de RPC): las restricciones de la base de datos, en español. */
export function dbError(error: PostgrestError): string {
  if (error.code === '23514') {
    console.error('[club] Restricción de la base de datos:', error);
    return 'Revisa los datos: el fin debe ser posterior al inicio, la franja necesita hora de inicio y de fin, y el límite debe ser mayor que 0.';
  }
  if (error.code === '42501') return 'Tu cuenta no tiene permisos para hacer este cambio.';
  return translateTicketError(error);
}
