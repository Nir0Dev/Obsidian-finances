# Categorías y métodos iniciales

La referencia de Sandia separa categorías de ingreso y gasto de los tipos de método. En Obsidian se adoptan solo nombres genéricos; no se copian cuentas, saldos ni categorías personales.

## Categorías

La migración `20261124160000_default_categories.sql` prepara 18 categorías para cada usuario Clerk autenticado:

- Gastos: Comida y bebida, Deudas, Educación, Entretenimiento, Impuestos, Otros gastos, Ropa, Salud, Servicios, Supermercado, Suscripciones, Transporte, Viajes y Vivienda.
- Ingresos: Inversiones, Negocios, Otros ingresos y Sueldo.

La primera consulta de categorías invoca `ensure_default_categories()` con el token normal de Clerk. La función usa el `sub` del JWT, RLS y el rol `authenticated`. No recibe un `user_id` desde el navegador. Un registro privado por usuario marca que ya se inicializó. La función omite nombres que ya existan (sin distinguir mayúsculas), no cambia registros existentes y no vuelve a crear categorías editadas o eliminadas. Los usuarios existentes reciben los valores en su primera consulta posterior a la migración. La gestión está disponible en `/dashboard/settings`, agrupada en Egresos e Ingresos; `/dashboard/categories` sigue accesible como ruta anterior.

## Métodos y cuentas

El formulario de nueva cuenta ofrece las plantillas Efectivo, Banco, Billetera virtual y Otra. Seleccionar una completa el nombre y el tipo; la persona puede editarlos antes de guardar. La moneda y el saldo se mantienen bajo su control. **No se crean cuentas ni saldos automáticamente.** El tipo Otra requiere la migración local `20261125120000_accounts_other.sql`, que amplía el `CHECK` de `accounts.kind` sin modificar filas existentes. Los tipos de broker y exchange de Sandia quedan fuera de esta entrega porque Obsidian todavía no administra posiciones de inversión.

## Estado y verificación

La migración está preparada **solo localmente**. Hasta que se aplique al proyecto Supabase autorizado, el código conserva la lectura de categorías existentes si PostgREST responde `PGRST202` (función aún ausente). Cualquier otro error de inicialización se propaga; no se presenta como una lista vacía.

Las pruebas Node cubren la llamada RPC, el token Clerk sintético, la lectura posterior, el error de permisos y la validación del tipo Otra. `supabase/tests/default_categories_sql_editor.sql` comprueba en una transacción con `ROLLBACK` la inicialización única, personalización, aislamiento entre dos identidades sintéticas y ausencia de privilegios anónimos. `supabase/tests/accounts_other_sql_editor.sql` comprueba el tipo Otra y el aislamiento de una cuenta sintética. Ese SQL **no fue ejecutado**: faltan PostgreSQL y Docker locales, y no se aplicó ninguna migración remota. La CLI tampoco está instalada localmente; el intento de usar `npx` para una consulta remota de solo lectura falló por resolución DNS de `registry.npmjs.org`, antes de conectar con Supabase.

Antes de autorizar una migración remota, verificar proyecto/ref, rama, historial, destino y datos existentes. Después de aplicarla, ejecutar la prueba SQL sintética y comprobar con dos sesiones Clerk reales que cada usuario ve sus categorías y que puede editarlas o eliminarlas sin que vuelvan a aparecer.

## Editor visual en Ajustes

`20261125130000_settings_appearance.sql` añade icono y color a cada categoría y guarda preferencias privadas para las cuatro plantillas de método. En Ajustes se puede editar el nombre, icono y color de cada plantilla. El tipo de cuenta de la plantilla (efectivo, banco, billetera u otra) sigue fijo; las cuentas ya creadas no cambian cuando se renombra una plantilla. Al crear una nueva cuenta, se ofrece el nombre personalizado.

En categorías, el editor permite nombre, ingreso/egreso, icono y color. Cambiar ingreso por egreso (o al revés) exige confirmar que **todos los movimientos existentes de esa categoría cambiarán de tipo**. La función SQL lo hace dentro de una sola transacción con RLS y la clave foránea aplazada. Esto cambia los saldos y resúmenes históricos; no altera los importes ni las cuentas de esos movimientos. Si hay un conflicto de nombre, falla toda la operación.

El selector ofrece 84 iconos, la misma cantidad observada en el editor de Sandia: conserva los 22 identificadores iniciales y añade 62 opciones. Los SVG son de [Tabler Icons](https://tabler.io/icons), incluidos en `public/icons/tabler/` con su licencia MIT. Se sirven desde la propia app. Los iconos están en una cuadrícula de altura limitada con barra de desplazamiento vertical para que el modal no crezca demasiado.

La paleta usa los 24 valores hexadecimales observados en Sandia. Algunos tonos oscuros no contrastan suficiente sobre el panel de Obsidian; la vista previa y los iconos guardados usan una base clara para esos tonos. Cada combinación supera 3:1. Los colores tienen nombres accesibles y no se identifican únicamente por su aspecto.

Esta tercera migración también está **solo local**. El código conserva la lectura de categorías y plantillas anteriores mientras falta el esquema, pero crear categorías con apariencia, editar métodos y cambiar el tipo requieren aplicarla; el formulario informa ese requisito en vez de descartar iconos o colores sin avisar. `supabase/tests/settings_appearance_sql_editor.sql` prepara una prueba sintética con `BEGIN`/`ROLLBACK`, confirmación, actualización atómica y aislamiento de dos usuarios. No se ejecutó contra Supabase. Luego de aplicarla en el destino autorizado, hace falta probar con dos sesiones Clerk reales y revisar el cambio de saldo de un movimiento de prueba antes de usarlo con datos reales.
