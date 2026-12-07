# Fase 3A: prueba RLS después de la migración

Destino: **Obsidian-finances**, project ref `noajgkogaqoxzrnegxkl`, rama `main` observada en el Dashboard el 5 de diciembre de 2026. La migración `20261110142030_finance_core.sql` ya fue aplicada mediante CLI. **No volver a ejecutarla.** Este procedimiento no ejecuta SQL automáticamente.

## Antes de la prueba

1. Confirmá en el Dashboard el nombre, el ref de la URL y la rama `main`. El SQL Editor puede mostrar `current_database() = 'postgres'` en varios proyectos; eso no identifica el destino.
2. En el SQL Editor de **ese** proyecto, ejecutá solo esta consulta de lectura. Esperado: `versiones = 1`, las tres tablas presentes y los tres conteos `0`. Si algo difiere, detenete; no corras el test.

```sql
select (select count(*) from supabase_migrations.schema_migrations
        where version = '20261110142030') as versiones,
       to_regclass('public.accounts') as accounts,
       to_regclass('public.categories') as categories,
       to_regclass('public.transactions') as transactions,
       (select count(*) from public.accounts
        where id in ('00000000-0000-4000-8000-000000000001',
                     '00000000-0000-4000-8000-000000000002',
                     '00000000-0000-4000-8000-000000000003')) as cuentas_test_existentes,
       (select count(*) from public.categories
        where id in ('00000000-0000-4000-8000-000000000011',
                     '00000000-0000-4000-8000-000000000012')) as categorias_test_existentes,
       (select count(*) from public.transactions
        where id in ('00000000-0000-4000-8000-000000000021',
                     '00000000-0000-4000-8000-000000000022')) as movimientos_test_existentes;
```

3. Para comprobar los detalles del esquema, permisos y políticas, ejecutá el bloque **C** de [la guía de inspección](phase-3a-supabase-test-sql-editor.md). Debe haber tres tablas con RLS, cuatro políticas cada una, CRUD para `authenticated` y ningún privilegio CRUD para `anon`.

## SQL que debés ejecutar

Copiá **todo** [supabase/tests/finance_rls_sql_editor.sql](../supabase/tests/finance_rls_sql_editor.sql) y ejecutalo como una sola consulta en el SQL Editor. Empieza con `BEGIN`, cambia temporalmente a `authenticated`, usa solo `user_test_a` y `user_test_b`, luego cambia a `anon`, muestra un resultado `PASS` y termina con `ROLLBACK`. No selecciones fragmentos del archivo ni agregues `COMMIT`.

| Comprobación | Resultado exigido |
| --- | --- |
| INSERT propio de A y B | Cuentas, categorías y movimientos sintéticos creados dentro de la transacción. |
| SELECT con A/B | Cada identidad ve solo sus propias filas sintéticas. |
| UPDATE/DELETE ajenos | Cero filas afectadas. |
| INSERT con dueño ajeno y cambio de `user_id` | Rechazo por RLS. |
| Movimiento que referencia cuenta/categoría de A desde B | Rechazo por clave foránea compuesta. |
| UPDATE/DELETE propios de B | Una fila afectada en cada operación comprobada. |
| `authenticated` sin `sub` | No ve filas financieras. |
| `anon` | No tiene privilegios CRUD y `SELECT` produce `permission denied`. |

**Aprobación del test:** debe aparecer el resultado `PASS: aislamiento sintético y permisos anon verificados; comprobar ROLLBACK`, seguido de `ROLLBACK`, sin errores no capturados. Los rechazos esperados son absorbidos dentro de los bloques `DO`; si una operación prohibida logra ejecutarse, el bloque lanza una excepción que **no** coincide con el tipo de error esperado. Si falta `PASS`, aparece cualquier error o no se confirma `ROLLBACK`, tratá el test como fallido aunque el Editor muestre una última línea aparentemente correcta. Volvé a ejecutar la consulta de preflight: los tres conteos sintéticos deben seguir en `0`.

El SQL Editor puede empezar con un rol privilegiado, pero las operaciones de usuario se ejecutan después de `SET LOCAL ROLE authenticated`/`anon`; el script comprueba `current_user` y que esos roles no tengan `BYPASSRLS`. Si no puede cambiar de rol, el test falla: **no** lo ejecutes como `postgres` para obtener un resultado verde.

Estas identidades son SQL **simuladas** mediante `request.jwt.claims`; no demuestran que Supabase valide un token firmado por Clerk. La prueba posterior con dos sesiones Clerk reales debe pasar por la API de Supabase y usar la clave pública, nunca `service_role` ni secret keys. No cargues datos financieros reales antes de completar esa prueba.

Si hay un fallo, detenete. `ROLLBACK` solo revierte la transacción abierta en esa sesión; no repitas la migración, no uses `db reset` y no borres datos para hacer pasar el test. Compartí únicamente el mensaje de error y la etapa, sin credenciales.
