# Movimientos sin método de pago

Al eliminar una cuenta, sus movimientos se conservan con account_id vacío.
En una transferencia solo se vacía el extremo que apuntaba a esa cuenta.
El propietario, la moneda, el importe, la categoría, la fecha y la descripción se conservan.
Los saldos de las cuentas todavía asignadas siguen incluyendo su parte de las transferencias.
Los ingresos y egresos conservados siguen formando parte de la actividad mensual.

Un aviso en el dashboard muestra el total pendiente y enlaza a
/dashboard/transactions?metodo=sin-asignar. El filtro se aplica en Supabase
antes del límite de resultados. Ingresos y gastos se reasignan mediante Editar;
las transferencias incompletas permiten asignar sus dos cuentas desde Ver detalle.
La cuenta elegida debe pertenecer al usuario y conservar la moneda original.

## Migración

Aplicada 20261206202040_unassigned_account_movements.sql el 6 de diciembre de 2026, con autorización del propietario, al proyecto noajgkogaqoxzrnegxkl. Se verificaron historial, nulabilidad, claves foráneas, RLS e índice.
Las claves foráneas compuestas siguen comprobando propietario y moneda.
ON DELETE SET NULL solo afecta a la columna de cuenta correspondiente.
RLS conserva sus políticas vigentes.

## Verificación

Las pruebas locales de PostgreSQL embebido usan roles y claims sintéticos.
Comprueban conservación del historial, eliminación de origen y destino,
reasignación, denegación entre usuarios y permisos anónimos.
Las pruebas de cálculo verifican transferencias con un extremo sin asignar.

Como prueba de interfaz pendiente, probar con una cuenta sintética y sus movimientos,
comprobar el aviso y el filtro, reasignar en la misma moneda y verificar que
el contador disminuye y el otro usuario sigue sin acceso.
