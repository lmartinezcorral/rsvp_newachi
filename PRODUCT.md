# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(La misma interfaz se empaqueta como app de escritorio con Tauri 2 para Windows y Linux; no hay diseño nativo aparte.)

## Users
- **Usuario principal:** Luis, CEO de Somos Mobility.
  - Lee libros de negocio, tecnología y ciencia de su biblioteca Kindle personal: EPUB, PDF y los Markdown convertidos en `docs/biblioteca_kindle/md`.
  - Lee en sesiones cortas, de unos 10 minutos y uno o dos capítulos.
  - Quiere avanzar rápido, pero también detenerse a pensar y retener lo leído.
- **Usuarios secundarios:** cualquier persona que llegue a rsvp.newachi.mx. Usan la herramienta sin cuenta, con sus propios archivos.

## Product Purpose
- Es un lector de documentos y libros que combina dos maneras de leer sobre la misma posición:
  - **lectura rápida RSVP:** palabra por palabra en el centro, con punto focal;
  - **lectura en página**, tipo Kindle.
- Ayudas para retener lo leído:
  - capítulos detectados, con pausa para pensar al terminar cada uno;
  - sesiones por tiempo;
  - subrayados y notas;
  - búsqueda en el libro.
- También convierte libros y documentos a Markdown con los capítulos marcados.
- **Éxito:** el usuario retoma su libro donde lo dejó, lee uno o dos capítulos y puede volver a lo que subrayó.

## Positioning
- **Todo ocurre en el equipo del usuario.** No hay cuentas ni servidor, y los archivos no salen del dispositivo: la web procesa en el navegador y la app de escritorio usa herramientas locales (markitdown, Calibre, LibreOffice).
- **Estructura aunque el archivo no la traiga.** Infiere capítulos en libros mal convertidos, algo que ni Kindle ni los lectores RSVP comunes hacen.

## Operating Context
- **Biblioteca de origen:** `C:\Users\hulkmtz\Documents\My Kindle Content\NoteDocuments\Kindle_lmartinez` (78 libros: EPUB, PDF, MOBI y AZW3).
- **Conversión actual:** se hace a mano con `docs/biblioteca_kindle/convertir_lote.py`, que usa markitdown 0.1.6 en `Plan_2026\markitdown\.venv`, con Calibre y pdftotext como respaldo.
- **Dispositivos:** navegador de escritorio, celular y la app de escritorio instalada.

## Capabilities and Constraints
- **Formatos que lee:** `.md`, `.txt`, `.tex`, `.html`, `.xml` y texto plano. EPUB, PDF, DOCX, ODT, FB2 y RTF quedan en construcción en RSVP-LECTOR-02.
- **Solo en escritorio:** DOC, MOBI y AZW3 sin DRM, mediante LibreOffice o Calibre si están instalados.
- **Con DRM de Amazon:** no se pueden abrir y la app lo dice claramente.
- **Sin backend.** Es estático en Cloudflare Pages, es una PWA que funciona sin conexión y su CSP no permite terceros.
- **Escritorio con privilegios mínimos:** sin shell desde JS; los procesos externos se lanzan desde Rust con argumentos fijos.
- **Accesibilidad:** contraste WCAG calculado (7:1 automático y aviso por debajo de 4.5:1), foco visible, `prefers-reduced-motion` y objetivos táctiles de 44 px.
- **Idioma:** español de México en toda la interfaz.

## Brand Commitments
- **Marca:** RSVP de newachi, con la «V» resaltada como punto focal en el logotipo.
- **Acento de marca:** tono 14° (naranja coral `#ff6b4a`), que se recalcula para cumplir el contraste.
- **Tema elegido por el usuario:** color de texto, fondo, fuente y tamaño viven en 5 variables CSS.
- **Voz:** humana, de persona a persona, sin jerga ni anglicismos.

## Evidence on Hand
- Los 82 Markdown de la biblioteca del CEO sirven para probar, pero son libros con derechos y no se publican ni se usan como contenido de muestra.
- No hay testimonios, métricas de uso ni usuarios externos documentados, y no deben inventarse.

## Product Principles
1. **Los archivos del usuario no salen de su equipo.**
2. **Retener importa más que la velocidad:** cada función rápida tiene su pausa para pensar.
3. **Nunca perder el lugar del lector:** la posición es una palabra y sobrevive a cualquier ajuste.
4. **Si el archivo no trae estructura, la app la infiere** y lo dice con honestidad cuando no puede.
5. **Mínimas dependencias:** solo se agrega una librería cuando hacerlo a mano no tiene sentido (pdf.js).

## Accessibility & Inclusion
- WCAG 2.2 AA como piso: contraste 7:1 por defecto en el texto de lectura, fuentes del sistema (una de ellas «Legible»; Atkinson Hyperlegible autoalojada queda como mejora) y todo operable con teclado y lector de pantalla.
