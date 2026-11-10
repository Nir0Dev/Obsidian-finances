# Obsidian Finances 2.0

Prototipo de finanzas personales para portfolio. La portada es pública; `/dashboard` y sus subrutas requieren una sesión de Clerk. `/dashboard/accounts` crea y consulta cuentas en Supabase. El resumen general todavía muestra cifras ficticias.

## Stack

- Next.js (App Router), React y TypeScript
- Tailwind CSS
- Clerk para autenticación, vinculado a una aplicación de desarrollo existente
- Supabase PostgreSQL: esquema de cuentas, categorías y movimientos aplicado en el proyecto de desarrollo; las cuentas usan el token normal de Clerk y una clave pública
- Vercel: previsto para una fase posterior

## Ejecutar localmente

Requiere Node.js 20.9 o posterior y npm. La CLI de Clerk guarda las claves de desarrollo en `.env.local`; ese archivo no se versiona. Desde `E:\Proyectos\Obsidian-Finances`:

```bash
npm install
npm run dev
```

Abrí `http://localhost:3000` para la portada. Al entrar en `http://localhost:3000/dashboard` sin sesión, Clerk te lleva a `/sign-in`.

Para usar cuentas reales, configurá personalmente en `.env.local` la URL pública `NEXT_PUBLIC_SUPABASE_URL` del proyecto `noajgkogaqoxzrnegxkl` y su `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` desde **Supabase Dashboard → Project Settings → API Keys**. También funciona la clave pública `NEXT_PUBLIC_SUPABASE_ANON_KEY` heredada. No uses `service_role` ni `sb_secret_` y no pegues claves en el chat. Reiniciá `npm run dev` después de editar el archivo.

`http://localhost:3000/dashboard/accounts` muestra las cuentas del usuario autenticado y permite crear, editar y eliminar las propias. La migración `20261110163700_accounts_wallet.sql` permite guardar billeteras virtuales en el proyecto de desarrollo. El usuario confirmó la persistencia y el aislamiento con dos sesiones reales de Clerk; los detalles están en la guía de Fase 3B.

## Verificaciones

```bash
npm run lint
npm run typecheck
npm run build
npm run test:access
npm run test:accounts
npm run test:supabase-client
npx -y clerk@latest doctor
```

## Estructura

```text
src/
  app/
    page.tsx             # Portada pública
    dashboard/
      layout.tsx         # Navegación del dashboard
      page.tsx           # Resumen ficticio
      loading.tsx        # Espera durante la comprobación de sesión
      accounts/          # Cuentas persistentes y acciones protegidas
    sign-in/             # Acceso con Clerk
    sign-up/             # Registro con Clerk
    globals.css          # Tokens visuales y Tailwind
  components/
    auth-controls.tsx    # Acceso y menú de usuario
    brand.tsx            # Marca compartida
    surface.tsx          # Superficie visual reutilizable
  proxy.ts               # Redirección temprana del dashboard
```

Las rutas `/sign-in` y `/sign-up` son públicas. Además del proxy, el layout, las páginas privadas y cada Server Action de cuentas comprueban la sesión. `.env.example` documenta los nombres de variables sin incluir credenciales.

La estructura SQL original está en [docs/phase-3a.md](docs/phase-3a.md). La [guía de Fase 3B](docs/phase-3b-accounts.md) explica cómo funcionan las cuentas y cómo verificar personalmente la persistencia y el aislamiento entre dos sesiones Clerk. El cliente Supabase usa el token de sesión obtenido por `accessToken`; cada solicitud crea su propio cliente. El formulario nunca envía `user_id`: la base lo obtiene del token y RLS comprueba el propietario. Los saldos `NUMERIC` se leen como texto para no perder precisión en JavaScript. Las escrituras se realizan en Server Actions protegidas y actualizan la página después de cada cambio.

## Comprobación personal de la sesión

1. En una ventana privada, abrí `/dashboard`: debe llevarte a `/sign-in`. La portada, `/sign-in` y `/sign-up` deben seguir abriendo sin sesión.
2. Iniciá sesión con una cuenta de desarrollo propia. Al volver a `/dashboard`, comprobá que aparece el resumen ficticio y el avatar de `UserButton` en la navegación.
3. Abrí el avatar y elegí cerrar sesión. Intentá volver a `/dashboard` con la URL directa y con el botón Atrás: debe pedir ingreso nuevamente. Repetí la prueba con una subruta del dashboard cuando exista.

Las pruebas automáticas cubren solicitudes sin sesión; la interacción real de ingreso, avatar y cierre de sesión requiere esa comprobación en el navegador con una cuenta existente.
