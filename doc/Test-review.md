# Flujo de revisión y validación previo a la implementación

## Revisión inicial

1. Identificar el entorno por el dominio y confirmar en Vercel el commit desplegado. La revisión original correspondió a producción y al commit e4b8afb0ddd015b8116c4981d6027fc8fa69612b.
2. Con fxbrowser y Playwright, comprobar el acceso sin sesión y el formulario de login en escritorio y móvil. Reservar el inicio de sesión al usuario y excluir credenciales, cookies y tokens de los resultados.
3. Revisar en paralelo el commit exacto con fxreview y fxsecurity. Inspeccionar lógica, pruebas, permisos, aislamiento, secretos y validaciones. Identificar efectos secundarios del renderizado antes de abrir páginas autenticadas.
4. Clasificar las comprobaciones como funciona, falla o no probado. Anotar evidencia, pasos, prioridad y causa de los pendientes.

## Requisitos confirmados

| Decisión | Criterio |
| --- | --- |
| Alcance | Corregir la aplicación y validar localmente con datos ficticios |
| Navegación | Consultar sin crear períodos, avisos ni categorías |
| Sincronización | Actualizar al guardar cambios y mediante una tarea diaria |
| Categorías | Inicializar al registrar la cuenta y respetar las decisiones de cuentas existentes |
| Alertas | Refrescar al volver a la pestaña o reconectar, conservando páginas y evitando duplicados |
| Producción | Evaluar la viabilidad después de las pruebas locales mediante consultas de solo lectura |

## Orden de ejecución acordado

1. Trasladar las escrituras a las operaciones de guardado, al webhook firmado de Clerk y a la tarea diaria.
2. Corregir la paginación de Alertas y preservar estados de lectura.
3. Probar migraciones e idempotencia con PGlite, reglas de saldo y crédito, aislamiento entre usuarios y los flujos locales de escritorio y móvil.
4. Ejecutar lint, comprobación de tipos y build. Registrar cualquier validación incompleta.
5. Comparar la versión candidata con la desplegada y comprobar el esquema, permisos, respaldo, cron, webhook y variables requeridas. El dictamen debe indicar si es apta, apta con condiciones o no apta, con evidencia para cada pendiente.

## Condiciones para una futura publicación

Verificar respaldo y recuperación, aplicar primero las migraciones compatibles, configurar el webhook de Clerk y comprobar la inicialización y sincronización. Después de publicar, verificar el cron y monitorear fallos. Una reversión de la aplicación debe preservar el historial financiero. La entrega Push real requiere evidencia de un dispositivo.
