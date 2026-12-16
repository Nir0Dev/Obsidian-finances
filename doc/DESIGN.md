---
name: Obsidian Finances
description: Cuaderno financiero nocturno con grafito, índigo claro y cifras fáciles de leer.
colors:
  canvas: "#14151b"
  sidebar: "#14151b"
  panel: "#1d1f29"
  raised: "#292d3b"
  ink: "#f0f1f8"
  muted: "#b3b7ca"
  subtle: "#9ca2b9"
  line: "#ffffff22"
  positive: "#8ed6b0"
  negative: "#e8a6a9"
  info: "#91cdd9"
  action: "#a9b7f3"
  action-hover: "#c4ceff"
  action-ink: "#1d2440"
  accent-soft: "#262d48"
  accent-line: "#515f98"
typography:
  headline:
    fontFamily: '"IBM Plex Sans", system-ui, sans-serif'
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  title:
    fontSize: "1.125rem"
    fontWeight: 500
    lineHeight: 1.5556
    letterSpacing: "-0.02em"
  body:
    fontFamily: '"IBM Plex Sans", system-ui, sans-serif'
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
  control: "6px"
  surface: "12px"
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
    backgroundColor: "{colors.action}"
    textColor: "{colors.action-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "12px 20px"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
  button-secondary:
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "12px 20px"
  button-secondary-hover:
    backgroundColor: "{colors.raised}"
  input:
    backgroundColor: "{colors.canvas}"
    rounded: "{rounded.control}"
    typography: "{typography.body-sm}"
    padding: "10px 12px"
  surface:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.surface}"
  summary-activity:
    backgroundColor: "{colors.accent-soft}"
    rounded: "{rounded.surface}"
    padding: "{spacing.xl}"
  nav-current:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.action}"
    rounded: "{rounded.control}"
  filter-current:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.action}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
---

# Sistema de diseño de Obsidian Finances

## Overview

**Creative North Star: "Cuaderno financiero nocturno"**

Obsidian es sobrio y cercano. El grafito oscuro sostiene la lectura, el índigo marca acciones y selecciones, y las cifras se comparan con facilidad. Las superficies ordenan la información por tarea y mantienen los importes cerca de su moneda y período.

Los controles buscan sentirse firmes y técnicos, con contornos claros. La dirección acordada para futuras iteraciones da más presencia a las capas y las sombras. Los valores de esta guía describen la interfaz vigente.

**Key Characteristics:**

- Grafito nocturno e índigo claro.
- Cifras tabulares con moneda y signo visibles.
- Controles firmes y contornos definidos.
- Listas compactas con separadores y acciones accesibles.

## Colors

El **grafito nocturno** es la base de página y barra lateral. Los paneles y superficies elevadas usan tonos progresivamente más claros. Los textos principal, secundario y auxiliar tienen roles diferenciados. El borde translúcido separa regiones y filas.

El **índigo claro** destaca la acción primaria y el foco de teclado. El índigo tenue y el borde de acento señalan selecciones y el resumen de actividad. El verde indica ingresos o resultados positivos y el rosa suave señala egresos, saldos negativos o errores. El cian sirve para detalles informativos, como transferencias. Las leyendas de Patrimonio y los iconos personalizados tienen sus propias paletas.

El menú Mi cuenta permite elegir Oscuro, Claro o Sistema. La preferencia se guarda en este navegador y se sincroniza entre sus pestañas. El modo claro conserva los roles de color con superficies claras e índigo más oscuro. Los formularios de Clerk siguen el tema elegido.

Los colores se definen en `@src/app/globals.css`. La apariencia de Clerk usa valores equivalentes en `@src/app/layout.tsx`.

## Typography

IBM Plex Sans se usa en toda la interfaz, incluidos los formularios de acceso. La versión variable latina se aloja en `public/fonts/ibm-plex-sans/`, con pesos de 400 a 700 y `font-display: swap`. Los títulos del área privada parten de 24 px y suben a 30 px desde `sm`. Los títulos de bloque habituales usan 18–20 px. Las filas, controles y textos secundarios suelen usar 14 px, y las etiquetas y ayudas breves usan 12 px. Los campos pasan a 16 px en pantallas estrechas.

Usar cifras tabulares para comparar importes, porcentajes y saldos. Conservar el signo y el código de moneda en el texto visible. La marca mantiene los trazados aprobados del SVG en `@public/brand/obsidian-wordmark.svg`.

