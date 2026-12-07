# Fase 3A: validación manual en Supabase Test

**Histórico:** la migración ya fue aplicada al proyecto `Obsidian-finances` (`noajgkogaqoxzrnegxkl`; el Dashboard mostró la rama `main` el 5 de diciembre de 2026). **No ejecutes de nuevo la sección B de esta guía.** Para la validación actual, usá [la guía posterior a la migración](phase-3a-post-migration-rls.md).

Esta guía es para ejecutar **manualmente** en el SQL Editor del proyecto descartable `obsidian-finances-test`. No autoriza aplicar nada al proyecto principal. El archivo de migración es [finance_core.sql](../supabase/migrations/20261110142030_finance_core.sql); la prueba adaptada al Editor es [finance_rls_sql_editor.sql](../supabase/tests/finance_rls_sql_editor.sql).

## A. Antes de ejecutar

1. Abrí el Dashboard de Supabase y confirmá visualmente el **nombre** `obsidian-finances-test` y su **project ref** en la URL. Comparalos con los datos del proyecto principal para asegurarte de que son distintos. El SQL por sí solo no puede demostrar a qué proyecto del Dashboard está conectado: muchas bases se llaman `postgres`.
2. Confirmá que este proyecto es descartable, que estás en su base primaria (no una réplica) y que el Editor está configurado con un rol capaz de crear tablas en `public`, normalmente `postgres`. Ese rol se usa solo para crear e inspeccionar el esquema. **Las comprobaciones RLS cambiarán a `authenticated` y `anon`.**
3. No pegues claves, tokens, URLs de producción ni datos reales. No cambies Clerk ni `.env.local`.

## B. Primer SQL: preflight de solo lectura

Ejecutá **solo este bloque primero**. El resultado debe mostrar las tres tablas como `NULL`, funciones y roles disponibles, y `es_replica = false`. Si algo difiere, detenete.

```sql
select current_database() as base,
       session_user as rol_de_sesion,
       current_user as rol_actual,
       pg_is_in_recovery() as es_replica,
       to_regclass('public.accounts') as accounts_existente,
       to_regclass('public.categories') as categories_existente,
       to_regclass('public.transactions') as transactions_existente,
       to_regprocedure('auth.jwt()') is not null as auth_jwt_disponible,
       to_regprocedure('gen_random_uuid()') is not null as uuid_disponible,
       exists (select 1 from pg_roles where rolname = 'authenticated' and not rolbypassrls) as authenticated_sin_bypass,
       exists (select 1 from pg_roles where rolname = 'anon' and not rolbypassrls) as anon_sin_bypass;
```

`rol_de_sesion` suele ser `postgres`. Si es otro, comprobá sus permisos antes de seguir. Comprobá también que `public` y `auth` son los esquemas Supabase habituales. `gen_random_uuid()` está disponible de forma nativa en PostgreSQL moderno; la migración no instala extensiones. Las tablas deben estar ausentes porque la migración usa `CREATE TABLE` sin `IF NOT EXISTS` y no está diseñada para combinarse con un esquema previo.

Después de confirmar el proyecto y el preflight, abrí [la migración](../supabase/migrations/20261110142030_finance_core.sql) y ejecutá su contenido **íntegro**, una sola vez, en el SQL Editor de Test, envuelto en una transacción:

```sql
begin;
-- Pegá aquí el contenido íntegro de supabase/migrations/20261110142030_finance_core.sql.
commit;
```

La secuencia efectiva es `BEGIN`, todo el archivo, `COMMIT`; no ejecutes solo el ejemplo con el comentario. Si alguna sentencia falla, **no continúes con otras sentencias**: ejecutá `ROLLBACK` en esa misma sesión si sigue abierta y seguí la sección G. El `COMMIT` solo corresponde cuando todas las sentencias anteriores tuvieron éxito.

## C. Comprobar tablas, restricciones y RLS

Ejecutá esta consulta de solo lectura después de la migración:

```sql
with t as (
  select c.oid, c.relname, c.relrowsecurity,
         count(distinct p.policyname) as politicas
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  left join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname
  where n.nspname = 'public'
    and c.relname in ('accounts', 'categories', 'transactions')
    and c.relkind = 'r'
  group by c.oid, c.relname, c.relrowsecurity
)
select relname as tabla, relrowsecurity as rls_activo, politicas,
       has_table_privilege('authenticated', oid, 'SELECT') as auth_select,
       has_table_privilege('authenticated', oid, 'INSERT') as auth_insert,
       has_table_privilege('authenticated', oid, 'UPDATE') as auth_update,
       has_table_privilege('authenticated', oid, 'DELETE') as auth_delete,
       has_table_privilege('anon', oid, 'SELECT') as anon_select,
       has_table_privilege('anon', oid, 'INSERT') as anon_insert,
       has_table_privilege('anon', oid, 'UPDATE') as anon_update,
       has_table_privilege('anon', oid, 'DELETE') as anon_delete
from t order by relname;
```

Esperado: **3 filas**, cada una con `rls_activo = true`, `politicas = 4`, los cuatro `auth_* = true` y los cuatro `anon_* = false`. Si aparecen menos filas o un valor distinto, detenete. Una consulta desde el Editor como `postgres` puede mostrar todas las filas aunque RLS esté activa: eso **no** valida el aislamiento.

Para inspeccionar los detalles, ejecutá también:

