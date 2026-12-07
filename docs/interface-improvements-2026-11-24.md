# Mejoras de interfaz — 24 de noviembre de 2026

Implementación local autorizada para este chat. Base: `main`, HEAD `f4ead94`; había cambios locales previos, que se conservaron. Sin commit, publicación ni cambios de esquema o configuración remota.

## Cambios

- `src/app/dashboard/page.tsx`: saldos por moneda → movimientos recientes y gastos del mes → vista compacta de cuatro cuentas con acceso al listado completo. Acceso visible para transferir.
- `src/app/dashboard/layout.tsx`, `src/components/dashboard-nav.tsx`: cabecera móvil compacta, perfil junto a marca, navegación adaptable sin depender de desplazamiento horizontal; orden de foco coincide con el visual.
- `src/app/dashboard/categories/page.tsx`: eliminada la segunda columna vacía.
- `src/app/dashboard/transfers/transfer-action.tsx`: acción compartida en Resumen, Patrimonio y Movimientos. Cada apertura obtiene un identificador nuevo; los reintentos dentro del formulario conservan el identificador hasta un éxito.
- `src/app/dashboard/accounts/page.tsx`, `accounts/account-card.tsx`, `transactions/page.tsx`, `transactions/movement-card.tsx`: transferencia visible y terminología unificada, acciones separadas de los filtros y adaptación de nombres/importes largos.
- `src/app/dashboard/transactions/transaction-form.tsx`, `transactions/new-movement-actions.tsx`, `categories/category-form.tsx`, `categories/actions.ts`: creación de la categoría del tipo faltante dentro del diálogo, conservando el formulario del movimiento y sin formularios anidados; revalidación de movimientos al crear una categoría.
- `src/app/dashboard/transfers/transfer-form.tsx`: selección inicial de una cuenta con destino compatible cuando existe; acceso a crear otra cuenta y cambiar a un origen compatible.
- `src/components/form-feedback.tsx`: resumen de error enfocable y asociado al formulario; campos inválidos marcados mediante validación nativa. Importes positivos con ayuda y patrón acorde al parser. Los errores generales del servidor no se atribuyen a un campo sin evidencia.
- `src/app/dashboard/transactions/transaction-form.tsx`, `transactions/movement-card.tsx`: confirmación de eliminación con importe, moneda, cuenta, categoría, fecha y descripción; advertencia de irreversibilidad y botón Cancelar.
- `src/components/retry-load.tsx`: reintento de lectura con estado pendiente en Resumen, Patrimonio, Categorías y Movimientos.
- `src/app/dashboard/categories/category-actions.tsx`, `src/app/globals.css`: controles de menú/cierre con objetivos de 44 px y entradas de 16 px en móvil; nombres largos adaptables.
- `src/app/dashboard/accounts/delete-account.tsx`: explicación de la regla del producto sin mencionar al proveedor.
- `src/app/page.tsx`: explicación breve del producto antes del acceso.

Se mantienen la separación de ARS/USD, la autenticación y las validaciones financieras existentes. No se ejecutaron operaciones de escritura en Supabase ni se modificó Clerk.

## Verificaciones

- `npm run lint`: aprobado.
- `npm run typecheck`: aprobado.
- `npm run build`: aprobado.
- Pruebas de cuentas, finanzas, transferencias, dashboard, diálogos, movimientos y cliente Supabase: 38 aprobadas. Son pruebas locales; no acreditan escritura real ni aislamiento entre sesiones reales.
- `npm run test:access`: 2 aprobadas; portada/autenticación públicas y rutas privadas redirigen sin sesión.
- `git diff --check`: aprobado; avisos de normalización LF/CRLF existentes.
- Navegador: portada renderizada y componente Clerk visible. No hay sesión en el navegador de prueba para comprobar el dashboard privado.
- Detector Impeccable: no disponible, motor 0.1.5 sin instalar; no se instaló ni se cambió su caché.

## Verificación manual pendiente

Con una sesión propia ya iniciada:

