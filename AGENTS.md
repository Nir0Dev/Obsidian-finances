# AGENTS.md — Obsidian Finances 2.0

> Instrucciones operativas y objetivos del proyecto para Codex. Este archivo es la referencia principal de alcance, prioridades y reglas de trabajo. Antes de cada tarea, verificá el estado real del repositorio: los estados registrados aquí son una fotografía, no una garantía de que el código siga igual.

## 1. Misión del producto

Construir **Obsidian Finances v1.0**, una aplicación web de finanzas personales **funcional, estable, segura y presentable en un portfolio**. Su finalidad es demostrar desarrollo full-stack y buenas prácticas, **no lanzar por ahora un SaaS comercial**.

El recorrido mínimo debe permitir a una persona registrarse, iniciar sesión, crear cuentas, organizar categorías, registrar ingresos y gastos, transferir dinero entre sus propias cuentas, consultar un dashboard con datos reales, cerrar sesión y recuperar sus datos posteriormente. Ningún usuario debe poder acceder o modificar información financiera ajena.

**Prioridades:** funcionamiento real > seguridad y corrección financiera > claridad del código > experiencia de usuario > funcionalidades adicionales.

## 2. Stack definitivo

- **Next.js (App Router) + TypeScript:** aplicación, páginas y operaciones del servidor.
- **Tailwind CSS:** interfaz responsive; identidad visual oscura con acentos índigo.
- **Clerk:** registro, inicio de sesión, sesiones y perfil de usuario.
- **Supabase PostgreSQL:** persistencia financiera.
- **Supabase Row Level Security (RLS):** aislamiento de datos entre usuarios.
- **Vercel:** despliegues y demo pública.
- **Git / GitHub:** historial, revisión y presentación del código.

No agregar Express, Neon, Supabase Auth como sistema paralelo, BingX/exchanges, pasarelas de pago, suscripciones, Redux, microservicios ni dependencias nuevas sin una justificación concreta y aprobación si amplían el alcance.

## 3. Repositorio y entornos

- **Proyecto de trabajo:** `E:\Proyectos\Obsidian-Finances`.
- **Repositorio anterior:** `E:\Proyectos\Bingx-Dashboard`; solo referencia histórica, **no modificarlo ni copiar su Git, credenciales o datos**.
- **Supabase conocido:** proyecto `Obsidian-finances`, ref `noajgkogaqoxzrnegxkl`. El Dashboard muestra la rama `main`; la CLI 3.1.0 identifica ese mismo destino como entorno `production`. Confirmar el ref antes de cada operación remota.
- **Migración base aplicada:** `supabase/migrations/20261110142030_finance_core.sql`.
- **Clerk:** integrado con Supabase mediante **Third-Party Auth**.

**Antes de cualquier operación remota:** comprobar nuevamente proyecto, entorno, credenciales autorizadas, historial de migraciones y estado de datos. Nunca asumir que el destino sigue siendo el indicado aquí.

## 4. Arquitectura y reglas de seguridad

1. Proteger `/dashboard` y sus subrutas; comprobar autenticación en **cada operación sensible del servidor**, además de la protección de navegación.
2. Utilizar el cliente Supabase existente con el **token normal de sesión de Clerk** mediante `accessToken`; mantener un cliente por solicitud/contexto de usuario cuando corresponda.
3. Obtener `user_id` del usuario autenticado en el servidor. **Nunca confiar en el propietario enviado desde el formulario**.
4. Mantener RLS en todas las tablas financieras; las políticas deben usar la identidad verificada del token de Clerk (`sub`) de acuerdo con el esquema actual.
5. Mantener claves foráneas y restricciones que impiden relacionar registros de usuarios diferentes.
6. **No usar `service_role`, claves secretas administrativas ni deshabilitar RLS** para operaciones normales o para resolver errores.
7. No registrar, mostrar, copiar a documentos ni versionar tokens, cookies, JWT, contraseñas, cadenas de conexión o datos privados. `.env.local` debe permanecer ignorado; `.env.example` solo puede incluir nombres y valores ficticios.
8. Tratar los errores de Supabase de forma útil pero segura: logs técnicos sanitizados en servidor y mensajes claros para el usuario.
9. Distinguir siempre pruebas con mocks, pruebas SQL con roles/claims simulados y pruebas reales con dos sesiones Clerk; **una no reemplaza a la otra**.
10. Si hay errores de conexión, confirmar primero la disponibilidad del proyecto Supabase: en el pasado estuvo pausado y las operaciones fallaban por esa razón.

