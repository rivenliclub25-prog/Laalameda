import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Clock3,
  Info,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
} from 'lucide-react';
import { Notice, Switch, focusRing } from '@/plataforma/ui/FormControls';
import {
  fetchPromoStates,
  fetchSegments,
  reorder,
  saveOrder,
  crossesMidnight,
  describeDias,
  describeFranja,
  describeLimite,
  describePeriodo,
  fetchPromotions,
  hhmm,
  updatePromotion,
  type PromoState,
  type SegmentRow,
  type PromotionRow,
} from '@/nucleo/catalogo';
import { iconButton } from '@/areas/gestion/carta/components/promosComun';
import { AjustesJornada } from '@/areas/gestion/carta/components/AjustesJornada';
import { FranjasManager } from '@/areas/gestion/carta/components/Franjas';
import { NuevaPromo } from '@/areas/gestion/carta/components/NuevaPromo';
import { PromoEditor } from '@/areas/gestion/carta/components/PromoEditor';

/** Pestaña "Promos": ajustes de la jornada, franjas y promos (lo que se ve en la web, horario y límites de tickets). */
export function PromosSection() {
  const [promos, setPromos] = useState<PromotionRow[]>([]);
  const [states, setStates] = useState<Map<string, PromoState> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<PromotionRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [segments, setSegments] = useState<SegmentRow[]>([]);

  const refreshStates = useCallback(async () => setStates(await fetchPromoStates()), []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [result, seg] = await Promise.all([fetchPromotions(), fetchSegments(), refreshStates()]);
    setPromos(result.promos);
    setSegments(seg.segments);
    setError(result.error ?? seg.error);
    setLoading(false);
  }, [refreshStates]);

  useEffect(() => {
    load();
  }, [load]);

  const replacePromo = (promo: PromotionRow) => setPromos((prev) => prev.map((p) => (p.id === promo.id ? promo : p)));

  const toggleActiva = async (promo: PromotionRow) => {
    setPendingId(promo.id);
    setToggleError(null);
    replacePromo({ ...promo, activa: !promo.activa });
    const result = await updatePromotion(promo.id, { activa: !promo.activa });
    if (result.promo) {
      replacePromo(result.promo);
      refreshStates();
    } else {
      replacePromo(promo);
      setToggleError(`${promo.nombre}: ${result.error}`);
    }
    setPendingId(null);
  };

  /** Sube o baja una promo (orden en la web). */
  const movePromo = async (index: number, direction: -1 | 1) => {
    const changes = reorder(promos, index, direction, (p) => p.id);
    if (changes.length === 0) return;
    setPromos((prev) =>
      prev
        .map((p) => ({ ...p, orden: changes.find((c) => c.key === p.id)?.orden ?? p.orden }))
        .sort((a, b) => a.orden - b.orden)
    );
    const err = await saveOrder('promotions', changes);
    if (err) {
      setToggleError(err);
      load();
    }
  };

  return (
    <>
      <AjustesJornada />

      {!loading && !error && <FranjasManager segments={segments} onChange={setSegments} />}

      <div className="mt-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-vino">Promos del club</h2>
          <p className="mt-1 text-sm text-carbon/70">
            Enciende las que estén vigentes. Una promo apagada no da tickets y los que ya se dieron no se pueden canjear.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setCreating(true)} className={`btn-vino ${focusRing}`}>
            <Plus size={16} aria-hidden="true" /> Nueva promo
          </button>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className={`btn-outline-vino disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`}
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} aria-hidden="true" /> Actualizar
          </button>
        </div>
      </div>

      {toggleError && (
        <div className="mt-4">
          <Notice kind="error">{toggleError}</Notice>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center gap-3 py-16 text-carbon/60" role="status">
          <Loader2 size={30} className="animate-spin text-vino" aria-hidden="true" />
          Cargando promos…
        </div>
      ) : error ? (
        <div className="mt-4 space-y-4">
          <Notice kind="error">{error}</Notice>
          <button type="button" onClick={load} className={`btn-outline-vino ${focusRing}`}>
            <RefreshCw size={16} aria-hidden="true" /> Reintentar
          </button>
        </div>
      ) : promos.length === 0 ? (
        <div className="mt-4">
          <Notice kind="info">No hay promos en la base de datos. Ejecuta supabase/tickets.sql para crearlas.</Notice>
        </div>
      ) : (
        <ul className="mt-4 grid gap-3 lg:grid-cols-2">
          {promos.map((promo, index) => {
            const ahora = states?.get(promo.id)?.disponible_ahora ?? false;
            const periodo = describePeriodo(promo);
            return (
              <li key={promo.id} className="flex flex-col rounded-r-md border border-piedra/40 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-xl font-semibold leading-tight text-carbon">{promo.nombre}</h3>
                    <p className="mt-0.5 text-xs text-carbon/50">{promo.id}</p>
                    <span
                      className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[0.68rem] font-semibold ${
                        promo.publicada ? 'border-vino/40 bg-vino/10 text-vino' : 'border-carbon/20 bg-carbon/5 text-carbon/55'
                      }`}
                    >
                      {promo.publicada ? 'Publicada en la web' : 'Sin publicar'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs font-semibold text-carbon/70" aria-hidden="true">
                      {promo.activa ? 'Activa' : 'Apagada'}
                    </span>
                    <Switch
                      checked={promo.activa}
                      onChange={() => toggleActiva(promo)}
                      disabled={pendingId === promo.id}
                      label={`${promo.nombre}: ${promo.activa ? 'activa' : 'apagada'}`}
                    />
                  </div>
                </div>

                <div className="mt-2">
                  {promo.activa ? (
                    ahora ? (
                      <span className="inline-flex rounded-full border border-[#2f6b3f]/40 bg-[#2f6b3f]/10 px-2.5 py-0.5 text-[0.72rem] font-semibold text-[#1f4a2b]">
                        Disponible ahora
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full border border-carbon/20 px-2.5 py-0.5 text-[0.72rem] font-semibold text-carbon/60">
                        Fuera de horario
                      </span>
                    )
                  ) : (
                    <span className="inline-flex rounded-full border border-carbon/20 bg-carbon/5 px-2.5 py-0.5 text-[0.72rem] font-semibold text-carbon/55">
                      Apagada: los socios ven «Disponible próximamente»
                    </span>
                  )}
                </div>

                <p className="mt-3 text-sm text-carbon/75">{promo.descuento_texto}</p>

                <dl className="mt-3 space-y-1.5 text-sm text-carbon/80">
                  <div className="flex items-center gap-2">
                    <CalendarDays size={15} className="shrink-0 text-vino" aria-hidden="true" />
                    <dt className="sr-only">Días</dt>
                    <dd>{describeDias(promo.dias_semana)}</dd>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock3 size={15} className="shrink-0 text-vino" aria-hidden="true" />
                    <dt className="sr-only">Franja</dt>
                    <dd>
                      {describeFranja(promo)}
                      {promo.hora_inicio && promo.hora_fin && crossesMidnight(hhmm(promo.hora_inicio), hhmm(promo.hora_fin))
                        ? ' (cruza la medianoche)'
                        : ''}
                    </dd>
                  </div>
                  <div className="flex items-center gap-2">
                    <Repeat size={15} className="shrink-0 text-vino" aria-hidden="true" />
                    <dt className="sr-only">Límite</dt>
                    <dd>{describeLimite(promo)}</dd>
                  </div>
                  {periodo && (
                    <div className="flex items-center gap-2">
                      <Info size={15} className="shrink-0 text-vino" aria-hidden="true" />
                      <dt className="sr-only">Periodo</dt>
                      <dd>{periodo}</dd>
                    </div>
                  )}
                </dl>

                <div className="mt-4 flex items-center justify-end gap-2 border-t border-carbon/10 pt-3">
                  <button type="button" className={iconButton} disabled={index === 0} onClick={() => movePromo(index, -1)} aria-label={`Subir ${promo.nombre}`}>
                    <ArrowUp size={16} />
                  </button>
                  <button type="button" className={iconButton} disabled={index === promos.length - 1} onClick={() => movePromo(index, 1)} aria-label={`Bajar ${promo.nombre}`}>
                    <ArrowDown size={16} />
                  </button>
                  <button type="button" onClick={() => setEditing(promo)} className={`btn-outline-vino ${focusRing}`}>
                    <Pencil size={15} aria-hidden="true" /> Editar
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <NuevaPromo
        open={creating}
        existingIds={promos.map((p) => p.id)}
        onClose={() => setCreating(false)}
        onCreated={(row) => {
          setPromos((prev) => [...prev, row]);
          setCreating(false);
          setEditing(row);
          refreshStates();
        }}
      />

      <PromoEditor
        promo={editing}
        segments={segments}
        onClose={() => setEditing(null)}
        onSaved={(promo) => {
          replacePromo(promo);
          setEditing(null);
          refreshStates();
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------
// Ajustes de la jornada (app_settings)
// ---------------------------------------------------------------------
