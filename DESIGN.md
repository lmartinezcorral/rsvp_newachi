---
name: RSVP de newachi
description: Lector de libros con lectura rápida palabra por palabra y lectura en página, todo en el equipo del usuario.
colors:
  rsvp-text: "#e8e6e3"
  rsvp-bg: "#121212"
  rsvp-accent: "#ff6b4a"
  page-blanco-text: "#1a1a1a"
  page-blanco-bg: "#ffffff"
  page-sepia-text: "#3b2c1e"
  page-sepia-bg: "#f3e9d2"
  page-gris-text: "#e9e9e6"
  page-gris-bg: "#4a4a48"
  page-negro-text: "#d6d4cf"
  page-negro-bg: "#000000"
  hl-amarillo: "rgb(255 204 0 / 0.38)"
  hl-verde: "rgb(52 199 89 / 0.32)"
  hl-azul: "rgb(10 132 255 / 0.32)"
  hl-rosa: "rgb(255 55 135 / 0.3)"
typography:
  display:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif"
    fontSize: "clamp(1.9rem, 4.2vw, 3rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif"
    fontSize: "clamp(1.35rem, 3vw, 1.9rem)"
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif"
    fontSize: "1.15rem"
    fontWeight: 700
    lineHeight: 1.2
  body:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  brand:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif"
    fontSize: "1.05rem"
    fontWeight: 800
    letterSpacing: "0.12em"
  page-body:
    fontFamily: "Charter, \"Iowan Old Style\", Georgia, \"DejaVu Serif\", \"Times New Roman\", serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.6
  rsvp-word:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, \"Noto Sans\", sans-serif"
    fontSize: "56px"
    fontWeight: 400
    lineHeight: 1
rounded:
  mark: "0.2rem"
  cover: "0.3rem"
  control: "0.5rem"
  card: "0.75rem"
  sheet: "1rem"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "0.75rem"
  lg: "1rem"
  xl: "1.25rem"
  section: "2rem"
components:
  button:
    textColor: "{colors.rsvp-text}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.9rem"
    height: "44px"
  button-primary:
    backgroundColor: "{colors.rsvp-text}"
    textColor: "{colors.rsvp-bg}"
    rounded: "{rounded.control}"
    padding: "0.5rem 0.9rem"
    height: "44px"
  button-ghost:
    textColor: "{colors.rsvp-text}"
    rounded: "{rounded.control}"
    padding: "0.25rem 0.5rem"
    height: "36px"
  input-search:
    textColor: "{colors.rsvp-text}"
    rounded: "{rounded.control}"
    padding: "0 0.75rem"
    height: "44px"
  chip:
    textColor: "{colors.rsvp-text}"
    rounded: "{rounded.sheet}"
    padding: "0.1rem 0.5rem"
  chip-listo:
    backgroundColor: "{colors.rsvp-text}"
    textColor: "{colors.rsvp-bg}"
    rounded: "{rounded.sheet}"
    padding: "0.1rem 0.5rem"
  card:
    rounded: "{rounded.card}"
    padding: "1rem 1.25rem"
  drawer:
    backgroundColor: "{colors.rsvp-bg}"
    textColor: "{colors.rsvp-text}"
    width: "22rem"
---

# Design System: RSVP de newachi

## Overview

**Creative North Star: "El tema es del lector"**

La interfaz no impone una paleta: todo el color sale de cinco variables (`--rsvp-text`, `--rsvp-bg`, `--rsvp-accent`, `--rsvp-font`, `--rsvp-size`) que la app calcula desde el color de texto que el usuario elige y fija en `:root`. Los valores del frontmatter son los de fábrica (claro sobre oscuro); cualquier superficie nueva debe funcionar con cualquier paleta que cumpla 7:1, porque el usuario puede cambiarla. El único color de marca es el naranja coral de tono 14°, recalculado para leerse sobre el fondo vigente.

Es una herramienta, no un escaparate. La UI usa la pila tipográfica del sistema, sin webfonts ni peticiones de red; los bordes son de 1px derivados del texto; las superficies son planas y la jerarquía se construye con peso, tamaño y tono. Cada superficie tiene su modo: **Biblioteca** y **Conversor** son superficies para operar (densas, escaneables, con acciones a la vista); el **Lector** es para leer (el texto manda, la barra y el pie se apartan, los paneles se acomodan a un lado sin tapar).

**Key Characteristics:**
- Tema de 5 variables con contraste WCAG calculado: 7:1 para texto, 4.5:1 para el acento.
- Derivadas `--line`, `--soft`, `--muted` mezcladas desde texto y fondo, nunca colores fijos.
- Pila del sistema en UI; cuatro familias del sistema para leer; cero webfonts.
- Íconos propios de trazo, todos de `src/app/Icon.tsx`.
- Objetivos táctiles de 44px; foco visible de 3px en acento.
- Español de México, de persona a persona.

