<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Obsidian Finances 2.0

- Proyecto Next.js App Router con TypeScript y Tailwind. Usá `src/app` para rutas y `src/components` para piezas visuales compartidas.
- Clerk está integrado para acceso con una aplicación de desarrollo existente. El dashboard sigue siendo una demo pública con datos ficticios. No agregues Supabase, datos reales ni otras integraciones sin una tarea que lo pida.
- Mantené el diseño oscuro y sobrio. Preferí cambios pequeños y no copies código, configuración o secretos de `Bingx-Dashboard`.
- Antes de un commit, ejecutá `npm run lint`, `npm run typecheck` y `npm run build`.