1. Revisar Resumen a 320–375 px, escritorio y zoom 200 %: saldos, actividad y cuentas en el orden descrito, sin desplazamiento horizontal.
2. Abrir transferencia desde Resumen, Patrimonio y Movimientos; comprobar que admite cuentas de igual moneda y explica la falta de destino. Cerrar/reabrir no reutiliza una operación ya completada.
3. Con categorías solo de ingreso, abrir un gasto, completar importe/nota y crear la categoría faltante sin salir. Verificar que aparecen las nuevas opciones y se conserva el borrador. Repetir el caso inverso.
4. Abrir la confirmación de borrado y verificar la identidad del movimiento; Cancelar no elimina. Probar la eliminación solo con un registro que se quiera eliminar expresamente.
5. Comprobar teclado, Escape, retorno de foco, avisos de error y Reintentar ante un fallo de carga.

Estado: implementación y verificaciones locales aprobadas. Revisión visual del área autenticada y recorrido real pendientes; esta entrega no certifica publicación ni la fase 4 completa.

## Segunda entrega — composición de Patrimonio e identidad

Aplicadas las mejoras de la comparación visual con Sandía, manteniendo la paleta carbón/platino y las monedas separadas:

- `src/app/dashboard/accounts/page.tsx`: saldos netos ARS/USD compactos primero, distribución en una sección común después y listado de cuentas al final. Las categorías se consultan en paralelo para reutilizar la acción de movimiento existente.
- `src/components/patrimony-chart.tsx`: gráfico y leyenda centrados en distribución de saldos positivos; el saldo neto se muestra solo en la sección superior. Gráfico de 160 px y sin tarjetas anidadas; se conserva la explicación de saldos negativos.
- `src/app/dashboard/accounts/account-card.tsx`: filas en un contenedor común, separadores, saldos alineados y controles de 44 px. El saldo inicial sigue en edición y confirmación de vaciado, sin repetirse en cada fila. Se conservan los diálogos y sus protecciones.
- `src/app/dashboard/categories/page.tsx`: misma ubicación y orden para crear movimientos y transferir que en Resumen, Patrimonio y Movimientos. Consultas propias de cuentas/categorías en paralelo.
- `src/components/brand.tsx`, `src/components/dashboard-nav.tsx`: símbolo facetado propio en platino e iconos vectoriales consistentes; selección con contraste de fondo y texto, sin incorporar los colores de Sandía.

Build y lint aprobados; 38 pruebas locales de dominio aprobadas. No se cambiaron cálculos, esquema, políticas ni datos remotos. Se mantiene pendiente la comprobación visual autenticada en escritorio/móvil, especialmente nombres largos, saldos grandes, menús de las filas y distribución con una o dos monedas.

## Tercera entrega — Resumen mensual

- `src/app/dashboard/page.tsx`: encabezado compacto, selector de mes por URL (`/dashboard?mes=2026-11`) y tres indicadores principales por moneda: ingresos, gastos y resultado. El resultado se calcula con céntimos enteros como ingresos menos gastos; no incluye transferencias. Saldo actual y acceso a Patrimonio como información secundaria.
- Barras horizontales de categorías ordenadas por importe, agrupadas por moneda y proporcionales al gasto total de esa moneda. Importes exactos y porcentajes en texto; barras decorativas ocultas para lectores de pantalla. Las proporciones menores al 0,01 % se indican explícitamente.
- Los cinco movimientos recientes se consultan dentro del mes elegido, incluidas transferencias. El acceso a historial general mantiene su propio alcance. Los saldos de cuentas siguen siendo actuales y se explica su independencia respecto del período.
- `src/lib/dashboard-month.ts`: validación del mes, etiqueta argentina y límites exclusivos en horario de Buenos Aires. Consultas inválidas vuelven al mes actual. Cambio de año y febrero bisiesto cubiertos por pruebas.
- `src/lib/transactions.ts`, `src/lib/transfers.ts`: período opcional aplicado antes de ordenar/limitar, conservando propietario y tipo. Las llamadas sin período mantienen el historial existente.
- `tests/dashboard-month.test.mjs`, `tests/dashboard.test.mjs`, `tests/transfers.test.mjs`: regresiones para períodos inválidos, límite UTC/Argentina, fin de año, año bisiesto y filtrado previo al límite de 100 registros.

