# Fase 3C: categorías, ingresos y gastos

## Qué se implementó

- `/dashboard/categories`: categorías privadas de ingreso y gasto. Se pueden crear, renombrar y eliminar si no tienen movimientos.
- `/dashboard/transactions`: ingresos y gastos privados; creación, consulta, edición y eliminación. La cuenta determina la moneda; la categoría debe coincidir con el tipo. Se muestran los 100 movimientos más recientes, ordenados por fecha; el saldo considera todos.
- `/dashboard/accounts`: saldo actual = saldo inicial + ingresos − gastos de esa cuenta. Se calcula al leer, sin guardar otro saldo. ARS y USD se mantienen separados. Los importes se operan como centavos enteros exactos.
- `/dashboard`: conserva las cifras ficticias del prototipo; no representa los datos de Supabase.

No se creó una migración nueva: `20261110142030_finance_core.sql` ya define `categories`, `transactions`, RLS para SELECT/INSERT/UPDATE/DELETE, y claves foráneas que vinculan propietario, cuenta, moneda, categoría y tipo. No se agregaron categorías predeterminadas. No se implementaron transferencias.

## Seguridad y límites

Cada página y Server Action privada llama a `auth.protect()`. El cliente Supabase usa la clave pública y el token de sesión Clerk; no usa `service_role`. Las consultas filtran `user_id`, y RLS verifica el `sub` del token. En ingresos y gastos se valida también la pertenencia de la cuenta y categoría antes de escribir. La base vuelve a verificar esas relaciones mediante claves foráneas.

Las pruebas automatizadas usan identidades y respuestas HTTP sintéticas; no verifican una sesión Clerk ni una escritura PostgreSQL real. El usuario debe hacer la siguiente comprobación en su proyecto de desarrollo. No introduzcas datos financieros personales hasta terminarla.

## Comprobación personal con dos usuarios Clerk

1. Confirmá que `.env.local` apunta al proyecto Supabase esperado y contiene solo su URL y clave **publishable**; no compartas los valores. Iniciá `npm run dev`.
2. Sin sesión, abrí `/dashboard/categories` y `/dashboard/transactions`: deben llevarte a iniciar sesión. La portada, `/sign-in` y `/sign-up` siguen públicas.
3. Entrá con usuario A. Creá una cuenta de prueba ARS con saldo inicial `100,00` y otra USD con saldo inicial `10,00`. Usá nombres claramente ficticios.
4. Creá una categoría de ingreso “Prueba ingreso” y una de gasto “Prueba gasto”. Comprobá que una categoría del otro tipo no aparece en el selector correspondiente.
5. Registrá ingreso ARS `25,25` y gasto ARS `5,10` en la primera cuenta. Su saldo actual debe ser `ARS 120,15`; el USD debe seguir `USD 10,00`.
6. Editá el ingreso a `20,25`. El saldo ARS debe cambiar a `ARS 115,15`. Eliminá el gasto y verificá `ARS 120,25`. Recargá la página y volvé a iniciar sesión: los valores deben persistir.
7. Intentá eliminar la categoría de ingreso mientras tiene un movimiento: debe aparecer el error de categoría en uso. No elimines cuentas reales.
8. Cerrá sesión y entrá con usuario B. B no debe ver las cuentas, categorías ni movimientos de A. Creá una categoría y movimiento ficticios propios y comprobá que A no los ve.
9. Con un UUID de prueba de A, intentá editar o eliminar desde B mediante una solicitud controlada: debe responder que no existe o que B no tiene permiso. Hacé esto solo con datos de prueba. Una prueba más fuerte consiste en consultar Supabase desde sesiones Clerk A y B y confirmar el aislamiento RLS real.
10. Eliminá los movimientos de prueba de cada usuario, luego sus categorías y cuentas de prueba. Confirmá que desaparecen tras recargar. Si alguna operación falla, detenete y anotá la ruta, operación y mensaje exacto, sin copiar tokens ni claves.

## Validaciones locales

Ejecutar `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:finance`, `npm run test:accounts`, `npm run test:supabase-client` y `npm run test:access`. Las pruebas automáticas verifican reglas de importe, cálculos, filtros de propietario en solicitudes simuladas, rechazo de asociaciones ajenas, CRUD y navegación sin sesión. La prueba manual anterior es necesaria para certificar persistencia y aislamiento con Clerk real.
