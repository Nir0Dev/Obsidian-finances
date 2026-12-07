# Revisión del frontend — 24 de noviembre de 2026

Método: dos revisiones independientes, A de diseño y B de evidencia técnica. Evaluación del código y contraste numérico; sin validación visual en navegador. Alcance: portada Clerk, dashboard, navegación, formularios, tarjetas y patrimonio.

## Cambios de esta entrega

- `src/app/globals.css`: sombras compartidas para tarjetas y botones; respuesta de elevación, presión y estado deshabilitado. Se conserva la reducción de movimiento y el foco visible.
- `src/components/surface.tsx`: profundidad en las tarjetas compartidas mediante sombra, sustituyendo el borde como tratamiento de elevación.
- `src/components/patrimony-chart.tsx`: gráfico de anillo SVG, leyenda más grande con nombres completos, importes y porcentajes; ajuste de líneas y disposición flexible. El centro identifica moneda y saldos positivos; el total neto permanece separado.
- No se modificaron los cálculos, consultas, acciones financieras ni el esquema de base de datos.

## Diagnóstico

La identidad carbón/grafito/platino es coherente y adecuada para un producto financiero profesional. La profundidad aporta jerarquía sin efectos llamativos. El carácter propio todavía depende principalmente de la paleta: varias pantallas conservan patrones de paneles repetidos. No se comprobó la percepción real de las sombras en pantalla.

La carga cognitiva estimada es baja para consultar saldos y moderada para operar. La separación por moneda y las cifras tabulares ayudan; las acciones dentro de menús y los términos diferentes para transferencias aumentan el esfuerzo. El recorrido esperado transmite calma al entrar y consultar, con mayor tensión al borrar o vaciar movimientos. Es una inferencia del código, no una prueba con usuarios.

## Heurísticas Nielsen

Calidad provisional: 0 ausente o roto, 1 pobre, 2 parcial, 3 bueno, 4 excelente. Los puntos no sustituyen una revisión visual ni una prueba funcional con sesiones reales. No comparar como una mejora estadística frente al informe previo: el alcance de evidencia difiere.

| Heurística | Calidad |
| --- | --- |
| Visibilidad del estado | 3/4 |
| Correspondencia con el mundo real | 2/4 |
| Control y libertad | 3/4 |
| Consistencia y estándares | 2/4 |
| Prevención de errores | 3/4 |
| Reconocimiento antes que recuerdo | 3/4 |
| Flexibilidad y eficiencia | 2/4 |
| Estética y minimalismo | 3/4 |
| Diagnóstico y recuperación de errores | 2/4 |
| Ayuda y documentación | 2/4 |
| **Total provisional** | **25/40 — Aceptable** |

## Evidencia numérica

- Texto principal sobre panel: 13,45:1; secundario: 7,91:1; auxiliar: 5,85:1.
- Texto del botón principal: 12,84:1.
- Colores del gráfico sobre panel: entre 6,94:1 y 8,86:1.
- Colores vecinos del anillo entre sí: 1,01:1 a 1,27:1. La leyenda evita depender exclusivamente del color, pero faltan comprobaciones perceptuales.
- Panel frente a fondo: 1,09:1. La sombra es el tratamiento de separación; su efectividad visual queda pendiente.

## Prioridades pendientes

1. **P1 — Responsive con cifras largas:** revisar tarjetas de cuenta a 320 y 360 px y con zoom. Mantienen filas compactas que podrían comprimir nombres o desbordar. Es un riesgo inferido, no un fallo observado. Ruta sugerida: `impeccable adapt`.
2. **P1 — Lenguaje y acciones destructivas:** unificar «Mover plata», «Traspasos» y «Transferencias»; revisar el botón de vaciar movimientos, que comparte la apariencia primaria con crear y guardar. Ruta sugerida: `impeccable clarify` y `harden`.
3. **P2 — Muchas cuentas y proporciones pequeñas:** comprobar el anillo con sectores mínimos y más de ocho cuentas. La paleta se repite y no hay separadores. La lista textual conserva nombres, importes y porcentajes, pero la asociación visual necesita revisión. Ruta sugerida: `impeccable polish`.
4. **P2 — Apariencia Clerk:** el formulario es el componente nativo. No se verificó si su tema efectivo coincide con el fondo oscuro ni sus estados de error y recuperación. Ruta sugerida: `impeccable audit`.
5. **P2 — Recuperación de formularios:** revisar errores por campo, foco tras errores y salida directa para crear categorías cuando faltan. Ruta sugerida: `impeccable harden`.

Personas de mayor riesgo: principiante (terminología y neto frente a positivos), usuario móvil (importes y nombres largos), baja visión (texto auxiliar y límites de controles) y usuario con muchas cuentas (sectores pequeños y colores repetidos).

## Verificaciones y límites

- Ejecutados satisfactoriamente: `npm run lint`, `npm run typecheck`, `npm run build` y comprobación de whitespace en el diff de los archivos versionados de esta entrega.
- El detector se intentó con el launcher completo y falló: motor Impeccable 0.1.22 no instalado y sin permiso para crear su caché. No hay resultados del detector.
- El inventario del navegador devolvió `The browser access host is unavailable`. No hay capturas, overlay ni validación de teclado, móvil, zoom o accesibilidad completa.
- Sin servidor iniciado para esta revisión. Sin PRODUCT.md, DESIGN.md ni lista de exclusiones en las ubicaciones consultadas. Informe guardado en esta ruta de documentación; no es un snapshot del motor ni tiene tendencia automatizada.
- Rama `main`, HEAD `f4ead94a458fa45b8924a72588e14cbd413fcef2`; árbol con numerosos cambios previos. Esta entrega añade los cambios indicados arriba y este informe. Sin commit ni publicación.

**GO técnico local:** compilación y comprobaciones estáticas. **NO-GO para declarar validación visual final o avanzar a publicación:** faltan revisión renderizada y comprobaciones reales correspondientes.

Preguntas omitidas: el usuario ya definió la dirección y pidió implementar y reportar; las limitaciones quedan enumeradas sin abrir decisiones nuevas.
