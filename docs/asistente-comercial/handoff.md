# Handoff — Asistente comercial (actualizado 2026-11-19)

Para retomar en una sesión nueva. Cómo funciona el módulo, cómo se configura y cómo se prueba
está en `docs/asistente-comercial/modulo.md`; esto es el estado, lo que falta y el orden para
seguir. El plan original (aprobado el 26/09) está en
`~/.claude/plans/buenas-ahora-quiero-que-flickering-haven.md`.

Para arrancar: "Leé docs/asistente-comercial/handoff.md y docs/asistente-comercial/modulo.md y
seguimos con lo que falta". **Empezar por § "Al 15/10", § "Estado al 12/10" y § "Lo primero en
la sesión nueva"; si es sobre el cotizador rápido, por § "Al 07/11".** El detalle de lo hecho el 12/10 está en `docs/asistente-comercial/auditoria-2026-10-12.md`.

---

## Al 07/11: cotizador rápido en producción

**Por qué.** JS lo usó mucho: 104 presupuestos guardados entre el 26/09 y el 05/11. Funciona, pero no le resulta expeditivo escribirle todo. Cada presupuesto le lleva unos 4,6 min de mediana, y sólo un tercio es espera.

**Qué se hizo:**
- **Diseño:** un equipo de agentes y un análisis del uso real en producción (sólo lectura).
- **Prototipo:** https://claude.ai/artifact/G8nibwjcBsZXfD42gpWifY. JS lo probó («me encantó») y pidió implementarlo.
- **Construido y desplegado:** `/comercial/asistente/cotizar`, con un botón «Cotizar» en el asistente.
  - Commit `5dc07a4` en main, también en la rama `feat/cotizador-rapido`.
  - Deploy `andamios-jcgn3vzdb` (Ready, production) con `npx vercel --prod --yes` desde un worktree limpio.
  - Sin migraciones.

**Todo el detalle está en `docs/asistente-comercial/cotizador-rapido.md`:** qué es, cómo está hecho, el uso real, las etapas, lo probado y lo pendiente.

**Lo esencial para retomar:**
- **Cada presupuesto del cotizador es una conversación del asistente con su borrador.** El cajón «Asistente» de la pantalla es el mismo chat sobre el mismo presupuesto.
- **La pantalla usa las mismas herramientas que el chat, pero sin el modelo** (`/api/comercial/asistente/cotizador/:id/accion`, con lista permitida): catastro, conflicto de canal, buscar clientes, `editar_presupuesto`, `nuevo_borrador` desde un S0, PDF y `guardar_presupuesto_odoo`.
  - El Confirmar del guardado ejecuta la acción sin un turno del modelo (`/cotizador/acciones/:id`).
  - Toma el mismo candado que el chat: si el chat está respondiendo, la pantalla espera (409).
- **Lo que carga la pantalla entra al borrador por `aplicarFormulario`** (`src/lib/cotizador-rapido/formulario.ts`, puro y con tests).
  - Sólo toca lo que maneja la pantalla, y sólo si cambió.
  - Lo propio de la pantalla va en el campo nuevo `DatosBorrador.cotizador`, que es `null` en los presupuestos hechos sólo por el chat.
  - Los textos de la propuesta salen solos (`textosAutomaticos`) mientras el vendedor no los edite a mano.
- **El motor corre también en el navegador** para mostrar el precio al instante. El servidor guarda a los 0,7 s con la versión del borrador (409 si cambió) y es el que manda.
- **«Pegá y completo»** (`interpretar.ts`): una llamada a `claude-opus-5-5` con esfuerzo `low` y salida estructurada, que tarda unos 5 s y cuesta unos US$ 0,02.
  - Llena sólo los campos vacíos.
  - Lo que choca con lo cargado vuelve como cambio para aplicar.
  - Lo deducido se confirma con ✓ antes de guardar.
- **Prueba sin escribir en Odoo:** `npx tsx --env-file=.env.local --tsconfig tsconfig.json scripts/test-cotizador-rapido.mts`.
  - Usa la base, el catastro y Odoo reales, cuesta unos US$ 0,02 y limpia al final.
  - Pasó el 07/11: Florida 375 → vecina 371, conflicto de canal con otro técnico, sin faltantes y guardado propuesto.

**Decisiones por defecto** (como en el prototipo; JS las puede cambiar):
- los metros del catastro se usan con un botón, no se precargan;
- gestoría opcional;
- render obligatorio de elegir;
- ✓ obligatorio en lo que deduce la IA.

**12/11: confirmar lo que dedujo la IA con un botón** (pedido de JS, que quedaba trabado en «Faltan 1 para guardar»).
- **El problema:** la IA puede marcar como deducido cualquier campo de `CAMPOS_IA` (CUIT, domicilio, contacto…), pero sólo «Metros lineales» y «Altura» tenían el ✓ Confirmar. Un dato deducido de otra sección no se podía confirmar y bloqueaba el guardado. Además, «Confirmá lo que dedujo la IA (1)» llevaba a la sección del tipo y no decía qué dato era.
- **El arreglo** (`src/components/cotizador/editor.tsx`):
  - el aviso «La IA completó X datos» (`id="ia-confirmar"`) muestra cada dato deducido como un botón con ✓ y su nombre (`ETIQUETAS` de `propuesta.ts`; al pasar el mouse, la cita), que lo confirma solo, y un botón «Confirmar todo»;
  - el faltante dice qué datos son («Confirmá lo que dedujo la IA: CUIT») y lleva a ese aviso;
  - el aviso se ve en ámbar mientras quede algo por confirmar.
  - El ✓ que ya estaba en los metros y la altura sigue igual.

**12/11: lo que falta en rojo y las secciones completas achicadas** (pedido de JS: «que lo que falta se vea en rojo» y «que no se vea todo de una»).
- **Lo que falta, en rojo desde el principio** (antes sólo al intentar guardar): `Seccion` (`campos.tsx`) lee de `FaltasContext` lo que le falta. Lo arma el editor a partir de la lista «Faltan para guardar», y el render cuenta en «Jornadas y render». La sección va con el borde y el título en rojo y la lista de lo que le falta debajo del título. El campo puntual no se marca: los faltantes del motor son por sección.
- **Las secciones completas se achican a un renglón en verde**, con un resumen, por ejemplo «✓ Cliente · Milenia Fitz Roy S.A · CUIT 33-…». Se abren tocándolo y se cierran con «Achicar». Si el foco entra en una sección, queda abierta aunque se complete, para no cerrarse mientras se escribe. Una sección sin `resumen` no se achica nunca.
- **JS pidió primero que las secciones aparecieran de a una.** Se le propuso achicarlas en vez de esconderlas, y lo aceptó: con «Pegá y completo» la IA llena varias a la vez, y el vendedor a veces carga fuera de orden.

**12/11: «Para seguir» no mostraba los presupuestos hechos sólo en el cotizador** (JS los rehízo 7 veces creyendo que se habían borrado).
- **Causa:** `listarConversaciones` traía 40 ordenadas por `ultimo_mensaje_at` (NULLS LAST). Un presupuesto armado sin el chat no tiene mensajes, así que quedaba afuera.
- **Arreglo** (`src/lib/asistente/datos.ts`): trae dos tandas, las que tienen mensajes y las que no, y las ordena juntas por `actividad`, que es lo más nuevo entre el último mensaje y el `updated_at` del borrador. El «hace X» de «Para seguir» usa `actividad`.
- **Limpieza:** se archivaron 6 duplicados de Milenia Fitz Roy (Fitz Roy 2109) y quedó el de las 8 líneas (`ac1839ae`).
- **Ojo:** el push a main despliega solo (integración de Vercel con Git).

**12/11: el alcance del desglosado, con «Mejorar con IA»** (pedido de JS).
- **El campo** «Trabajo» pasó a ser «Alcance: qué le vamos a brindar y para qué», en un textarea. Se guarda en el mismo `DatosCotizador.trabajo`, sin migración.
- **En la propuesta:** si es un párrafo (`esAlcanceRedactado`), va tal cual a la Sección 1 y la plantilla le suma «En **dir**, por un período de **N días**». La referencia sale de la negrita (`referenciaDelAlcance`). Una frase corta (los presupuestos de antes) sigue con la plantilla «Provisión, armado y desarme de **X**…».
- **«Mejorar con IA» / «Redactar con IA»:** `POST /api/comercial/asistente/cotizador/:id/alcance` → `src/lib/cotizador-rapido/alcance.ts`. Es una llamada a `claude-opus-5-5` con esfuerzo `low`, con lo escrito y los conceptos de los renglones (sin montos), y cuesta unos US$ 0,01. No toca el borrador: la pantalla muestra la propuesta con «Usar este texto» o «Descartar». Su costo, igual que el de `interpretar`, todavía no se registra en Uso.

