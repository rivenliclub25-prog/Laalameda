# Cambios pequeños de la web y del club

Historial de los cambios pequeños que no tienen documento propio: un botón, un texto, una página sencilla, la barra de anuncio… Los cambios grandes tienen su documento (`docs/operacion/POS.md`, `docs/gestion/RENTABILIDAD.md`…). Dónde va el código de cada cosa: `ARQUITECTURA.md`, sección 6.

**Cómo se usa:** cada cambio pequeño añade una línea al historial (la más nueva arriba) y una línea en `CONTEXT.MD`.

## Historial

| Fecha | Cambio | Dónde | PR |
|---|---|---|---|
| 2026-11-29 | Café gratis: botón y cabecera más llamativos (taza flotante, «gratis» dorado, botón con destello; con «reducir movimiento» se paran las animaciones). Sin migraciones | `areas/club/cafe-gratis` | #39 |
| 2026-11-28 | Barra de anuncio editable desde Panel → Promos (interruptor, textos, enlace y vista previa), en la cabecera de la portada; nace apagada. Migración `20261128150000_anuncio.sql` | `areas/web/anuncio` | #37 |
| 2026-11-28 | Página del cartel «Café gratis» (`#/cafe-gratis`): el QR impreso lleva a pedir el ticket del café; sin sesión, crea la cuenta o entra con Google y obtiene el ticket solo | `areas/club/cafe-gratis` | #35 |
