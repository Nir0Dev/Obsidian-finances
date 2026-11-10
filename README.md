# Obsidian Finances 2.0

Prototipo público de finanzas personales para portfolio. La portada y el dashboard muestran únicamente cifras y movimientos ficticios; no hay autenticación, persistencia ni servicios financieros conectados.

## Stack

- Next.js (App Router), React y TypeScript
- Tailwind CSS
- Clerk, Supabase PostgreSQL y Vercel: previstos para fases posteriores, sin configurar en esta entrega

## Ejecutar localmente

Requiere Node.js y npm. Desde `E:\Proyectos\Obsidian-Finances`:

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
    globals.css          # Tokens visuales y Tailwind
  components/
    brand.tsx            # Marca compartida
    surface.tsx          # Superficie visual reutilizable
```

`.env.example` documenta las variables previstas para Clerk y Supabase. Esta fase no requiere un `.env.local`.