## 5. Funcionalidades obligatorias de v1.0

### Autenticación
- Portada pública, registro, login, logout, perfil y rutas financieras privadas con Clerk.

### Cuentas
- CRUD de cuentas propias: efectivo, banco y billetera (`wallet`).
- Moneda ARS o USD y saldo inicial.
- Saldo actual calculado desde el saldo inicial y los movimientos, **sin mantener saldos redundantes**.
- Eliminar una cuenta conserva sus movimientos con el método vacío. En transferencias solo se vacía el extremo correspondiente. Mostrar alerta únicamente cuando existan movimientos pendientes de asignar.

### Categorías
- CRUD de categorías propias de ingreso o gasto.
- Impedir categorías incompatibles con el tipo de movimiento.
- No eliminar categorías vinculadas a movimientos, salvo decisión de diseño explícita.

### Ingresos y gastos
- Crear, consultar, editar y eliminar movimientos propios, con cuenta, categoría, importe, fecha y descripción opcional.
- Recalcular los saldos al crear, modificar o eliminar.
- Importes positivos con precisión decimal; PostgreSQL usa `NUMERIC`.

### Transferencias entre cuentas (implementadas; validación integral pendiente)
- Solo entre **dos cuentas diferentes del mismo usuario y de la misma moneda** en v1.0.
- Restar del origen y sumar al destino por el mismo importe; **no contar como ingreso o gasto**.
- Registrar todo de forma **atómica** (éxito completo o ningún cambio), con protección ante reintentos/doble envío.
- Respetar RLS, relaciones, monedas, validaciones y cálculo de saldos.

### Dashboard real (implementado; validación integral pendiente)
- Sustituir datos ficticios por consultas reales del usuario autenticado.
- Mostrar saldos por cuenta y moneda, ingresos y gastos del período, últimos movimientos, transferencias y resumen básico por categoría.
- Fechas e importes en formato argentino; estados vacíos, carga y error.
- **No sumar ARS con USD sin una conversión explícita**.

### Presentación y publicación
- Experiencia accesible y responsive; diseño Obsidian coherente.
- README claro, `.env.example` sin secretos, capturas y flujo demostrable.
- GitHub del proyecto nuevo y despliegue estable en Vercel con sesiones y datos reales comprobados.

**Antes de publicar, por pedido expreso:** exportación de extractos CSV, descarga de una plantilla CSV e importación revisada de CSV y Excel; alcance y orden en `docs/phase-4b-data-portability.md`. **Después de v1.0:** filtros avanzados, presupuestos, patrimonio/inversiones manuales, tarjetas y cuotas, alertas, gráficos complejos y conversiones de divisas.

## 6. Estado conocido y prioridades

Este estado proviene de informes del agente y pruebas manuales comunicadas por el propietario. **Verificarlo contra el código actual antes de dar cualquier fase por terminada.**

