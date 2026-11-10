# Fase 3A — estructura financiera preparada

**Actualización posterior:** el usuario confirmó que la migración inicial se aplicó al proyecto de desarrollo y que las pruebas SQL sintéticas pasaron. Este documento conserva el registro de la preparación anterior. La integración con dos sesiones reales de Clerk se verificó en [Fase 3B](phase-3b-accounts.md).

## Estado de la integración

En este repositorio hay Clerk (`@clerk/nextjs`) y un cliente nuevo de Supabase (`@supabase/supabase-js`). `createServerSupabaseClient()` entrega a Supabase el token de sesión normal de Clerk mediante `accessToken: async () => (await auth()).getToken()`. No usa una plantilla JWT de Clerk ni una clave `service_role`. La prueba local comprueba la cabecera `Authorization` con un token sintético y una clave pública.

Esto **no verifica** que el proyecto remoto tenga habilitado Clerk en *Authentication → Third-Party Auth*, ni que los tokens reales incluyan `role: authenticated`, ni que Supabase acepte un token firmado por la aplicación Clerk seleccionada. No se leyeron valores de `.env.local` ni se hicieron solicitudes al proyecto remoto.

La configuración remota de Third-Party Auth fue informada por el usuario, pero no se comprobó desde este entorno.

## Tablas

| Tabla | Para qué sirve | Relaciones |
| --- | --- | --- |
| `accounts` | Cuentas de efectivo, banco, crédito o inversión; saldo inicial y moneda. | `user_id` es el ID de Clerk del dueño. |
| `categories` | Clasifica ingresos y gastos. | Pertenece a un solo `user_id`. |
| `transactions` | Un ingreso, gasto o transferencia con importe positivo y fecha. | Cuenta de origen obligatoria; categoría para ingresos/gastos; cuenta de destino para transferencias. |

Los identificadores internos son UUID. Los importes usan `numeric(20,2)` para evitar errores de coma flotante; esta primera estructura admite importes con dos decimales y transferencias entre cuentas de la **misma moneda**. Las claves foráneas incluyen `user_id` y, cuando corresponde, moneda o tipo de categoría: una transacción no puede apuntar a recursos de otra persona, ni clasificar un gasto como ingreso.
Los importes de movimientos deben ser positivos. Un límite superior finito también rechaza valores especiales como `NaN` o `Infinity`; el saldo inicial admite negativos para representar deudas o descubiertos.

## Acceso

La migración [finance_core](../supabase/migrations/20261110142030_finance_core.sql) habilita RLS en las tres tablas. Hay políticas separadas de `SELECT`, `INSERT`, `UPDATE` y `DELETE` para el rol `authenticated`. Cada una compara `user_id` con el `sub` del JWT que Supabase verificó. `UPDATE` comprueba tanto la fila anterior como la nueva. `anon` no recibe permisos de tabla. Esto presupone que Supabase confía en los tokens de la aplicación Clerk correcta mediante su proveedor externo moderno.

## Pruebas

```bash
npm run test:supabase-client
npm run lint
npm run typecheck
npm run build
```

La prueba SQL [finance_rls.sql](../supabase/tests/finance_rls.sql) está preparada para una **base local descartable**, después de aplicar allí la migración. Crea dos identidades sintéticas; prueba `SELECT`, `INSERT`, `UPDATE`, `DELETE`, referencias cruzadas y acceso `anon`; termina con `ROLLBACK`. Se ejecuta con `psql -v ON_ERROR_STOP=1 -f supabase/tests/finance_rls.sql` sobre una base local que tenga los roles y funciones de Supabase. Todavía no se ejecutó: esta máquina no tiene `psql`, Docker, Supabase CLI ni una instancia local disponible. Simular claims con `set_config` comprueba RLS en PostgreSQL, **no** la firma ni la aceptación real de un token Clerk por Supabase.

## Antes de autorizar una migración remota

1. Confirmar el proyecto, entorno, rama, base de datos y rol exactos de Supabase; revisar si ya existen tablas llamadas `accounts`, `categories` o `transactions` y disponer de respaldo.
2. Confirmar que la aplicación Clerk correcta esté activada como proveedor externo en Supabase y que sus tokens de sesión incluyan `role: authenticated`. Verificar que la app use una clave **publishable** (o la clave pública `anon` heredada), jamás `service_role` ni una secret key en el navegador.
3. Probar primero la migración y `finance_rls.sql` en una base descartable con roles sin `BYPASSRLS`; revisar grants y exposición de `public` en Data API.
4. Autorizar explícitamente la aplicación de esta migración al entorno remoto elegido. Después, probar con dos sesiones reales de Clerk: cada usuario debe ver solo sus propios datos y no poder insertar referencias al otro.

No ejecutar `supabase db push`, SQL Editor remoto ni una migración por MCP durante esta fase sin esa autorización.

**Estado para Supabase Development: NO-GO.** La revisión estática y las pruebas de TypeScript no sustituyen la ejecución de la migración y del aislamiento RLS en una base descartable. También falta comprobar un token Clerk real con dos usuarios antes de usar datos financieros reales.
