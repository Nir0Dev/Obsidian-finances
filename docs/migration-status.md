# Estado de migraciones — 6 de diciembre de 2026

## Destino verificado

Proyecto Supabase **Obsidian-finances**, ref **noajgkogaqoxzrnegxkl**. El Dashboard muestra la rama **main** y la CLI 3.1.0 identifica el entorno principal como **production**.

La última consulta de historial, después de aplicar la migración de movimientos sin método, confirmó las diez versiones locales en el remoto. Las comprobaciones remotas fueron mediante CLI autenticada. Conservar todos los archivos para reconstruir el esquema.

| Migración | Historial remoto | SHA-256 del archivo local actual |
| --- | --- | --- |
| 20261110142030_finance_core.sql | Registrada | f07153b05d363c257d50e84f5447be24f175127c0969a03482a768e3c12e1b6e |
| 20261110163700_accounts_wallet.sql | Registrada | b3a920e31c3ff5e022ad2864882648cf5d621c3dd5efcab09da75cfd01ede932 |
| 20261123120000_clear_account_movements.sql | Registrada | 06bfe65cff9f652ca166c7b8f885101fe8037ae21324e94a6646c59ba0191f99 |
| 20261124160000_default_categories.sql | Registrada | f0b74c9d1f7f5d43ee86ba32b7159885a0abb9eec56394859026261873a21597 |
| 20261125120000_accounts_other.sql | Registrada | 4536e5ef47e60c1c6cf44525217dfa55292d7ba819f8c7c2eba3366181cf521e |
| 20261125130000_settings_appearance.sql | Registrada | f1d0422ebf514de9a3c80cda8fcd452fba7cddadf0b7a320ba78749cbad85150 |
| 20261204090000_finance_import.sql | Registrada | 948e32b82f7d545f51027916c2ba20c4766833df3ee5271e609f4c7f171b67b3 |
| 20261206014918_finance_import_bundle.sql | Registrada | b9768c1a20f80897c8de85622316300b4d5de945be61fa88d3ea9bb014290c4c |
| 20261206015921_finance_data_reset.sql | Registrada | c5f5fe59fc58118a38cc46c6261b18dcd0d9d85aa692454f140bd370b459c6ae |
| 20261206202040_unassigned_account_movements.sql | Registrada | 30d5ab6d21c50a9b50ad7d6c8ccdb37a97c4acc5d40471f3f57acecd2f1869b8 |

## Verificación de objetos

- Importación de movimientos y creación de referencias mediante funciones SECURITY INVOKER. RLS activo en los recibos y ejecución permitida a authenticated, denegada a anon.
- reset_own_finance_data usa SECURITY DEFINER para limpiar recibos internos. Exige identidad del token, modo permitido y confirmación exacta. Todas sus eliminaciones filtran user_id. Permisos de ejecución restringidos a authenticated.
- transactions.account_id admite NULL. Las dos claves foráneas compuestas conservan propietario y moneda y usan ON DELETE SET NULL únicamente para la columna de cuenta correspondiente. Se verificaron también RLS y el índice de pendientes.

Los hashes identifican los archivos locales. El historial remoto prueba registro de versiones. La comparación del SQL histórico de las seis primeras migraciones pasó previamente; el inventario completo de posibles cambios manuales del esquema requiere una revisión separada.

## Pruebas y límites

Pruebas PostgreSQL embebido con roles y claims sintéticos para importaciones, borrado y movimientos sin método. La importación real y exportación de registros QA se observaron con sesión Clerk; persistencia tras iniciar sesión y aislamiento fueron confirmados por el propietario. El borrado de usuario Clerk y la eliminación/reasignación de cuentas desde la interfaz siguen pendientes con identidades desechables.

No se ejecutaron borrados reales como parte de la aplicación de estas migraciones. Las funciones destructivas quedan disponibles para las confirmaciones explícitas del usuario.