## Colors

Un solo acento cálido sobre neutros que el usuario controla; todo lo demás es texto y fondo mezclados.

### Primary
- **Naranja coral de marca** (`rsvp-accent`, tono 14°, saturación 0.85): letra focal de RSVP, la «V» del logotipo, anillo de foco, `accent-color` de rangos, casillas y barras de progreso, la marca de posición actual, errores y acciones peligrosas, el borde punteado de la zona para soltar. Se recalcula siempre: `autoColors()` busca la luminosidad más cercana a 0.5 que alcance 4.5:1 contra el fondo; si el texto del usuario ya cae a menos de 40° del tono de marca, el acento toma el complementario. En fondos de página, `accentOn(fondo)` hace el mismo ajuste.

### Neutral
- **Texto del lector** (`rsvp-text`): texto, botón primario invertido (fondo de texto, letra de fondo), segmento y pestaña activos.
- **Fondo del lector** (`rsvp-bg`): fondo de app, paneles, cajones, menús, tarjetas del lector. Se deriva del tono del texto con saturación ≤ 0.25, en L ≤ 0.12 (oscuro) o ≥ 0.93 (claro), hasta lograr 7:1.
- **Línea** (`--line` = texto al 18% sobre transparente): todos los bordes y divisores.
- **Suave** (`--soft` = texto al 6% sobre fondo): relleno de controles, campos, tarjeta «hoy», esqueletos.
- **Apagado** (`--muted` = texto al 72% sobre fondo): metadatos, cabeceras de tabla, notas.
- Mezclas del acento: 12% para avisos (`.banner`, `.notice`) con borde al 55%; 14% para el capítulo actual del índice; 25% al pasar sobre una palabra; 38% para `::selection`; 45% para el destello al saltar.

### Fondos de página (lectura en página)
Cinco opciones, todas ≥ 7:1: **Mi tema** (hereda el tema de Ajustes), **Blanco**, **Sepia**, **Gris** y **Negro** (valores en `page-*`). Al elegir una distinta de «Mi tema», `Reader.tsx` fija `--page-bg`, `--page-text` y `--rsvp-accent: accentOn(fondo)`; `.reader.themed` reasigna `--rsvp-text`/`--rsvp-bg` a los de página y **recalcula `--line`, `--soft` y `--muted` ahí mismo**, porque en `:root` siguen con los colores de la app. El fondo se extiende hasta los bordes de la ventana con `box-shadow: 0 0 0 100vmax` y `clip-path`. `--app-text`/`--app-bg` conservan el tema de la app.

### Subrayados
Cuatro colores translúcidos (`hl-amarillo`, `hl-verde`, `hl-azul`, `hl-rosa`) que se leen sobre cualquier fondo, sin radio y con `box-decoration-break: clone`. Un subrayado con nota añade subrayado punteado.

### Named Rules
**The Cinco Variables Rule.** Ningún color nuevo fijo en UI: usa `--rsvp-*` o una mezcla `color-mix` de ellas. La única excepción son los cuatro subrayados y las sombras negras translúcidas.

**The Contraste Calculado Rule.** El color que elija el usuario se ajusta en luminosidad antes que perder legibilidad: se sacrifica el tono exacto, nunca el 7:1. Toda paleta o fondo nuevo entra con ≥ 7:1 verificado con `contrastRatio()`.

**The Un Acento Rule.** El naranja marca foco, posición y alerta. No rellena botones ni superficies; solo marcas pequeñas (insignia de conteo, barra de avance, palabra actual). El botón primario es texto invertido.

## Typography

**Display Font:** pila del sistema (`--ui`: system-ui, -apple-system, Segoe UI, Roboto, Noto Sans)
**Body Font:** la misma pila en UI; para leer, la familia que elija el usuario
**Label/Mono Font:** `ui-monospace, Cascadia Mono, Consolas…` solo como opción de lectura

**Character:** UI neutra y nativa que se aparta; el carácter lo pone la fuente de lectura, que es del usuario.

Familias de lectura (`FONTS`): **Sans (sistema)**, **Legible** (Verdana…), **Serif de lectura** (Charter, Iowan Old Style, Georgia…; por defecto en página) y **Monoespaciada**. Todas del sistema, nada que falle sin conexión.

