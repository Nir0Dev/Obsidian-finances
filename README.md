# Obsidian Finances 2.0

Prototipo de finanzas personales para portfolio. La portada es pública; `/dashboard` y sus subrutas requieren una sesión de Clerk. Cuentas, categorías, ingresos y gastos se guardan en Supabase. El resumen general todavía muestra cifras ficticias.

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

`/dashboard/accounts` permite crear, editar y eliminar cuentas propias y muestra el saldo actual calculado. `/dashboard/categories` administra categorías propias; `/dashboard/transactions` registra ingresos y gastos en una cuenta y categoría compatibles. La migración `20261110163700_accounts_wallet.sql` permite billeteras virtuales. El resumen `/dashboard` sigue siendo una demostración con cifras ficticias. La comprobación manual de Fase 3C está en [docs/phase-3c.md](docs/phase-3c.md).

## Verificaciones

```bash
npm run lint
npm run typecheck
npm run build
npm run test:access
npm run test:accounts
npm run test:finance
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
      categories/        # Categorías persistentes y acciones protegidas
      transactions/      # Ingresos y gastos persistentes y acciones protegidas
    sign-in/             # Acceso con Clerk
    sign-up/             # Registro con Clerk
    globals.css          # Tokens visuales y Tailwind
  components/
    auth-controls.tsx    # Acceso y menú de usuario
    brand.tsx            # Marca compartida
    surface.tsx          # Superficie visual reutilizable
  proxy.ts               # Redirección temprana del dashboard
```

Las rutas `/sign-in` y `/sign-up` son públicas. Además del proxy, el layout, las páginas privadas y cada Server Action financiera comprueban la sesión. `.env.example` documenta los nombres de variables sin incluir credenciales.

La estructura SQL original está en [docs/phase-3a.md](docs/phase-3a.md). La [guía de Fase 3B](docs/phase-3b-accounts.md) explica cómo se verificaron las cuentas. El cliente Supabase usa el token de sesión obtenido por `accessToken`; cada solicitud crea su propio cliente. Los formularios no envían `user_id`: la base lo obtiene del token y RLS comprueba el propietario. Los importes `NUMERIC` se leen como texto y se calculan en centavos exactos. No se guarda un saldo duplicado. Las escrituras se realizan en Server Actions protegidas y actualizan las páginas afectadas.

## Comprobación personal de la sesión

1. En una ventana privada, abrí `/dashboard`: debe llevarte a `/sign-in`. La portada, `/sign-in` y `/sign-up` deben seguir abriendo sin sesión.
2. Iniciá sesión con una cuenta de desarrollo propia. Al volver a `/dashboard`, comprobá que aparece el resumen ficticio y el avatar de `UserButton` en la navegación.
3. Abrí el avatar y elegí cerrar sesión. Intentá volver a `/dashboard` con la URL directa y con el botón Atrás: debe pedir ingreso nuevamente. Repetí la prueba con una subruta del dashboard cuando exista.

Las pruebas automáticas cubren solicitudes sin sesión; la interacción real de ingreso, avatar y cierre de sesión requiere esa comprobación en el navegador con una cuenta existente.
