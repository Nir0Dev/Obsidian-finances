# Obsidian Finances 2.0

Prototipo de finanzas personales para portfolio. La portada es pública; `/dashboard` y sus subrutas requieren una sesión de Clerk. El dashboard muestra únicamente cifras y movimientos ficticios, sin persistencia ni servicios financieros conectados.

## Stack

- Next.js (App Router), React y TypeScript
- Tailwind CSS
- Clerk para autenticación, vinculado a una aplicación de desarrollo existente
- Supabase PostgreSQL: cliente con token Clerk y migración SQL preparados en Fase 3A; la migración aún no se aplicó
- Vercel: previsto para una fase posterior

## Ejecutar localmente

Requiere Node.js 20.9 o posterior y npm. La CLI de Clerk guarda las claves de desarrollo en `.env.local`; ese archivo no se versiona. Desde `E:\Proyectos\Obsidian-Finances`:

```bash
npm install
npm run dev
```

Abrí `http://localhost:3000` para la portada. Al entrar en `http://localhost:3000/dashboard` sin sesión, Clerk te lleva a `/sign-in`.

## Verificaciones

```bash
npm run lint
npm run typecheck
npm run build
npm run test:access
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
    sign-in/             # Acceso con Clerk
    sign-up/             # Registro con Clerk
    globals.css          # Tokens visuales y Tailwind
  components/
    auth-controls.tsx    # Acceso y menú de usuario
    brand.tsx            # Marca compartida
    surface.tsx          # Superficie visual reutilizable
  proxy.ts               # Redirección temprana del dashboard
```

Las rutas `/sign-in` y `/sign-up` son públicas. Además del proxy, el layout y la página del dashboard comprueban la sesión en el servidor; cualquier futuro Route Handler o Server Action con datos sensibles deberá comprobarla por sí mismo. `.env.example` documenta los nombres de variables sin incluir credenciales.

La estructura SQL, sus pruebas locales pendientes y los controles antes de migrar están en [docs/phase-3a.md](docs/phase-3a.md). El cliente de Supabase aún no se usa para mostrar ni guardar datos del dashboard.

## Comprobación personal de la sesión

1. En una ventana privada, abrí `/dashboard`: debe llevarte a `/sign-in`. La portada, `/sign-in` y `/sign-up` deben seguir abriendo sin sesión.
2. Iniciá sesión con una cuenta de desarrollo propia. Al volver a `/dashboard`, comprobá que aparece el resumen ficticio y el avatar de `UserButton` en la navegación.
3. Abrí el avatar y elegí cerrar sesión. Intentá volver a `/dashboard` con la URL directa y con el botón Atrás: debe pedir ingreso nuevamente. Repetí la prueba con una subruta del dashboard cuando exista.

Las pruebas automáticas cubren solicitudes sin sesión; la interacción real de ingreso, avatar y cierre de sesión requiere esa comprobación en el navegador con una cuenta existente.