| Fase | Alcance | Situación informada |
| --- | --- | --- |
| 1 | Base Next.js, Tailwind, interfaz inicial | Completada |
| 2 | Clerk, sesiones, protección del dashboard | Completada y probada manualmente |
| 3A | Tablas, migración y políticas RLS | Migración aplicada; pruebas SQL sintéticas aprobadas |
| 3B | Cuentas financieras persistentes | CRUD y aislamiento con dos usuarios comprobados |
| 3C | Categorías, ingresos, gastos y saldos | Implementada; se comprobó persistencia, recálculo al eliminar y aislamiento de movimientos |
| 3D | Transferencias entre cuentas propias | Implementada localmente; falta consolidar en la guía la evidencia del recorrido real con dos sesiones |
| 3E | Dashboard con información real | Implementada; pruebas locales aprobadas y comprobación con dos usuarios informada por el propietario |
| 4 | QA integral, accesibilidad, responsive y documentación | Cerrada el 7/12: el propietario confirmó todas las pruebas manuales pendientes |
| 4B | Portabilidad de datos: exportar CSV, plantilla e importar CSV/Excel | Cerrada: importación/exportación QA observadas; persistencia y aislamiento confirmados por el propietario |
| **5** | **GitHub y despliegue en Vercel** | **Preparación de GitHub autorizada; despliegue pendiente** |

Referencias útiles: `docs/phase-3a.md`, `docs/phase-3b-accounts.md`, `docs/phase-3c.md` y archivos `supabase/migrations/` y `supabase/tests/`. Último commit comunicado para Fase 3C: `f4ead94a458fa45b8924a72588e14cbd413fcef2`; pueden existir commits posteriores.

**Estado al 6 de diciembre de 2026:** Resumen permite elegir mes y ARS/USD. Actividad usa anillos y leyendas de Patrimonio en Totales, En qué gastaste y De dónde vino. Ajustes separa importación y exportación y ofrece borrado con confirmación escrita. La importación crea referencias al confirmar y admite varias hojas XLSX/XLS, CSV Obsidian y CSV de movimientos Sandía. PDF se rechaza. Las diez migraciones están registradas en Supabase. Fase 4 continúa; faltan QA integral y capturas sintéticas. Rama main, HEAD f4ead94, numerosos cambios sin commit. Verificar siempre el estado real.

## 7. Hoja de ruta y criterios para avanzar

**Actualización al 7 de diciembre de 2026:** Fase 4 cerrada según la confirmación del propietario sobre las pruebas manuales pendientes. Las menciones anteriores a pendientes describen el estado histórico. En Fase 5 se autorizó reutilizar y renombrar `Nir0Dev/Proyect_dashboard` como `Nir0Dev/Obsidian-finances` y reemplazar su `main` con el proyecto local. Mantener el repositorio privado. El repositorio heredó una vinculación con Vercel `bingx-finanzas`; `vercel.json` deshabilita los despliegues automáticos por Git. Revisar esa vinculación antes de habilitar publicación en Vercel; no desplegar sin autorización.

### Fase 3D — Transferencias (validación pendiente)

1. Inspeccionar el esquema **real** de `transactions`, el cálculo de saldos y las políticas vigentes.
2. Diseñar el cambio mínimo que garantice una transferencia atómica y trazable; preferir reutilizar el esquema si lo permite correctamente.
3. Si hace falta una migración, **prepararla localmente y solicitar aprobación antes de aplicarla** a Supabase remoto.
4. Implementar el formulario, su validación y la operación de servidor; evitar doble registro por reintentos.
5. Probar misma moneda, cuentas distintas, propiedad, intentos entre usuarios, edición/anulación según el diseño aprobado y errores de red.
6. Comprobar manualmente: transferir ARS 15.000 de una cuenta propia con ARS 50.000 a otra con ARS 0 deja ARS 35.000 y ARS 15.000; total combinado ARS 50.000. Persistencia después del login e aislamiento con usuario B.
7. Documentar pruebas y cerrar la fase **solo después de la comprobación real necesaria**.

### Fase 3E — Dashboard real

1. Reemplazar datos ficticios del dashboard autenticado.
2. Consultar registros del usuario con Clerk + Supabase y RLS.
3. Calcular métricas por moneda y período; reflejar cambios de cuentas, movimientos y transferencias.
4. Probar los cálculos con casos conocidos, estados vacíos y dos usuarios.

### Fase 4 — Estabilidad y portfolio

