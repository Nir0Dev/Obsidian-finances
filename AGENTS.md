<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## TestSprite local

- Cuando el usuario pida correr pruebas con TestSprite, levantar la versión actual de la aplicación en esta PC, en localhost, y usar la CLI de TestSprite con su túnel integrado. No desplegar a Vercel ni publicar la app o el puerto para ejecutar las pruebas.
- Ejecutar todos los casos que el usuario solicite. Si no especifica casos, correr los casos guardados pertinentes al cambio y los adicionales necesarios para verificarlo; para una validación general, correr la suite guardada completa.
- Antes de iniciar, verificar que la app responde en localhost y que el proyecto y el entorno de la CLI apuntan a esa instancia. Usar usuarios temporales y datos de prueba; para casos que escriben o borran datos, usar una base aislada por defecto y no usar la base real sin autorización explícita para esa corrida.
- Al terminar, informar aprobados, fallidos y bloqueados por separado. Si falla el servidor o el túnel, no contar los casos bloqueados como fallos funcionales ni como aprobados. Cerrar el túnel y detener únicamente el servidor iniciado para las pruebas.
