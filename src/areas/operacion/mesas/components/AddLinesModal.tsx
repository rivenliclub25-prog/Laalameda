import { useState, type FormEvent } from 'react';
import { Minus, Plus, Ticket, Trash2 } from 'lucide-react';
import { SubmitButton, focusRing } from '@/plataforma/ui/FormControls';
import { Modal } from '@/plataforma/ui/Modal';
import { ElegirRefresco, ProductPicker, TicketPromoModal, type TicketElegido } from '@/areas/operacion/tpv';
import { nombreConRefresco, useCatalog, type MenuItem, type MenuTab, type RefrescoCopa } from '@/nucleo/catalogo';
import { TIPOS_PROMO, newRequestId, type ItemPedido, type PromoVenta } from '@/areas/operacion/tpv';
import type { LineaMostrada } from '@/areas/operacion/mesas/sinConexion/acciones';
import { formatEuros } from '@/plataforma/lib/formato';

// TPV, Mesas (ARQUITECTURA.md, A4c; antes dentro de MesasPanel.tsx).

// ---------------------------------------------------------------------
// Añadir consumiciones (con notas)
// ---------------------------------------------------------------------

interface Borrador {
  kind: 'producto' | 'promo';
  /** Código del producto o id de la promo. */
  id: string;
  name: string;
  priceCents: number;
  qty: number;
  notas: string;
  tipo?: PromoVenta['tipo'];
  ticket?: TicketElegido;
  /** Copa (INV9): se eligió refresco (refrescoId) o «Sola» (null). */
  pideRefresco?: boolean;
  refrescoId?: number | null;
}

function borradorToItem(d: Borrador): ItemPedido {
  const notas = d.notas.trim() || null;
  return d.kind === 'producto'
    ? { product_id: Number(d.id), cantidad: d.qty, notas, ...(d.pideRefresco ? { refresco_id: d.refrescoId ?? null } : {}) }
    : { promo_id: d.id, cantidad: d.qty, notas, ...(d.ticket ? { ticket_codigo: d.ticket.codigo } : {}) };
}

