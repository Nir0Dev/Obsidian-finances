# Fase 4: estabilidad y presentación

## Cierre al 7 de diciembre de 2026

El propietario confirmó que realizó todas las comprobaciones manuales pendientes y que pasaron. Fase 4 cerrada con esa evidencia comunicada; no atribuir esas pruebas a una nueva ejecución del agente. Las secciones siguientes conservan el registro histórico y sus límites.

Para preparar GitHub, Codex repitió las 72 pruebas locales, typecheck y build: pasaron. Lint terminó con cero errores y dos advertencias conocidas (descarga con `window.location.assign` y una variable de test sin usar). Estas comprobaciones no sustituyen las sesiones reales de Clerk. La siguiente etapa es Fase 5; el despliegue sigue pendiente.

Estado al 28 de noviembre de 2026: **en curso**. Esta guía distingue las comprobaciones ejecutadas por Codex de las comunicadas por el propietario. Usar únicamente cuentas y movimientos sintéticos para las pruebas y capturas.

## Evidencia disponible

| Comprobación | Resultado | Alcance |
| --- | --- | --- |
| 52 pruebas automatizadas (`node --test`) | Pasaron | Incluye 2 pruebas de acceso y pruebas locales de cuentas, categorías, movimientos y transferencias; no prueba RLS remoto con una sesión Clerk real |
| 2 pruebas de acceso | Pasaron | Rutas públicas y redirección de rutas privadas sin sesión, incluido el filtro de traspasos |
| Typecheck y build | Pasaron el 28/11 | Código local y rutas del dashboard |
| Lint | Pasó sin errores ni advertencias el 28/11 | Código local actual |
| `git diff --check` | Pasó | Cambios rastreados, sin errores de espacios |
| Dashboard con dos usuarios Clerk | Resultado esperado informado por el propietario | No fue ejecutado ni observado por Codex |
| Menú de cuenta y botón Crear cuenta en Ajustes | Comprobados en navegador el 28/11 | El menú abre Ajustes; el botón abre el modal con plantillas y Escape lo cierra sin guardar. No se creó ninguna cuenta |
| Navegación inferior en móvil | Resultado visual correcto informado por el propietario el 28/11 | No observa compresión excesiva; no se indicó un ancho exacto ni fue una medición ejecutada por Codex |
| Teclado y modales de Patrimonio | Comprobados en navegador el 28/11 | Enter abre el menú de cuenta; el foco entra en Editar y vuelve al disparador al cerrar con Escape. Transferir se cerró al pulsar fuera. No hubo escrituras |
| Detalle de transferencia | Comprobado en navegador el 28/11 | Abre desde Movimientos, muestra el detalle y se cierra con Escape |
| Menú de acciones de Patrimonio cerca de la barra inferior | Corregido y comprobado en navegador el 28/11 | Las cuatro opciones se ven; Vaciar y Eliminar abren sus diálogos. Se cerraron con Escape sin confirmar ni modificar datos |
| Menús de Categorías y Movimientos | Corregidos y comprobados en navegador el 28/11 | Categorías reprodujo la superposición antes del cambio; después Eliminar abrió su diálogo y se cerró con Escape. El menú del movimiento existente se vio por encima de su disparador; no se modificaron datos |
| Verificaciones locales posteriores al ajuste | Pasaron el 28/11 | 52 pruebas, lint, typecheck y build |

La vista estrecha del navegador integrado informó 267 px interiores al solicitar 320 px y mostró algunas palabras partidas. La revisión móvil del propietario no reprodujo una compresión excesiva; **no tratar esa captura del navegador integrado como un defecto confirmado ni cambiar la barra por ella**. Los anchos de 320, 375 y 768 px siguen como comprobación formal pendiente si se desea cerrar la cobertura responsive. Las observaciones antiguas sobre la grilla de Categorías y el estado vacío de Patrimonio deben revisarse contra la interfaz actual.

**Defecto de menús resuelto localmente:** originalmente, con una cuenta cerca del borde inferior, las opciones quedaban bajo la navegación fija. El propietario informó que ahora se ven correctamente y Codex comprobó Vaciar y Eliminar sin guardar cambios. Codex reprodujo la superposición en Categorías y comprobó el acceso a su confirmación después de corregirla. Los tres menús de cuenta, categoría y movimiento usan `bottom-full`/`z-40` en móvil y vuelven a abrir hacia abajo en escritorio. Movimientos tenía un único registro durante la revisión; no se reprodujo allí la superposición antes del cambio.