**12/11: tres arreglos del desglosado** (`secciones.tsx`, pedido de JS):
- **Renders:** se ven 6, primero los del tipo y los de por defecto. «Ver toda la biblioteca (N)» muestra todos, también los de otros tipos. El elegido se ve aunque no esté entre los 6.
- **Tab en los montos:** salta al monto del renglón siguiente (Shift+Tab, al anterior) y deja el número seleccionado (`data-monto-fila`). En el último renglón, Tab sigue normal.
- **«Agregar renglón» en el orden de JS:** mano de obra armado, mano de obra desarme, alquiler N días, traslado de envío, traslado de retiro, memoria de cálculo, técnico de SyH, gestoría, etapa y renglón libre. La mano de obra va en dos renglones, con el mismo producto de Odoo que antes (`productoParaConcepto`).

**19/11: el mail del cliente nuevo ya no es obligatorio** (JS: «muchos no usan mail»; Tomás lo pide, pero si no lo pasan se cotiza igual). Se sacó `email` de los datos que exige `faltantesParaEmitir` (`borrador.ts`) para dar de alta un cliente nuevo; vale para el cotizador y para el chat. Sin mail, el cliente se crea en Odoo sin `email` y «mandar por mail» pide a qué dirección, como ya hacía. Siguen obligatorios la razón social, el contacto, el celular y el domicilio.

**19/11: varios renders y pegar una captura** (JS: «que el cotizador me permita seleccionar varios renders, no uno solo, para que luego aparezcan en el presupuesto, y que si quiero pegar una captura de pantalla en la sección de renders me lo permita»).
- **Varios:** en «Jornadas y render» cada render se elige o se saca tocándolo, y lleva un número: el orden en que sale en el PDF. Se suben varias fotos propias (el selector acepta varias) y se mezclan con las de la biblioteca. «Sin render» borra todas. Sin ninguna elegida, vuelve a faltar el render.
- **Pegar:** clic en la sección de render y ⌘V (Ctrl+V), o el botón «Pegar captura», que lee el portapapeles (el navegador pide permiso la primera vez). La captura se sube como foto propia (`subirAdjunto`) y se suma al final. Sólo PNG o JPG, porque el PDF no lee otros formatos.
- **Datos:** la principal sigue en `render.eleccion/renderId/path` (así el chat, la tarjeta de Tomás y los presupuestos viejos no cambian) y las demás van en `render.extras` (`{ renderId | path }[]`, hasta 8, sin repetidas), con `[]` por defecto en `borradorVacio`. Las funciones `rendersElegidos`, `renderDesde`, `alternarRender` y `agregarRender` están en `formulario.ts`, con tests. `usar_foto_como_render` del chat cambia sólo la principal.
- **PDF:** `imagenesDelRender` (`pdf.ts`) baja todas en orden. Con 1 o 2 imágenes, igual que antes; con 3 o más van de a dos por fila (`documento.ts`), cada fila entera en una página, el título con la primera y la nota al final. Probado con 1, 3 y 5 renders reales: con 5 PNG de la biblioteca el PDF pesa unos 11 MB, por si hace falta achicar las imágenes al armarlo.
- **Pendiente:** al volver a abrir un presupuesto, las fotos propias se ven sin miniatura («Foto propia»), porque la vista firmada es sólo de la sesión en que se subieron. No se probó en el navegador con sesión.

**19/11: un guardado rechazado ya no pierde lo cargado** (17f4a19; JS perdió lo hecho en COSAGO S.R.L. con un cartel «…characters» abajo a la derecha). El alcance del desglosado tenía tope de 300 caracteres en `esquema.ts`: al pasarlo, el PUT respondía 400 en cada guardado y `persistir` (`editor.tsx`) ponía `pendiente = false`, así que el borrador que volvía del servidor pisaba lo de la pantalla. Ahora: topes holgados (alcance 4000, conceptos y motivos 1000, textos de la propuesta 20000, citas de la IA 2000) y un texto más largo se corta (`transform`) en vez de rechazar todo; si un guardado falla sin ser conflicto, queda pendiente (no lo pisa nada y se reintenta con el próximo cambio) y el aviso lo dice en castellano; `beforeunload` avisa al cerrar o recargar con algo sin guardar. Tests en `esquema.test.ts`.