export function AddLinesModal({
  tabs,
  promos,
  soundOn,
  catalogLoading,
  mesaNombre,
  onClose,
  onConfirm,
}: {
  tabs: MenuTab[];
  promos: PromoVenta[];
  soundOn: boolean;
  catalogLoading: boolean;
  mesaNombre: string;
  onClose: () => void;
  /** mostradas: el nombre, el precio y el tipo que vio el camarero (para trabajar sin red, F4). */
  onConfirm: (items: ItemPedido[], requestId: string, mostradas: LineaMostrada[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Borrador[]>([]);
  const [pidiendoTicket, setPidiendoTicket] = useState<PromoVenta | null>(null);
  /** Copa esperando su refresco (INV9). */
  const [eligiendo, setEligiendo] = useState<MenuItem | null>(null);
  const { catalog } = useCatalog();
  const refrescos = catalog?.refrescos ?? [];
  const [saving, setSaving] = useState(false);
  // El mismo id hasta que se añade: si se reintenta tras un fallo de red, no se duplica.
  const [requestId] = useState(newRequestId);
  const sumBy = (kind: Borrador['kind']) => {
    const map = new Map<string, number>();
    for (const d of draft) if (d.kind === kind) map.set(d.id, (map.get(d.id) ?? 0) + d.qty);
    return map;
  };
  const qtyById = sumBy('producto');
  const promoQty = sumBy('promo');
  const total = draft.reduce((s, d) => s + d.priceCents * d.qty, 0);

  const addLine = (line: Omit<Borrador, 'qty' | 'notas'>) =>
    setDraft((prev) => {
      const found =
        !line.ticket &&
        prev.find(
          (d) => d.kind === line.kind && d.id === line.id && d.notas === '' && !d.ticket && (d.refrescoId ?? null) === (line.refrescoId ?? null)
        );
      if (found) return prev.map((d) => (d === found ? { ...d, qty: Math.min(99, d.qty + 1) } : d));
      return [...prev, { ...line, qty: 1, notas: '' }];
    });

  const add = (item: MenuItem) => {
    if (!item.id || item.priceCents === undefined || item.available === false) return;
    if (item.pideRefresco && refrescos.length > 0) {
      setEligiendo(item);
      return;
    }
    addLine({ kind: 'producto', id: item.id, name: item.name ?? '', priceCents: item.priceCents });
  };

  const addCopa = (item: MenuItem, refresco: RefrescoCopa | null) => {
    setEligiendo(null);
    if (!item.id || item.priceCents === undefined) return;
    addLine({
      kind: 'producto',
      id: item.id,
      name: nombreConRefresco(item.name ?? '', refresco),
      priceCents: item.priceCents + (refresco?.suplementoCents ?? 0),
      pideRefresco: true,
      refrescoId: refresco?.id ?? null,
    });
  };

  // Las promos del club piden antes el ticket del socio; las demás se añaden sin más.
  const addPromo = (p: PromoVenta) => {
    if (p.priceCents === undefined || !p.activa) return;
    if (p.soloClub) setPidiendoTicket(p);
    else addLine({ kind: 'promo', id: p.id, name: p.nombre, priceCents: p.priceCents, tipo: p.tipo });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (draft.length === 0) return;
    setSaving(true);
    const ok = await onConfirm(
      draft.map(borradorToItem),
      requestId,
      draft.map((d) => ({ nombre: d.name, precio_centimos: d.priceCents, tipo_linea: d.kind === 'producto' ? 'producto' : (d.tipo ?? 'pack') }))
    );
    setSaving(false);
    if (!ok) return;
  };

  return (
    <Modal open title={`Añadir a ${mesaNombre}`} onClose={onClose} busy={saving || !!pidiendoTicket || !!eligiendo} maxWidth="760px">
      <ProductPicker
        tabs={tabs}
        loading={catalogLoading}
        qtyById={qtyById}
        onAdd={add}
        idPrefix="mesa-add"
        promos={promos}
        onAddPromo={addPromo}
        promoQty={promoQty}
      />
      {eligiendo && (
        <ElegirRefresco
          producto={eligiendo.name ?? ''}
          precioCents={eligiendo.priceCents}
          refrescos={refrescos}
          onElegir={(r) => addCopa(eligiendo, r)}
          onClose={() => setEligiendo(null)}
        />
      )}
      {pidiendoTicket && (
        <TicketPromoModal
          promo={pidiendoTicket}
          usados={draft.flatMap((d) => (d.ticket ? [d.ticket.codigo] : []))}
          soundOn={soundOn}
          onClose={() => setPidiendoTicket(null)}
          onConfirm={(ticket) => {
            const p = pidiendoTicket;
            setPidiendoTicket(null);
            addLine({ kind: 'promo', id: p.id, name: p.nombre, priceCents: p.priceCents ?? 0, tipo: p.tipo, ticket });
          }}
        />
      )}
      <form onSubmit={handleSubmit} className="mt-5 border-t border-carbon/10 pt-4">
        {draft.length === 0 ? (
          <p className="text-sm text-carbon/55">Toca productos para añadirlos.</p>
        ) : (
          <ul className="space-y-2">
            {draft.map((d, i) => (
              <li key={`${d.kind}-${d.id}-${d.ticket?.codigo ?? i}`} className="rounded-r-sm bg-marfil px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{d.name}</span>
                    {d.kind === 'promo' && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-vino">
                        {TIPOS_PROMO[d.tipo ?? 'pack']}
                        {d.ticket && (
                          <>
                            {' · '}
                            <Ticket size={12} aria-hidden="true" /> {d.ticket.codigo}
                            {d.ticket.socio ? ` · ${d.ticket.socio}` : ''}
                          </>
                        )}
                      </span>
                    )}
                  </span>
                  <button type="button" onClick={() => setDraft((p) => p.flatMap((x, j) => (j !== i ? [x] : x.qty <= 1 ? [] : [{ ...x, qty: x.qty - 1 }])))} aria-label={`Quitar uno de ${d.name}`} className={`flex h-9 w-9 items-center justify-center rounded-full border border-carbon/20 bg-white ${focusRing}`}>
                    {d.qty <= 1 ? <Trash2 size={15} /> : <Minus size={15} />}
                  </button>
                  <span className="w-6 text-center font-bold tabular-nums">{d.qty}</span>
                  <button type="button" disabled={!!d.ticket} onClick={() => setDraft((p) => p.map((x, j) => (j === i ? { ...x, qty: Math.min(99, x.qty + 1) } : x)))} aria-label={`Añadir uno de ${d.name}`} className={`flex h-9 w-9 items-center justify-center rounded-full border border-carbon/20 bg-white ${focusRing}`}>
                    <Plus size={15} />
                  </button>
                </div>
                <label className="sr-only" htmlFor={`nota-${i}`}>Nota para {d.name}</label>
                <input
                  id={`nota-${i}`}
                  value={d.notas}
                  maxLength={200}
                  onChange={(e) => setDraft((p) => p.map((x, j) => (j === i ? { ...x, notas: e.target.value } : x)))}
                  placeholder="Nota (opcional): sin hielo, bien hechas…"
                  className="mt-1.5 w-full rounded-r-sm border border-carbon/20 bg-white px-2.5 py-1.5 text-base outline-none focus:border-vino sm:text-sm"
                />
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <SubmitButton loading={saving} loadingText="Añadiendo…" disabled={draft.length === 0}>
            Añadir a la cuenta{draft.length > 0 ? ` · ${formatEuros(total)}` : ''}
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