### Hierarchy
- **Display** (700, clamp(1.9rem, 4.2vw, 3rem), 1.2, -0.02em, `text-wrap: balance`): un solo h1 por vista en Biblioteca vacía; el Conversor lo baja a clamp(1.6rem, 3.5vw, 2.25rem).
- **Headline** (700, clamp(1.35rem, 3vw, 1.9rem), 1.2): título del libro en «hoy».
- **Title** (700, 1.15rem; 1.25rem en tarjetas del lector; 1.05rem en estantes): cabeceras de sección, cajones y tarjetas.
- **Body** (400, 16px, 1.5): toda la UI. Lead de 1.1rem con máximo 38rem.
- **Label** (600, 0.875rem): metadatos, `.small`, muestras; cabecera de tabla 0.8rem en `--muted`; leyendas de formulario en 700.
- **Marca** (800, 1.05rem, 0.12em): solo el logotipo, con la «V» en acento.
- **Números** con `font-variant-numeric: tabular-nums` en velocidad, contador de páginas, pie y tablas.

### Lectura en página
Tamaño de 14 a 34px (19px por defecto), interlineado 1.35 / 1.6 / 1.9, márgenes Estrechos / Normales / Anchos. `PagedView` mide la columna en em: **mínimo 20em, máximo 34em** (renglones de unos 70 caracteres). Si caben dos columnas de 20em más el medianil (≥ 3em), pasa a **dos columnas**; si no, una centrada. Párrafos sin margen y con sangría de 1.4em (salvo el primero, tras un título y listas); `hyphens: auto`; títulos de 1.45 / 1.2 / 1.05em con `break-after: avoid`.

### Lectura RSVP
La palabra usa `--rsvp-font` a `--rsvp-size` (24–96px, 56px por defecto), interlineado 1, y se encoge con el contenedor hasta un mínimo de 16px. La letra focal va en 700 y en acento, en la columna central de una rejilla `1fr auto 1fr`, siempre en la misma X.

### Named Rules
**The Cero Webfonts Rule.** Ninguna fuente se descarga. Una familia nueva entra en `FONTS` como pila del sistema con respaldos.

**The Kicker Prohibido Rule.** No hay rótulos pequeños sobre los títulos. El contexto va después del título, en `--muted`.

## Layout

Contenedor principal de máximo 64rem (84rem al leer), con márgenes laterales `clamp(1rem, 4vw, 2.5rem)`. Ritmo de 0.5 / 0.75 / 1 / 1.25 / 2rem. Biblioteca: bloque «hoy» en rejilla portada + texto, herramientas en fila, estantes con mosaico `auto-fill, minmax(8.5rem, 1fr)` y huecos de 1.5rem × 1.1rem. Conversor: zona para soltar, opciones en fila, tabla de trabajos con anchos de columna fijos para que no salten al cambiar de estado, y barra de acciones fija abajo.

Lector: ocupa la ventana sin scroll de página. Los cajones (índice, notas, apariencia) son una columna de 22rem a la derecha y el texto se reacomoda a la izquierda. El modo inmersivo de página oculta barra y pie, que vuelven al recibir foco.

Puntos de quiebre observados: **900px** (cajón a hoja inferior), 760px (panel de Ajustes a hoja inferior de 40vh), 720px (oculta etiquetas `.hide-sm`), 640px (pestañas a línea propia; tabla de trabajos a tarjetas), 560px (barra del lector en dos líneas), 520px («hoy» y herramientas en una columna).

**The Nada Tapado Rule.** En escritorio, un panel abre una columna propia; nunca cubre el texto. Solo bajo 900px el cajón se vuelve hoja.

## Elevation & Depth

Plano por defecto: profundidad por bordes `--line` y relleno `--soft`. Las sombras aparecen solo en lo que flota o responde.

### Shadow Vocabulary
- **Portada en reposo** (`box-shadow: 0 1px 0 var(--line), 0 4px 14px -10px rgb(0 0 0 / 0.6)`): libros en estante.
- **Portada al pasar** (`0 10px 24px -12px rgb(0 0 0 / 0.55)` + `translateY(-2px)`, 160ms).
- **Menú emergente** (`0 16px 40px -16px rgb(0 0 0 / 0.6)`) y **menú de selección** (`0 18px 40px -16px rgb(0 0 0 / 0.65)`).
- **Hoja inferior** (`0 -20px 40px -20px rgb(0 0 0 / 0.6)`).

**The Plano Hasta Flotar Rule.** Tarjetas, avisos y paneles fijos no llevan sombra; solo menús, hojas y portadas.

## Shapes

Esquinas suaves y escalonadas por tamaño: 0.2rem para marcas, 0.3rem para portadas (2:3), 0.5rem para controles, 0.75rem para tarjetas y menús, 1rem para el bloque «hoy», la hoja inferior (solo esquinas superiores) y las píldoras. Bordes siempre de 1px en `--line`; 2px discontinuo en la zona para soltar del Conversor, 3px discontinuo en acento para soltar en toda la ventana. Las muestras de subrayado son círculos de 32px.

## Components

