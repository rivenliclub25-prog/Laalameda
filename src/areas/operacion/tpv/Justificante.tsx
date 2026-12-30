import { Printer } from 'lucide-react';
import { focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { siteConfig } from '@/plataforma/lib/sitio';
import { dispositivo } from '@/plataforma/dispositivo';
import { METODOS } from '@/areas/operacion/tpv/pos';
import { formatEuros } from '@/plataforma/lib/formato';
import type { DatosJustificante } from '@/areas/operacion/tpv/justificanteDatos';

/**
 * Justificante de pago para la ticketera de 80 mm (Elines E-36). Al imprimir sale solo este bloque
 * (`.print-area`) en una página de 80 mm × su alto (`.ticket-80` en index.css y printArea()).
 */
export function Justificante({ datos }: { datos: DatosJustificante }) {
  const fecha = new Date(datos.fecha);
  return (
    <div className="print-area ticket-80">
      <div className="text-center">
        <p className="t-titulo">{siteConfig.name}</p>
        <p>{siteConfig.address}</p>
        <p>Tel. {siteConfig.phoneDisplay}</p>
      </div>

      <div className="t-separador" />
      <p className="t-destacado text-center">Justificante de pago</p>
      <div className="mt-1 flex justify-between">
        <span>{datos.referencia ? `Ref. ${datos.referencia} · sin conexión` : `Venta nº ${datos.numero}`}</span>
        <span>{datos.lugar}</span>
      </div>
      <p>
        {fecha.toLocaleDateString('es-ES')} · {fecha.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
      </p>

      <div className="t-separador" />
      <ul className="space-y-1">
        {datos.lineas.map((l, i) => (
          <li key={i}>
            <div className="flex justify-between gap-2">
              <span className="min-w-0">
                {l.cantidad} × {l.nombre}
              </span>
              <span className="shrink-0 tabular-nums">{formatEuros(l.importe)}</span>
            </div>
            {(l.ticket || l.ahorro) && (
              <p className="pl-3 t-pequeno">
                {l.ticket ? `Ticket ${l.ticket}` : ''}
                {l.ticket && l.ahorro ? ' · ' : ''}
                {l.ahorro ? `ahorro ${formatEuros(l.ahorro)}` : ''}
              </p>
            )}
          </li>
        ))}
      </ul>

      <div className="t-separador" />
      {datos.descuentos > 0 && (
        <div className="flex justify-between">
          <span>Ahorro en promos</span>
          <span className="tabular-nums">−{formatEuros(datos.descuentos)}</span>
        </div>
      )}
      <div className="t-total flex justify-between">
        <span>TOTAL</span>
        <span className="tabular-nums">{formatEuros(datos.total)}</span>
      </div>
      <p>Pagado: {METODOS[datos.metodo]}</p>
      {datos.devuelto > 0 && (
        <p className="mt-1">
          Devuelto: {formatEuros(datos.devuelto)} · Neto: {formatEuros(datos.total - datos.devuelto)}
        </p>
      )}

      <div className="t-separador" />
      <p className="text-center t-pequeno">Este justificante no es una factura.</p>
      <p className="text-center t-pequeno">¡Gracias por tu visita!</p>
    </div>
  );
}

/** Ventana con el justificante y el botón de imprimir. */
export function JustificanteModal({ datos, onClose }: { datos: DatosJustificante; onClose: () => void }) {
  return (
    <Modal open title={datos.referencia ? `Justificante · ${datos.referencia}` : `Justificante · venta nº ${datos.numero}`} onClose={onClose} maxWidth="380px">
      <div className="rounded-r-sm border border-carbon/15">
        <Justificante datos={datos} />
      </div>
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={() => dispositivo().impresora.area()} className={`btn-vino flex-1 ${focusRing}`}>
          <Printer size={16} aria-hidden="true" /> Imprimir
        </button>
        <button type="button" onClick={onClose} className={`btn-outline-vino flex-1 ${focusRing}`}>
          Cerrar
        </button>
      </div>
    </Modal>
  );
}
