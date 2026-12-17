---
name: Obsidian Finances
description: Finanzas personales en grafito y violeta, con Inter para la interfaz y Doto para las cifras destacadas.
colors:
  canvas: "#0b0b0f"
  sidebar: "#101015"
  panel: "#15151c"
  raised: "#21212c"
  ink: "#ffffff"
  muted: "#ababba"
  subtle: "#8e8e9a"
  line: "rgb(255 255 255 / .08)"
  positive: "#34d399"
  negative: "#fb7185"
  info: "#38bdf8"
  action: "#c084fc"
  action-hover: "#dbb5ff"
  action-ink: "#190c29"
  accent-soft: "#281937"
  accent-line: "#61368b"
  primary-fill: "linear-gradient(110deg, #9333ea, #7425c8)"
  glass: "rgb(255 255 255 / .06)"
typography:
  headline:
    fontFamily: '"Inter", system-ui, sans-serif'
    fontSize: "1.875rem"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  title:
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.5556
    letterSpacing: "-0.025em"
  metric:
    fontFamily: '"Doto", "Inter", system-ui, sans-serif'
    fontWeight: 700
  body:
    fontFamily: '"Inter", system-ui, sans-serif'
    fontSize: "1rem"
    lineHeight: 1.6
  body-sm:
    fontSize: "0.875rem"
    lineHeight: 1.4286
  label:
    fontSize: "0.75rem"
    lineHeight: 1.3333
  button:
    fontSize: "0.875rem"
    fontWeight: 600
rounded:
  control: "10px"
  navigation: "14px"
  surface: "18px"
  highlight: "20px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "32px"
components:
  button-primary:
    background: "{colors.primary-fill}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "12px 20px"
  button-secondary:
    backgroundColor: "{colors.glass}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "12px 20px"
  button-secondary-hover:
    backgroundColor: "{colors.raised}"
  input:
    backgroundColor: "{colors.canvas}"
    rounded: "{rounded.control}"
    typography: "{typography.body-sm}"
    padding: "8px 12px"
  surface:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.surface}"
  summary-activity:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.surface}"
    padding: "{spacing.xl}"
  nav-current:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.action}"
    rounded: "{rounded.navigation}"
  filter-current:
    backgroundColor: "{colors.action}"
    textColor: "{colors.action-ink}"
    rounded: "{rounded.pill}"
    padding: "8px 16px"
---

# Sistema de diseño de Obsidian Finances

## Overview

La interfaz prioriza tres lecturas en Inicio. El saldo actual ocupa el primer plano, Actividad explica el resultado del período y las vistas previas muestran qué vence y cómo avanzan los ahorros. Los importes se pueden comparar a simple vista y cada tarjeta lleva a la tarea correspondiente.

## Colors

El bloque de configuración describe el tema oscuro. Los colores de la aplicación se definen en [globals.css](../src/app/globals.css) y las variantes claras en [account-menu.css](../src/app/account-menu.css).

| Uso | Oscuro | Claro |
| --- | --- | --- |
| Fondo y navegación | `#0b0b0f` y `#101015` | `#f4f5f8` y `#eef0f5` |
| Panel y superficie elevada | `#15151c` y `#21212c` | `#ffffff` y `#e7eaf2` |
| Texto principal y secundario | `#ffffff` y `#ababba` | `#222633` y `#596174` |
| Acción y foco | `#c084fc` | `#4359a5` |
| Ingreso o meta alcanzada | `#34d399` | `#216c49` |
| Egreso, saldo negativo o error | `#fb7185` | `#a83848` |
| Información y transferencias | `#38bdf8` | `#216d82` |

Mi cuenta ofrece Oscuro, Claro y Sistema. Los controles de tema tienen iconos y nombres accesibles. El formulario de Clerk acompaña el tema elegido. Las categorías y los objetivos usan colores personalizables. Cada estado incluye también texto, signo o porcentaje.

## Typography

[Inter y Doto](../src/app/layout.tsx) se cargan con `next/font`. La [hoja tipográfica](../src/app/typography.css) distingue los siguientes usos.

