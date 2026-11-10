# Obsidian Finances 2.0

Prototipo de finanzas personales para portfolio. La portada y el dashboard muestran únicamente cifras y movimientos ficticios. Clerk ofrece acceso y controles de usuario; el dashboard continúa como demo pública, sin persistencia ni servicios financieros conectados.

## Stack

- Next.js (App Router), React y TypeScript
- Tailwind CSS
- Clerk para autenticación, vinculado a una aplicación de desarrollo existente
- Supabase PostgreSQL y Vercel: previstos para fases posteriores, sin configurar en esta entrega

## Ejecutar localmente

Requiere Node.js 20.9 o posterior y npm. La CLI de Clerk guarda las claves de desarrollo en `.env.local`; ese archivo no se versiona. Desde `E:\Proyectos\Obsidian-Finances`:

```bash
npm install
npm run dev
```

Abrí `http://localhost:3000` para la portada y `http://localhost:3000/dashboard` para la demo.

## Verificaciones

```bash
npm run lint
npm run typecheck
npm run build
```

## Estructura

```text
src/
  app/
    page.tsx             # Portada pública
    dashboard/
      layout.tsx         # Navegación del dashboard
      page.tsx           # Resumen ficticio
    sign-in/             # Acceso con Clerk
    sign-up/             # Registro con Clerk
    globals.css          # Tokens visuales y Tailwind
  components/
    auth-controls.tsx    # Acceso y menú de usuario
    brand.tsx            # Marca compartida
    surface.tsx          # Superficie visual reutilizable
  proxy.ts               # Integración de Clerk con Next.js
```

Las rutas `/sign-in` y `/sign-up` usan los componentes de Clerk. `.env.example` documenta los nombres de variables sin incluir credenciales.
