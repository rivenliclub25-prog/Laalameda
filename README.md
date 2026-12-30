# La Alameda

Web de La Alameda, construida con React, TypeScript y Vite.

## Publicación en GitHub Pages

El proyecto ya está en el repositorio `rivenliclub25-prog/Laalameda`. El despliegue está configurado en `.github/workflows/deploy.yml`, pero GitHub Pages debe habilitarse una vez en la configuración del repositorio:

1. Abre **Settings → Pages** en el repositorio.
2. En **Build and deployment → Source**, selecciona **GitHub Actions**.
3. En **Actions**, vuelve a ejecutar el flujo fallido **Deploy to GitHub Pages**, o sube un nuevo cambio a `main`.
4. Cuando termine correctamente, la web estará en `https://rivenliclub25-prog.github.io/Laalameda/`.

La compilación ajusta la ruta base del repositorio para que también funcionen las imágenes y los enlaces de la página de QR. GitHub Pages ofrece alojamiento estático. Los datos del club de clientes se guardan en Supabase.

## Club de clientes (Supabase)

El club (registro, perfil y panel de administración en `#/admin`) usa Supabase. Necesita dos variables con la URL del proyecto y la clave pública *anon*:

- **En local**: copia `.env.example` como `.env` y rellénalo con el Supabase de **PRUEBAS**. El archivo `.env` no se sube a git. Si pones la URL de producción, la web no arranca (es a propósito, `ENTORNOS.md`).
- **En GitHub Pages**: en **Settings → Secrets and variables → Actions** están los secretos `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` de PRODUCCIÓN. El workflow los usa al compilar con `VITE_APP_ENV=produccion`.

Si faltan, la web funciona igual y el club aparece como "disponible muy pronto". La clave `service_role` no debe ponerse nunca ni en el código ni en los secretos.

**La estructura de la base de datos está en `supabase/migrations/`** y se aplica con la CLI de Supabase desde GitHub (`ENTORNOS.md`, fase E1). **Nunca se pega SQL a mano en producción.** Los `.sql` que se usaban antes están en `supabase/legacy/` solo como historia (con el orden en que se aplicaron). Para hacer admin a alguien, cambia su `role` a `admin` en **Table Editor → profiles**. Las promos se encienden y los camareros se marcan desde el **Panel del club** (`#/admin`).

### Inicio de sesión con Google

Ya está configurado (2026-10-28). Si hubiera que rehacerlo:

1. **Google Cloud Console** (proyecto «La Alameda»):
   - Pantalla de consentimiento: app externa «La Alameda», **publicada** («En producción»), sin logo (con logo Google pide verificación).
   - Dominios autorizados: `supabase.co` y `rivenliclub25-prog.github.io`. Permisos: `email`, `profile` y `openid`.
   - Cliente OAuth de tipo **Aplicación web**. Orígenes: `https://rivenliclub25-prog.github.io` y `http://localhost:5173`. URI de redirección: `https://<proyecto>.supabase.co/auth/v1/callback`.
2. **Supabase → Authentication → Providers → Google**: activarlo y pegar el Client ID y el Client Secret. **El secreto solo va ahí**: nunca en el código, `.env` ni GitHub.
3. **Supabase → Authentication → URL Configuration**: las Redirect URLs de la web y de `localhost` (las mismas que para los correos).
4. Ejecutar `supabase/google-auth.sql`.

Quien entra con Google por primera vez ve «Un último paso» (aceptar la privacidad y elegir si quiere emails). Si el email ya tenía cuenta con contraseña, Supabase la une y entra en la misma. El botón se apaga con `googleEnabled = false` en `src/areas/club/cuenta/auth.ts`.

## Documentos

| Documento | De qué trata |
|---|---|
| `CONTEXT.MD` | Estado del proyecto y forma de trabajar (léelo primero) |
| `CLAUDE.md` | Reglas que lee la IA (Claude Code) al empezar cada sesión |
| `ARQUITECTURA.md` | Cómo se organiza el código y dónde va cada cosa |
| `docs/operacion/POS.md` | TPV, mesas, pedidos desde la mesa, caja |
| `docs/operacion/EVENTOS.md` | Eventos con precio cerrado |
| `docs/operacion/SIN-CONEXION.md` | TPV sin conexión: app instalable, cola local y sincronización |
| `docs/gestion/RENTABILIDAD.md` | Costes, recetas y márgenes |
| `docs/gestion/GASTOS.md` | Gastos con foto (facturas y cuentas de cobro), categorías, zonas, Respaldo y nóminas |
| `docs/club/TICKETS.md` | Tickets de promos del club |
| `docs/club/MEMBRESIAS.md` | Membresías: café diario de socio (Membresía Oficina) |
| `docs/web/WEB.md` | Historial de cambios pequeños de la web y del club |
| `docs/equipo/ENTORNOS.md` | PRUEBAS y PRODUCCIÓN, ramas, migraciones, publicar |
| `docs/equipo/COPIAS.md` | Copias de seguridad |
| `docs/equipo/GUIA-EDICION.md` | Cómo editar textos e imágenes de la web |