Build, lint y 43 pruebas locales de dominio aprobados. Estas pruebas usan transporte simulado y no acreditan escrituras reales ni aislamiento real de sesiones. Sin migraciones, dependencias nuevas, escrituras remotas, commit o despliegue. Pendiente comprobar con sesión iniciada: cambio entre un mes con datos y otro vacío, ausencia de movimientos de otros meses, resultado negativo/positivo/cero y composición móvil/escritorio.

## Cuarta entrega — identidad a partir del logo proporcionado

El usuario pidió incorporar su logo y luego precisó que debía recortarse y convertirse a SVG, sin limitarse a incrustar la imagen original.

- `public/brand/obsidian-finances.svg`: logo con fondo transparente, símbolo reconstruido con facetas vectoriales y lettering convertido a contornos desde la referencia. Sin imágenes raster incrustadas ni dependencia de fuentes instaladas.
- `public/brand/obsidian-symbol.svg`, `src/app/icon.svg`: versión del símbolo para uso independiente y favicon, también vectoriales.
- `src/components/brand.tsx`: usa el SVG en la navegación y la portada; tamaño mayor en acceso y nombre accesible en el enlace.
- `src/app/globals.css`: negro, grafito frío, texto plata y acciones platino; se conservan los colores semánticos de ingresos/gastos.
- `src/app/dashboard/layout.tsx`: fondo propio de la barra lateral; `src/app/page.tsx`: logo centrado y espacio ajustado en acceso.

La imagen PNG inicial y el recorte de trabajo ya no forman parte de los assets públicos. La referencia original del usuario no se modificó. El símbolo es una reconstrucción vectorial de la referencia, no una afirmación de equivalencia geométrica exacta con un archivo maestro original.

Verificaciones: XML válido y ausencia de imágenes/base64 en los tres SVG; build y lint aprobados. Contraste calculado sobre panel: texto 14,57:1, secundario 8,54:1 y discreto 5,96:1; texto de botón primario 13,26:1. Portada comprobada visualmente a ancho de escritorio y 375 px. Pendiente revisión de la marca dentro del dashboard autenticado. Sin cambios financieros ni remotos.

## Identidad definitiva — SVG proporcionado por el usuario

Esta entrega reemplaza los assets y la interpretación de la cuarta entrega. La autoridad visual es la última versión de `C:/Users/usuario/Downloads/logo.svg`, de 88.741 bytes y 72 trazados; no la versión anterior del mismo nombre ni la reconstrucción del JPG.

- `public/brand/obsidian-finances.svg` conserva el archivo proporcionado sin cambios; hash SHA256 `0083A249214DE0B7E07960B6FBB8B0B1714C92E8F55162904C5B7ABAD5882DAE` comprobado contra la fuente.
- `public/brand/obsidian-wordmark.svg`: encuadre de la marca completa; `obsidian-symbol.svg` e `src/app/icon.svg`: encuadre del símbolo. Las versiones ajustan el lienzo y mantienen los 72 trazados originales y sus atributos, comprobado automáticamente. No se reconstruye ni se incrusta un raster.
- `src/components/brand.tsx` usa el wordmark en portada y navegación.
- `src/app/globals.css`: negro mate, grafito neutro, plata y blanco; superficies con borde fino en lugar de sombras amplias; controles más rectos y títulos de mayor peso. Se preservan los colores semánticos de ingresos y gastos.
- `src/components/dashboard-nav.tsx`: selección delineada en plata. `src/components/patrimony-chart.tsx`: tonos desaturados coherentes con la marca, conservando leyendas y cifras.

Build y lint aprobados; identidad revisada en portada a 1280 px y 375 px. Contraste sobre panel: texto 15,67:1, secundario 8,42:1, discreto 6,09:1; botón principal 14,39:1. El SVG se incorpora como identidad local; no se modifican cálculos, datos, esquema ni configuración remota. Sigue pendiente la comprobación visual dentro del dashboard autenticado.
