import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Notice, focusRing } from '@/plataforma/ui/FormControls';
import { csvEuros } from '@/plataforma/lib/csv';
import { addDays, formatEuros } from '@/plataforma/lib/formato';
import { downloadTablaCsv } from '@/areas/gestion/informes/informes';
import { DIAS, DIAS_CORTOS, esDemoTiempo, fetchInformeTiempo, type InformeTiempo } from '@/areas/gestion/informes/informeTiempo';
import { Barras, TarjetaVentasPorDia, type Barra, type Metrica, type Vista } from '@/areas/gestion/informes/admin/VentasPorDia';
import { PorHora } from '@/areas/gestion/informes/admin/PorHora';
import {
  cobradoTotal,
  diasDelRango,
  fechaCorta,
  jornadaHoy,
  rangoAnterior,
  semanasDelPeriodo,
  textoRango,
  textoVariacion,
  variacion,
  type Rango,
  type Semana,
} from '@/areas/gestion/informes/admin/ventasDias';

type Resultado = { data: InformeTiempo | null; error: string | null };
type Pedir = (r: Rango) => Promise<Resultado>;

/** Un informe de un rango (null = nada que pedir). Las peticiones se guardan: volver a una semana no repite la llamada. */
function useInforme(pedir: Pedir, rango: Rango | null) {
  const [estado, setEstado] = useState<{ key: string | null; data: InformeTiempo | null; error: string | null }>({ key: null, data: null, error: null });
  const key = rango ? `${rango.ini}_${rango.fin}` : null;
  useEffect(() => {
    if (!key) return;
    let activo = true;
    const [ini, fin] = key.split('_');
    pedir({ ini, fin }).then((r) => activo && setEstado({ key, data: r.data, error: r.error }));
    return () => {
      activo = false;
    };
  }, [key, pedir]);
  if (!key) return { data: null, error: null, loading: false };
  return estado.key === key ? { data: estado.data, error: estado.error, loading: false } : { data: null, error: null, loading: true };
}

/** «Por semanas» comparando: lo cobrado la semana anterior a cada una (los mismos días si es parcial). */
function usePreviasSemanas(pedir: Pedir, semanas: Semana[] | null, datos: InformeTiempo | null) {
  const [previas, setPrevias] = useState<Map<string, number> | null>(null);
  useEffect(() => {
    if (!semanas || !datos) {
      setPrevias(null);
      return;
    }
    let activo = true;
    const cobradoSemana = (lunes: string) => datos.por_semana.find((s) => s.semana === lunes)?.cobrado_centimos ?? 0;
    Promise.all(
      semanas.map(async (s, i) => {
        const anterior = semanas[i - 1];
        // Si las dos semanas están enteras en el periodo, ya está en los datos; si no, se pide.
        if (anterior && !anterior.parcial && !s.parcial) return [s.lunes, cobradoSemana(anterior.lunes)] as const;
        const r = await pedir(rangoAnterior(s));
        return [s.lunes, cobradoTotal(r.data)] as const;
      })
    ).then((pares) => activo && setPrevias(new Map(pares)));
    return () => {
      activo = false;
    };
  }, [pedir, semanas, datos]);
  return previas;
}

/** Marca el que más y el que menos vende (con al menos dos valores). */
function marcar(barras: Barra[], valida: (b: Barra) => boolean) {
  const candidatas = barras.filter((b) => !b.vacia && b.valor > 0 && valida(b));
  if (candidatas.length < 2) return barras;
  const mas = candidatas.reduce((a, b) => (b.valor > a.valor ? b : a));
  const menos = candidatas.reduce((a, b) => (b.valor < a.valor ? b : a));
  return barras.map((b) => (b.key === mas.key ? { ...b, marca: 'mas' as const } : b.key === menos.key && menos.valor < mas.valor ? { ...b, marca: 'menos' as const } : b));
}

