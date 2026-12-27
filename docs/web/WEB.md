# Cambios pequeños sin documento propio

Historial de los cambios pequeños de la web, del club y del panel que no tienen documento propio: un botón, un texto, una página sencilla, la barra de anuncio, una gráfica de Informes… Los cambios grandes tienen su documento (`docs/operacion/POS.md`, `docs/gestion/RENTABILIDAD.md`…). Dónde va el código de cada cosa: `ARQUITECTURA.md`, sección 6.

**Cómo se usa:** cada cambio pequeño añade una línea al historial (la más nueva arriba) y una línea en `CONTEXT.MD`.

## Historial

| Fecha | Cambio | Dónde | PR |
|---|---|---|---|
| 2026-12-27 | Carta y promos con el Excel del 27-12: Tortilla 2,00 €, Nestie → Nestea, nuevos Morro, Churro y Donut; promos nuevas para todos (Desayuno dulce, Desayuno Alameda, Caña y pincho, Ronda de 3 copas, Cubos Mahou + chichas, Cubo Estrella) y Previa Alameda para 4 a 16 €; horario: mañanas todos los días hasta las 13:00, el resto desde las 14:00 al cierre | migración `20261227170000_gestion_carta_promos_excel.sql` | |
| 2026-12-26 | «Cubo Mahou» para todos los clientes: el TPV ya no pide el ticket del club | migración `20261226190000_gestion_carta_mahou_sin_ticket.sql` | |
| 2026-12-26 | Promos nuevas para todos los clientes, todos los días: «IPA y pincho» 4,50 €, «Radler + chichas» 3,00 € y «Merienda Alameda» 4,00 € (franja Tarde, sin ticket del club) | migración `20261226180000_gestion_carta_promos_packs.sql` | |
| 2026-12-26 | Promos todos los días, a cualquier hora (salvo las de fecha fija y los cafés de la membresía); las de universitarios y las copas de la Promo universitaria, de jueves a domingo de 18:00 a 23:00 | migración `20261226170000_gestion_carta_promos_horario.sql` | |
| 2026-12-26 | Carta al día con el Excel de costes: copas por nivel (Promo universitaria, Estándar, Premium, Deluxe, Sin alcohol), 70 productos nuevos (copas, Quinto Mahou, tés), precios ajustados (Bombay, Puerto de Indias, Black Label, Gentleman Jack, Glenfiddich, hamburguesas) y ninguna promo «exclusiva» (ocultaba las demás) | migración `20261226150000_gestion_carta_copas_niveles.sql` | |
| 2026-12-01 | Informes, «Ventas por día»: barras por día (⭐ el que más vende, ▼ el que menos; media por jornada o total), barras por semana y comparación con la semana anterior (justa con semanas parciales). **En `staging`, sin publicar** | `areas/gestion/informes` | #72 |
| 2026-12-01 | Informes, «Días y horas» en tramos de 2 horas por día (opción D, elegida por el dueño entre varias maquetas: #63, #65, #66, #68). En producción | `areas/gestion/informes` | #70 |
| 2026-11-30 | Informes: gráfica de días y franjas con comparación de semanas (primera versión, sustituida después por «Días y horas») | `areas/gestion/informes` | #59, #60 |
| 2026-11-29 | Informes: ventas por día, hora y semana (migración `20261129120000_informe_tiempo.sql`) | `areas/gestion/informes` | #40 |
| 2026-11-29 | Café gratis: botón y cabecera más llamativos (taza flotante, «gratis» dorado, botón con destello; con «reducir movimiento» se paran las animaciones). Sin migraciones | `areas/club/cafe-gratis` | #39 |
| 2026-11-28 | Barra de anuncio editable desde Panel → Promos (interruptor, textos, enlace y vista previa), en la cabecera de la portada; nace apagada. Migración `20261128150000_anuncio.sql` | `areas/web/anuncio` | #37 |
| 2026-11-28 | Página del cartel «Café gratis» (`#/cafe-gratis`): el QR impreso lleva a pedir el ticket del café; sin sesión, crea la cuenta o entra con Google y obtiene el ticket solo | `areas/club/cafe-gratis` | #35 |
