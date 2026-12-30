import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, Download, RefreshCw } from 'lucide-react';
import { Modal } from '@/plataforma/ui/Modal';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { formatEuros } from '@/plataforma/lib/formato';
import { dispositivo, useEnLinea, useEstadoCola, type Operacion } from '@/plataforma/dispositivo';
import { translateTicketCode } from '@/plataforma/lib/ticketErrors';

// Indicador de conexión y lista de pendientes del TPV (docs/operacion/SIN-CONEXION.md §10, F3).

const TIPOS: Record<Operacion['tipo'], string> = {
  abrir_caja: 'Iniciar caja',
  venta_rapida: 'Venta rápida',
  abrir_cuenta: 'Abrir cuenta',
  anadir: 'Añadir a la cuenta',
  anular: 'Anular línea',
  servir: 'Servir',
  cuenta_impresa: 'Imprimir cuenta',
  cobrar: 'Cobrar cuenta',
};

const AVISOS: Record<string, string> = {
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

const hora = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** «En línea», «Sin conexión · 3 por enviar», «Sincronizando…» o «1 por revisar». Al tocarlo, la lista. */
export function IndicadorConexion({ className = '' }: { className?: string }) {
  const enLinea = useEnLinea();
  const cola = useEstadoCola();
  const [abierto, setAbierto] = useState(false);

  let texto = 'En línea';
  let tono = 'border-carbon/20 text-carbon/70';
  let Icono = CheckCircle2;
  if (cola.porRevisar > 0) {
    texto = `${cola.porRevisar} por revisar`;
    tono = 'border-[#a86b00] bg-[#fff4dd] text-[#7a4e00]';
    Icono = AlertTriangle;
  }
  if (cola.sincronizando) {
    texto = 'Sincronizando…';
    tono = 'border-vino/40 text-vino';
    Icono = RefreshCw;
  } else if (!enLinea) {
    texto = cola.pendientes > 0 ? `Sin conexión · ${cola.pendientes} por enviar` : 'Sin conexión';
    tono = 'border-[#9b2c2c] bg-[#fdecec] text-[#9b2c2c]';
    Icono = CloudOff;
  } else if (cola.pendientes > 0) {
    texto = `${cola.pendientes} por enviar`;
    tono = 'border-vino/40 text-vino';
    Icono = RefreshCw;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className={`flex h-12 shrink-0 items-center gap-2 rounded-full border bg-white px-4 text-sm font-semibold ${tono} ${focusRing} ${className}`}
        aria-live="polite"
      >
        <Icono size={18} aria-hidden="true" className={cola.sincronizando ? 'animate-spin' : ''} />
        <span>{texto}</span>
      </button>
      {abierto && <Pendientes onClose={() => setAbierto(false)} />}
    </>
  );
}

function Pendientes({ onClose }: { onClose: () => void }) {
  const cola = useEstadoCola();
  const enLinea = useEnLinea();
  const [ops, setOps] = useState<Operacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    dispositivo()
      .cola.lista()
      .then((l) => vivo && setOps(l.slice(0, 100)))
      .catch(() => vivo && setError('No se puede leer la cola de este ordenador.'));
    return () => {
      vivo = false;
    };
  }, [cola]);

  const exportar = async () => {
    const json = await dispositivo().cola.exportar();
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `tpv-operaciones-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal open title="Operaciones de este ordenador" onClose={onClose} maxWidth="560px">
      <p className="text-sm text-carbon/75">
        {enLinea ? 'Conectado.' : 'Sin conexión.'} {cola.pendientes > 0 ? `${cola.pendientes} por enviar: se envían solas, en orden.` : 'No hay nada por enviar.'}
      </p>
      {cola.persistente === false && (
        <div className="mt-3">
          <Notice kind="error">
            El navegador no garantiza guardar la cola si se queda sin espacio. Abre el TPV desde la app instalada.
          </Notice>
        </div>
      )}
      {cola.error && cola.pendientes > 0 && <p className="mt-2 text-sm text-[#9b2c2c]">Último error: {cola.error}</p>}
      {error && <p className="mt-2 text-sm text-[#9b2c2c]">{error}</p>}

      <ul className="mt-4 max-h-[50vh] space-y-2 overflow-y-auto">
        {ops?.length === 0 && <li className="text-sm text-carbon/60">Todavía no hay operaciones guardadas.</li>}
        {ops?.map((o) => {
          const total = (o.mostrado as { total_centimos?: number }).total_centimos;
          const avisos = o.respuesta?.avisos ?? [];
          return (
            <li key={o.id} className="rounded-r-sm border border-carbon/15 px-3 py-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-semibold">
                  {o.referencia} · {TIPOS[o.tipo]}
                  {typeof total === 'number' ? ` · ${formatEuros(total)}` : ''}
                </span>
                <Estado op={o} />
              </div>
              <p className="text-xs text-carbon/60">{hora(o.hecha_at)}</p>
              {o.estado === 'pendiente' && o.ultimo_error && <p className="text-xs text-[#9b2c2c]">{o.ultimo_error}</p>}
              {(o.estado === 'por_revisar' || o.estado === 'error') && (
                <p className="text-xs text-[#7a4e00]">
                  {o.respuesta?.motivo ? translateTicketCode(o.respuesta.motivo.split(/[\s:]/)[0]) : o.ultimo_error} El encargado lo revisa.
                </p>
              )}
              {avisos.length > 0 && <p className="text-xs text-[#7a4e00]">{avisos.map((a) => AVISOS[a] ?? a).join(' · ')}</p>}
              {o.respuesta && 'numero' in ((o.respuesta.resultado as object) ?? {}) && (
                <p className="text-xs text-carbon/60">Venta nº {(o.respuesta.resultado as { numero: number }).numero}</p>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => dispositivo().cola.reintentar()}
          disabled={cola.pendientes === 0}
          className={`inline-flex min-h-12 items-center gap-2 rounded-r-sm bg-vino px-4 font-semibold text-white disabled:opacity-40 ${focusRing}`}
        >
          <RefreshCw size={18} aria-hidden="true" /> Reintentar ahora
        </button>
        <button type="button" onClick={exportar} className={`inline-flex min-h-12 items-center gap-2 rounded-r-sm border border-carbon/25 px-4 font-semibold ${focusRing}`}>
          <Download size={18} aria-hidden="true" /> Exportar copia
        </button>
        {cola.porRevisar > 0 && (
          <button
            type="button"
            onClick={() => void dispositivo().cola.marcarVistas()}
            className={`inline-flex min-h-12 items-center gap-2 rounded-r-sm border border-carbon/25 px-4 font-semibold ${focusRing}`}
          >
            Entendido
          </button>
        )}
      </div>
    </Modal>
  );
}

function Estado({ op }: { op: Operacion }) {
  const [texto, clase] =
    op.estado === 'pendiente'
      ? ['Por enviar', 'text-vino']
      : op.estado === 'aplicada'
        ? [op.respuesta?.avisos.length ? 'Enviada · con avisos' : 'Enviada', 'text-[#2f6b3f]']
        : op.estado === 'por_revisar'
          ? ['Por revisar', 'text-[#7a4e00]']
          : ['Rechazada', 'text-[#9b2c2c]'];
  return <span className={`shrink-0 text-xs font-semibold ${clase}`}>{texto}</span>;
}
