# Obsidian Finances 2.0

Aplicación web de finanzas personales desarrollada como **proyecto de portfolio full-stack**. Permite organizar cuentas, registrar ingresos y gastos, transferir dinero entre cuentas propias y consultar un resumen financiero con datos persistentes, separados por moneda.

## Objetivo del proyecto

El objetivo es presentar una aplicación pequeña, funcional y demostrable que evidencie desarrollo full-stack y buenas prácticas: autenticación, autorización en el servidor, persistencia, aislamiento entre usuarios, cálculos financieros y pruebas automatizadas. El alcance actual es una **v1.0 para portfolio**, sin lanzamiento comercial previsto.

Las prioridades son el funcionamiento real, la seguridad y la corrección financiera, seguidas por la claridad del código y la experiencia de usuario.

## Estado actual — 8 de diciembre de 2026

**v1.0 funcional en etapa de prepublicación.** El código está disponible en [GitHub](https://github.com/Nir0Dev/Obsidian-finances); el despliegue y la validación desde una URL pública de Vercel siguen pendientes.

- **Implementado:** registro y sesiones con Clerk; cuentas y categorías propias; ingresos, gastos y transferencias entre cuentas de la misma moneda; dashboard con datos del usuario; exportación CSV e importación revisada de CSV/Excel.
- **Seguridad y corrección:** operaciones financieras protegidas en el servidor, aislamiento con RLS, importes decimales y saldos calculados desde los movimientos, sin sumar ARS y USD.
- **Verificación local al 8 de diciembre:** 74 pruebas aprobadas, comprobación de tipos correcta y lint sin errores, con dos advertencias. El build fue aprobado en el cierre anterior; no se volvió a ejecutar en esta revisión.
- **QA manual:** las fases 4 y 4B se cerraron el 7 de diciembre con la confirmación del propietario sobre las comprobaciones pendientes, incluida la persistencia y el aislamiento con usuarios distintos. Esa evidencia se distingue de las pruebas automatizadas.
- **Pendiente para completar la v1.0 publicada:** configurar Vercel y los dominios de autenticación, validar las variables de entorno y repetir el recorrido completo desde la URL desplegada, incluida la persistencia y el aislamiento entre usuarios.

`vercel.json` mantiene desactivados los despliegues automáticos por Git. La implementación local y la QA documentada no sustituyen la validación del entorno publicado.

## Stack

- Next.js (App Router), React y TypeScript
- Tailwind CSS
- Clerk para autenticación, vinculado a una aplicación de desarrollo existente
- Supabase PostgreSQL: esquema de cuentas, categorías y movimientos aplicado en el proyecto de desarrollo; las cuentas usan el token normal de Clerk y una clave pública
- Vercel: previsto para una fase posterior

## Ejecutar localmente

Requiere Node.js 22.16 o posterior (Node.js 24 recomendado) y npm. La CLI de Clerk guarda las claves de desarrollo en `.env.local`; ese archivo no se versiona. Desde `E:\Proyectos\Obsidian-Finances`:

```bash
npm install
npm run dev
```

Abrí `http://localhost:3000` para la portada. Al entrar en `http://localhost:3000/dashboard` sin sesión, Clerk te lleva a `/sign-in`.

Para usar cuentas reales, configurá personalmente en `.env.local` la URL pública `NEXT_PUBLIC_SUPABASE_URL` del proyecto `noajgkogaqoxzrnegxkl` y su `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` desde **Supabase Dashboard → Project Settings → API Keys**. También funciona la clave pública `NEXT_PUBLIC_SUPABASE_ANON_KEY` heredada. No uses `service_role` ni `sb_secret_` y no pegues claves en el chat. Reiniciá `npm run dev` después de editar el archivo.

`/dashboard/accounts` permite crear, editar y eliminar cuentas propias y muestra el saldo actual calculado. `/dashboard/settings` reúne las categorías privadas de ingresos y gastos y muestra los tipos de método disponibles; `/dashboard/categories` conserva el acceso anterior. `/dashboard/transactions` reúne ingresos, gastos y transferencias entre cuentas propias de la misma moneda en una lista cronológica; `/dashboard/transfers` redirige allí para conservar enlaces antiguos. También se puede iniciar una transferencia desde el menú de una cuenta. La migración `20261110163700_accounts_wallet.sql` permite billeteras virtuales. El resumen `/dashboard` permite elegir ARS/USD y mes. Actividad reúne Totales, En qué gastaste y De dónde vino, con gráficos de anillo y movimientos recientes. La guía de transferencias está en [docs/phase-3d.md](docs/phase-3d.md).

## Verificaciones

La evidencia de QA, el cierre de Fase 4 y los registros históricos están en [docs/phase-4-qa.md](docs/phase-4-qa.md). Las menciones antiguas a pendientes deben leerse junto con la nota de cierre al inicio de esa guía.

Las categorías y plantillas iniciales se describen en [docs/default-categories.md](docs/default-categories.md). La migración de categorías predeterminadas está preparada localmente y aún requiere validación SQL y autorización antes de aplicarse a Supabase remoto.

```bash
npm run lint
npm run typecheck
npm run build
npm run test:access
npm run test:accounts
npm run test:finance
npm run test:transfers
npm run test:supabase-client
node --test tests/dashboard.test.mjs
node --test tests/movements.test.mjs
npx -y clerk@latest doctor
```

## Estructura

```text
src/
  app/
    page.tsx             # Portada pública
    dashboard/
      layout.tsx         # Navegación del dashboard
      page.tsx           # Resumen financiero del usuario autenticado
      loading.tsx        # Espera durante la comprobación de sesión
      accounts/          # Cuentas persistentes y acciones protegidas
      categories/        # Categorías persistentes y acciones protegidas
      transactions/      # Ingresos y gastos persistentes y acciones protegidas
      transfers/         # Formulario, acción protegida y redirección antigua
    sign-in/             # Acceso con Clerk
    sign-up/             # Registro con Clerk
    globals.css          # Tokens visuales y Tailwind
  components/
    auth-controls.tsx    # Acceso y menú de usuario
    brand.tsx            # Marca compartida
    surface.tsx          # Superficie visual reutilizable
  proxy.ts               # Redirección temprana del dashboard
```

Las rutas `/sign-in` y `/sign-up` son públicas. Además del proxy, el layout, las páginas privadas y cada Server Action financiera comprueban la sesión. `.env.example` documenta los nombres de variables sin incluir credenciales.

La estructura SQL original está en [docs/phase-3a.md](docs/phase-3a.md). La [guía de Fase 3B](docs/phase-3b-accounts.md) explica cómo se verificaron las cuentas. El cliente Supabase usa el token de sesión obtenido por `accessToken`; cada solicitud crea su propio cliente. Los formularios no envían `user_id`: la base lo obtiene del token y RLS comprueba el propietario. Los importes `NUMERIC` se leen como texto y se calculan en centavos exactos. No se guarda un saldo duplicado. Las escrituras se realizan en Server Actions protegidas. El propietario informó que el dashboard muestra los resultados esperados con dos usuarios Clerk; las pruebas automatizadas locales usan datos sintéticos y no sustituyen esa comprobación real.

## Comprobación personal de la sesión

1. En una ventana privada, abrí `/dashboard`: debe llevarte a `/sign-in`. La portada, `/sign-in` y `/sign-up` deben seguir abriendo sin sesión.
2. Iniciá sesión con una cuenta de desarrollo propia. Al volver a `/dashboard`, comprobá que aparece tu resumen financiero y el avatar de `UserButton` en la navegación.
3. Abrí el avatar y elegí cerrar sesión. Intentá volver a `/dashboard` con la URL directa y con el botón Atrás: debe pedir ingreso nuevamente. Repetí la prueba con una subruta del dashboard cuando exista.

Las pruebas automáticas cubren solicitudes sin sesión; la interacción real de ingreso, avatar y cierre de sesión requiere esa comprobación en el navegador con una cuenta existente.


## Portabilidad de datos — estado al 4 de diciembre de 2026

En Ajustes → Tus datos:

- **Exportar extracto CSV:** todas las cuentas o una cuenta propia, con historial paginado, saldos iniciales y transferencias en una sola fila. Una cuenta sin movimientos sigue representada; las transferencias incluyen la información de la contraparte. Fechas de Buenos Aires y sin conversión de monedas.
- **Descargar plantilla CSV:** encabezados y un ejemplo ficticio para reemplazar. No crea cuentas ni categorías.
- **Importar CSV / Excel:** análisis automático al elegir archivo, resumen de cuentas/categorías nuevas, movimientos y duplicados, reutilizando las referencias existentes. Aceptar guarda el lote completo; Cancelar descarta la propuesta. Se puede resolver manualmente una asociación ambigua.

CSV y Excel usan las 14 columnas de la plantilla. Excel admite XLSX/XLS de varias hojas, sin fórmulas, con los importes y saldos como texto. Límite: 2 MB, 1000 filas; lectura binaria en subproceso con tiempo y heap limitados. No se guardan archivos originales ni se envían a servicios externos.

**Persistencia activa:** las diez migraciones actuales están registradas en Supabase. Las funciones de importación crean cuentas, categorías y movimientos de forma atómica y controlan reintentos. Las cuentas nuevas se crean con tipo Otra y saldo inicial cero. Se conservan nombres y monedas; los saldos iniciales exportados son informativos. Ver [estado de migraciones](docs/migration-status.md).

**Formatos admitidos:** plantilla Obsidian de 14 columnas y CSV de movimientos de Sandía de 9 columnas. XLSX/XLS pueden tener varias hojas. Se combinan las reconocidas y se informan las omitidas; máximo 50 hojas y 1000 filas reconocidas entre todas. PDF se rechaza.

**Datos sin método:** eliminar una cuenta conserva sus movimientos y vacía la referencia correspondiente. Una alerta aparece cuando hay pendientes y abre su lista para reasignarlos. Ver [movimientos sin método](docs/unassigned-movements.md).

**Borrado y cuenta:** Ajustes ofrece borrar movimientos, empezar de cero y eliminar el usuario. Cada opción exige una frase de confirmación. La eliminación del usuario limpia primero Supabase y después Clerk; si Clerk falla tras la limpieza, el mensaje permite reintentar. Requiere un inicio de sesión de menos de diez minutos.


Pruebas específicas:

```bash
node --test tests/data-portability.test.mjs tests/finance-import-sql.test.mjs
```

Ver contrato, implementación, pruebas y evidencia en [docs/phase-4b-data-portability.md](docs/phase-4b-data-portability.md). Fases 4 y 4B cerradas; las comprobaciones manuales finales fueron comunicadas por el propietario, no ejecutadas de nuevo por Codex.
