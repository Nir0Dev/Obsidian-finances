# Obsidian Finances

Organizá tus cuentas, registrá ingresos y gastos y planificá tus próximos pagos y metas de ahorro. Obsidian Finances reúne tus finanzas personales en un panel con saldos y resúmenes separados por moneda.

**[Abrir Obsidian Finances →](https://obsidian-finances.com/)**

Para usar la aplicación publicada, abrí el sitio e iniciá sesión.

## Qué podés hacer

| Sección | Qué encontrás |
| --- | --- |
| Inicio | Saldos y actividad con filtros por mes y moneda, más accesos al próximo gasto fijo y a los objetivos pendientes. |
| Patrimonio | Cuentas con saldo actual, importe reservado para objetivos y dinero disponible. |
| Tarjetas de crédito | Seguimiento del límite y del crédito disponible por tarjeta. |
| Movimientos | Ingresos, gastos y transferencias entre cuentas de la misma moneda, con categorías propias. |
| Gastos fijos | Vencimientos semanales, mensuales o anuales y registro de pagos como egresos. |
| Objetivos | Metas independientes o vinculadas a una cuenta, aportes, avance y ahorro mensual sugerido. |
| Alertas | Bandeja privada de avisos y notificaciones push en navegadores compatibles. |
| Asistente (piloto) | Chat privado para registrar movimientos y consultar tus finanzas con mensajes escritos o por voz, desde su página o el botón flotante. Convierte entre pesos y dólares según la cuenta, y puede calcular el gasto a partir del saldo que quedó. Solo lo ven las cuentas habilitadas. |
| Ajustes | Métodos de pago, categorías e importación de CSV o Excel con vista previa; también podés exportar tus datos. |
| Legal | Términos, privacidad, cookies y uso de inteligencia artificial, disponibles sin iniciar sesión. |

Los aportes a objetivos se registran aparte de los movimientos bancarios. Cuando una meta reserva dinero de una cuenta, esa reserva se refleja en el disponible sin cambiar el saldo de la cuenta.

## Cómo está construida

- **Interfaz:** Next.js (App Router), React, TypeScript y Tailwind CSS.
- **Sesiones y datos:** Clerk para autenticación y Supabase/PostgreSQL para persistencia. Las políticas de seguridad por fila limitan el acceso a los datos de cada usuario.
- **Importes:** se calculan en centavos y los totales se muestran por moneda.
- **Asistente:** los modelos de OpenRouter interpretan el mensaje; el código valida los datos y los totales se calculan con SQL. La búsqueda por significado usa pgvector.

## Desarrollo local (opcional)

Esta sección es para quienes quieran modificar o probar el código: no es necesaria para usar la aplicación publicada.

1. Instalá Node.js 24 y pnpm 12.
2. Copiá [`.env.example`](.env.example) a `.env.local` y usá credenciales de Clerk y Supabase de un entorno de desarrollo, no de producción.
3. Para una base nueva y descartable, aplicá las [migraciones](supabase/migrations) en orden. Para una base existente, revisá su historial y aplicá solo las incrementales pendientes.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Abrí [localhost:3000](http://localhost:3000). Para comprobaciones locales podés ejecutar `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build`.

| Ruta | Contenido |
| --- | --- |
| `src/app/` | Rutas y layouts |
| `src/features/` | Módulos de la aplicación |
| `src/components/` y `src/lib/` | Componentes y utilidades compartidas |
| `supabase/migrations/` | Esquema y migraciones |
| `supabase/rollback/` | Reversión del asistente |
| `tests/` | Pruebas por funcionalidad |

### Asistente

Está apagado por defecto. Para probarlo hace falta:

1. Una base **local** con las migraciones aplicadas (`supabase start`, con Docker).
2. `ASSISTANT_ENABLED=1`, `OPENROUTER_API_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en el entorno.
3. Una fila en `assistant_participants` con el `user_id` de Clerk de la cuenta habilitada.

Cada persona acepta el consentimiento antes de usarlo y tiene un cupo mensual de USD 1. El historial del chat se borra a las 24 horas. Las preferencias que la persona acepta guardar (categoría por comercio, cuenta habitual y qué incluye un concepto) se conservan hasta que las borre desde **Lo que recuerdo**. Solo el servidor escribe los mensajes del chat. Los audios se transcriben para revisarlos antes de enviar y no se guardan; el micrófono requiere HTTPS o `localhost`.

`tests/assistant/benchmark-models.mjs` y `benchmark-semantic.mjs` miden los modelos reales: gastan crédito, usan `OPENROUTER_TEST_API_KEY` y no se ejecutan con `pnpm test`.

## Despliegue e integraciones

El proyecto de Vercel se llama `obsidian-finances`. El despliegue desde Git está desactivado en [`vercel.json`](vercel.json), por lo que cada publicación se inicia de forma explícita.

- **Clerk.** El webhook `/api/clerk/webhook` recibe `user.created` para inicializar las categorías de las cuentas nuevas y `user.deleted` para borrar los datos de las cuentas eliminadas. Requiere `CLERK_WEBHOOK_SIGNING_SECRET` y `SUPABASE_SERVICE_ROLE_KEY` del entorno correspondiente.
- **Asistente.** Requiere `ASSISTANT_ENABLED`, `OPENROUTER_API_KEY` y `SUPABASE_SERVICE_ROLE_KEY`. Sin `ASSISTANT_ENABLED`, `/dashboard/assistant` responde 404.
- **Legal.** Las páginas de `/legal` muestran los datos del responsable definidos en `NEXT_PUBLIC_LEGAL_CONTROLLER_NAME`, `NEXT_PUBLIC_LEGAL_CONTROLLER_ADDRESS` y `NEXT_PUBLIC_LEGAL_PRIVACY_EMAIL`. Se cargan antes de compilar.
- **Tarea diaria.** Vercel invoca `/api/push/cron` a las 12:00 UTC para sincronizar períodos de gastos fijos y procesar avisos. La ruta requiere `CRON_SECRET`, la URL de Supabase y su clave de servicio.
