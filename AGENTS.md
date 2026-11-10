<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Obsidian Finances 2.0

- Proyecto Next.js App Router con TypeScript y Tailwind. Usá `src/app` para rutas y `src/components` para piezas visuales compartidas.
- Clerk está vinculado a una aplicación de desarrollo existente. `/dashboard` y sus subrutas son privadas; comprobá la sesión en cada recurso de servidor nuevo. Las migraciones financieras inicial y wallet están aplicadas al proyecto Supabase de desarrollo; las pruebas SQL sintéticas pasaron. El usuario verificó en Fase 3B persistencia y aislamiento con dos sesiones Clerk reales.
- Mantené el diseño oscuro y sobrio. Preferí cambios pequeños y no copies código, configuración o secretos de `Bingx-Dashboard`.
- Antes de un commit, ejecutá `npm run lint`, `npm run typecheck` y `npm run build`.
