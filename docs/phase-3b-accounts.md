# Fase 3B — cuentas financieras

## Estado

La pantalla `/dashboard/accounts` consulta y modifica `public.accounts` en Supabase. El resumen de `/dashboard` permanece ficticio. La migración inicial y la ampliación `wallet` se aplicaron al proyecto de desarrollo. Las pruebas SQL sintéticas de RLS pasaron, según la confirmación del usuario. El usuario también comprobó el flujo con dos sesiones Clerk reales.

La migración [accounts_wallet.sql](../supabase/migrations/20261110163700_accounts_wallet.sql) amplía el `CHECK` de `accounts.kind` para admitir `wallet`, manteniendo `cash`, `bank`, `credit` e `investment`. Se aplicó al proyecto de desarrollo tras autorización explícita. La CLI confirmó la versión `20261110163700` en el historial remoto y una consulta de solo lectura confirmó la restricción `accounts_kind_check` con `wallet`. No cambia filas existentes.

## Cómo funciona

Antes de probar la pantalla, configurá personalmente `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (o la clave pública `NEXT_PUBLIC_SUPABASE_ANON_KEY`) en `.env.local` para el proyecto `noajgkogaqoxzrnegxkl`; reiniciá el servidor local. No compartas esos valores ni uses una clave administrativa. Si faltan, la página y las acciones muestran un aviso de configuración, sin intentar escribir en Supabase.

- La página y cada acción de crear, editar y eliminar llaman a `auth.protect()`. El cliente Supabase se crea por solicitud y envía el token normal Clerk mediante `accessToken`, junto con la clave pública configurada.
- El formulario acepta nombre, tipo, ARS/USD y saldo inicial con hasta dos decimales. El importe permanece como cadena decimal al escribir y se solicita como `opening_balance::text` al leer, para evitar redondeos de JavaScript. Cada cuenta conserva su moneda: la interfaz no suma ni convierte ARS y USD.
- Crear no envía `user_id`: el valor por defecto de PostgreSQL toma `sub` del token. Listar, editar y eliminar también filtran por el ID de Clerk. RLS vuelve a verificar propietario en cada operación; el navegador no recibe claves administrativas.
- Después de una escritura correcta, `revalidatePath('/dashboard/accounts')` recarga la lista. Un ID ajeno o inexistente devuelve «La cuenta no existe o no tenés permiso». Una cuenta con movimientos no se puede borrar por clave foránea. Los errores de conexión y validación aparecen en el formulario sin mostrar detalles internos.

## Comprobación personal con dos usuarios reales

Usá dos cuentas **de desarrollo** de Clerk que controles. Si solo tenés una, creá la segunda con otra dirección tuya desde `/sign-up`; no compartas credenciales conmigo. Usá únicamente cuentas financieras de prueba, nunca saldos reales, hasta completar esta verificación.

1. Con el usuario A, abrí `/dashboard/accounts`. Creá «Mercado Pago» como billetera virtual en ARS con un saldo inicial de prueba.
2. En el Table Editor de Supabase del proyecto de desarrollo, comprobá que existe una fila `accounts` con ese nombre, `currency_code = ARS` y `user_id` igual al ID de Clerk de A. Guardá el UUID de esta **cuenta de prueba** para el paso 8; no compartas tokens ni claves.
3. Desde la página, modificá el nombre y el saldo inicial. Confirmá el cambio en la página y en Supabase. Probá también un nombre vacío y un saldo con tres decimales: deben rechazarse sin modificar la fila.
4. Cerrá sesión con `UserButton`. Volvé a iniciar con A: la cuenta y el saldo modificado deben persistir.
5. Cerrá sesión e iniciá con B. B no debe ver la cuenta de A. Creá una cuenta de prueba propia para disponer de su formulario de edición. Comprobá que la fila de B tiene su propio `user_id`.
6. Para una prueba controlada de acceso cruzado, en la sesión B abrí el formulario «Editar cuenta» de **su cuenta de prueba**. En DevTools cambiá solo el valor del campo oculto `id` por el UUID de la cuenta de prueba de A y enviá el formulario con un nombre de prueba. La respuesta esperada es «La cuenta no existe o no tenés permiso». Iniciá nuevamente como A y comprobá que su fila no cambió. No uses el UUID de una cuenta real ajena a estas pruebas.
7. Con B, eliminá su propia cuenta de prueba. Después, con A, eliminá la cuenta de prueba de A. Comprobá que desaparecen de la página y de Supabase. La regla actual conserva sus movimientos con el método vacío al eliminar una cuenta. Ver docs/unassigned-movements.md para la migración aplicada y los controles de reasignación.

La prueba con DevTools requiere cuidado: una vulneración podría cambiar la **cuenta de prueba** de A. Por eso se usa una fila descartable y se verifica el resultado después. La identidad SQL sintética de `finance_rls_sql_editor.sql` no sustituye estas sesiones reales, porque no verifica la firma ni la aceptación del token Clerk por Supabase.

## Verificaciones locales y límite de la entrega

`npm run test:accounts` prueba validación, solicitudes con token sintético, filtros por `user_id`, CRUD y errores con respuestas simuladas. `npm run test:access` comprueba redirección sin sesión. `npm run test:supabase-client` comprueba el encabezado de autorización sintético. Lint, tipos y build validan el código. Ninguna de estas pruebas demuestra una escritura real en Supabase ni el aislamiento entre dos sesiones reales de Clerk.

## Resultados de validación

Las pruebas locales pasaron: lint, typecheck, build, 10 casos de cuentas, una prueba del cliente Supabase y dos pruebas de acceso sin sesión. Las pruebas de cuentas usan respuestas simuladas; por sí solas no prueban la base remota.

El usuario informó y confirmó personalmente en el proyecto de desarrollo:

1. Creación de una billetera «Mercado Pago» en ARS y persistencia de la fila en Supabase.
2. Edición de nombre y saldo inicial, cierre de sesión y persistencia de los cambios al volver a ingresar como A.
3. Inicio de sesión como B sin ver las cuentas de A.
4. Intento controlado de editar la cuenta de prueba de A mediante su UUID desde B: rechazado con «La cuenta no existe o no tenés permiso»; A conservó sus datos.
5. Eliminación de la cuenta de prueba propia de B, confirmada en la página y en Supabase.

Esto verifica el CRUD básico y el aislamiento de cuentas con sesiones reales de Clerk en este entorno de desarrollo. No verifica categorías, movimientos, transferencias, despliegue ni otros entornos. **GO para comenzar a diseñar la fase siguiente**; no hacer push ni deploy sin una tarea que lo pida.
