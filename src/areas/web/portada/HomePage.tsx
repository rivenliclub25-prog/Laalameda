import { useEffect, useState } from 'react';
import { Skyline } from '@/plataforma/ui/Skyline';
import { Watermark } from '@/plataforma/ui/Watermark';
import { Navbar, Footer } from '@/areas/web/marco';
import { MenuSection, PromotionsSection } from '@/areas/web/carta';
import { ReserveModal } from '@/areas/web/reservas';
import { Hero } from '@/areas/web/portada/Hero';
import { Evolution } from '@/areas/web/portada/Evolution';
import { Experience } from '@/areas/web/portada/Experience';
import { Terraza } from '@/areas/web/portada/Terraza';
import { Gallery } from '@/areas/web/portada/Gallery';
import { Reviews } from '@/areas/web/portada/Reviews';
import { Location } from '@/areas/web/portada/Location';
import { ClubSection } from '@/areas/web/portada/ClubSection';

/** La portada (#/). La carga el router (ARQUITECTURA.md, A3a; antes dentro de App.tsx). */
export function HomePage({ anchor }: { anchor: string | null }) {
  const [reserveOpen, setReserveOpen] = useState(false);

  // Al volver a la home desde otra página con un enlace tipo "#carta", baja hasta esa sección.
  useEffect(() => {
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
    // Solo al montar: dentro de la home las anclas funcionan solas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <svg className="hidden" aria-hidden="true">
        <defs>
          <symbol id="salamanca-skyline" viewBox="0 0 600 320">
            <Skyline />
          </symbol>
        </defs>
      </svg>

      <Watermark />

      <Navbar />

      <main className="relative z-[1]">
        <Hero />

        <PromotionsSection />

        <ClubSection />

        <Evolution />

        <Experience />

        <MenuSection />

        <Terraza />

        <Gallery />

        <Reviews />

        <Location onReserve={() => setReserveOpen(true)} />
      </main>

      <Footer />

      <ReserveModal open={reserveOpen} onClose={() => setReserveOpen(false)} />
    </>
  );
}
