// La jornada calculada en el ordenador, para cuando no hay red (SIN-CONEXION.md, F3). Es la misma regla
// que _jornada_fecha() en la base de datos: la fecha de Madrid, restando la hora de cierre si es de
// madrugada (con cierre a las 03:00, las 01:30 del día 31 son todavía la jornada del 30).

/** 'HH:MM' o 'HH:MM:SS' → milisegundos desde las 00:00. */
function horaMs(hora: string): number {
  const [h, m = '0', s = '0'] = hora.split(':');
  return ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000;
}

/** Fecha de la jornada ('AAAA-MM-DD') de un momento dado. */
export function jornadaDe(momento: Date, horaCierre: string): string {
  const resta = horaMs(horaCierre) < 12 * 3600 * 1000 ? horaMs(horaCierre) : 0;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(momento.getTime() - resta)
  );
}