## Layout

- El área privada tiene un contenedor máximo de 1.600 px y secciones de hasta 72 rem. El margen interior principal pasa de 16 px a 40 px desde `sm`, y a 56 px desde `lg`.
- En pantallas estrechas, marca, perfil y navegación ocupan la cabecera. Los tres enlaces ocupan el mismo ancho. Por debajo de 480 px, el icono va encima del nombre. A partir de ese ancho va a su lado. Desde `lg`, la navegación pasa a una barra lateral fija durante el desplazamiento, de 238 px.
- Las listas agrupan elementos relacionados con divisores. Los bloques de Resumen se apilan en pantallas estrechas. Movimientos del mes y gastos por categoría pueden quedar lado a lado desde `xl`, y las tarjetas de actividad por moneda desde `2xl`.
- Las separaciones entre elementos siguen una escala de 4 px. En paneles de administración es habitual usar 20–24 px de relleno, con separaciones más estrechas en filas.

## Elevation & Depth

Hoy la jerarquía de profundidad se apoya en el grafito del fondo, el tono de los paneles y los bordes. Los botones tienen sombra corta, que aumenta al pasar el puntero. Los diálogos usan una sombra amplia y un velo oscuro. La dirección acordada para futuros cambios pide capas más visibles, con sombras que expresen la separación entre fondo, contenido y superposición.

Las transiciones de controles duran 150 ms. El botón sube o baja 1 px según el estado. La configuración de movimiento reducido acorta las transiciones y desactiva el desplazamiento suave.

## Shapes

Los controles usan curvas contenidas (6 px), y las tarjetas y diálogos comparten esquinas de 12 px. Los bordes de 1 px delimitan controles, paneles y filas. Las formas redondas completas se reservan para muestras de color y barras pequeñas. La marca conserva las aristas de su SVG.

## Components

- **Botones.** La acción primaria lleva relleno índigo y texto oscuro. La secundaria tiene fondo transparente y borde. Ambas usan un mínimo de 48 px de alto y texto seminegrita. En menús y acciones compactas, los objetivos habituales son de 44 px.
- **Superficies.** Los paneles comunes agrupan contenido en una sola superficie con borde. La tarjeta de actividad usa el fondo y el contorno índigo para orientar la atención. `@src/components/surface.tsx`
- **Campos.** Etiqueta visible, fondo grafito, borde fino y foco índigo de 2 px. Las ayudas, mensajes y nombres accesibles explican el formato y el estado. `@src/app/dashboard/transactions/transaction-form.tsx`
- **Navegación y filtros.** Nombre visible, icono lineal cuando corresponde y selección marcada por fondo, contorno y texto índigo. Mi cuenta muestra avatar, nombre y correo al pie de la barra lateral en escritorio y junto a la marca en móvil. Su menú reúne perfil, seguridad, tema, Ajustes y cierre de sesión. Perfil y seguridad usan los paneles nativos de Clerk en español. `@src/components/dashboard-nav.tsx` · `@src/components/auth-controls.tsx`
- **Filas de Ajustes.** Un icono de 20 px dentro de un recuadro de 32 px acompaña el nombre. Editar tiene acceso directo, y la eliminación de categorías está en el menú de acciones. El selector usa iconos y muestras con nombre accesible y una vista previa. `@src/app/dashboard/categories/category-actions.tsx` · `@src/app/dashboard/settings/appearance-fields.tsx`
- **Datos financieros.** Resumen destaca ingresos, egresos y resultado por moneda. Las barras de gastos tienen importe y porcentaje escritos. El gráfico de Patrimonio acompaña la distribución con una leyenda textual. `@src/app/dashboard/page.tsx` · `@src/components/patrimony-chart.tsx`

## Do's and Don'ts

- Reservá el índigo claro para acciones principales, foco y selecciones. Usá grafito para sostener el contenido.
- Mostrá la moneda, el signo y el período junto a las cifras que los necesitan.
- Usá iconos junto a nombres visibles. Conservá el foco visible y los nombres accesibles para acciones compactas.
- Mantené los colores semánticos vinculados a su significado y acompañalos con texto o signos.
- Aplicá la sombra de acuerdo con la profundidad real de cada elemento y mantené las listas fáciles de recorrer.
