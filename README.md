# Obsidian Finances 1.0

Aplicación de finanzas personales desarrollada como proyecto de portfolio full-stack. Organizá tus cuentas, registrá movimientos y planificá vencimientos y metas de ahorro en ARS y USD.

[Abrir Obsidian Finances](https://obsidian-finances.com)

## Funcionalidades

| Sección | Qué podés hacer |
| --- | --- |
| Inicio | Consultar saldo y actividad, filtrar el resumen por mes y moneda, y abrir el próximo gasto fijo o los objetivos pendientes desde sus tarjetas. |
| Patrimonio | Administrar cuentas propias y consultar el saldo actual, el importe reservado y el disponible. |
| Movimientos | Registrar ingresos, gastos y transferencias entre cuentas de la misma moneda, con categorías propias. |
| Gastos fijos | Programar gastos semanales, mensuales o anuales, consultar vencimientos y registrar pagos como egresos. |
| Objetivos | Crear metas independientes o vinculadas a una cuenta, sumar aportes y ver el porcentaje de avance y el ahorro mensual sugerido. |
| Ajustes | Personalizar métodos y categorías, exportar el extracto CSV e importar movimientos de CSV o Excel con una vista previa. |

Las reservas de objetivos se descuentan del disponible que muestra Patrimonio. Los aportes se registran por separado de los movimientos bancarios.

## Tecnología

- Next.js con App Router, React, TypeScript y Tailwind CSS.
- Clerk para autenticación y sesiones.
- Supabase PostgreSQL con políticas de seguridad por fila para aislar los datos de cada usuario. Los importes se calculan en centavos y los totales se presentan por moneda.
- Vercel para el entorno de producción.

## Desarrollo local

1. Instalá Node.js 24 y pnpm.
2. Copiá `.env.example` como `.env.local` y completá las variables de Clerk y Supabase de tu entorno de desarrollo. El cliente usa la clave pública de Supabase y el token de sesión de Clerk.
3. Si usás una base descartable, aplicá los archivos de [migraciones](supabase/migrations) en orden. La migración base consolida el esquema inicial para bases nuevas. En una base ya existente, revisá primero su historial y aplicá las migraciones incrementales pendientes.
4. Instalá las dependencias y arrancá la aplicación.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Abrí [localhost:3000](http://localhost:3000). Iniciá sesión para acceder al panel.

## Estructura

- `src/app/` contiene las rutas y los layouts.
- `src/features/` reúne el código por funcionalidad.
- `src/components/` y `src/lib/` contienen componentes y utilidades compartidas.
- `supabase/migrations/` contiene el esquema y sus cambios.
- `tests/` agrupa las pruebas por funcionalidad.

## Despliegue

El proyecto usa despliegues manuales en Vercel desde la rama `main`. La configuración de Clerk y Supabase se administra en las variables de entorno del proyecto.