/** Panel → Ventas → Informes → «Ventas en el tiempo»: ventas por día (o por semana) y, debajo, sus horas. */
export function VentasTiempo({ desde, hasta, sufijo }: { desde: string; hasta: string; sufijo: string }) {
  const cache = useRef(new Map<string, Promise<Resultado>>());
  const pedir = useCallback<Pedir>(({ ini, fin }) => {
    const k = `${ini}_${fin}`;
    let p = cache.current.get(k);
    if (!p) {
      p = fetchInformeTiempo(ini, fin);
      cache.current.set(k, p);
      p.then((r) => r.error && cache.current.delete(k));
    }
    return p;
  }, []);

  const [vista, setVista] = useState<Vista>('dias');
  const [metrica, setMetrica] = useState<Metrica>('media');
  const [semana, setSemana] = useState<string>('todo');
  const [comparar, setComparar] = useState(false);
  // Estado compartido por las dos cajas: el día que se previsualiza (ratón / teclado) y el que queda fijado.
  const [hover, setHover] = useState<string | null>(null);
  const [fijado, setFijado] = useState<string | null>(null);

  // Si cambia el periodo de arriba, se vuelve a «todo el periodo».
  useEffect(() => {
    setSemana('todo');
    setFijado(null);
  }, [desde, hasta]);

  const periodo = useInforme(pedir, { ini: desde, fin: hasta });
  const datos = periodo.data;
  const semanas = useMemo(() => semanasDelPeriodo(desde, hasta), [desde, hasta]);
  const sem = vista === 'dias' ? (semanas.find((s) => s.lunes === semana) ?? null) : null;
  const semanaQ = useInforme(pedir, sem);

  const compararBloqueado =
    vista === 'dias' && !sem ? 'Elige una semana para comparar.' : vista === 'semanas' && semanas.length === 0 ? 'No hay semanas en el periodo.' : null;
  const compara = comparar && !compararBloqueado;
  const anteriorQ = useInforme(pedir, compara && sem ? rangoAnterior(sem) : null);
  const previasSemanas = usePreviasSemanas(pedir, vista === 'semanas' && compara ? semanas : null, datos);

  const fuente = vista === 'dias' && sem ? semanaQ.data : datos;
  const media = vista === 'dias' && !sem && metrica === 'media';

  // ----- Barras por día -----
  const barrasDias = useMemo<Barra[]>(() => {
    if (!fuente) return [];
    const activos = sem ? diasDelRango(sem) : null;
    const prev = compara ? anteriorQ.data : null;
    const barras = DIAS.map((nombre, i): Barra => {
      const d = i + 1;
      const pd = fuente.por_dia.find((x) => x.dia === d);
      const jornadas = pd?.jornadas ?? 0;
      const cobrado = pd?.cobrado_centimos ?? 0;
      const ventas = pd?.ventas ?? 0;
      const vacia = activos ? !activos.has(d) : jornadas === 0;
      const valor = media ? Math.round(cobrado / Math.max(1, jornadas)) : cobrado;
      const previo = prev && !vacia ? (prev.por_dia.find((x) => x.dia === d)?.cobrado_centimos ?? 0) : null;
      const v = previo === null ? null : variacion(valor, previo);
      return {
        key: `d${d}`,
        etiqueta: DIAS_CORTOS[i],
        nombre: sem ? `${nombre} ${fechaCorta(addDays(sem.lunes, i))}` : nombre,
        valor,
        previo,
        variacion: v,
        vacia,
        detalle: `${media ? 'de media por jornada, ' : ''}en ${ventas} ${ventas === 1 ? 'venta' : 'ventas'}`,
        tooltip: vacia ? (
          <p>
            <strong>{nombre}</strong>: {sem ? 'aún no ha llegado o queda fuera del periodo.' : 'sin jornadas en el periodo.'}
          </p>
        ) : (
          <>
            <p className="font-semibold text-vino">{sem ? `${nombre} ${fechaCorta(addDays(sem.lunes, i))}` : nombre}</p>
            <p>
              {media ? 'Media por jornada' : 'Cobrado'}: <strong>{formatEuros(valor)}</strong>
            </p>
            {media && <p>Total: {formatEuros(cobrado)} en {jornadas} {jornadas === 1 ? 'jornada' : 'jornadas'}</p>}
            {!media && !sem && <p>{jornadas} {jornadas === 1 ? 'jornada' : 'jornadas'}</p>}
            <p>
              {ventas} {ventas === 1 ? 'venta' : 'ventas'}
              {ventas > 0 && ` · ticket medio ${formatEuros(Math.round(cobrado / ventas))}`}
            </p>
            {previo !== null && (
              <p className="mt-1 border-t border-carbon/10 pt-1">
                Semana anterior: {formatEuros(previo)}
                {v && <strong> · {textoVariacion(v)}</strong>}
              </p>
            )}
          </>
        ),
      };
    });
    return marcar(barras, () => true);
  }, [fuente, sem, compara, anteriorQ.data, media]);

  // ----- Barras por semana -----
  const barrasSemanas = useMemo<Barra[]>(() => {
    if (!datos) return [];
    const barras = semanas.map((s): Barra => {
      const ps = datos.por_semana.find((x) => x.semana === s.lunes);
      const valor = ps?.cobrado_centimos ?? 0;
      const ventas = ps?.ventas ?? 0;
      const previo = compara && previasSemanas ? (previasSemanas.get(s.lunes) ?? 0) : null;
      const v = previo === null ? null : variacion(valor, previo);
      return {
        key: `w${s.lunes}`,
        etiqueta: `S${s.numero}${s.parcial ? '*' : ''}`,
        nombre: `Semana ${s.numero}, ${textoRango(s.ini, s.fin)}${s.parcial ? ', parcial' : ''}`,
        valor,
        previo,
        variacion: v,
        detalle: `en ${ventas} ${ventas === 1 ? 'venta' : 'ventas'}`,
        tooltip: (
          <>
            <p className="font-semibold text-vino">
              Semana {s.numero} · {textoRango(s.ini, s.fin)}
            </p>
            {s.parcial && <p className="text-carbon/60">Parcial: {s.dias} {s.dias === 1 ? 'jornada' : 'jornadas'}</p>}
            <p>
              Cobrado: <strong>{formatEuros(valor)}</strong>
            </p>
            <p>
              {ventas} {ventas === 1 ? 'venta' : 'ventas'}
              {ventas > 0 && ` · ticket medio ${formatEuros(Math.round(valor / ventas))}`}
            </p>
            {ps && ps.devuelto_centimos > 0 && <p>Devuelto: {formatEuros(ps.devuelto_centimos)}</p>}
            {ps && <p>Neto: {formatEuros(ps.neto_centimos)}</p>}
            {previo !== null && (
              <p className="mt-1 border-t border-carbon/10 pt-1">
                Semana anterior{s.parcial ? ' (mismos días)' : ''}: {formatEuros(previo)}
                {v && <strong> · {textoVariacion(v)}</strong>}
              </p>
            )}
            <p className="mt-1 text-carbon/55">Toca para ver sus días.</p>
          </>
        ),
      };
    });
    // Las semanas parciales no compiten por «más / menos vende».
    return marcar(barras, (b) => !b.etiqueta.endsWith('*'));
  }, [datos, semanas, compara, previasSemanas]);

  // ----- Día en foco (para «Por hora») -----
  const claveDia = vista === 'dias' ? (hover ?? fijado) : null;
  const diaFoco = claveDia ? Number(claveDia.slice(1)) : null;

  const cambiarVista = (v: Vista) => {
    setVista(v);
    setHover(null);
    if (v === 'semanas') setFijado(null);
  };

  const fijar = (key: string) => {
    if (key.startsWith('w')) {
      // Por semanas: tocar una semana abre sus días.
      setVista('dias');
      setSemana(key.slice(1));
      setHover(null);
      return;
    }
    setFijado((f) => (f === key ? null : key));
  };

  if (periodo.loading && !datos) {
    return (
      <p className="flex items-center justify-center gap-2 py-8 text-sm text-carbon/60" role="status">
        <Loader2 size={18} className="animate-spin text-vino" aria-hidden="true" /> Preparando las ventas en el tiempo…
      </p>
    );
  }
  if (periodo.error) return <Notice kind="error">{periodo.error}</Notice>;
  if (!datos) return null;

  const hoy = jornadaHoy();
  const finPeriodo = hasta > hoy ? hoy : hasta;
  const totalSemana = sem ? cobradoTotal(semanaQ.data) : 0;
  const varSemana = sem && compara && anteriorQ.data ? variacion(totalSemana, cobradoTotal(anteriorQ.data)) : null;
  const ant = sem ? rangoAnterior(sem) : null;

  const chips = (
    <div>
      <div className="-mx-4 overflow-x-auto px-4 pb-1">
        <div role="group" aria-label="Semana" className="flex w-max gap-1.5">
          {[{ key: 'todo', label: 'Todo el periodo', aria: `Todo el periodo, ${textoRango(desde, finPeriodo)}` }, ...semanas.map((s) => ({
            key: s.lunes,
            label: `Semana ${s.numero}${s.parcial ? ' · parcial' : ''}`,
            aria: `Semana ${s.numero}, ${textoRango(s.ini, s.fin)}${s.parcial ? ', parcial' : ''}`,
          }))].map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={semana === c.key}
              aria-label={c.aria}
              onClick={() => {
                setSemana(c.key);
                setHover(null);
              }}
              className={`whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold ${focusRing} ${
                semana === c.key ? 'border-vino bg-vino text-white' : 'border-carbon/20 bg-white text-carbon/75 hover:border-vino'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs text-carbon/60">
        {sem ? (
          <>
            <strong>Semana {sem.numero}</strong>: {textoRango(sem.ini, sem.fin)}
            {sem.parcial ? ` (parcial, ${sem.dias} ${sem.dias === 1 ? 'jornada' : 'jornadas'})` : ''} · {formatEuros(totalSemana)}
            {varSemana && <strong> · {textoVariacion(varSemana)} frente a la anterior</strong>}
          </>
        ) : (
          <>Todo el periodo: {textoRango(desde, finPeriodo)}</>
        )}
      </p>
    </div>
  );

  const nota =
    compara && vista === 'dias' && sem?.parcial && ant ? (
      <p className="rounded-r-sm bg-piedra-suave/60 px-3 py-1.5 text-xs text-carbon/75">
        Semana parcial: se comparan solo los días del {textoRango(sem.ini, sem.fin)} con los mismos de la semana anterior ({textoRango(ant.ini, ant.fin)}).
      </p>
    ) : compara && vista === 'semanas' && semanas.some((s) => s.parcial) ? (
      <p className="rounded-r-sm bg-piedra-suave/60 px-3 py-1.5 text-xs text-carbon/75">
        Las semanas parciales (*) se comparan con los mismos días de la semana anterior.
      </p>
    ) : null;

  const csv = () => {
    if (vista === 'semanas') {
      downloadTablaCsv(
        `informe-semanas-${sufijo}`,
        ['Semana', 'Fechas', 'Parcial', 'Ventas', 'Cobrado (€)', 'Devuelto (€)', 'Neto (€)', ...(compara ? ['Semana anterior (€)', 'Variación'] : [])],
        semanas.map((s) => {
          const ps = datos.por_semana.find((x) => x.semana === s.lunes);
          const b = barrasSemanas.find((x) => x.key === `w${s.lunes}`);
          return [
            s.numero,
            textoRango(s.ini, s.fin),
            s.parcial ? 'Sí' : 'No',
            ps?.ventas ?? 0,
            csvEuros(ps?.cobrado_centimos ?? 0),
            csvEuros(ps?.devuelto_centimos ?? 0),
            csvEuros(ps?.neto_centimos ?? 0),
            ...(compara ? [csvEuros(b?.previo ?? 0), textoVariacion(b?.variacion ?? null)] : []),
          ];
        })
      );
      return;
    }
    downloadTablaCsv(
      `informe-dias-${sem ? `semana-${sem.numero}-` : ''}${sufijo}`,
      ['Día', 'Jornadas', 'Ventas', 'Cobrado (€)', 'Media por jornada (€)', ...(compara ? ['Semana anterior (€)', 'Variación'] : [])],
      DIAS.map((nombre, i) => {
        const pd = fuente?.por_dia.find((x) => x.dia === i + 1);
        const b = barrasDias[i];
        return [
          b?.nombre ?? nombre,
          pd?.jornadas ?? 0,
          pd?.ventas ?? 0,
          csvEuros(pd?.cobrado_centimos ?? 0),
          csvEuros(pd?.jornadas ? Math.round(pd.cobrado_centimos / pd.jornadas) : 0),
          ...(compara ? [csvEuros(b?.previo ?? 0), textoVariacion(b?.variacion ?? null)] : []),
        ];
      })
    );
  };

  const resumen =
    vista === 'semanas'
      ? 'Ventas por semana.'
      : `Por hora: ${diaFoco ? `${DIAS[diaFoco - 1]}${fijado === claveDia ? ' (fijado)' : ''}` : 'todos los días'}.`;

  return (
    <div className="space-y-4">
      {esDemoTiempo() && (
        <p className="rounded-r-sm border border-dashed border-vino/50 bg-vino/5 px-3 py-2 text-xs font-semibold text-vino" role="note">
          DATOS DE EJEMPLO (solo en local y en la web de pruebas, con «&demo=1»): no son ventas reales.
        </p>
      )}
      {/* minmax(0, …): sin él, los chips de semana (más anchos que la pantalla) estiran la columna en el móvil. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:items-start">
        <TarjetaVentasPorDia
          vista={vista}
          onVista={cambiarVista}
          metrica={metrica}
          onMetrica={setMetrica}
          mostrarMetrica={vista === 'dias' && !sem}
          chips={chips}
          comparar={comparar}
          onComparar={setComparar}
          compararBloqueado={compararBloqueado}
          nota={nota}
          resumen={resumen}
          loading={semanaQ.loading || anteriorQ.loading || (vista === 'semanas' && compara && !previasSemanas)}
          error={semanaQ.error ?? anteriorQ.error}
          sinVentas={vista === 'dias' ? !!fuente && cobradoTotal(fuente) === 0 : cobradoTotal(datos) === 0}
          onCsv={csv}
        >
          {vista === 'dias' ? (
            fuente && (
              <Barras
                barras={barrasDias}
                activa={hover ?? fijado}
                fijada={fijado}
                comparar={compara}
                onPrevia={setHover}
                onFijar={fijar}
                etiquetaGrupo="Ventas por día de la semana"
              />
            )
          ) : (
            <Barras
              barras={barrasSemanas}
              activa={hover}
              fijada={null}
              comparar={compara}
              onPrevia={setHover}
              onFijar={fijar}
              etiquetaGrupo="Ventas por semana"
            />
          )}
        </TarjetaVentasPorDia>

        <PorHora
          fuente={fuente}
          previa={vista === 'dias' && compara ? anteriorQ.data : null}
          dia={diaFoco}
          fijado={!!diaFoco && fijado === claveDia}
          media={media}
          contexto={sem ? `Semana ${sem.numero} · ${textoRango(sem.ini, sem.fin)}` : `Todo el periodo · ${textoRango(desde, finPeriodo)}`}
          sufijo={sufijo}
        />
      </div>
    </div>
  );
}
