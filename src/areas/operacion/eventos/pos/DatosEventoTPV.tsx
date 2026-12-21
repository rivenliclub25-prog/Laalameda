import { fechaLarga, horaCorta as horaEvento, type EventoTPV } from '@/areas/operacion/eventos/eventos';
import { formatEuros } from '@/plataforma/lib/formato';

// TPV, Eventos (ARQUITECTURA.md, A4c; antes dentro de mesas/MesasPanel.tsx). La pestaña Eventos se lo pasa a CuentaView.

/** Cabecera de la cuenta de un evento (EV3): datos, contacto y lo que incluye el precio cerrado. */
export function DatosEventoTPV({ evento }: { evento: EventoTPV }) {
  return (
    <div className="mt-3 rounded-r-lg border border-vino/25 bg-white p-4 shadow-sm">
      <p className="text-sm text-carbon/75">
        {fechaLarga(evento.fecha)}
        {evento.hora_inicio ? `, ${horaEvento(evento.hora_inicio)}` : ''}
        {evento.personas ? ` · unas ${evento.personas} personas` : ''}
      </p>
      {(evento.contacto_nombre || evento.contacto_telefono || evento.socio_nombre) && (
        <p className="mt-1 text-sm text-carbon/75">
          Contacto: {[evento.contacto_nombre, evento.contacto_telefono].filter(Boolean).join(' · ') || '—'}
          {evento.socio_nombre ? ` · socio: ${evento.socio_nombre}` : ''}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-carbon/60">Incluye (precio cerrado {formatEuros(evento.precio_centimos)})</h3>
      </div>
      {evento.contenido.length === 0 ? (
        <p className="text-sm text-carbon/55">Sin contenido apuntado.</p>
      ) : (
        <ul className="mt-1 grid gap-x-4 text-sm sm:grid-cols-2">
          {evento.contenido.map((c, i) => (
            <li key={i}>
              {c.cantidad} × {c.nombre}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-carbon/60">Lo que pidan fuera de esto es un extra: «Añadir extra», a precio de carta.</p>
      {evento.notas && <p className="mt-2 whitespace-pre-line rounded-r-sm bg-piedra-suave/50 px-3 py-2 text-sm italic text-carbon/75">{evento.notas}</p>}
    </div>
  );
}
