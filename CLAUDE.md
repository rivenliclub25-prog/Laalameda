# Instrucciones para la IA (Claude Code)

Web y sistema de hostelería del bar La Alameda (Salamanca): web pública, club de clientes, TPV, caja, eventos y rentabilidad. React + Vite + TypeScript + Supabase. Lo usa un equipo pequeño que trabaja con IA, así que estas reglas valen para todos.

## Antes de nada

1. Lee `CONTEXT.MD` (estado del proyecto y forma de trabajar) y `ARQUITECTURA.md` (cómo se organiza el código).
2. Según la tarea, lee el documento de su área (tabla «Documentos» de `README.md`): `docs/operacion/`, `docs/gestion/`, `docs/club/`, `docs/web/`, `docs/equipo/`.
3. **Propón un plan y espera la aprobación antes de programar.** Responde en español.

## Dónde va el código

- Mira la sección 6 de `ARQUITECTURA.md`, «Dónde va cada cosa», **antes de crear cualquier archivo**, y di en el plan en qué área y módulo va.
- Estructura: `src/plataforma/` (base técnica), `src/nucleo/catalogo/` (carta, promos, ingredientes, recetas), `src/areas/{web,club,operacion,gestion}/<módulo>/`, `src/panel/`. **No existen** `src/components/`, `src/lib/` ni `src/pages/`: no los vuelvas a crear.
- Entre módulos, **solo por su puerta** (`@/areas/club/tickets`, nunca `@/areas/club/tickets/admin/…`). Respeta las reglas de dependencia de la sección 4.
- Un módulo grande nuevo (inventario, gastos, comandas…) lleva su carpeta, su documento en `docs/<área>/` y migraciones con el área en el nombre (`…_gestion_inventario_….sql`). Un cambio pequeño, una línea en `docs/web/WEB.md` (o el documento de su área) y en `CONTEXT.MD`.
- Antes de dar algo por terminado: `npm run typecheck`, `npm run lint` y `npm run build`. **`lint` vigila la arquitectura**: si falla por `no-restricted-imports`, el import está en el sitio equivocado; no se desactiva la regla.

## Base de datos

- La estructura vive en `supabase/migrations/`. **Nunca se pega SQL a mano**, y menos en producción.
- **Las migraciones ya aplicadas no se editan.** Cada cambio es una migración nueva que quita los permisos por defecto a `anon` y `authenticated` y da solo los que hacen falta. Se añade antes de quitar.
- `supabase/legacy/pos-limpieza-pruebas.sql` está **bloqueado**: no se ejecuta nunca.

## Seguridad y producción

- **Producción es intocable** desde aquí: no se piden ni se usan sus claves. La clave `service_role` / secreta nunca va en el código, en `.env` ni en secretos.
- `.env` no se sube a git (en local apunta a PRUEBAS).
- **El repositorio es público:** los costes, márgenes y ventas reales del bar no van al repositorio (`docs/gestion/RENTABILIDAD.md`, R-D13).

## Ramas y publicación

- **Nunca push a `main`.** Rama de trabajo → PR a `staging` → prueba en la web de PRUEBAS → PR a `main` → lo aprueba el dueño. Detalle en `docs/equipo/ENTORNOS.md`.
- Hay una decisión pendiente sobre si se publica `staging` entero o cada rama por separado (E-D21 en `ENTORNOS.md`): pregunta antes de publicar si hay trabajo de otra persona en `staging`.
- Publicar en producción, mejor con el bar cerrado: después hay que recargar el TPV.
- Al terminar una fase, actualiza su documento y `CONTEXT.MD`.
