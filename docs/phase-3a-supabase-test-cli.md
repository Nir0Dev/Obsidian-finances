# Fase 3A: migración financiera en Supabase Test mediante CLI

**Histórico:** la migración `20261110142030_finance_core.sql` ya fue aplicada al proyecto de desarrollo. No vuelvas a ejecutar el comando `db push` de esta guía. Consultá [Fase 3B](phase-3b-accounts.md).

**Estado:** revisión estática terminada; no se ejecutó SQL remoto. La aplicación requiere aprobación separada del comando y del project ref exacto. Esta guía usa el proyecto descartable `obsidian-finances-test` y la [migración existente](../supabase/migrations/20261110142030_finance_core.sql). El repositorio tiene actualmente una sola migración y aún no tiene `supabase/config.toml` ni Supabase CLI instalada.

## 1. Qué se aplicaría y por qué es apto para una base Supabase vacía

La migración crea `public.accounts`, `public.categories` y `public.transactions`; no contiene `DROP`, `TRUNCATE`, `DELETE`, datos semilla ni claves administrativas. Usa `gen_random_uuid()` y `auth.jwt()`, que deben estar disponibles en el proyecto Supabase. No requiere instalar extensiones adicionales. **Apto de forma condicional:** las tres tablas no deben existir y la historia remota no debe contener una versión conflictiva. Hasta ejecutar el preflight remoto no se puede afirmar que el destino cumple esas condiciones.

- Los `id` son UUID y `user_id` es el `sub` del token Clerk verificado por Supabase. La columna es obligatoria y su valor por defecto proviene de `auth.jwt()`.
- `opening_balance` y `amount` son `numeric(20,2)` con límites finitos; `amount` debe ser positivo. Los nombres no pueden estar vacíos; las monedas son códigos de tres letras mayúsculas. El tipo de cuenta/categoría/movimiento está acotado por `CHECK`.
- Cada movimiento exige cuenta origen; ingresos/gastos exigen categoría; transferencias exigen cuenta destino distinta y no llevan categoría. Las tres claves foráneas incluyen `user_id`. Las cuentas relacionadas comparten moneda y la categoría coincide con el tipo de movimiento. `ON DELETE RESTRICT` impide borrar una cuenta/categoría con movimientos asociados.
- Las tres tablas tienen RLS activada. Hay una política por operación (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) y tabla para `authenticated`, todas comparando `user_id` con `auth.jwt()->>'sub'`. `UPDATE` controla tanto la fila previa como la nueva. `anon` no recibe permisos de tabla. Las consultas habituales de usuario no deben usar `service_role` ni una secret key.

## 2. Identificar el destino antes de cualquier cambio

**Acciones personales:**

1. En el Dashboard, abrí `obsidian-finances-test`. Copiá sus **20 letras de project ref** desde `https://supabase.com/dashboard/project/<project-ref>` y comprobá que son distintas del proyecto principal. Confirmá que estás en la base/rama primaria del proyecto de pruebas, que es descartable, y que Clerk Third-Party Auth apunta a la aplicación de desarrollo correcta.
2. Conservá el ref en una variable de la terminal local, sin poner contraseñas ni tokens en el comando o en este documento. En PowerShell: `$TestRef = '<project-ref-de-obsidian-finances-test>'`. Un project ref no es una credencial. Si el CLI solicita autenticación, hacé `npx supabase login` de forma interactiva; no pegues el token en el chat.
3. Comprobá que el ref tiene exactamente 20 letras minúsculas y que el nombre del proyecto mostrado por CLI coincide con `obsidian-finances-test`. Detenete si aparece cualquier otro nombre, ref, rama o destino.

**Preparación local automatizable, sin Docker ni PostgreSQL:** instalar Supabase CLI como dependencia de desarrollo (`npm install --save-dev supabase`) y generar solo la configuración local (`npx supabase init`). `init` no crea un proyecto remoto. Antes de instalar, verificá que la CLI estable disponible sea v3; los comandos siguientes usan su sintaxis `--remote=<ref>`. No ejecutes `supabase start`, `db reset`, `db pull`, `migration repair` ni `link` para este procedimiento. `--remote=<ref>` selecciona explícitamente el proyecto y evita depender de un vínculo guardado.

**Preflight de lectura**, desde `E:\Proyectos\Obsidian-Finances`:

```powershell
$TestRef = '<project-ref-de-obsidian-finances-test>'
if ($TestRef -cnotmatch '^[a-z]{20}$') { throw 'Project ref inválido' }
npx supabase --version
npx supabase projects list
npx supabase migration list --remote=$TestRef
npx supabase db push --dry-run --skip-vault --remote=$TestRef
```