1. Seguir `docs/phase-4-qa.md`: comprobar en navegador el menú de usuario, Ajustes y el nuevo botón Crear cuenta; abrir/cerrar su modal sin guardar datos reales.
2. Revisar navegación, formularios, móvil (320, 375 y 768 px), foco de teclado, modales, accesibilidad y mensajes de error; corregir los fallos observados y el aviso de lint.
3. Ejecutar pruebas de regresión y un recorrido integral con dos sesiones Clerk y datos exclusivamente sintéticos; documentar por separado lo observado en navegador, lo comprobado con SQL y lo cubierto por tests locales.
4. Actualizar README, documentación y capturas con datos sintéticos. Cerrar Fase 4 solo cuando ese recorrido y las verificaciones locales pasen; después evaluar Fase 5 con autorización específica para publicar.

### Fase 4B — Portabilidad de datos (antes de Fase 5)

Estado operativo al 6 de diciembre de 2026: Ajustes ofrece tres acciones separadas: **Exportar extracto CSV**, **Descargar plantilla CSV** e **Importar CSV/Excel**. Seguir los pasos, decisiones de formato y criterios de aceptación de `docs/phase-4b-data-portability.md`. La importación siempre muestra una vista previa con errores y posibles duplicados antes de guardar. Mantener Clerk, RLS y el cliente Supabase de usuario; cualquier migración necesaria se prepara y revisa antes de aplicarse al remoto. Cerrar esta etapa y repetir la QA de Fase 4 antes de pasar a publicación.

**Cierre de 4B y continuación:** el historial remoto confirmó diez migraciones, incluida la conservación de movimientos sin cuenta. La importación observada creó tres cuentas, dos categorías y cuatro movimientos sintéticos, con duplicados y exportación verificados. El propietario confirmó persistencia y aislamiento con usuarios distintos. Seguir los pendientes de Fase 4 en docs/phase-4-qa.md. La eliminación de cuentas con movimientos y la eliminación del usuario Clerk requieren todavía QA de interfaz con datos desechables y autorización para borrarlos. Conservar todas las migraciones locales.

### Fase 5 — Publicación

1. Auditar archivos versionados e historial nuevo para evitar secretos.
2. Crear y vincular GitHub del nuevo proyecto sin arrastrar el historial del repositorio anterior.
3. Preparar Vercel y configurar variables de entorno de forma segura.
4. Revisar instancias y dominios de Clerk para Preview/Production y conexión con Supabase.
5. Verificar login, cuentas, categorías, movimientos, transferencias, dashboard, persistencia y aislamiento desde la URL publicada.
6. Publicar y documentar el enlace solo cuando el recorrido real sea estable.

## 8. Forma de trabajo obligatoria para Codex

### Al empezar cada tarea

- Leer este `AGENTS.md`, luego los archivos y documentos técnicos relevantes.
- Inspeccionar `git status`, rama, HEAD, scripts disponibles y el código real; **no confiar ciegamente en esta tabla de estado**.
- Explicar **en lenguaje sencillo** qué se va a construir, por qué, qué archivos cambiarán, qué parte haré yo y qué verificaciones faltarán.
- Seleccionar una entrega pequeña y comprobable. No refactorizar áreas no relacionadas.

### Durante la implementación

- Respetar el stack y reutilizar componentes, clientes y acciones existentes.
- Validar entradas y permisos en el servidor, no solo en el navegador.
- Implementar cálculos financieros coherentes; no mezclar monedas.
- Crear pruebas de regresión cuando se detecten fallos.
- Si una prueba depende de proveedores reales, **no afirmar que pasó** por superar mocks o pruebas sintéticas.
- No introducir librerías, servicios ni nuevas funcionalidades fuera de alcance sin explicar la necesidad.

### Código y pasos que debe realizar el propietario