Cuando un comentario del código cita un documento por su nombre (por ejemplo «`ENTORNOS.md`, fase E5»), está en la carpeta de esta tabla.

## Entornos y copias de seguridad

- **`docs/equipo/ENTORNOS.md`** (empieza por su «Guía rápida para el equipo»): separación de PRUEBAS y PRODUCCIÓN. Desde la fase E2, el `.env` local apunta siempre a PRUEBAS (`hrhhkzajweggpnupytms`): lo que hagas en local no toca los datos reales. Arriba sale la franja «LOCAL · base de datos de PRUEBAS».
- **`docs/equipo/COPIAS.md`**: copias de seguridad nocturnas de producción, cómo comprobarlas y cómo restaurarlas (solo en PRUEBAS).

## Empezar a trabajar desde otro ordenador

Guía para un colaborador nuevo. Antes de nada, lee `CONTEXT.MD` (estado del proyecto y forma de trabajar) y `ARQUITECTURA.md` (dónde va el código), y, según la tarea, el documento de su área (tabla «Documentos» de arriba).

### 1. Lo que necesitas

- **Git** y **Node.js 20 o superior** (versión LTS).
- **Acceso al repositorio**: el dueño te invita en GitHub (**Settings → Collaborators**) y aceptas la invitación que llega por correo.
- **La clave anon del Supabase de PRUEBAS** (`VITE_SUPABASE_ANON_KEY`): pídesela al dueño **por privado**. La URL ya viene en `.env.example`. Nunca se usan en local las claves de producción, ni la clave `service_role` / secret.

### 2. Descargar y arrancar el proyecto

```sh
git clone https://github.com/rivenliclub25-prog/Laalameda.git
cd Laalameda
npm ci
```

Crea el archivo `.env` a partir del ejemplo (en Windows con PowerShell: `Copy-Item .env.example .env`; en Mac o Linux: `cp .env.example .env`) y pega la clave anon de PRUEBAS. **El archivo `.env` no se sube nunca a git** (está en `.gitignore`).

```sh
npm run dev
```

Abre `http://localhost:5173`. Para probar el club o el TPV, entra con los usuarios de prueba (`admin@prueba.test`, `camarero@prueba.test`, `socio1@prueba.test`, `socio2@prueba.test`; la contraseña te la da el dueño) o regístrate con tu email en PRUEBAS.

### 3. Forma de trabajar

1. **Cada vez que empieces**, trae lo último:

   ```sh
   git switch staging
   git pull
   ```

2. **Cada tarea en su propia rama**, creada desde `staging`:

   ```sh
   git switch -c nombre-de-la-tarea
   ```

3. **Antes de subir**, comprueba que todo compila:

   ```sh
   npm run typecheck
   npm run lint
   npm run build
   ```

4. **Guarda y sube tu rama**:

   ```sh
   git add -A
   git commit -m "Qué has cambiado"
   git push -u origin nombre-de-la-tarea
   ```

5. **Probar en la web de pruebas:** en GitHub abre un PR de tu rama a **`staging`**. Al mezclarlo, las migraciones se aplican solas a PRUEBAS y se publica la web de pruebas. Pruébalo ahí.
6. **Publicar en la web real:** PR de `staging` a **`main`** (deben pasar «Typecheck, lint y build» y «Migraciones»; mira en «Qué cambiaría en producción» qué migraciones se aplicarán). Al mezclarlo, en **Actions** el despliegue espera a que el dueño lo apruebe (**Review deployments → Approve and deploy**). Nunca se sube nada directamente a `main`.

**Importante:**

- **En local trabajas contra PRUEBAS** (`hrhhkzajweggpnupytms`), con datos inventados: se puede romper sin miedo. Si pones la URL de producción en el `.env`, la web no arranca. Los datos de producción no se tocan nunca para probar.
- **Cambios en la base de datos**: siempre una **migración nueva** en `supabase/migrations/` (las ya aplicadas no se modifican, y cada una quita los permisos por defecto a `anon` y `authenticated`). Nunca se pega SQL a mano. Detalles en `ENTORNOS.md` → «Guía rápida para el equipo».
- **La carta y los precios se editan en el Panel → Carta y Panel → Promos.** El antiguo Excel de precios y su script se retiraron (`ENTORNOS.md`, E0).
- Si los dos tocáis la misma rama, haced `git pull` antes de empezar y antes de subir.

## Desarrollar localmente

```sh
npm ci
npm run dev
```

Validar y compilar:

```sh
npm run typecheck
npm run lint
npm run build
```

## Códigos QR

Después de publicar, abre `https://rivenliclub25-prog.github.io/Laalameda/#qr`. Selecciona el destino y descarga el código SVG o imprímelo. Así los QR apuntan a la web pública y no a una vista previa local.