Revisá la línea **`Target:`** de cada comando con destino. Debe decir `project obsidian-finances-test (<ref exacto>)` y la rama/base esperada. `migration list` debe mostrar la versión local `20261110142030` sin aplicar en remoto; `db push --dry-run` debe anunciar **solo** `20261110142030_finance_core.sql`, sin roles personalizados, seeds ni secretos Vault. Si el CLI pide contraseña de base, escribila en el prompt; no uses `--password` con el valor literal ni la guardes en archivos. No uses `--yes` ni `SUPABASE_YES`.

El Dashboard SQL Editor de **Test** ofrece una comprobación adicional de solo lectura: ejecutá el bloque **B** de [la guía SQL Editor](phase-3a-supabase-test-sql-editor.md). Debe mostrar `accounts`, `categories` y `transactions` como `NULL`, `auth.jwt()` y `gen_random_uuid()` disponibles, `authenticated` y `anon` sin `BYPASSRLS`, y `es_replica = false`. El nombre `postgres` de la base no demuestra identidad de proyecto: la verificación principal es el ref exacto del Dashboard y el `Target:` del CLI.

## 3. Comando a aprobar, todavía sin ejecutar

Después de revisar el preflight y autorizar el ref concreto, la acción será, desde la raíz del repositorio:

```powershell
npx supabase db push --skip-vault --remote=$TestRef
```

La CLI debe mostrar de nuevo `Target: project obsidian-finances-test (<ref exacto>)` y pedir confirmación interactiva antes de aplicar. Respondé **No** si muestra otra migración, roles, seed, Vault, otro proyecto o una rama inesperada. Este comando **crea objetos persistentes** y registra la versión en `supabase_migrations.schema_migrations`; no hay un `ROLLBACK` general después de confirmarlo. No usar `--yes`. Si falla, detenerse e inspeccionar; no repetir ni usar `migration repair` automáticamente. [Supabase documenta `db push`, `--dry-run` y el destino explícito](https://supabase.com/docs/reference/cli/supabase-db-push).

## 4. Validación posterior

1. `npx supabase migration list --remote=$TestRef`: la versión `20261110142030` debe figurar aplicada en remoto.
2. En el SQL Editor **del mismo proyecto Test**, ejecutá el bloque **C** de [la guía SQL Editor](phase-3a-supabase-test-sql-editor.md): tres tablas, RLS activo, cuatro políticas cada una, CRUD para `authenticated`, sin privilegios CRUD para `anon`, restricciones y tipos esperados.
3. Ejecutá [la prueba SQL sintética](../supabase/tests/finance_rls_sql_editor.sql) completa en Test. Cambia a los roles `authenticated` y `anon`, simula `user_test_a`/`user_test_b`, verifica lectura, escritura y referencias cruzadas y termina con `ROLLBACK`. **No demuestra** que Supabase acepte tokens reales de Clerk.
4. Con dos sesiones **reales** de usuarios Clerk de desarrollo y la clave pública del proyecto Test, probá crear y leer una cuenta propia con cada uno; A no debe ver, editar ni borrar la de B y viceversa; un anónimo no debe acceder. Estas pruebas pasan por la API de Supabase y verifican la integración de Third-Party Auth. No uses `service_role`/secret key para representar usuarios. No pongas datos financieros reales hasta que este paso pase.

Si cualquier comprobación falla, estado **NO-GO** para cuentas reales y para el proyecto principal. No ejecutes `db reset --remote`: descartaría el esquema remoto.

## 5. Implementación siguiente: `/dashboard/accounts`

**Preparar después de validar la migración y las sesiones reales.** Agregar una ruta dentro del layout privado existente y un enlace «Cuentas» en su navegación. La página consultará `public.accounts` con `createServerSupabaseClient()` y `auth.protect()`. Las operaciones de servidor de crear, editar y borrar comprobarán la sesión de nuevo y usarán el token normal Clerk mediante `accessToken`, con clave **publishable** de Supabase. El formulario inicial pedirá nombre, tipo, moneda y saldo inicial; los importes se tratarán como cadenas decimales hasta PostgreSQL para conservar precisión. El dueño se tomará del token, no del formulario. Mostrar estados vacíos, errores de validación y el bloqueo al borrar cuentas con movimientos. Mantener el resumen existente como demo hasta decidir su sustitución explícita; no agregar interfaz de categorías, movimientos ni transferencias en esta fase.

**División del trabajo:** yo puedo preparar código, pruebas, validaciones y ejecutar los preflight de lectura cuando exista CLI y conozcamos el ref. Vos identificás y confirmás el proyecto/ref de Test, iniciás sesión en la CLI, aprobás el comando exacto antes de aplicarlo y realizás o habilitás las dos sesiones Clerk reales. La migración remota permanece pendiente de esa aprobación.
