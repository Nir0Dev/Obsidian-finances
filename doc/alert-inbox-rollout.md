# Bandeja privada de vencimientos

La migración `20261220140000_alert_inbox.sql` es aditiva. Guarda vencimientos confirmados e impagos de tarjeta y ocurrencias pendientes de gastos fijos. El cron guarda hoy y mañana según la fecha civil de Buenos Aires, aun sin dispositivos. Al entrar o reconectar, la app recupera ambos días para esa sesión y reconcilia avisos pagados, cancelados o reprogramados. No envía un historial retroactivo. Se muestran pendientes vigentes de hasta 30 días; la migración no elimina registros de bandeja.

La bandeja no necesita claves VAPID. El cron sí necesita su secreto y acceso de servidor a la base. El aviso en el teléfono es genérico y optativo. Se reclama desde una cola persistente solo después de guardar el aviso, con un máximo de un envío genérico por dispositivo y día, el mismo lease y revalidación de sesión/obligación. El límite de 15 entregas por invocación no limita la bandeja. Con el cron diario no se garantiza otra invocación para reintentar dentro de la ventana horaria; no se reenvían avisos vencidos al día siguiente. Las claves y el aviso de prueba no cambian.

## Validación y salida

1. Aplicar primero la migración en una base desechable; usar Clerk Development y datos ficticios si se prueba con navegador. Con Web Push sin configurar, generar dos veces; abrir y reconectar y verificar una sola fila, lectura idempotente y aislamiento entre dos usuarios. Confirmar que leer no paga la deuda. Reprogramar y pagar una ocurrencia, y verificar que no se avise de nuevo.
2. Para producción, autorizar y aplicar la migración antes de publicar la app. Empezar con `ALERT_INBOX_ENABLED=0` si se necesita despliegue escalonado. El flujo anterior conserva los mismos registros de entrega, pero la sección de vencimientos sigue visible. Activar la bandeja quitando el indicador y revisar resultados del primer cron, el volumen y los errores. Un resultado HTTP aceptado no certifica entrega al teléfono.
3. Para volver atrás, recuperar el despliegue anterior o volver a `ALERT_INBOX_ENABLED=0`. No borrar tablas ni suscripciones. No ejecutar ambos despachadores manualmente. El viejo y el nuevo comparten el registro de entrega, de modo que cambiar de ruta no reinicia los envíos del día.

El HTTP 400 de Apple es una investigación separada. No se cambia TLS, VAPID, permisos ni datos de usuarios para esta funcionalidad.