```sql
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('accounts', 'categories', 'transactions')
order by tablename, cmd;

select conrelid::regclass as tabla, conname, contype,
       pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid in ('public.accounts'::regclass,
                   'public.categories'::regclass,
                   'public.transactions'::regclass)
order by tabla, conname;

select table_name, column_name, data_type, numeric_precision, numeric_scale
from information_schema.columns
where table_schema = 'public'
  and table_name in ('accounts', 'categories', 'transactions')
  and column_name in ('id', 'user_id', 'opening_balance', 'amount')
order by table_name, column_name;
```

Esperado: cuatro políticas por tabla, para `SELECT`, `INSERT`, `UPDATE`, `DELETE`, todas limitadas a `authenticated` y comparando `user_id` con `auth.jwt()->>'sub'`; `UPDATE` debe tener `USING` y `WITH CHECK`. Las tres claves foráneas de `transactions` deben incluir `user_id`; las de cuentas incluyen además `currency_code`, y la de categoría incluye `kind`. Los `id` son UUID, `user_id` es texto, `opening_balance` y `amount` son `numeric(20,2)`. Revisá también `CHECK` de importe positivo, límites finitos, moneda y forma de transferencia. Si una definición no coincide con la migración, detenete.

## D. Aislamiento entre identidades sintéticas

Abrí [finance_rls_sql_editor.sql](../supabase/tests/finance_rls_sql_editor.sql) y ejecutá **el archivo completo como una sola consulta** en el SQL Editor de Test. No copies el archivo [para psql](../supabase/tests/finance_rls.sql): su `\set ON_ERROR_STOP on` no es SQL.

La prueba exige poder hacer `SET LOCAL ROLE authenticated` y luego `anon` dentro de la transacción. Verifica `current_user` y `rolbypassrls = false` antes de los accesos. Simula dos claims con IDs inventados (`user_test_a` y `user_test_b`) mediante `set_config('request.jwt.claims', ..., true)`. Inserta solo filas ficticias y termina con `ROLLBACK`. No usa `service_role` para simular usuarios. Si el Editor no permite `SET ROLE`, **no ejecutes la prueba como `postgres`**; detenete y usá otro entorno de prueba que permita el cambio de rol.

## E. Resultados esperados

| Operación bajo el rol indicado | Resultado esperado |
| --- | --- |
| `authenticated`, identidad A: INSERT de cuenta, categoría y gasto propios | 3 inserciones correctas. |
| `authenticated`, identidad B: INSERT de dos cuentas, categoría y gasto propios | 4 inserciones correctas. |
| B consulta tablas con datos de A y B | Ve 2 cuentas, 1 categoría y 1 movimiento, todos de B. |
| A consulta después de B | Ve 1 cuenta, 1 categoría y 1 movimiento, todos de A. |
| B intenta UPDATE/DELETE de filas de A | 0 filas afectadas. |
| B intenta INSERT con `user_id` de A o cambiar dueño de su fila | Rechazo por RLS. |
| B intenta usar cuenta/categoría de A como referencia o transferir a A | Rechazo por clave foránea compuesta. |
| B intenta un importe cero | Rechazo por `CHECK`. |
| B hace UPDATE/DELETE de sus propias filas | 1 fila afectada en cada operación prevista. |
| `authenticated` sin `sub` consulta las tablas | 0 filas visibles. |
| `anon` consulta las tablas | `permission denied`, verificado dentro de la prueba. |
| Fin de la prueba | `ROLLBACK`; las filas ficticias no persisten. |

En la prueba, los rechazos **esperados** se capturan dentro de bloques `DO`. Cualquier error **sin capturar**, un mensaje `B pudo...`, `A pudo...`, una cuenta de filas distinta o la ausencia del `ROLLBACK` significa que la prueba **no pasó**. Si el Editor muestra solo la última respuesta, verificá el historial completo de sentencias/errores antes de considerarla aprobada.

## F. Alcance y privilegios

El SQL Editor usa un rol privilegiado para crear el esquema. Ese rol puede omitir RLS; por eso la prueba cambia al rol efectivo `authenticated`/`anon` y comprueba que ninguno tenga `BYPASSRLS`. `set_config` solo **simula** claims dentro de PostgreSQL: no verifica firmas, expiración, audiencia, la configuración de Clerk en Third-Party Auth ni el envío del token desde Next.js. Una prueba posterior debe usar **dos sesiones reales de Clerk** contra el proyecto de Test mediante la clave pública de Supabase y confirmar que cada una ve solo sus filas. Nunca pongas una secret key o `service_role` en el navegador.

## G. Si aparece un error

1. Detené la secuencia; no repitas la migración ni ejecutes pruebas posteriores para obtener un resultado verde.
2. Si falló un bloque con `BEGIN` y la sesión SQL sigue abierta, ejecutá `ROLLBACK;` en esa sesión. En una conexión nueva no se puede revertir la transacción anterior; comprobá el estado con el preflight y la consulta C.
3. Anotá **solo** el mensaje de error, la sentencia/etapa y el project ref de Test. No compartas tokens, claves ni `.env.local`.
4. Si la migración quedó parcialmente aplicada, no uses `DROP`, `db reset` ni limpiezas automáticas. Inspeccioná el esquema y corregí la causa antes de planificar una nueva ejecución **solo en este proyecto descartable**.
5. Si falló la prueba sintética, considerá RLS **NO-GO** hasta corregir la causa y repetirla entera desde un estado conocido. No avances al proyecto principal.