- **Inter** para navegación, formularios, listas y textos. En el panel, los títulos de página pasan de 24 a 30 px desde 640 px y usan peso 650. Los títulos de sección usan peso 600. Los textos secundarios suelen medir 14 px y las ayudas, 12 px.
- **Doto** en peso 700 para métricas destacadas con `metric-display`, como el saldo, el total mensual previsto y el ahorro acumulado. El saldo principal escala entre 1,65 y 2,5 rem.
- **Cifras tabulares** para importes y porcentajes. Mostrar moneda y signo cuando correspondan. Mantener las fechas y los importes de las filas legibles con Inter.

## Layout

El [panel privado](../src/app/dashboard/layout.tsx) ocupa hasta 1.600 px. Las páginas usan un ancho máximo de 72 rem y márgenes interiores de 16, 40 y 56 px según el ancho de pantalla. Los paneles suelen tener entre 20 y 24 px de relleno.

- **Desde 1.024 px**, la barra lateral de 238 px permanece visible al desplazarse. Nuevo movimiento aparece primero. Una línea lateral de 2 px, un fondo tenue y `aria-current` identifican la sección activa.
- **Por debajo de 1.024 px**, la cabecera conserva marca, Alertas y perfil. La barra inferior fija respeta el área segura y reserva la tercera posición para Nuevo movimiento. Hasta 699 px, muestra iconos con etiquetas accesibles y un botón circular de creación.
- **Inicio** coloca Próximo gasto fijo y Objetivos pendientes debajo de Actividad. Comparten fila desde 768 px. Movimientos del mes y Cuentas aparecen después, en dos columnas desde 1.280 px.

## Elevation & Depth

Los paneles comunes usan borde de 1 px y sombra suave. El saldo y el total mensual previsto comparten un fondo en degradado índigo y violeta con reflejos magenta. Los diálogos se superponen con sombra amplia y un velo oscuro. El acceso público utiliza un halo violeta detrás del formulario en modo oscuro.

## Shapes

Los campos habituales tienen radio de 10 px, los enlaces de navegación de 14 px, las superficies y diálogos de 18 px y los bloques destacados de 20 px. Los botones principales, secundarios y el selector de moneda usan extremos redondeados.

## Components

- **Acciones.** Los botones principales usan texto blanco sobre degradado violeta en oscuro y azul sólido en claro. Los secundarios tienen borde y fondo translúcido. Ambos miden al menos 48 px de alto. Los menús y cierres de diálogo reservan al menos 44 px de alto.
- **Campos y formularios.** Etiqueta visible, ayuda breve y foco de 2 px. En pantallas de hasta 639 px, el texto de los campos mide 16 px. Crear, editar y registrar pagos o aportes abre un diálogo contextual.
- **Actividad.** El panel neutro contiene las vistas Totales, En qué gastaste y De dónde vino. Los gráficos de anillo se acompañan con leyendas e importes. La curva junto al saldo muestra la evolución del resultado acumulado del mes.
- **Vistas previas.** Toda la tarjeta funciona como enlace. Una flecha indica navegación. El próximo gasto reúne fecha, tiempo restante, nombre e importe. Los objetivos muestran nombre, barra de color y porcentaje visible.
- **Objetivos.** El resumen separa las monedas. Las tarjetas pasan de una a dos columnas desde 768 px. El icono y la barra comparten el color elegido. El verde y el texto identifican metas alcanzadas. Editar y Eliminar están en el menú de tres puntos.
- **Personalización.** El [selector compartido](../src/features/settings/appearance-fields.tsx) ofrece una cuadrícula de iconos con desplazamiento vertical, muestras de color con nombre y vista previa.

## Do's and Don'ts

- Conservá el orden de lectura y el foco visible al navegar con teclado. En móvil, reservá espacio para la barra inferior.
- Acompañá cada gráfico con cifras o texto. Diferenciá el saldo actual, el resultado mensual y el disponible para gastar.
- Usá las transiciones de 150 ms de los botones y de 300 ms de las barras de progreso. Respetá la preferencia de movimiento reducido.
- Mantené la marca en sus [trazados originales](../public/brand/obsidian-finances.svg). Usá las variantes de la marca según el fondo.