## Recorrido pendiente en navegador

1. Con una cuenta de prueba, recorrer Resumen, Patrimonio y Movimientos desde la navegación principal; abrir Ajustes desde el menú de cuenta. Solo el enlace de la página abierta debe tener `aria-current="page"`. En Ajustes deben verse las categorías agrupadas y los tipos de cuenta; `/dashboard/categories` sigue disponible como ruta anterior. La URL antigua `/dashboard/transfers` debe redirigir a Movimientos.
2. Repetir en anchos reales de 320, 375 y 768 px. La navegación inferior debe mostrar la acción Nuevo movimiento y las tres secciones sin partir palabras ni producir desplazamiento horizontal de toda la página.
3. Recorrer con `Tab` y `Shift+Tab` los enlaces, menús de cuenta, formularios y ventanas. El foco debe verse; `Enter` debe abrir las opciones. Cada modal debe cerrarse con `Escape` o un clic en el fondo, y permanecer abierto al pulsar dentro de la ventana.
4. Con datos sintéticos, crear o editar una cuenta, categoría, ingreso, gasto y transferencia. Verificar que esta última aparece una sola vez en la lista cronológica de Movimientos, que el filtro Traspasos la muestra y que los días corresponden a Buenos Aires. Abrir los modales de detalle, edición y eliminación, cerrar con Escape y comprobar el foco. Volver a Resumen mediante la navegación, sin recargar manualmente. Comprobar que saldos, totales, categorías y movimientos reflejan el cambio.
5. Cerrar sesión y abrir una URL privada directamente. Debe llevar al inicio de sesión. Con el segundo usuario de prueba, no deben aparecer datos del primero.
6. Comprobar los estados vacíos y los mensajes de error sin publicar datos financieros, tokens ni capturas de sesiones reales.

Si un paso falla, registrar ruta, ancho de pantalla, acción, resultado esperado y resultado observado. Detener las operaciones de escritura hasta entender si la última acción se guardó; recargar la lista antes de intentar de nuevo.

## Criterio para cerrar Fase 4

Corregir los fallos encontrados, repetir las verificaciones locales y completar el recorrido pendiente. Las capturas de portfolio deben usar exclusivamente datos sintéticos. Fase 5 (publicación) permanece fuera de alcance hasta cerrar esta revisión y contar con autorización específica.


## Estado actualizado al 6 de diciembre de 2026

Fase 4B cerrada. La prueba observada con Clerk creó referencias y movimientos sintéticos, comprobó saldos, duplicados y cierre automático del modal. El propietario confirmó persistencia, aislamiento y guardado de exportaciones. Ver docs/phase-4b-data-portability.md.

Las diez migraciones actuales están registradas en Supabase. Se verificaron metadatos de RLS, permisos y claves foráneas. La conservación de movimientos al eliminar cuentas tiene pruebas locales con roles sintéticos; todavía falta el recorrido de eliminación y reasignación desde la interfaz con datos desechables.

Resumen incluye selector ARS/USD y tres vistas de Actividad: Totales, En qué gastaste y De dónde vino. El resultado mensual aparece al centro de Totales. Las categorías tienen sus propios totales y porcentajes. Los modales cierran al completar una operación y conservan los errores visibles.

Los modales de borrar movimientos, empezar de cero y eliminar usuario se abrieron y cancelaron en navegador. Se comprobó que una frase incorrecta mantiene el botón deshabilitado y que Escape cierra. El borrado real de un usuario Clerk no se ejecutó.

La vista estrecha del navegador integrado tiene medidas interiores diferentes de las solicitadas. Se observó que el contenido cabía en su ancho, pero esto no acredita las medidas exactas de 320, 375 y 768 px.

### Pendientes para cerrar Fase 4

- Recorrido final responsive y teclado de las pantallas actuales.
- Comprobar el cierre automático y los mensajes de error en los nuevos flujos.
- Eliminar una cuenta sintética con movimientos, revisar el aviso, reasignar y comprobar aislamiento.
- Probar eliminación de usuario con una identidad Clerk desechable, incluyendo recuperación ante fallo entre Supabase y Clerk.
- Preparar capturas exclusivamente sintéticas.
- Revisar el diff final, ejecutar los controles requeridos y ordenar los cambios locales antes de un commit autorizado.

La auditoría de archivos y documentación del 6 de diciembre se describe en docs/security-review-2026-12-06.md.
