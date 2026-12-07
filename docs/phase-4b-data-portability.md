# Fase 4B — Portabilidad de datos

Estado al 6 de diciembre de 2026: **cerrada**. El cierre reúne pruebas automatizadas, operaciones observadas con sesión Clerk y confirmaciones manuales del propietario. La Fase 4 general continúa.

## Flujo actual

Ajustes → Tus datos separa Importar y Exportar.

- Importar CSV / Excel abre directamente el selector. Elegir un archivo inicia su análisis.
- El resumen indica las cuentas y categorías propuestas, los movimientos para agregar, filas omitidas y posibles duplicados.
- Saltar duplicados aparece activado inicialmente. Desactivarlo permite incluirlos expresamente.
- Aceptar cambios confirma la operación. Cancelar antes del envío descarta la propuesta.
- Una cuenta o categoría existente se reutiliza. Se crean las nuevas que tengan referencias válidas en el lote; las cuentas nuevas usan tipo Otra y saldo inicial cero.
- La creación de referencias y movimientos ocurre en una sola transacción. El modal se cierra al recibir éxito. Los errores mantienen la revisión abierta.
- Resolver filas manualmente permite corregir datos ambiguos y asignar transferencias propias. La coincidencia de nombre de titular solo propone revisión.
- Crear cuenta desde la revisión manual es una operación independiente y explícita. Esa cuenta queda guardada aunque luego se cancele el lote.

## Formatos

CSV UTF-8, XLSX y XLS. PDF se rechaza. Máximo 2 MB y 1000 filas reconocidas por archivo. Excel admite hasta 50 hojas, informa las omitidas y combina las compatibles con el encabezado. Rechaza fórmulas y exige importes como texto para conservar precisión. La lectura binaria usa un subproceso con límite de heap de 192 MB y 15 segundos.

### Plantilla Obsidian

Encabezado definido en src/lib/data-portability-csv.ts:

registro,fecha,tipo,cuenta_id,cuenta,cuenta_tipo,cuenta_destino_id,cuenta_destino,categoria_id,categoria,moneda,importe,saldo_inicial,descripcion

- registro distingue cuenta y movimiento. Las filas de cuenta son informativas y se omiten al importar.
- fecha usa YYYY-MM-DD. El movimiento se guarda al mediodía de Buenos Aires.
- tipo usa income, expense o transfer. Las transferencias son un registro con origen y destino.
- moneda admite ARS o USD. importe es positivo con hasta dos decimales.
- Los nombres o identificadores deben corresponder a referencias propias. La moneda y el tipo de categoría deben ser compatibles.
- Los saldos iniciales del extracto son informativos y requieren revisión si se reconstruye un historial en cuentas nuevas.
- Los movimientos exportados sin método mantienen el campo vacío y requieren asignación antes de importarse.

### Movimientos Sandía

Encabezado admitido:

Fecha,Tipo,Categoría,Monto,Moneda,Cuenta,Tarjeta,Cuotas,Descripción

Ingreso se convierte a income y Egreso a expense. Tarjeta y Cuotas se conservan como texto en la descripción. El soporte no crea tarjetas ni cronogramas de cuotas.

## Exportación

La exportación devuelve CSV con BOM, CRLF, comillas escapadas y protección de texto contra fórmulas. La importación restaura ese texto. Incluye el historial paginado, cuentas sin movimientos y contraparte de transferencias. Se puede seleccionar una cuenta o todas.

Guardar como usa la API del navegador cuando está disponible; en otros entornos se descarga el archivo. La ruta comprueba Clerk y consulta con token del usuario y RLS. No exporta correo, user_id ni credenciales.

## Persistencia y seguridad

Las migraciones finance_import y finance_import_bundle están aplicadas al proyecto documentado en docs/migration-status.md. Las funciones usan SECURITY INVOKER. La identidad se obtiene del sub verificado del token. Mantienen controles de propietario, moneda, referencias, límites y reintentos. Las pruebas distinguen RLS con identidades sintéticas de sesiones reales Clerk.

## Evidencia

- Pruebas locales de CSV, XLSX/XLS con varias hojas, duplicados, fechas, precisión y límites.
- PostgreSQL embebido comprueba atomicidad, reintentos, cambio de contenido, referencias entre usuarios, permisos anónimos y reversión ante fallos.
- Importación observada con sesión Clerk: un archivo QA con cinco filas creó tres cuentas, dos categorías y cuatro movimientos, omitiendo una fila repetida.
- Saldos comprobados: QA Banco ARS 65, QA Efectivo ARS 10 y QA Dólares USD 5.
- Releer el archivo mostró cinco duplicados y cero referencias nuevas. Desactivar Saltar duplicados propuso cinco movimientos; se canceló esa segunda operación.
- La exportación de QA Banco contenía tres movimientos y dos cuentas relacionadas. Se volvió a leer sin errores.
- El propietario confirmó que Guardar como funciona en su navegador, que los datos persisten tras volver a iniciar sesión y que los usuarios mantienen los datos separados.
- Los registros sintéticos QA se conservaron con autorización del propietario.

## Próximos controles de Fase 4

Completar QA responsive, teclado, errores y capturas sintéticas. Las funciones añadidas después del cierre de portabilidad, como eliminación de cuentas con movimientos y eliminación del usuario Clerk, requieren sus propias pruebas de interfaz. Publicación sigue sujeta al cierre de Fase 4.
