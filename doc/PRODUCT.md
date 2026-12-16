# Obsidian Finances

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Personas que administran sus finanzas personales en pesos argentinos (ARS) y dólares (USD). Necesitan saber cuánto tienen en sus cuentas, cómo les fue en el mes y en qué gastaron. El portfolio muestra ese recorrido a quienes evalúan el proyecto.

## Product Purpose

Obsidian Finances reúne cuentas, ingresos, gastos y transferencias internas en un espacio privado. El recorrido principal funciona cuando una persona puede iniciar sesión, crear una cuenta, registrar y clasificar movimientos, consultar saldos y resultado mensual, y recuperar sus datos al volver. El propósito del portfolio es demostrar un producto funcional de punta a punta.

## Operating Context

- **Resumen:** consultar ingresos, gastos y resultado del mes por moneda, elegir otro mes y revisar gastos por categoría y movimientos del período. El saldo actual tiene un alcance distinto al resultado del mes.
- **Patrimonio:** consultar saldos actuales, distribución de saldos positivos y detalle por cuenta. Crear y administrar cuentas propias.
- **Movimientos:** registrar o corregir ingresos y gastos. Las transferencias internas son entre dos cuentas propias, distintas y de la misma moneda. Cambian los saldos de ambas cuentas y quedan fuera del resultado mensual.
- **Ajustes:** administrar las categorías de ingresos y egresos y consultar las plantillas de tipos de cuenta. Los tipos disponibles para nuevas cuentas son Efectivo, Banco, Billetera virtual y Otra.

## Capabilities and Constraints

- Mantener ARS y USD separados. Un total combinado requiere una conversión explícita. Los importes se calculan con precisión decimal y se muestran con formato argentino. Los períodos usan la hora de Buenos Aires.
- El saldo actual se calcula con el saldo inicial y los movimientos de la cuenta. Preservar la integridad de las relaciones entre cuentas, categorías y movimientos al editarlos o eliminarlos.
- La portada y el acceso son públicos. Las rutas financieras requieren sesión de Clerk. Supabase guarda los registros bajo el usuario autenticado y aplica políticas de acceso por fila. Cada persona solo puede consultar o modificar sus propios datos.
- El alcance actual es una aplicación personal para portfolio. Presupuestos, alertas, gestión de tarjetas, inversiones y conversión de moneda quedan para decisiones posteriores.

## Brand Commitments

- Nombre de producto: Obsidian Finances. La marca aprobada usa los trazados del SVG entregado por el propietario. El original está en `public/brand/obsidian-finances.svg` y la aplicación usa `public/brand/obsidian-wordmark.svg`.
- Interfaz en español de Argentina, con voseo y términos de uso cotidiano como Resumen, Patrimonio, Movimientos y Ajustes.

## Evidence on Hand

- `AGENTS.md` describe el alcance, las reglas de privacidad y los criterios de cierre. `docs/phase-4-qa.md` registra las pruebas disponibles y el recorrido de navegador pendiente. Revisar el código actual antes de afirmar qué está implementado o validado.
- Para demos y capturas del portfolio, usar datos sintéticos. La publicación y su validación se registran aparte.

## Product Principles

1. Priorizar las tareas diarias: ver saldos, entender el mes y registrar un movimiento.
2. Hacer explícito qué moneda y qué período representa cada cifra.
3. Proteger los datos de cada persona y explicar el efecto de las acciones que pueden cambiar sus saldos.
4. Mostrar estados vacíos y errores con un próximo paso concreto.

## Accessibility & Inclusion

El recorrido principal debe poder completarse en escritorio y móvil con teclado, foco visible y controles con nombre accesible. Las etiquetas, signos e importes deben comunicar el significado aunque no se distinga el color.