**20/11: la oferta larga ya no aplasta el PDF** (49b6398; S03105 BENCEN, 17 renglones). «Sección 3: Oferta» era un `View` con `wrap: false` más alto que una hoja y react-pdf aplastaba la página entera (aviso «Node of type VIEW can't wrap between pages…»). Ahora arranca en hoja nueva y se parte por renglón (cada renglón `wrap: false`, título y encabezado con `minPresenceAhead`, totales y subtotal en letras en un bloque). Igual los adicionales. Para ver un PDF localmente: `datosPropuestaDe` + `generarPdfPropuesta` con `npx tsx --env-file=.env.local`, y pasarlo a PNG con PDFKit (no hay poppler).

**03/12: un «&» en el nombre del cliente cortaba el PDF al bajarlo** (5efec8e, en producción; S03209, con un «&» en la razón social, bajó cortado y sin `.pdf`, y la bandeja de clientes no lo dejaba adjuntar). storage-js pega `&download=<nombre>` a la URL firmada sin codificarlo. Ahora se firma sin `download` y el nombre va codificado con `conNombreDeDescarga` (`src/lib/supabase/descarga.ts`, con test): PDFs del asistente (`pdf.ts`, la conversación) y adjuntos de la bandeja (`medios/[id]`). Probado contra Storage real.

**04/12: el canon locativo del PDF decía el subtotal** (9a693ee, en producción; S03220: «el precio base del alquiler es de $46.340.500» con mano de obra, fletes e ingeniería adentro, en vez de $17.455.500). Pasaba cuando no hay renovación calculada (`renovacionPct` null), o sea en los desglosados del cotizador rápido; fachada, bandeja y alquiler ya salían bien por el bullet de la renovación. Ahora el bullet usa `precioBaseDelAlquiler` (`totales.ts`): el canon locativo que ya calcula el motor (líneas que no son de única vez); si todo es de única vez, el subtotal como antes. `datosPropuestaDe` pasa `canonLocativo` en `totales`. Tests en `motor.test.ts` y `formulario.test.ts`; la S03220 regenerada localmente dice $17.455.500. Los PDFs ya mandados no cambian: hay que volver a generarlos. En esa misma S03220 había además (de la carga, no del código, no se tocó): la memoria de cálculo dos veces ($1.250.000 de más si no fue a propósito), el técnico de SyH «opcional» en el alcance pero sumado en la oferta, y «incluye la gestión del permiso» sin renglón de gestoría, contra las aclaraciones que dicen que no incluye habilitaciones. **Posible mejora:** que el desglosado avise un renglón repetido (misma descripción o producto de ingeniería dos veces).

**Lo primero en la sesión nueva:**
1. **Preguntarle a JS cómo le fue con el cotizador en uso real.** Si guardó algo en Odoo desde ahí, revisar la orden: es la primera vez que se guarda sin el chat.
2. **El costo de `interpretar` no se registra en `asistente_mensajes`:** no entra en la pestaña Uso ni en el tope diario. Sumarlo.
3. **Pendientes del cotizador:**
   - armador de cuotas en la pantalla (hoy se pide por el chat);
   - al re-emitir, copiar los renglones de la orden vieja (hoy se muestran como referencia);
   - probarlo en el celular.
4. **Deploy:** desde la copia principal no conviene, porque `.claude/` pesa unos 9 GB (worktrees) y no hay `.vercelignore`. Usar un worktree limpio, o agregar un `.vercelignore` con `.claude/`.

---

## Al 15/10

Entre el 12 y el 15/10 no se tocó el código del asistente. Lo que contó JS el 15/10:

- **Opus 5.5:** «me anduvo perfecto». Queda como modelo.
- **Re-editar con el PDF adjunto** (lectura por `file_id`, `leer_pdf_propuesta`): JS re-editó
  y anduvo perfecto. Probado con uso real.
- **Consulta de CUIT en ARCA:** postergada otra vez («por ahora no»). No ofrecerla hasta que JS
  la pida.

---

## Estado al 12/10

El 12/10 se hizo una auditoría con 6 agentes (arquitectura, tokens, rapidez, UX, comportamiento
y API) y se ejecutó entera. El plan, los datos y el estado de cada ítem están en
`auditoria-2026-10-12.md`, con el resumen final al principio.

**En producción:**

| Qué | Dónde |
| --- | --- |
| Opus 5.5 para las conversaciones nuevas (`asistente_modelo` = `claude-opus-5-5`, esfuerzo `medium`) | PR #7 |
| `costoUsd` corregido. Antes contaba ~10 % de más: cobraba a 2x el caché de 5 min y no tenía la lectura de 5.5 | PR #7 (`costo.ts`) |
| Guarda `block_binding: drop_block` para los modelos con el pensamiento atado a la conversación | PR #7 (`turno.ts`) |
| Bloque 1 de bugs. Se arreglaron: charla rota después de un corte, tarjetas vencidas con Confirmar, duplicados en Odoo (`x_asistente_ref` = borrador), plazo duro de 265 s, WhatsApp con 549, «avanza» y texto que vuelve al cuadro | PR #9 |
| Bloques 2 a 6. Los grupos: costo, rapidez, instrucciones, pantalla del celular, pestaña Uso, «esto estuvo mal», RLS, WhatsApp y tests | PR #10 |
| Criterio v4. Cambios: §3 sin casos de la época, §9 editar antes que re-emitir, «desglosado» = D | migración `20261012000010` |
| Guiones de evaluación (`scripts/eval-asistente.mts`) | PR #10 y #11 |

- **Migraciones aplicadas el 12/10 y verificadas:** `20261012000004` (feedback), `…05` (RLS) y
  `…10` (criterio v4). Se aplicaron con
  `npx supabase db query --linked --workdir <repo> -f <ruta absoluta>`. No hay
  `SUPABASE_DB_URL`, así que `apply-migration.mjs` y `probar-migracion.mjs` no corren.
- **Decisiones de JS del 12/10:**
  - con cuotas, el ajuste CAC va por cuota por defecto;
  - se puede guardar sin CUIT, con aviso (un CUIT inválido sigue bloqueando);
  - §3 y §9 del criterio, como quedaron en la v4;
  - **la voz en vivo se apagó** (ver abajo).
- **Probado:**
  - e2e contra Odoo real dos veces (S02835 y S02836, borradas);
  - los 18 guiones pasan los chequeos obligatorios, por US$ 2,79 en total;
  - 641 tests.

**Voz en vivo: apagada desde el 12/10.** JS: «gasta plata y no se va a usar». Nadie la usaba
desde el 29/09 y en obra andaba mal.
- **Cómo se apagó:** se borró `ELEVENLABS_AGENT_ID` de Vercel (Production) y se redesplegó.
  Sin esa variable desaparece el botón Hablar (`hayVoz()` en `src/lib/voz/elevenlabs.ts`), y el
  botón de voz del compositor sólo graba.
- **El dictado sigue:** grabar un audio que se transcribe con Scribe usa sólo
  `ELEVENLABS_API_KEY`. Es lo que sirve en obra y cuesta ~US$ 0,40 por hora de audio.
- **Para volver a prenderla:** cargar `ELEVENLABS_AGENT_ID` = `agent_6901m3exw16xeykr468230jm6t73`
  en Vercel (Production) y redesplegar. El agente sigue configurado en ElevenLabs.
- **Pendiente:**
  - **Plan de ElevenLabs: JS canceló el Creator (US$ 22 por mes) el 12/10.** Sigue activo hasta
    el **26/10** y después la cuenta pasa al plan gratuito, sin cerrarla, así que la clave sigue.
    En el último mes se usaron ~6.400 de 131.000 créditos, con las pruebas de voz incluidas.
    **Después del 26/10, verificar que el dictado siga transcribiendo.** No está confirmado que el
    plan gratuito permita la transcripción por API. Si da error, hay dos caminos: ocultar el
    micrófono (sin la clave, `hayVoz()` lo apaga) o contratar el plan más barato que lo cubra;
  - el código de la voz en vivo (`modo-voz.tsx`, `/api/comercial/asistente/voz/llm`, el
    agente) quedó sin uso; se puede borrar más adelante, junto con `ELEVENLABS_LLM_SECRETO`.

**Usuarios:** sigue usándolo sólo JS. Gabriel y Jorge todavía no tienen usuario.

## Historia: estado al 06/10

Lo que sigue es el estado anterior al 12/10. Varias cosas de «Lo que falta» ya están hechas:
la pantalla de uso, los guiones, las trabas 1, 3 y 4, y el criterio §9. El estado vigente es el
de arriba.

En producción: `https://andamios-os.vercel.app/comercial/asistente` y `/comercial/parametros`.

| Qué | Estado |
| --- | --- |
| Chat: texto, dictado, fotos, planos, audios transcriptos | ✅ En producción |
| Presupuestos: motor, borrador, PDF, guardar en Odoo con confirmación, re-emitir, mail | ✅ Probado punta a punta contra Odoo real |
| Consultas de Odoo y pendientes del día | ✅ |
| Tablero de planificación (sólo lectura) | ✅ Desde `c9cc288` |
| Voz en vivo (ElevenLabs) | ✅ Probada por el agente real en modo texto y por JS desde la app |
| Opcionales estándar (concertina, técnico de SyH, memoria de cálculo) | ✅ Desde `2ddfa47`, con el criterio v2 (ver § siguiente) |
| Mensaje de WhatsApp para el cliente, solo y con su nombre | ✅ 26/09 a la noche (ver § más abajo) |
| A Odoo va sólo la base (sin opcionales) | ✅ 26/09 a la noche; S02715 y S02716 corregidas |
| Buscador de conversaciones, archivar y eliminar las vacías | ✅ 26/09 a la noche (ver § más abajo) |
| Voz en vivo más fluida (ElevenLabs, esfuerzo `low`, respuestas descartadas) | ✅ `0ea373a` (ver § más abajo) |
| Frente del lote verificado contra el catastro de la Ciudad | ✅ 26/09 a la noche (ver § más abajo) |
| Pegar capturas con Ctrl/Cmd+V | ✅ 28/09, `17dab45` |
| Las tarjetas (confirmar, PDF, WhatsApp) quedan a la vista al terminar | ✅ 28/09, `062d0aa` |
| Esfuerzo del chat en `medium` | 28/09, en Parámetros (no es código). A medir (ver § "De código") |
| La pantalla sigue un turno que no le llega por el stream (recarga, otra pestaña, celular) | ✅ 28/09, `b2093df` (ver § Reglas) |
| Internet: busca y lee páginas (CAC, IPC, datos públicos), con fuentes debajo de la respuesta | ✅ 28/09, `0bc4f9a`. **Sin probar con el asistente real: lo prueba JS** (ver § Reglas) |
| Render propio desde una foto del chat, y guardarlo en la biblioteca si el vendedor quiere | ✅ 28/09, `bf19409` (ver § Reglas) |
| La tarjeta del mensaje de WhatsApp sigue ahí al recargar | ✅ 28/09, `ebea983`: sale de la historia (`ultimoMensajeParaCliente`, 3 tests) |
| WhatsApp | Construido y probado simulando a Meta. **Sin configurar: lo postergó JS** |
| Parámetros de cotización (7 pestañas) | ✅ |
| Editar un presupuesto de Odoo con el mismo número | ✅ 06/10, `6a5cc7f`. **Sin probar guardando en Odoo** (ver § "Lo que se hizo el 06/10") |
| Plan de pagos en cuotas (e-cheqs) como tabla en el PDF | ✅ 06/10, `25ba402`. **Sin probar con el asistente real** (ver § "Lo que se hizo el 06/10") |

**Commits en main:**

- **26/09:**
  - `d4538c5`: el módulo;
  - `c9cc288`: el tablero y la doc de ElevenLabs;
  - `2ddfa47`: los opcionales estándar y este handoff;
  - `de3a070`: el mensaje de WhatsApp y la base sola en Odoo;
  - `d3a5106`: el buscador de conversaciones;
  - `0ea373a`: la voz más fluida;
  - `29d73c2` y `42a7239`: el frente del lote y el criterio v3.
- **28/09:**
  - `17dab45`: pegar capturas;
  - `062d0aa`: las tarjetas a la vista;
  - `b2093df`: la pantalla sigue una respuesta que no le llega en vivo;
  - `ebea983`: la tarjeta de WhatsApp al recargar;
  - `0bc4f9a`: internet;
  - `bf19409`: el render propio desde el chat y la biblioteca;
  - `c89c495` y `719d100`: sólo documentación.
- **06/10:**
  - `25ba402`: el plan de pagos en cuotas.
  - `6a5cc7f`: editar presupuestos de Odoo con el mismo número.

**Base y servicios:**

- **Supabase:**
  - migraciones `20260926000001` a `…08` aplicadas. La `…06`, después del deploy de `2ddfa47`;
    la `…07` (la búsqueda), antes del deploy del buscador; la `…08` (criterio v3), después de
    `29d73c2`;
  - criterio v3 vigente (el frente del lote contra el catastro);
  - lista de alquiler JUN26 (48 piezas) activa.
- **Odoo:** campo `sale.order.x_asistente_ref` (id 37954).
- **ElevenLabs:**
  - la cuenta es de JS;
  - el agente es "Asistente ABA" (`agent_6901m3exw16xeykr468230jm6t73`), configurado por API;
  - la voz la eligió JS: femenina argentina, `2KrcT8wE5IyKnWz2nknz` (la de fábrica era
    *Eric*, `cjVigY5qzO86Huf0OWal`);
  - las variables `ELEVENLABS_API_KEY`, `ELEVENLABS_AGENT_ID` y `ELEVENLABS_LLM_SECRETO` están en
    Vercel (Production) y en `.env.local`.
- **Sin datos de prueba:** base, Storage y Odoo verificados limpios. En ElevenLabs
  (Conversaciones) quedan unas charlas de prueba.
- **Usuarios:** lo usa sólo Joaquín (admin), y a diario: del 26 al 28/09 guardó 8 presupuestos
  reales y re-emitió 2, todos bien. Gabriel y Jorge todavía no tienen usuario.

### Lo que se hizo el 06/10

**Plan de pagos** (pedido de JS, con una tabla de e-cheqs de ejemplo). Detalle en el doc del
módulo, § Plan de pagos.

- **Herramienta nueva:** `plan_de_pagos`, al final de la lista. Las conversaciones abiertas
  pierden el caché una vez (~US$ 0,40).
- **Campo nuevo del borrador:** `planPagos`, en `borradorVacio()`. El resultado trae
  `planPagos` calculado.
- **Faltante nuevo:** `plan_pagos`.
- **Instrucciones:** una línea en § "Cómo trabajás un presupuesto". Rige para las
  conversaciones nuevas; las abiertas lo saben por la descripción de la herramienta.
- **PDF:**
  - la tabla va debajo de "Forma de pago" y, si no hay texto, la viñeta dice "según el
    siguiente detalle";
  - de paso, ninguna viñeta de Condiciones Económicas se parte entre dos hojas. Antes podía
    quedar la viñeta sola al pie.
- **Probado:**
  - 9 tests nuevos (86 en total). El ejemplo de JS da los mismos números al peso, incluido el
    redondeo de la cuota 2 en la columna con IVA;
  - un PDF de muestra mirado página por página.
- **Sin probar:** una charla real con el asistente (~US$ 1). Lo prueba JS en una conversación
  nueva: pedir las cuotas con un presupuesto cotizado y mirar la tabla en la vista previa.
- **Entre el 28/09 y el 06/10** no se tocó el asistente.

**Editar presupuestos existentes** (pedido de JS: "ahora sólo puede crear nuevas y
cancelarlas"). Detalle en el doc del módulo, § Editar un presupuesto.

- **Lo que decidió JS el 06/10:**
  - se puede editar aunque la oferta esté vencida, y al guardar se renueva la vigencia;
  - los precios se mantienen; si el motor da otro, el vendedor decide;
  - las órdenes de otro vendedor las edita sólo un admin (Joaquín).
- **Herramienta nueva:** `editar_presupuesto`, al final de la lista. Las conversaciones
  abiertas pierden el caché una vez.
- **Instrucciones:** el punto 2 de "Qué hacés" ahora dice editar o re-emitir. Rige para las
  conversaciones nuevas.
- **Al guardar una orden que ya existe** (también las que el asistente guardó en la misma
  charla):
  - ya no se pisan el vendedor ni el técnico. Esto resuelve la traba 5 de las charlas
    (S02732);
  - el resumen muestra qué cambia contra Odoo;
  - se escribe `validity_date`.
- **Probado:**
  - 6 tests en `edicion.test.ts` (92 en total);
  - una simulación SÓLO DE LECTURA contra Odoo y la base reales: las 4 órdenes del asistente
    más recientes (S02797, S02796, S02782 y S02781) abren sin diferencias, y la S02412 y la
    S02612 se copian y vuelven idénticas;
  - el script no quedó en el repo.
- **Sin probar:** guardar una edición de verdad contra Odoo (una charla real, ~US$ 1). Hacerlo
  con una orden en presupuesto que se pueda tocar.
- **Para que lo decida JS:** el criterio §9 dice que un presupuesto viejo se re-emite. Ahora se
  puede editar. Si quiere, se ajusta el texto del criterio en Parámetros → Criterio.
- **`npm test` falla en esta máquina:** Node 22.16 no corre `.ts` sin
  `--experimental-strip-types`. No es de este cambio. Mientras tanto:
  `node --no-warnings --experimental-strip-types --test "src/lib/**/*.test.ts"`.

### Lo que se hizo el 28/09

**Primero se miró el uso real** del 26 al 28/09:
- 23 conversaciones y 10 acciones en Odoo, todas bien;
- las 8 órdenes nuevas (S02717 a S02732) sin líneas de opcionales, y la oportunidad igual al
  neto;
- el mensaje de WhatsApp salió siempre con el nombre;
- gasto: US$ 4,6 a 6,5 por día, unos US$ 1,5 a 2 por presupuesto guardado.

**Lo que pidió JS, en orden:**
1. **Pegar capturas** en el chat con Ctrl/Cmd+V (`17dab45`).
2. **Ver las tarjetas** de confirmar y de WhatsApp sin hacer scroll (`062d0aa`). El chat
   bajaba hasta el final del hilo y las tarjetas se dibujaban después.
3. **"Piensa demasiado":** se midió (§ "De código") y se bajó el esfuerzo del chat a
   `medium`. Sonnet 5 hoy no anda (§ Reglas).
4. **"Se quedó trabajando":** la página se recargó a mitad de una respuesta. El turno terminó
   en el servidor, pero la pantalla nunca se enteró (`b2093df`).
5. **La tarjeta de WhatsApp** se perdía al recargar (`ebea983`).
6. **Consulta de CUIT tipo cuitonline:** se postergó. Queda el camino por ARCA y un problema de
   seguridad con la clave del certificado (§ "Lo que falta").
7. **Internet** (`0bc4f9a`), porque para la tribuna no pudo buscar el CAC.
8. **Render propio.** La S02740 (tribuna) se guardó con "render propio" y sin imagen. El
   asistente no podía tomar la foto del chat e inventó una opción del panel para subirla, que
   no existe. JS pidió además que pregunte si la deja en la biblioteca.

JS también preguntó si se puede mandar un mensaje mientras el asistente piensa. No se puede, a
propósito: el botón pasa a "Parar" y el servidor atiende un turno a la vez.

### Opcionales estándar (26/09 a la tarde)

**Pedido de JS:** en toda bandeja y fachada tienen que salir, como opcionales:

- la concertina, al 10 % del metro lineal (ya existía como parámetro; ahora sale por defecto);
- el técnico de Seguridad e Higiene, a $ 250.000 por jornada;
- la memoria de cálculo, a $ 1.250.000 + IVA.

**Cómo quedó:**

- Los agrega solo `opcionalesEstandar` (`src/lib/asistente/borrador.ts`); no depende de que el
  asistente se acuerde.
- El técnico de SyH cobra las jornadas de armado + desarme (una jornada corta cuenta entera). Si
  todavía no se saben las jornadas, no aparece.
- **Pasados los 6 m de altura, la memoria de cálculo va en la base** (Decreto 911/96, criterio
  §6.1), con un aviso. 6 m justos siguen como opcional. **JS lo aprobó el 26/09.**
- Si el vendedor saca un opcional, queda en `opcionalesDescartados` y no vuelve al recalcular.
  Vuelve si se agrega a mano con `agregar_complementario`.
- La concertina sale como opcional si no se dice nada: `cotizar_bandeja` tiene
  `concertina: "opcional"` por defecto.

**Archivos:**

- `src/lib/cotizador/{tipos,tarifas,complementarios,prueba-tarifas}.ts`;
- `src/lib/asistente/{borrador,herramientas}.ts`;
- `src/lib/asistente/opcionales.test.ts` (6 tests nuevos; en total pasan 39);
- las dos migraciones y la documentación.

**Probado** con el asistente real y un PDF de vista previa:

- una bandeja de 12 m.l. da $ 1.680.000 de base, con los opcionales concertina $ 168.000,
  técnico (2 jornadas) $ 500.000 y memoria $ 1.250.000;
- «sacá el técnico» y después «cambiá a 15 m»: el técnico no vuelve y la concertina pasa a
  $ 210.000.

**Migraciones (las dos aplicadas el 26/09, en este orden):**

1. `20260926000005`: agrega los parámetros `syh_jornada` e `ingenieria_memoria`. Se aplicó antes
   del deploy.
2. `20260926000006`: se aplicó después del deploy de `2ddfa47`. Hizo tres cosas:
   - creó el criterio v2, con cuatro líneas cambiadas (§3.3, §4.8 y el punto 11 del checklist);
   - renombró `ingenieria` a "Ingeniería — obras complejas";
   - borró el rango viejo `syh`.

Verificado después:

- criterio v2 vigente y único;
- el motor carga las tarifas nuevas;
- las conversaciones nuevas arrancan con el v2;
- el historial registra los cuatro cambios.

### Mensaje de WhatsApp para el cliente (26/09 a la noche)

**Pedido de JS** (charla de la S01917 → S02716): que junto con el PDF final salga solo el
mensaje para el cliente, dirigido a él por su nombre y amable. Antes había que pedirlo, y salía
"Hola, ¿cómo estás?" sin nombre porque el borrador no tenía contacto.

**Cómo quedó:**

- La plantilla está en `src/lib/asistente/mensaje-cliente.ts`, con 5 tests. Saluda por el
  nombre, nombra la obra (lo que viene en mayúsculas de Odoo pasa a "Riobamba 651") y, si es
  una re-emisión, dice "la propuesta actualizada".
- El nombre de pila lo pasa el modelo (`mensaje_whatsapp.nombre`). En Odoo los particulares
  están de las dos maneras ("NAVALLES VERONICA", "Diego Izzo") y hay empresas con CUIT 20, así
  que con una regla se saludaría mal.
- Sale solo por dos vías: el resultado de guardar trae un `siguiente` que se lo pide al
  modelo (así vale para las conversaciones ya abiertas) y las instrucciones lo dicen para las
  nuevas.

### A Odoo va sólo la base (26/09 a la noche)

**El problema:** los opcionales se cargaban en la orden como líneas con `is_optional`, pero
Odoo 19 las suma igual al `amount_untaxed`, y la oportunidad del CRM copia ese total. Pasaba
en cada bandeja y fachada desde `2ddfa47`, y es el aviso naranja "Odoo calculó un neto…".
Antes del 26/09 no había ninguna línea `is_optional` en Odoo.

**Lo que decidió JS:** a la orden va sólo la base, como hacía la skill ("la base + los
opcionales que el cliente acepte").

- Los opcionales y los adicionales quedan en el PDF adjunto y en una lista de la nota
  interna, con su precio. Si el cliente acepta uno, se agrega en ese momento.
- El resumen que se confirma lo avisa en la línea "Sólo en el PDF, no en la orden".
- Se sacó `LineaOrden.opcional` (`src/lib/odoo/presupuestos.ts`): ya no se escribe
  `is_optional`. `comercial.ts` lo sigue leyendo para las órdenes viejas.

**Órdenes corregidas en Odoo el 26/09**, con una nota en cada una que lista lo que se sacó:

| Orden | Cliente | Antes | Después |
| --- | --- | --- | --- |
| S02715 | Karina Rosso | $ 5.796.000 | $ 3.360.000 |
| S02716 | Fernando Mena | $ 3.640.000 | $ 1.890.000 |

Las oportunidades 3539 y 3541 se acomodaron solas. No quedan líneas `is_optional` en Odoo.

**Sin probar contra Odoo real:** la prueba punta a punta (`scripts/test-asistente-e2e.mts`,
~US$ 1). Pide `amount_untaxed === 12 × 140.000`, así que desde `2ddfa47` tendría que haber
fallado; con este cambio vuelve a cerrar. Correrla antes del piloto.

### Buscador de conversaciones (26/09 a la noche)

**El problema** (pedido de JS): la lista muestra las últimas 40 y los títulos son el primer
mensaje ("...", "Hola, ¿cómo estás?"). El botón de archivar aparecía sólo al pasar el mouse
(en el celular, nunca) y JS no sabía que existía.

**Cómo quedó:**

- **Búsqueda:** `asistente_buscar` (migración `…07`, con `unaccent`).
  - Encuentra las conversaciones con TODAS las palabras, en cualquier orden, sin acentos,
    entre el título, el cliente, el contacto, la obra, el número de Odoo y el texto de los
    mensajes (`humano` y `asistente`).
  - Incluye las archivadas.
  - Devuelve también el mensaje donde aparecen más palabras. El recorte y el resaltado están
    en `src/lib/asistente/busqueda.ts` (5 tests).
  - La función la puede ejecutar sólo `service_role`: con `p_todos` devolvería charlas
    ajenas. Verificado que con la clave anon da `permission denied`.
- **Admins:** un admin busca en las de todos (decisión de JS). Las ve marcadas "de Fulano",
  sin menú y en sólo lectura.
- **Lista:** cliente y obra debajo del título. Sale del borrador (`completarListado` en
  `datos.ts`), pasado por `prolijo`.
- **Archivar y desarchivar:**
  - menú "⋯", visible siempre en el celular;
  - aviso con "Deshacer";
  - escribir en una archivada la devuelve a la lista (`agregarMensajes`).
- **Eliminar:** sólo si no tiene mensajes y el borrador no está en Odoo
  (`eliminarConversacionVacia`; la API responde 409 si no). Las que tienen mensajes son el
  respaldo de lo que se guardó en Odoo y la fuente del gasto del día: borrarlas reiniciaría
  el tope.
- **Rendimiento:** recorre el texto de todas las conversaciones en cada búsqueda. Con cientos
  va sobrado; con decenas de miles, pasar a una columna de búsqueda guardada.

**Probado contra la base real:**

- la búsqueda con y sin acentos, varias palabras, número de Odoo y cliente;
- el permiso de la función;
- el borrado de una vacía de prueba y el rechazo de una con mensajes.

La pantalla no la probó Claude, que no tiene login.

### Frente del lote contra el catastro (26/09 a la noche)

**Pedido de JS:** en bandejas y estructuras "siempre hay que verificar los metros de fachada
del lote". El criterio ya lo decía ("en CABA se verifica el frente contra la parcela
(Dateas)"), pero el asistente no tenía cómo hacerlo.

**Cómo quedó:**

- **Herramienta** `verificar_frente_lote`, que consulta el catastro público del GCBA
  (`src/lib/catastro/`; detalle en el doc del módulo, § "Frente del lote").
- **Bloqueo:** faltante `frente_lote` (`chequeoLote` en `borrador.ts`). Aplica en CABA, con
  bandeja o fachada, mientras el frente no esté verificado para la dirección actual.
- **Avisos que no bloquean:**
  - `frente_mayor` y `frente_menor`, con tolerancia de 1 m o 5 %;
  - `esquina`, que es advertencia hasta que se anote `decisiones.esquina`.
- **Dónde queda:** el lote se guarda en `datos.obra.lote`. Sólo lo escribe la herramienta; el
  esquema de `actualizar_borrador` no lo acepta.
- **Tests:** 5 de la medición (`frentes.test.ts`) y 8 del motor (`lote.test.ts`).

**Probado contra el catastro real:**

| Dirección | Resultado |
| --- | --- |
| Riobamba 653 | 7,84 (AGIP 7,84) |
| Navarro 2369 | 27,04 (AGIP 27,02) |
| Chile 865 | 14,90 (AGIP 14,72) |
| Esmeralda 570 | Esquina: 25,93 + 35,82 |
| Riobamba 651 y Arengreen 655 | Puertas no oficiales: devuelve las vecinas |
| Riobamba 651, Lomas de Zamora | Fuera de CABA |

Tarda de 0,1 a 1,2 s.

**Sin probar:** una charla real con el asistente, para ver que llame a la herramienta apenas
tiene la dirección. Cuesta ~US$ 1.

**Pendiente para JS:**

- **Provincia:** ARBA (IDEBA) tiene los dibujos de las parcelas, pero sin frente ni números de
  puerta. Cerca de una dirección aparecen ~9 candidatas, así que se podría estimar pero no
  verificar. Por ahora sigue el criterio: el frente lo da el cliente.

**Criterio v3** (migración `20260926000008`, aplicada el 26/09 a pedido de JS). Cambian los
puntos 3 y 4 de Geometría:

- el frente se verifica SIEMPRE contra el catastro (`verificar_frente_lote`), ya no en Dateas;
- si la altura no es oficial, se pregunta cuál de las vecinas es;
- si los m.l. no cierran, se pregunta por qué;
- la esquina se anota como decisión «esquina».

Verificado que las conversaciones nuevas arrancan con el v3. Las abiertas siguen con el v2,
pero la herramienta y el bloqueo ya rigen para todas.

### Voz en vivo más fluida (26/09 a la noche)

**Lo que dijo JS:** "no es fluido, se siente súper robótico, se corta mucho cuando escucha
otra cosa si está abierto el micrófono".

**Lo que mostró su charla de las 17:17** (ElevenLabs `conv_5301m3fnta45egjvqkgb5kd4x1pn` más
nuestra base):

1. **La frase de espera iba en casi todas las respuestas.** La primera palabra tardaba 2,5 a
   4,4 s y la frase salía a los 3 s: "Dale, dejame ver... Dale, …".
2. **ElevenLabs descartó 6 de 14 respuestas** porque JS siguió hablando después de una pausa.
   Las nuestras quedaron guardadas, y el asistente contestaba sobre cosas que nadie escuchó.
3. **Tomó como de JS una conversación de al lado.**
4. **Un "Todavía estoy terminando lo anterior"**: el turno descartado no había soltado el
   candado.
5. **A los 7 s de silencio, ElevenLabs le hizo retomar la charla** (le manda "...").

**Lo que se cambió:**

- **ElevenLabs** (por API, el 26/09; la copia de antes quedó en el scratchpad de la sesión, no
  en el repo):
  - detección de voces de fondo encendida;
  - `turn_eagerness` en `patient`;
  - `turn_timeout` en 20;
  - que ajá, ahá, mhm, ok y okey no interrumpan.

  Verificado que cambiaron sólo esos cuatro campos.
- **Parámetros:** `asistente_esfuerzo_voz` de `medium` a `low`, con motivo en el historial.
- **Código:**
  - frase de espera a los 4,5 s y sin "Dale";
  - ya no sale al arrancar una herramienta;
  - espera de hasta 12 s si el turno anterior no soltó el candado;
  - nota de continuación (`src/lib/voz/continuacion.ts`, 4 tests);
  - en voz, el contexto de cada turno pide frases naturales y sin muletillas, y dice qué
    hacer con el "...".

  Todo esto rige también en las charlas abiertas.

**Falta:**

- **Medir la latencia con `low`.**
- **Que JS lo pruebe.** Recordarle que si tiene abierta la pantalla del agente en
  ElevenLabs, la recargue antes de guardar nada.
- **Decisión de JS: probar la voz con `eleven_v3_conversational`** (modo expresivo: más
  natural, ~280 ms, 70+ idiomas). No conserva las características de voces clonadas
  profesionales, así que la voz argentina que eligió puede sonar distinta. Hoy es
  `eleven_flash_v2_5`, la más rápida y la más plana. Se cambia y se vuelve con un solo
  `PATCH`.
- **Idea para obra: "mantener apretado para hablar"** (micrófono apagado salvo mientras se
  aprieta). Con ruido de obra, es lo único que corta el problema de raíz. No se hizo.

---

## Lo primero en la sesión nueva

0. **Si ya pasó el 26/10: ¿el dictado sigue andando?** (ver § "Estado al 12/10", plan de
   ElevenLabs).
1. ~~Preguntarle a JS cómo anduvo con Opus 5.5~~: hecho el 15/10, anduvo perfecto. Si hace
   falta el número, el gasto por presupuesto está en Parámetros → Uso (antes ~US$ 1,66).
2. ~~La lectura del PDF por `file_id`~~: hecho el 15/10, JS re-editó una orden con la propuesta
   adjunta y anduvo bien.
3. **Leer los «esto estuvo mal»** de la pestaña Uso y seguir § "Cómo se va a ir mejorando".
   Cada uno tiene el `turno_id` de la charla.
4. **Antes de darles el alta a Gabriel y Jorge:**
   - rol comercial, no admin;
   - `asistente-comercial` (editar) y `planificacion` (ver);
   - confirmar que el registro abierto de Supabase Auth esté cerrado.
5. **Después de cada cambio de instrucciones o de herramientas, correr los guiones:**
   `npx tsx --env-file=.env.local --tsconfig tsconfig.json scripts/eval-asistente.mts --todos`
   (~US$ 2,5).
6. **Si JS pasa las reglas de piezas de torres o etapas:** el motor de la 3.4 de la auditoría.

---

## Cómo se va a ir mejorando (acordado con JS el 26/09)

JS va a ir pasando correcciones de cómo se comporta el asistente: qué tiene que preguntar, qué
sobra, cómo contesta. Para cada una:

1. **Leer la charla de la base.** JS dice cuál es (día, hora o tema) y se busca en
   `asistente_mensajes`; no hace falta que la copie.
2. **Decidir dónde va:**
   - las reglas de cotización van en el criterio (Parámetros → Criterio: versionado, sin deploy;
     JS lo puede editar o se le pasa el texto);
   - el comportamiento del asistente va en `INSTRUCCIONES` (`src/lib/asistente/prompt.ts`);
   - lo que bloquea guardar va en `faltantesParaEmitir` (`borrador.ts`);
   - los números van en Tarifas;
   - lo que el motor tiene que hacer siempre va en el motor (como los opcionales estándar).
3. **Recordarle que los cambios de criterio o de instrucciones se ven en una conversación nueva.**
   Cada conversación queda con las que tenía al crearse. Las tarifas son la excepción: rigen al
   instante.
4. **Convertir la corrección en un caso de prueba**, para que un arreglo no rompa otra cosa
   (ver "Guiones para evaluar", abajo).

También se le propuso a JS un botón "esto estuvo mal" en cada respuesta del chat, para que
Gabriel y Jorge dejen anotado lo que no les sirvió. No contestó: queda como idea.

---

## Lo que falta

### De JS (no se puede hacer desde acá)

- **Si se toca el agente en la pantalla de ElevenLabs**, recargar la página antes: la
  configuración se hizo por API, y guardar una página abierta de antes la pisa.
- **Dar de alta a Gabriel y Jorge** con `asistente-comercial` (editar) y `planificacion` (ver).
  - Sin Planificación, el asistente no les muestra el tablero.
  - Con rol comercial, **no admin**: un admin puede abrir y buscar las charlas de todos.
    Cada vendedor ve sólo las suyas (pantallas y RLS). JS lo sabe desde el 26/09.
  - Decisión pendiente: ¿también las asistentes comerciales?
- **Revisar las tarifas.** Son las del criterio v2 (julio y agosto) y nadie las tocó desde la
  carga. Se le ofreció compararlas con lo cobrado en las órdenes de Odoo del último mes.
- **Rotar la API key de Odoo**, que está en texto plano en la skill
  (`~/Downloads/andamios-propuesta.skill`, archivo `references/odoo.md`).
- **Piloto:** 5 presupuestos reales en paralelo con la skill, comparando número por número, antes
  de dárselo a Gabriel y Jorge.
- **Opcional:** regenerar la API key de ElevenLabs, que pasó por el chat el 26/09, y actualizarla
  en Vercel y en `.env.local`.
- **WhatsApp (postergado):**
  1. app de Meta, número dedicado, 4 variables y webhook (paso a paso en el doc del módulo,
     § WhatsApp);
  2. después, cargar los WhatsApp en Parámetros → Vendedores (sólo un admin).
- **Agente de WhatsApp para clientes (idea de JS, postergada el 26/09).**
  - **Qué es:** atiende a los clientes, cotiza solo los trabajos fáciles, manda audios y deja
    todo como oportunidad en Odoo.
  - **Plan:** en el doc [Agente de WhatsApp para clientes — plan](https://claude.ai/code/artifact/80f5a96c-2a10-4ac0-95b7-b1f3a35b3e64).
    Tiene etapas (supervisada → fáciles solos → seguimiento), qué se reusa y qué hay que
    construir, reglas, costos, riesgos y las decisiones pendientes.
  - **Ya decidido:** se presenta como asistente virtual de ABA y no se hace pasar por una
    persona. JS lo aceptó; su idea inicial era que el cliente creyera que hablaba con una
    persona.
  - **Ya tiene el número:** JS dijo que tiene uno para usar. Falta saber si está en uso en la
    app de WhatsApp; está preguntado en un comentario del doc.
  - **Meta:**
    - desde el 15/01/2026 prohíbe los chatbots de IA de uso general, pero permite la IA de
      atención de una empresa;
    - oficialmente, las respuestas dentro de las 24 h son gratis, pero algunos proveedores
      anuncian un cobro por mensaje desde el 1/10/2026. Confirmarlo al dar de alta la cuenta.
  - **Al retomarlo:** leer el doc, contestar las decisiones y construir la etapa 1.

- **Consulta de CUIT en ARCA (postergada por JS el 28/09 y otra vez el 15/10).** Idea de JS: que el asistente
  verifique el CUIT y traiga los datos del cliente, como hace cuitonline. Se descartó leer
  cuitonline, que no es oficial, es frágil y va contra sus condiciones. Se usa el padrón oficial
  de ARCA.
  - **Qué traería:** si el CUIT existe y está activo, razón social o nombre, domicilio fiscal y
    condición de IVA.
  - **Qué resolvería:**
    - probar las variantes de un CUIT de 10 dígitos (el 0 que falta, el verificador) y
      proponer la que existe y coincide con el nombre;
    - avisar si el CUIT es de una persona y no de la sociedad del formulario (Ramírez y
      Asociados);
    - traer el domicilio fiscal (Scarvaci, Recoleta);
    - con el A13, buscar el CUIT por DNI (confirmarlo al integrarlo).
  - **El certificado ya existe.** Es "ANDAMIOSOS" (CUIT 30711116504), emitido por ARCA para
    producción el 31/03/2026 y vigente hasta el 30/03/2028. La clave corresponde. Lo creó el
    intento de marzo (`/api/afip`, commits `0090781`…`399e77d`), que quedó "simplificado
    temporalmente": hoy sólo da formato al CUIT.
  - **Por qué no anda.** Probado el 28/09 (sólo login en WSAA, sin ticket): para
    `ws_sr_padron_a13` y `ws_sr_constancia_inscripcion` ARCA responde "Computador no
    autorizado a acceder al servicio". Firma y certificado están bien; falta la relación.
  - **Lo que tiene que hacer JS** (o quien tenga clave fiscal nivel 3 de la empresa):
    1. entrar al Administrador de Relaciones de Clave Fiscal;
    2. crear una nueva relación: ARCA → WebServices → "Consulta de Constancia de
       Inscripción";
    3. como representante, elegir el computador fiscal ANDAMIOSOS;
    4. repetir con "Padrón Alcance 13".

    Después, repetir la prueba de login.
  - **Seguridad, hacerlo ANTES de habilitar los servicios.** La clave privada está en
    `configuracion.afip_key` y la política "Autenticados pueden ver configuracion" (SELECT,
    `true`) deja que la lea cualquier usuario con login: 11 usuarios el 28/09, con el registro
    abierto.
    - Plan: pasarla a una variable de Vercel sólo del servidor (ya existen `AFIP_KEY`,
      `AFIP_CERT` y sus `_B64`), verificar que sea la misma por huella y recién después
      borrarla de la tabla.
    - Hoy el riesgo es bajo: el certificado no tiene servicios. Crece con cada uno que se le
      asocie.
  - **Después, de código:**
    - la conexión (WSAA con la firma CMS en Node; en Vercel no hay `openssl`);
    - una herramienta del asistente para usarla apenas llega un CUIT o un formulario de alta,
      y la regla de que ARCA manda sobre el formulario y avisa si no coinciden;
    - terminar `/api/afip`.

    Se puede validar la firma antes de que JS habilite nada: si la firma está bien, ARCA
    contesta "no autorizado" y no un error de firma.

### De código

- **Pantalla de uso del asistente.** Estaba en el plan y no se hizo: costo y cantidad de pedidos
  por persona y por mes. Sale de `asistente_mensajes.uso`; el precio por modelo está en
  `costoUsd` (`src/lib/asistente/datos.ts`). Va como pestaña nueva en Parámetros.
- **Guiones para evaluar el asistente** (plan § 14): 12 a 15 casos sacados de propuestas reales,
  más las correcciones de JS. Tienen que comprobar que:
  - pregunte jornadas y render;
  - use el motor;
  - avise el mínimo, la esquina y el conflicto de canal;
  - no ejecute nada sin confirmación;
  - un "no, esperá" no cuente como confirmación;
  - salgan los opcionales estándar.

  Hoy hay pruebas punta a punta (`scripts/test-asistente-*.mts`) y los tests del motor, no un set
  de evaluación. Cada corrida cuesta ~US$ 0,50 a 1 por caso.
- **Latencia en voz.** Molestó (JS, 26/09): ya se bajó `asistente_esfuerzo_voz` a `low`. Falta
  medirla con uso real (ver § "Voz en vivo más fluida").
- **Latencia en el chat: medir `medium` (desde el 28/09).** JS: "es MUY lento, piensa
  demasiado". El 28/09 se pasó `asistente_esfuerzo` de `high` a `medium` (motivo en el
  historial de Parámetros). Rige para las conversaciones NUEVAS: cada una congela su esfuerzo.
  - **Base con `high`** (27 y 28/09, 51 respuestas, sólo JS, todo por chat):
    - 24,5 min de espera en total;
    - ~71 % de lo generado fue pensamiento;
    - la espera sigue casi exacto a los tokens generados (~60 por segundo), así que las
      herramientas pesan poco;
    - lo peor fueron los cálculos: torre de la Recoleta 189 s (~10.000 tokens pensando),
      torres de Sotelo 125 s.
  - **Cómo se midió:** por `turno_id` en `asistente_mensajes`, del mensaje `humano`/`boton` a
    la última fila `asistente`. Pensamiento ≈ `uso.output_tokens` menos lo visible (texto +
    input de las herramientas, a ~3,2 caracteres por token).
  - **Si sigue lento:** el modo rápido de Opus 5 (`speed: "fast"`, beta
    `fast-mode-2026-02-01`, el doble por token). Antes probar que conviva con
    `fallbacks: "default"`.
  - **Mirar también la calidad**, no sólo el tiempo: que siga preguntando lo que tiene que
    preguntar y no invente datos.
  - **Primer dato con `medium`** (28/09 20:22, «actualizar la S01557»): 5 llamadas y 4
    herramientas en 29 s.
- **Trabas vistas en las charlas del 27 y 28/09, sin resolver.** Se le propusieron a JS el 28/09
  y eligió empezar por otras cosas:
  1. **CUIT de 10 dígitos** (Ramírez, Aquino, Scarvaci). En el de Ramírez faltaba el 0 de un
     DNI de 7 cifras: 20-08632598-6. Que `validarCuit` (`src/lib/cotizador/cuit.ts`) proponga
     el 0 agregado y el verificador calculado, para confirmar con el cliente. Con el padrón de
     ARCA se podría confirmar cuál existe.
  2. **Guardar sin CUIT (Scarvaci, 27/09): decide JS.** Quería que quedara en Odoo "sí o sí" y
     terminó en un PDF borrador. ¿Se permite guardar con el CUIT pendiente?
  3. **"si dale avanza gracias" no contó como un sí:** falta "avanza" en
     `confirmacion.ts`. Agregar "avanzá", "seguí" y "metele" sin aflojar lo demás.
  4. **Inventó cornisa y parapeto** (Callao 5, 27/09). Agregar una regla en las instrucciones:
     no suponer detalles del edificio que no dio el catastro ni el vendedor.
  5. **Técnico ajeno (S02732): decide JS.** Desde el 06/10, al editar ya no se pisa lo que se
     cambió a mano en Odoo. Falta decidir si se puede elegir al crear. Pidió que el técnico fuera Jorge y el asistente no
     pudo: toma a quien lo usa. JS lo cambió a mano. ¿Un admin puede elegir técnico y vendedor?
  6. **Ciudad de la Paz 1828 (28/09):** la puerta no es oficial en el catastro y el presupuesto
     quedó sin guardar. Preguntarle si lo trabó el chequeo del frente o el CUIT.
  7. ~~Buscar en internet~~: hecho, `0bc4f9a`.
- **Borrar las 8 claves viejas de `configuracion`** (la lista está en el doc del módulo,
  § Pendiente). No las lee ningún código.
- **Más adelante:** la llamada telefónica. Es el mismo agente de voz con un número de Twilio, y el
  número que llama identifica al vendedor.
- **Chico:** `fallaDeCuenta` y `avisarFallaDeCuenta` siguen en
  `src/lib/permisos-via-publica/falla-ia.ts`. El plan decía moverlas a `src/lib/ia/`.

---

## Reglas que no se leen en el código (o que cuesta encontrar)

- **Las pruebas cuestan plata real.** Por corrida: e2e ~US$ 1, voz ~US$ 0,50, WhatsApp ~US$ 1.
  Todas limpian al final. Si una se corta, borrar a mano:
  - las conversaciones "[PRUEBA…", sus borradores y `propuestas/<borrador>/` en Storage;
  - en Odoo, el cliente "ZZ PRUEBA ASISTENTE SA" con su orden y su oportunidad.
- **Cambiar la forma de un parámetro en dos pasos** (como se hizo con `syh`):
  1. primero se agrega la clave nueva (migración compatible);
  2. se sube el código que la lee;
  3. recién después se borra la vieja.

  `tarifasDesdeParametros` tira error si falta una clave, así que un paso fuera de orden deja al
  asistente sin poder cotizar.
- **Campos nuevos del borrador**: tienen que estar en `borradorVacio()`, porque `aplicarCambios`
  ignora las claves que no conoce y se perderían al leer el borrador guardado.
- **La historia es append-only.** `asistente_mensajes.contenido` es `json` y no `jsonb` a
  propósito; nunca se reescribe un mensaje viejo.
  - El prompt del sistema (instrucciones, criterio y parámetros) se congela en cada
    conversación: un cambio vale para las conversaciones nuevas.
  - Agregar o cambiar herramientas hace que las conversaciones abiertas pierdan el caché una
    vez. No reordenarlas sin necesidad.
- **Un turno sigue aunque la pantalla se vaya.** El 28/09 la página se recargó a mitad de
  una respuesta y el turno igual terminó y se guardó (no quedó `interrumpido`). La página nueva
  no lo sabía: mostraba lo guardado hasta ese momento, el botón libre, y nunca se
  actualizaba.
  - **Arreglo:** el detalle de la conversación trae `trabajando` (`turno_en_curso` con menos
    de 330 s, el mismo vencimiento del candado).
  - Si la pantalla no está recibiendo el stream, muestra "Pensando…", bloquea el envío y
    consulta cada 2,5 s hasta que termine (`useConversacion(id, { seguirTurno })`).
  - Mientras recibe el stream no consulta: lo guardado se mezclaría con lo en vivo.
- **Render propio** (28/09). Detalle en el doc del módulo, § Render propio.
  - **Qué se probó con datos reales, sin gastar:**
    - con la charla de la tribuna, eligió la última foto y la anterior, y respondió bien con
      una que no existe y con una charla sin fotos;
    - el permiso: JS sí, un usuario sin Parámetros no;
    - el PDF de la tribuna armado en memoria sale con el render en la página 2;
    - el guardado en la biblioteca: copia, alta, rechazo de nombre repetido y limpieza, con
      una entrada «ZZ PRUEBA» que se borró enseguida.
  - **Qué no se probó:** una charla real con el asistente.
  - **S02740 sigue sin render en Odoo.** Para arreglarla, en esa conversación: "usá la foto que
    te pasé como render" y confirmar el guardado.
  - **Permiso de la biblioteca:** el chequeo lo hace el código (`puedeEditarRenders`), porque
    `cotizacion_render_guardar` mira `auth.uid()` y el asistente corre con service role.
- **Internet** (28/09). `web_search` y `web_fetch` son herramientas del servidor de Anthropic:
  la búsqueda y su resultado vuelven dentro de la misma respuesta, no en una fila de
  resultados. Detalle en el doc del módulo, § Internet.
  - **Qué se probó:** la API aceptó las definiciones (se validó con `countTokens`, que no
    cuesta). El texto nuevo se probó contra los 566 mensajes guardados y ninguno cambia.
    También hay 5 tests en `respuesta.test.ts`.
  - **Qué no se probó:** una charla real. JS dijo que la prueba la hace él (~US$ 1). Si falla,
    mirar los logs de Vercel de `/api/comercial/asistente/chat`.
  - **`pause_turn`:** si la búsqueda llega al tope de pasos del lado de Anthropic, la respuesta
    se guarda tal cual y se reenvía para que siga (`turno.ts`). Queda una fila `asistente`
    seguida de otra `asistente`: la API las junta.
  - **Texto partido:** con fuentes, la API parte el texto en bloques en medio de una oración.
    `textoDeRespuesta` los pega; lo que viene después de una búsqueda es otro párrafo. Antes se
    unían con salto de línea.
  - **Chips ocultos:** el filtrado con código que hace la búsqueda no se muestra
    (`HERRAMIENTAS_OCULTAS`).
  - **Caché:** las definiciones suman ~6.400 tokens por pedido. Las conversaciones abiertas
    pierden el caché una vez (~US$ 0,40), porque cambió la lista de herramientas.
  - **Dato fiscal:** para el CUIT de un cliente, la fuente buena sigue siendo el padrón de ARCA
    (§ "Consulta de CUIT en ARCA"). Lo de internet se confirma con el vendedor.
- **La confirmación la decide el servidor** (`verificarConfirmacion` + `esConfirmacion`). No
  aflojarla: es lo que evita que un "sí" mal entendido por voz guarde algo en Odoo.
- **ElevenLabs:**
  - `cascade_timeout_seconds` en 15. El de fábrica es 4 s: en un arranque en frío la frase de
    espera llegaba tarde, ElevenLabs repetía el pedido y el turno se procesaba dos veces.
  - LLM de respaldo desactivado: un respaldo contestaría sin ver Odoo ni las tarifas.
  - El override `custom_llm_extra_body` tiene que estar permitido, porque por ahí viaja el token
    de sesión.
  - La clave de `.env.local` puede configurar el agente por API
    (`PATCH /v1/convai/agents/{id}`) y leer sus charlas, pero no leer voces: le falta
    `voices_read`, a propósito.
  - Para probar la cadena real sin navegador:
    1. pedir una URL firmada (`GET /v1/convai/conversation/get-signed-url?agent_id=…`);
    2. abrir el WebSocket y mandar `conversation_initiation_client_data` con `text_only` y
       `custom_llm_extra_body: { asistente: firmarSesionVoz(conversacion, usuario) }`;
    3. mandar `user_message` y responder los `ping` con `pong`.

    Se hizo el 26/09; el script no quedó en el repo.
- **Sonnet 5 hoy no anda** (Sonnet 5.5 y Opus 5.5 sí aceptan el aviso de sistema a mitad de charla;
  ver `auditoria-2026-10-12.md`). El aviso de cada turno (vendedor, resumen del borrador, resultado
  del botón) va como mensaje `system` a mitad de la conversación, y Sonnet 5 no lo acepta: cada
  pedido daría error. Para usarlo hay que mandar ese aviso de otra forma, sin perder que el
  resultado del botón no se pueda fingir escribiendo. No cambiar `asistente_modelo` sin eso.
- **Voz y caché.** Pasar de chat a voz cambia el esfuerzo del pedido, y eso hace perder el caché
  de los mensajes una vez por cambio de canal (~US$ 0,40). No se usó el esfuerzo por mensaje
  (beta `mid-conversation-output-config-2026-07-01`) porque pediría guardar un tipo de mensaje
  nuevo.
- **WhatsApp:**
  - los celulares argentinos van como 549 + área + número; se busca también sin el 9;
  - hay un turno por teléfono (`whatsapp_tomar_turno`);
  - los mensajes se deduplican por `wamid`.
- **Tablero:**
  - el asistente sólo lo lee;
  - usa las mismas funciones que la pantalla (`fetchTablero`, `tareasEnRango`,
    `jornadasPlanTodas`, `ocupacionCelda`, `repartirJornadas`), así que si cambian las reglas
    del tablero, acá cambian solas;
  - exige el permiso de Planificación.
- **Migraciones:**
  - nunca `supabase db push`;
  - primero se ensayan con `scripts/probar-migracion.mjs` y después se aplican con
    `scripts/apply-migration.mjs`, SIEMPRE antes de subir el código que las necesita;
  - `pg` se instala con `npm install pg --no-save`, y cualquier otro `npm install` lo borra.
- **Avisos:** `avisar_a_joaquin` deja el aviso sólo en la campanita (`asistente_aviso` no tiene
  destino de Slack). No forzar avisos reales.

---

## Costos medidos (26/09, y uso real al 28/09)

- **Primer turno de una conversación:** US$ 0,45 a 0,50, porque escribe el caché del prompt
  (~34 k tokens).
- **Turnos siguientes:** US$ 0,07 a 0,20.
- **Presupuesto completo conversado:** ~US$ 1 a 3.
- **Tope diario por persona:** US$ 30 (`asistente_tope_diario_usd`, en Parámetros).
- **Uso real de JS (26 al 28/09, con `high`):** US$ 4,6 a 6,5 por día y unos US$ 1,5 a 2 por
  presupuesto guardado. Todo con `claude-opus-5`.
- **Internet:** US$ 0,01 por búsqueda más lo que lee. Las definiciones suman ~6.400 tokens por
  pedido, que van al caché.
