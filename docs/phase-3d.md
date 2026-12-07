# Fase 3D: transferencias entre cuentas propias

## Diseño y alcance

La tabla `public.transactions` existente ya permite `kind = 'transfer'`, `account_id` como origen y `transfer_account_id` como destino. Una transferencia se guarda en **una sola fila**; por eso el alta es atómica. Las claves foráneas existentes incluyen `user_id` y `currency_code`, y la restricción `transactions_shape` exige cuentas diferentes y categoría nula. No se agregó una migración ni se cambió RLS.

La interfaz actual reúne las transferencias con ingresos y gastos en `/dashboard/transactions`, ordenados por fecha. `/dashboard/transfers` redirige allí para conservar enlaces anteriores. El menú de cada cuenta conserva «Mover plata» como acceso rápido. El saldo de cada cuenta se calcula como antes, agregando la resta en origen y la suma en destino. La suma de ambas cuentas en la misma moneda no cambia. Una transferencia no se contabiliza como ingreso o gasto.

Las transferencias de esta fase son **inmutables**: no se editan ni eliminan desde la interfaz. Si hay un error, registrá otra transferencia en sentido inverso con una descripción que identifique el motivo. No hay comprobación de fondos suficientes: el modelo actual admite saldos negativos.

## Reintentos y seguridad

El formulario envía un UUID estable para cada intento. Si se pierde la respuesta y se reenvía el mismo formulario, la clave primaria impide una segunda fila. El servidor solo responde “ya registrada” si el registro del mismo usuario coincide en origen, destino, moneda, importe, fecha y descripción; una colisión distinta devuelve error. Después de éxito, el formulario obtiene un UUID nuevo.

La página y la Server Action llaman a `auth.protect()`. El cliente Supabase envía el token de sesión Clerk y una clave pública. El servidor consulta ambas cuentas con `user_id` del usuario autenticado, valida que sean distintas y de la misma moneda, y deja que RLS y las claves foráneas vuelvan a imponer esas reglas. No se envía `user_id` desde el formulario ni se usa `service_role`.

## Comprobación manual necesaria

Usá **solo cuentas de prueba** en el proyecto Supabase de desarrollo. No compartas claves, tokens ni datos reales.

1. Desde `E:\Proyectos\Obsidian-Finances`, ejecutá `npm run dev`. Confirmá en Supabase Dashboard que el proyecto con ref `noajgkogaqoxzrnegxkl` está **Active** antes de probar.
2. Sin sesión, abrí `http://localhost:3000/dashboard/transfers`: debe llevarte al inicio de sesión.
3. Con usuario Clerk A, en `http://localhost:3000/dashboard/accounts` prepará dos cuentas ficticias ARS: origen `ARS 50.000,00` y destino `ARS 0,00`. Si ya tenés cuentas de prueba adecuadas, podés usarlas.
4. En `http://localhost:3000/dashboard/transactions`, registrá `15.000,00` de origen a destino. Debe aparecer una sola transferencia entre los movimientos. En Patrimonio, los saldos deben ser `ARS 35.000,00` y `ARS 15.000,00`; el total sigue siendo `ARS 50.000,00`.
5. Recargá, cerrá sesión y volvé a entrar como A: la transferencia y los saldos deben persistir.
6. Intentá seleccionar dos veces la misma cuenta, o una cuenta USD como destino de ARS: la interfaz no debe permitirlo. La validación del servidor y la base debe rechazar también una solicitud manipulada.
7. Con usuario Clerk B, verificá que no aparecen las cuentas ni transferencias de A. Una solicitud manipulada con UUID de cuenta de A debe fallar sin crear movimiento.
8. Si querés devolver los saldos de prueba a su estado inicial, creá **una transferencia inversa** por `15.000,00` desde destino hacia origen; verificá los saldos y dejá ambas filas como historial. No modifiques datos reales.

Si algo falla, anotá el paso, ruta, mensaje visible y si el proyecto está Active. No repitas una operación con otro UUID cuando no sepas si la primera se guardó; recargá la lista antes.

## Qué verificaron las pruebas locales

`npm run test:transfers` cubre validación, saldos exactos, moneda, propiedad filtrada, una sola inserción, reintento con UUID coincidente, colisión diferente y errores de Supabase mediante respuestas sintéticas. `npm run test:access` comprueba la redirección sin sesión. Estos tests **no demuestran** una inserción PostgreSQL real ni RLS con dos tokens Clerk auténticos; esa evidencia depende de la comprobación anterior.