### Buttons
- **Shape:** esquinas suaves (0.5rem), alto mínimo 44px, ícono y texto con 0.4rem de separación.
- **Por defecto:** relleno `--soft`, borde `--line`; al pasar, borde `--muted`. Deshabilitado al 45%.
- **Primario:** texto invertido (fondo `--rsvp-text`, letra `--rsvp-bg`), 600. Uno por grupo.
- **Fantasma:** sin fondo ni borde, 36px de alto (44px con puntero grueso); pulsado, toma `--soft` y `--line`.
- **Peligro:** solo cambia la letra al acento.
- **Focus:** `outline: 3px solid var(--rsvp-accent)` con 2px de separación en todo elemento.

### Chips
- **Estado de trabajo:** píldora 0.78rem/600 con borde `--line`; «trabajando» en acento, «listo» invertido, «error» con borde de acento.
- **Fondo de página:** cinco botones en rejilla con «Aa» en Georgia y nombre en 0.7rem; el elegido con contorno de acento de 2px.

### Cards / Containers
- **Corner Style:** 0.75rem (1rem en «hoy»).
- **Background:** transparente o `--soft`; tarjetas del lector sobre `--rsvp-bg`.
- **Shadow Strategy:** ninguna (ver Elevation & Depth).
- **Border:** 1px `--line`.
- **Internal Padding:** 1rem 1.25rem.

### Inputs / Fields
- **Style:** búsqueda con ícono dentro de una etiqueta con relleno `--soft`, borde `--line`, 0.5rem; el campo interno sin borde.
- **Focus:** el contorno de acento lo lleva la etiqueta (`:focus-within`).
- Rangos, casillas y barras de progreso usan `accent-color: var(--rsvp-accent)`.

### Navigation
- **Barra superior:** marca a la izquierda, pestañas (Biblioteca, Convertir…) a la derecha; pestaña activa con `--soft`, borde `--line` y 600. Bajo 640px las pestañas ocupan su propia línea a partes iguales.
- **Control segmentado:** marco de 1px, segmento activo invertido.

### Cajones del lector
Columna de 22rem con borde izquierdo `--line`. La cabecera (título y cerrar) y el campo de búsqueda quedan fijos al recorrer. **Bajo 900px** el cajón es una hoja inferior fija de máximo 72vh, esquinas superiores de 1rem y cabecera fija; se cierra con Esc o la X.

### Escenario RSVP
Palabra centrada con guías horizontales opcionales de 1px a ±0.95 del tamaño. Debajo: reproducir, velocidad «N por min» y progreso. Tarjetas de pausa («Retomas donde te quedaste», «Terminaste…», «Llevas N min de lectura») centradas sobre `--rsvp-bg`.

### Portadas
Imagen 2:3 o portada generada: fondo `--rsvp-text`, letra `--rsvp-bg`, degradado al acento al 35% en la esquina, título en 700 y formato en acento.

### Íconos
Solo `Icon.tsx`: rejilla de 24, trazo de 1.75, sin relleno (salvo reproducir), puntas redondeadas, 1.15em, `currentColor`. Un ícono nuevo se añade ahí con el mismo trazo.

## Do's and Don'ts

### Do:
- **Do** derivar todo color de `--rsvp-text`, `--rsvp-bg` y `--rsvp-accent`, y probar la vista con Negro, Sepia y Blanco.
- **Do** recalcular `--line`, `--soft` y `--muted` en cualquier contenedor que cambie texto o fondo, como hace `.reader.themed`.
- **Do** pasar el acento por `accentOn()` cuando el fondo no sea el del tema.
- **Do** dar 44px a todo objetivo táctil; con `pointer: coarse`, también a fantasmas, segmentos, menú de mosaico y muestras.
- **Do** respetar `prefers-reduced-motion` (sin transiciones ni animaciones).
- **Do** escribir en español de México, de persona a persona: «palabras por minuto», «del libro», «min para terminar el capítulo», «Retomas donde te quedaste».
- **Do** tratar Biblioteca y Conversor como superficies para operar, y el Lector como superficie para leer.

### Don't:
- **Don't** usar emoji en la interfaz.
- **Don't** usar franjas laterales de color en tarjetas, avisos o elementos de lista.
- **Don't** poner kickers ni rótulos sobre los títulos.
- **Don't** dibujar íconos fuera de `Icon.tsx` ni usar paquetes de íconos, fuentes de íconos o glifos.
- **Don't** cargar webfonts ni recursos de terceros.
- **Don't** rellenar botones o superficies con el acento; solo marcas pequeñas lo llevan de fondo.
- **Don't** usar jerga ni anglicismos («WPM», «progress», «settings»).
- **Don't** tapar el texto con un panel en pantallas de 900px o más.
