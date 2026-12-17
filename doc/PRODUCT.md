# Obsidian Finances

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Personas que administran sus finanzas personales en pesos argentinos (ARS) y dólares (USD). Necesitan saber cuánto tienen disponible, cómo evolucionaron sus ingresos y gastos, qué pagos se acercan y cuánto les falta para alcanzar sus metas.

## Product Purpose

Obsidian Finances 1.0 es una aplicación web de finanzas personales desarrollada como proyecto de portfolio full-stack. Reúne el registro diario, el análisis mensual y la planificación de pagos y ahorros en un espacio privado.

El recorrido habitual empieza con una cuenta y su saldo inicial. Al registrar movimientos, la persona puede consultar el resultado del mes, programar pagos periódicos y reservar parte del saldo para un objetivo.

## Operating Context

| Sección | Tareas principales |
| --- | --- |
| Inicio | Elegir mes y moneda, consultar saldo actual, evolución diaria del resultado, totales, ingresos y egresos por categoría, movimientos recientes y cuentas. |
| Patrimonio | Administrar cuentas, mover saldos entre cuentas propias (generando egreso en origen e ingreso en destino), consultar el saldo neto y la distribución de saldos positivos por moneda. Ver el importe reservado y el disponible de cada cuenta vinculada. |
| Movimientos | Registrar y corregir ingresos y gastos. Reasignar movimientos que quedaron sin método de pago. |
| Gastos fijos | Programar pagos semanales, mensuales o anuales. Revisar el total previsto, la distribución por categoría, los vencimientos y los períodos pendientes. Registrar cada pago como gasto. |
| Objetivos | Crear metas con moneda, monto, ahorro inicial, icono, color y fecha opcional. Sumar aportes, consultar el progreso y ordenar por fecha, avance o nombre. |
| Alertas | Identificar gastos fijos pendientes que vencen hoy o ya vencieron, movimientos sin cuenta y cuentas con saldo negativo. |
| Ajustes | Administrar categorías y métodos de pago, elegir la cotización del dólar, importar extractos PDF, CSV o Excel (convertidos al formato de plantilla de Obsidian) y exportar extractos CSV. |

### Inicio y planificación

Debajo de Actividad hay dos accesos directos. Las tarjetas reflejan la situación actual, incluso al consultar un mes anterior o cambiar la moneda del resumen.

- **Próximo gasto fijo** muestra el vencimiento más cercano desde hoy, el nombre, el importe en su moneda y el tiempo restante. Abre Gastos fijos. Los pagos atrasados también se consultan en Alertas.
- **Objetivos pendientes** muestra la cantidad de metas activas y hasta tres de ellas, ordenadas por fecha objetivo y nombre, con su porcentaje de avance. Abre la vista de objetivos activos.

### Gastos fijos y cotización

Cada gasto tiene un importe previsto, moneda, frecuencia, fecha de inicio, categoría de egreso y cuenta de pago. Los pagos se registran desde el período pendiente más antiguo. Al editar la programación, los cambios de frecuencia, vencimiento, importe y moneda rigen desde el mes siguiente.

Cuando la moneda del gasto y la de la cuenta difieren, se muestra una estimación con la cotización de venta de DolarAPI elegida en Ajustes. El dólar oficial es la opción inicial. El pago registra el importe debitado en la moneda de la cuenta y conserva la referencia original. Si cambia la cotización antes de confirmar, la persona debe revisar el importe actualizado.

El total mensual previsto puede expresarse en ARS mediante conversión explícita. Si falta una cotización necesaria, se muestran los importes por moneda. La interfaz señala las cotizaciones desactualizadas.

### Objetivos y reservas

El resumen muestra lo ahorrado, lo que falta y el progreso por moneda, junto con la cantidad de metas completadas. Cada objetivo se puede editar o eliminar. Al alcanzar el monto previsto pasa a Completados.

- **Independiente.** El ahorro se registra manualmente y solo afecta el progreso de la meta.
- **Vinculado.** El ahorro se reserva en una cuenta propia de la misma moneda. Cada nueva reserva debe caber en el saldo disponible. El aporte conserva el saldo contable y queda fuera de los ingresos y gastos.
- **Disponible.** Se calcula restando del saldo actual todas las reservas vinculadas, incluidas las de metas completadas. Los gastos y transferencias siguen habilitados. Desvincular o eliminar la meta libera la reserva. Si se elimina la cuenta, la meta conserva el ahorro como independiente.
- **Ritmo de ahorro.** Con una fecha futura, la sugerencia mensual divide el importe pendiente por los meses calendario desde el actual hasta el de la meta, ambos incluidos. Se redondea hacia arriba al centavo y se recalcula con cada aporte.

## Capabilities and Constraints

- ARS y USD se presentan por separado salvo conversión explícita. Los cálculos usan centavos y los importes se muestran con formato argentino. Los días y períodos siguen la hora de Buenos Aires.
- El saldo actual parte del saldo inicial y aplica todos los movimientos de la cuenta. El resultado mensual suma ingresos y resta egresos del período. Los traspasos de saldo se registran desde Patrimonio y generan de forma atómica un egreso en la cuenta de origen y un ingreso en la cuenta de destino (conservando el patrimonio neto en traspasos de igual moneda y admitiendo conversión explícita entre ARS y USD).
- Al eliminar una cuenta se conserva el historial de movimientos. Las referencias pendientes pueden reasignarse desde Movimientos.
- La portada y el acceso son públicos. Clerk autentica las rutas privadas y las operaciones financieras. Supabase aplica políticas de acceso por fila según el usuario autenticado.
- El alcance actual cubre finanzas personales. Los presupuestos, la gestión de tarjetas de crédito y el seguimiento de inversiones quedan fuera de esta versión.

## Brand Commitments

La marca es **Obsidian Finances**. La interfaz usa español de Argentina, voseo y los mismos nombres de sección en la navegación y en las acciones. La [guía de diseño](DESIGN.md) define la identidad visual y los componentes.

## Evidence on Hand

- [Inicio](../src/features/overview/overview-page.tsx) y [vistas previas](../src/features/overview/planning-preview.tsx).
- [Planificación](../src/features/planning/planning.ts), [registro de aportes y pagos](../src/features/planning/actions.ts) y [cotizaciones](../src/features/exchange/exchange-server.ts).
- [Patrimonio](../src/features/accounts/accounts-page.tsx), [alertas](../src/features/alerts/alerts-page.tsx) y [ajustes](../src/features/settings/settings-page.tsx).
- [Reglas del proyecto](AGENTS.md), [migraciones](../supabase/migrations) y [pruebas de planificación](../tests/planning/planning.test.mjs). Las demostraciones y capturas de portfolio usan datos sintéticos.

## Product Principles

1. Facilitar el registro de movimientos y la consulta de saldos desde cualquier dispositivo.
2. Mostrar la moneda, el período y el efecto de cada operación antes de confirmarla.
3. Distinguir los importes previstos, los pagos realizados y el dinero reservado.
4. Proteger los datos de cada persona y ofrecer una acción concreta ante errores o estados vacíos.

## Accessibility & Inclusion

El recorrido principal debe poder completarse en escritorio y móvil con teclado, foco visible y controles con nombre accesible. Las etiquetas, signos, fechas y porcentajes deben comunicar el significado aunque no se distinga el color.
