# Obsidian Finances

Organizá tus cuentas, registrá ingresos y gastos y planificá tus próximos pagos y metas de ahorro. Obsidian Finances reúne tus finanzas personales en un panel con saldos y resúmenes separados por moneda.

**[Abrir Obsidian Finances →](https://obsidian-finances.com/)**

La aplicación ya está publicada en **Vercel**. Para usarla, abrí el sitio e iniciá sesión. No hace falta clonar el repositorio, instalar dependencias ni hacer un despliegue propio.

## Qué podés hacer

| Sección | Qué encontrás |
| --- | --- |
| Inicio | Saldos y actividad con filtros por mes y moneda, más accesos al próximo gasto fijo y a los objetivos pendientes. |
| Patrimonio | Cuentas con saldo actual, importe reservado para objetivos y dinero disponible. |
| Movimientos | Ingresos, gastos y transferencias entre cuentas de la misma moneda, con categorías propias. |
| Gastos fijos | Vencimientos semanales, mensuales o anuales y registro de pagos como egresos. |
| Objetivos | Metas independientes o vinculadas a una cuenta, aportes, avance y ahorro mensual sugerido. |
| Ajustes | Métodos de pago, categorías e importación de CSV o Excel con vista previa; también podés exportar tus datos. |

Los aportes a objetivos se registran aparte de los movimientos bancarios. Cuando una meta reserva dinero de una cuenta, esa reserva se refleja en el disponible sin cambiar el saldo de la cuenta.

## Cómo está construida

- **Interfaz:** Next.js (App Router), React, TypeScript y Tailwind CSS.
- **Sesiones y datos:** Clerk para autenticación y Supabase/PostgreSQL para persistencia. Las políticas de seguridad por fila limitan el acceso a los datos de cada usuario.
- **Importes:** se calculan en centavos y los totales se muestran por moneda.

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
| `tests/` | Pruebas por funcionalidad |
