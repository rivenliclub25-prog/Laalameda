import { descargarExcel } from '@/plataforma/lib/xlsxEscribir';
import { enlacesTemporales } from '@/areas/gestion/gastos/api';
import { faltaPorRepartir } from '@/areas/gestion/gastos/logica';
import { DOCUMENTOS, ESTADOS, METODOS_PAGO, ORIGENES, ZONAS, type Gasto } from '@/areas/gestion/gastos/types';

/** Días que valen los enlaces a las fotos del Excel (para la gestoría). */
export const DIAS_ENLACE = 7;

const fechaEs = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/**
 * Excel para la gestoría (GASTOS.md §6): una hoja con un gasto por fila y otra con las líneas.
 * Lleva el enlace a cada foto, válido {@link DIAS_ENLACE} días. Datos reales: el archivo no se sube al repositorio.
 */
export async function exportarGastosExcel(gastos: Gasto[], desde: string, hasta: string, nombresTipo: Record<string, string>) {
  const rutas = gastos.flatMap((g) => g.archivos.map((a) => a.ruta));
  const enlaces = await enlacesTemporales(rutas, DIAS_ENLACE * 24 * 3600);
  const periodo = `Periodo: ${fechaEs(desde)} – ${fechaEs(hasta)}. Enlaces a las fotos válidos ${DIAS_ENLACE} días (hasta el ${new Date(Date.now() + DIAS_ENLACE * 86_400_000).toLocaleDateString('es-ES')}).`;

  descargarExcel(`gastos-la-alameda-${desde}-${hasta}.xlsx`, [
    {
      nombre: 'Gastos',
      notas: [periodo],
      columnas: [
        { titulo: 'Fecha', ancho: 11 },
        { titulo: 'Documento', ancho: 15 },
        { titulo: 'Nº', ancho: 14 },
        { titulo: 'Proveedor / quién cobra / persona', ancho: 28 },
        { titulo: 'CIF / NIF', ancho: 12 },
        { titulo: 'Concepto', ancho: 24 },
        { titulo: 'Total', formato: 'eur', ancho: 11 },
        { titulo: 'IVA', formato: 'eur', ancho: 10 },
        { titulo: 'Método', ancho: 18 },
        { titulo: 'Pagado', ancho: 11 },
        { titulo: 'Origen', ancho: 10 },
        { titulo: 'Estado', ancho: 12 },
        { titulo: 'Por repartir', formato: 'eur', ancho: 11 },
        { titulo: 'Categorías', ancho: 30 },
        { titulo: 'Registrado por', ancho: 16 },
        { titulo: 'Mes de la nómina', ancho: 12 },
        { titulo: 'Notas', ancho: 24 },
        { titulo: 'Motivo de anulación', ancho: 20 },
        { titulo: 'Fotos', ancho: 60 },
      ],
      filas: gastos.map((g) => [
        fechaEs(g.fecha),
        DOCUMENTOS[g.documento],
        g.numero ?? '',
        g.proveedor,
        g.proveedor_documento ?? '',
        g.concepto ?? '',
        g.total_centimos / 100,
        g.iva_centimos === null ? null : g.iva_centimos / 100,
        METODOS_PAGO[g.metodo_pago],
        fechaEs(g.pagado_at),
        ORIGENES[g.origen],
        ESTADOS[g.estado],
        g.estado === 'por_repartir' ? faltaPorRepartir(g) / 100 : null,
        g.lineas.map((l) => l.categoria).join(', '),
        g.creado_por_nombre ?? '',
        g.nomina_mes ? g.nomina_mes.slice(0, 7).split('-').reverse().join('/') : '',
        g.notas ?? '',
        g.motivo_anulacion ?? '',
        g.archivos.map((a) => enlaces[a.ruta] ?? a.ruta).join(' \n'),
      ]),
    },
    {
      nombre: 'Líneas',
      notas: [periodo],
      columnas: [
        { titulo: 'Fecha', ancho: 11 },
        { titulo: 'Proveedor', ancho: 28 },
        { titulo: 'Tipo', ancho: 20 },
        { titulo: 'Categoría', ancho: 22 },
        { titulo: 'Fijo o variable', ancho: 14 },
        { titulo: 'Zona', ancho: 10 },
        { titulo: 'Descripción', ancho: 26 },
        { titulo: 'Importe', formato: 'eur', ancho: 11 },
        { titulo: 'Origen', ancho: 10 },
        { titulo: 'Estado del gasto', ancho: 14 },
      ],
      filas: gastos.flatMap((g) =>
        g.lineas.map((l) => [
          fechaEs(g.fecha),
          g.proveedor,
          nombresTipo[l.tipo_id] ?? l.tipo_id,
          l.categoria,
          l.fijo ? 'Fijo' : 'Variable',
          ZONAS[l.zona],
          l.descripcion ?? '',
          l.importe_centimos === null ? null : l.importe_centimos / 100,
          ORIGENES[g.origen],
          ESTADOS[g.estado],
        ])
      ),
    },
  ]);
}