- Para cambios de código, entregar al propietario el **código exacto listo para copiar**, la **ruta absoluta del archivo**, dónde insertarlo o qué bloque reemplazar, el orden de implementación y cómo verificarlo. **No editar archivos de código por cuenta propia**, salvo pedido explícito posterior.
- Acompañar **cada bloque de código** con una explicación detallada y en lenguaje sencillo: qué hace, qué entradas recibe, qué resultado produce, por qué va en ese archivo y cómo se relaciona con los demás bloques. Aclarar las validaciones y efectos de seguridad cuando correspondan; no dejar bloques sin explicación.
- Para SQL, comandos o configuración que deba aplicar el propietario, indicar la ubicación precisa, proyecto/entorno de destino, resultado esperado y cómo detenerse ante un error. No ejecutar cambios remotos sin autorización expresa.
- Señalar qué valores debe completar personalmente. Nunca pedir que pegue secretos, tokens o información financiera privada en el chat.
- La inspección y las pruebas locales de solo lectura están permitidas; distinguir claramente código propuesto de código ya implementado.
- Cuando el propietario avise que implementó el código entregado, revisar los cambios reales y ejecutar por cuenta propia las pruebas automatizadas pertinentes, `lint`, comprobación de tipos y `build`. Verificar los resultados y los flujos que puedan comprobarse sin modificar datos remotos; informar fallos, límites y pruebas manuales pendientes. No dar por validado el cambio solo porque el propietario indique que funciona.

### Autorización expresa antes de acciones sensibles

**No hacer sin autorización del usuario:**

- Ejecutar, revertir o reparar migraciones remotas, modificar políticas RLS o permisos de Supabase.
- Escribir, alterar, borrar o reiniciar datos remotos por tareas de QA automatizadas.
- Modificar claves, integraciones o configuración remota de Clerk/Supabase.
- Ejecutar `db reset` remoto, acciones destructivas o eliminación masiva.
- Crear repositorios remotos, hacer `push`, merge remoto o desplegar Vercel.
- Cambiar el alcance principal del producto o tocar `Bingx-Dashboard`.

Puede realizar inspección y pruebas **locales no destructivas**. Entregar los cambios de código para que el propietario los implemente manualmente, salvo pedido explícito posterior para editar archivos. Crear un commit **local** únicamente si el usuario lo pidió o el flujo de trabajo vigente lo autoriza; nunca confundir un commit con permiso para publicar.

### Verificaciones y cierre

- Ejecutar, cuando correspondan: `npm run lint`, `npm run typecheck`, `npm run build` y las pruebas automatizadas disponibles.
- Hacer `git diff --check` y revisar cambios por secretos.
- Documentar claramente qué se ejecutó, qué se simuló y qué depende de una verificación manual real.
- Informar: **resultado funcional, archivos cambiados, cambios de esquema, pruebas, pasos manuales, riesgos, rama/HEAD/estado Git, y GO/NO-GO para la próxima fase**.
- No avanzar automáticamente a otra fase ni declarar «completado» algo todavía no verificado.

## 9. Definición de terminado — Obsidian Finances v1.0

La versión de portfolio estará lista cuando:

- [ ] El registro, login, logout y las rutas privadas funcionan desde Vercel.
- [ ] Cuentas, categorías, ingresos y gastos se guardan, editan y eliminan conforme a las reglas.
- [ ] Las transferencias propias de la misma moneda son atómicas y mantienen el patrimonio total.
- [ ] El dashboard usa **datos reales**, no importes ficticios.
- [ ] La persistencia después de cerrar sesión funciona.
- [ ] El aislamiento entre dos usuarios reales se valida para las operaciones financieras.
- [ ] Los cálculos por moneda son correctos y RLS permanece activo.
- [ ] No hay secretos en Git ni en el cliente y no se utilizan claves administrativas para operaciones normales.
- [ ] Las pruebas y limitaciones están documentadas.
- [ ] El diseño funciona en escritorio y móvil.
- [ ] GitHub contiene el proyecto nuevo con README y Vercel presenta una demo estable.

**Regla final:** terminar una aplicación pequeña, segura y demostrable es más importante que añadir funciones que no lleguen a validarse.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
