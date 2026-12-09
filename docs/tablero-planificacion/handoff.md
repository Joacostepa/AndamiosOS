# Handoff — Tablero de planificación (actualizado 2026-12-09)

Para retomar en una sesión nueva: "Leé docs/tablero-planificacion/handoff.md y seguimos con las
mejoras del tablero". Acá van el estado, lo pendiente y las mejoras pedidas, la más nueva arriba.
Los specs de junio (`docs/archivo/planificacion-v1.md`, `docs/archivo/planificacion-v1-mejoras.md`) y el de agosto
(`docs/tablero-planificacion/spec.md`) son el diseño original: el código ya se apartó en varias
cosas, así que ante la duda manda el código y los comentarios largos que tiene cada archivo.

> **Partes de obra** (`/partes`) tiene su propio handoff desde el 12/10:
> [docs/partes/handoff.md](../partes/handoff.md), con la auditoría, el rediseño y la maqueta.

---

## Pendiente ahora

1. **Ver la tapa de suspensión andando con un corrimiento real.** La del 29/09 JS ya la vio
   (02/10) y pidió más color: se cambió a la opción B, que falta mirar en el tablero publicado.
2. **Lo que dejó la auditoría del 08/10** (detalle abajo, en "Auditoría UX y técnica"). El
   candado que fallaba abierto para Depósito y Campo, la RLS abierta y el PATCH sin permisos
   quedan cerrados con las guardias (punto 4) cuando se despliegue.
3. **Probar la cuadrilla de apoyo en producción** (17/10, ver abajo): sumar un apoyo desde la
   ficha, ver la tarjeta rayada y el chip "+C3", cerrar el parte con el tilde "fue" y mirar la
   Hoja del día del apoyo. Después, cargar la cuadrilla en los 19 partes viejos y correr el
   script por segunda vez.
4. **Guardias y comodines (18/10): construido e integrado en `feat/guardias`; falta aplicar las
   dos migraciones (en orden), desplegar y correr el arranque.** Todo en
   [guardias-handoff.md](guardias-handoff.md) (ver la entrada del 18/10 abajo). Manda
   [guardias-contrato.md](guardias-contrato.md); la historia de la propuesta está en
   [guardias.md](guardias.md), [guardias-datos.md](guardias-datos.md) y
   [comodines.md](comodines.md), y la maqueta en [maqueta-guardias.html](maqueta-guardias.html)
   (https://claude.ai/artifact/3Nwweo3NvHnj8fxAtsLNDN).
5. **Comodín = OT marcada a mano (18/10, decidido por JS):** se sacó la regla automática (y el
   vencimiento a los 7 días); Planificación marca o quita desde el ⋯/⋮ de la tarjeta y la ficha,
   tabla `plan_comodines`. Falta aplicar `20261018100003_comodines_marcados.sql` y desplegar
   (detalle en [guardias-handoff.md](guardias-handoff.md), "Comodines marcados a mano").

6. **El PM de cada obra (19/11):** probarlo con Augusto o Juan Ignacio en el celular: que
   abra en modo PM, que tome una obra y que Operaciones la vea. Ver la entrada del 19/11.
7. **El candado en la bandeja (26/11):** mirarlo en producción en una obra de la bandeja con
   «esperar permiso». Ver la entrada del 26/11.
8. **Los vencimientos borrados (09/12):** las OTs 1495, 1497, 1500 y 1511 quedaron sin
   vencimiento de habilitación. Si la documentación vence, que Habilitaciones cargue la fecha
   de verdad. Ver la entrada del 09/12.

**Cerrado el 17/10 (JS lo dio por terminado):** la ficha nueva de la OT y la bandeja nueva
(09/10), la tarjeta y el encabezado nuevos de la grilla (09/10) y el casco de SyH (13–14/10).

---

## 09/12 — la ficha se caía con un vencimiento del año 1

**Qué pasó (JS, con captura):** al hacer clic en la OT de Vuelta de Obligado 1184 (OT 1495,
S03157, jueves 10/12) la página entera mostraba «This page couldn't load». En la consola:
`RangeError: Invalid time value`, dentro del `fecha()` de `panel-ot.tsx` que arma «vence el …».

**Causa:** el vencimiento de la habilitación (`x_hab_vencimiento`) estaba en `0001-01-01` (Odoo
lo devuelve como `"1-01-01"`) y `format(parseISO(…))` tira excepción con una fecha ilegible. Lo
había guardado el campo «La documentación vence el» de la ficha de Habilitaciones
(`habilitaciones/[otId]/page.tsx`, `Vencimiento`): guarda en el `onBlur` lo que tenga el
`<input type="date">`, y si se sale con el año a medio escribir el navegador entrega
`0001-01-01`. La API (`PATCH /api/habilitaciones/[otId]`) lo aceptaba porque sólo pedía
`\d{4}-\d{2}-\d{2}`. Así quedaron cuatro OTs, todas el 09/12 entre las 12:21 y las 12:22 y todas
habilitadas: 1495 (Vuelta de Obligado 1184), 1497 (Escalada de San Martín 2138), 1500 (Av.
Cerviño 4502) y 1511 (Uriburu 1544). Además, por esa fecha el semáforo las daba **«vencida»**.

**Arreglo (`9fbbe52`, en producción):**
- `fecha()` de `panel-ot.tsx` y el vencimiento de `ordenes-trabajo/[id]/page.tsx` muestran la
  fecha tal cual si `isValid` da falso, en vez de tumbar la página.
- El campo de vencimiento no guarda un año que no sea 20xx: vuelve al valor anterior.
- La API exige `20\d{2}-MM-DD` con mes y día posibles.
- **Datos:** se borró el vencimiento de las cuatro con el mismo `PATCH` de la app
  (`vencimiento: null`), que sincroniza con Odoo. Verificado: en `hab_ots` quedaron en NULL y
  «sincronizado», y el tablero las muestra en verde. Falta que Habilitaciones cargue la fecha
  real si la hay (punto 8 de «Pendiente ahora»).

**Ojo:** las otras fechas que formatea la ficha (`fechaProgramada`, `fechaComprometida`) pasan
por el mismo `fecha()`, así que también quedan cubiertas; `diaPlan` y `rangoDeFechas` reciben
fechas del plan, que arma el tablero. **Sin cubrir:** la ventana del cliente (`fechaDesde`,
`fechaAntesDe`, de Odoo) se formatea con `dia()` de `src/lib/tablero/ventana.ts` (`piso`,
`techo`, la bandeja y la ficha) sin `isValid`: una fecha ilegible ahí tumbaría lo mismo. La
carga Comercial en Odoo, no este campo. Para revisar `tsc`, filtrar
`.next/types/routes.d 2.ts`: es una copia duplicada (como los otros «… 2» del repo) y da
errores que no son del código.

---

## 26/11 — el candado del permiso, también en la bandeja

**Qué pidió JS:** que el candadito de las obras que el cliente quiere armar con el permiso
emitido aparezca también en las tarjetas de la bandeja, no sólo en la grilla. Es en la bandeja
donde se elige el día, y enterarse al soltarla en la grilla es tarde.

**Cómo quedó:**
- `useCandado` (en `tablero-board.tsx`) ahora pide las OTs de la grilla **más** las pendientes y
  en proceso de `data.ots` (las mismas que arma `sinAsignar`), en **una sola consulta** a Odoo
  (`/api/habilitaciones/candado`). Como la lista es la unión, pasar una obra de la bandeja a la
  grilla no cambia la clave ni vuelve a consultar.
- El mismo `otsBloqueadas` (fricción tipo `bloqueo`) baja a `PanelSinAsignar` como `candados`, y
  `TarjetaOt` dibuja el `Lock` en color `CANDADO` a la derecha de la dirección, como en la grilla,
  con el motivo en el `title` («El cliente pidió esperar el permiso emitido»). Sale en los cuatro
  grupos: urgentes, comodines, listas y habilitación pendiente.
- Es **aviso, no impedimento**: la tarjeta se arrastra igual; la fricción al confirmar sigue
  siendo la del diálogo del candado.
- No se probó en local (el `node_modules` de la máquina de JS tiene un symlink roto y le faltan
  paquetes); lint limpio. **Falta mirarlo en producción** con una obra en la bandeja que tenga
  «esperar permiso».

---

## 19/11 — el PM de cada obra (modo PM)

**Qué pidió JS:** Augusto y Juan Ignacio (Oficina Técnica) se reparten las obras que vienen y
uno queda como PM (project manager). Que no se pisen y que Operaciones vea quién es el PM.
Primero se maquetó como pantalla aparte y después, con tres agentes que leyeron el código, se
decidió meterlo en el tablero: los dos ya arrancan ahí. Maquetas e historia en
[docs/oficina-tecnica/proyectos/](../oficina-tecnica/proyectos/) (`maqueta-pm-tablero.html` es
la que se construyó: https://claude.ai/artifact/N5TeXcH2NsmDQ3CiGx4t5U).

**Decisiones de JS (19/11):**
- Lleva PM **toda OT menos el desarme** (ampliaciones, desmontes parciales, mantenimiento, sí).
- "Sin PM" va en **ámbar**, no en rojo: el rojo del tablero ya es sin habilitar, urgente, sin
  parte y no ejecutada. Pasa a rojo sólo si la PRÓXIMA jornada de la obra cae de hoy a 2 días
  hábiles y nadie la tomó (`DIAS_AVISO_SIN_PM`; se mide contra la próxima y no la primera desde
  que JS vio en ámbar una obra partida que volvía al día siguiente). Las que ya están en curso sin PM (todas las anteriores al 19/11)
  quedan en ámbar y van al final de la lista, en «Sin PM · ya en curso».
- Augusto y Juan Ignacio **sólo toman proyectos**: Planificación en «ver» (ya lo tenían) más el
  módulo nuevo **«PM de obras»** en «editar».

**Cómo quedó:**
- **Botón «PM»** en la barra, con contador ámbar de obras sin PM. Se guarda por usuario
  (`tablero:modo-pm`); sin valor guardado arranca prendido para quien es PM.
- **En modo PM** el renglón 2 de la tarjeta dice "PM Augusto" o "Sin PM" + **Tomar** (un clic,
  sólo para quien es PM), con un anillo ámbar/rojo por fuera; lo que no lleva PM (desarmes,
  tareas, apoyos, guardias) se atenúa. La columna derecha pasa a ser **Proyectos**
  (`panel-proyectos.tsx`): sin PM en el tablero, más adelante y sin fecha todavía (la bandeja),
  y después lo de cada PM. Sale de `data.ots`, no de las tarjetas a la vista. En celular la
  lista arranca abierta.
- **Tarjetas de un renglón** (obras de pocas horas, 19/11, lo vio JS): no tienen renglón 2, así
  que el PM va al final del renglón de la dirección como etiqueta corta («Sin PM» o el nombre
  de pila, `ChipPmCorto`), en lugar del «Sin parte». Sin «Tomar»: se toma desde el ⋮ o la lista.
- **Sección «Proyecto (PM)»** en el ⋮ de la tarjeta, en la lista y en el ⋯ de la ficha: tomar,
  asignar a… (sólo quien edita Planificación), pasársela al otro, soltar/quitar. La ficha muestra
  el PM en Contactos › En ABA.
- **Sólo lectura de verdad** para quien tiene Planificación en «ver» (`soloVer` en
  `tablero-board.tsx`): sin sensores de dnd-kit (no se arrastra nada), sin «Correr un día», sin
  crear tareas con doble clic, sin «Meter urgente», y el ⋮ queda en abrir la obra, ver el parte y
  el PM. Antes veían todo y cada gesto rebotaba con 403. Lo que quede suelto lo frena el
  servidor igual.
- **Datos:** tabla `plan_pm_ot` (migración `20261119000001_pm_obras.sql`, **aplicada el 19/11**):
  `ot_id` PRIMARY KEY (eso es lo que impide que se pisen: el segundo "Tomar" recibe 23505 y la
  ruta contesta 409 "Ya la tomó …"), `pm`, `asignado_por`, `asignado_el`. RLS: sólo se asigna a
  quien es PM (`plan_es_pm()`, lee el perfil, sin atajo de admin); un PM sólo se toma a sí mismo
  y sólo suelta o pasa lo suyo; quien edita Planificación hace todo. Probado con las sesiones de
  los dos dentro de un ROLLBACK.
- **Ruta** `/api/planificacion/pm` (GET pms + candidatos, POST tomar/asignar, PATCH pasar con
  `de` para no pisar un cambio que la pantalla no vio, DELETE soltar). Server en
  `src/lib/planificacion/pm.ts`, puro en `src/lib/tablero/pm.ts`, cliente en `src/hooks/use-pm.ts`
  (clave propia `["pm-obras"]`, optimista).
- **En vivo:** los avisos de PM viajan con `ambito: "pm"`; quien los recibe refresca sólo los PMs
  y no el tablero entero (seis consultas a Odoo).

**Quién es PM:** se da en Configuración › Usuarios › «PM de obras» (grupo Oficina técnica). Es
la lista que ofrece "Asignar a…".

**Quedó para después (revisión del 19/11):**
- **La ficha de la OT todavía muestra los botones que escriben** (planificar, confirmar, fijar,
  fracción, jornadas, quitar) a quien tiene Planificación en «ver». Rebotan con 403, como ya le
  pasaba a Comercial, pero en celular la ficha es la única puerta. Falta un `soloVer` en
  `panel-ot.tsx`. Lo mismo el selector de duración de la bandeja (con el modo PM apagado).
- En el editor de usuarios «PM de obras» ofrece «Ver», que no hace nada: sólo cuenta «Editar».
- Las filas de `plan_pm_ot` de obras terminadas no se borran (son pocas; `leerPms` las lee todas).

---

## 18/10 — guardias y comodines

**Qué es:** el sistema reserva 2 jornadas por semana de las cuadrillas propias para lo
imprevisto (la guardia), y los desarmes que ya pueden ir cualquier día (comodines) la rellenan
si nadie la usó. Contrato (manda): [guardias-contrato.md](guardias-contrato.md); plan técnico:
[guardias-plan-tecnico.md](guardias-plan-tecnico.md); **handoff propio, con el mapa de archivos,
cómo correr la corrida a mano y los cuidados: [guardias-handoff.md](guardias-handoff.md).**

**Cómo quedó, en corto:**
- La guardia es una fila de `tablero_tareas` con `tipo = 'guardia'` (migración
  `20261018100001_guardias.sql`): activa viaja al tablero como una tarea "Guardia" y ocupa la
  celda; usada, rellenada o sacada queda en la historia (`plan_guardia_eventos`).
- La corrida del viernes (13 UTC) pone 2 por semana para las semanas +1 y +2: martes y jueves,
  repuestos mié/lun y mié/vie, una por cuadrilla, rotando; nunca mueve una obra. La de las 13 h
  (lun–sáb) cierra las pasadas como depósito, avisa las libres de mañana con candidatos y los
  comodines vencidos (esto último se sacó el mismo 18/10: el comodín pasó a ser una marca manual
  sin vencimiento, ver "Pendiente ahora", punto 5).
- El candado vale en el servidor: asignaciones, tareas, jornadas y el editor contestan 409
  `RechazoCandado` sobre una guardia activa; sólo `/api/planificacion/guardias/usar` la
  reemplaza, en un lote deshacible. El corrimiento la consume ("usada · lluvia") y el deshacer la
  reactiva. Sacarla, una obra común, un comodín antes de las 13 h o una urgencia vieja: pedido a
  JS (`planificacion-autoriza`), que aprueba o rechaza desde `/planificacion/autorizaciones`.
- **La Hoja del día no se tocó** (decisión de JS del 18/10): no muestra tareas del tablero, así
  que el capataz no recibe nada de las guardias. Un test cuida que nunca diga "guardia".
- Seguridad de paso: segunda llave (`exigirPermisoDeApi`) en todas las rutas de planificación
  que escriben, RLS cerrada para escribir `tablero_tareas` y las `plan_*`
  (`20261018100002_tablero_rls.sql`), y el candado de habilitaciones que ya no falla abierto.

**Integración (18/10, a la noche):** se juntaron los tres tracks. Los pedidos de JS traen el
nombre de la cuadrilla (la bandeja ya no lee el tablero entero para decir "C3"); deshacer el uso
de una guardia queda en el historial (`plan_movimientos`, con `deshace_a`); el aviso de las 13 h
del sábado dice "Lun 20/10: guardia C3 libre" y no "Mañana"; "Autorizar guardias" tiene su
leyenda propia en Usuarios y su nombre en los reportes de Sistemas; `.env.example` suma
`SLACK_WEBHOOK_PLANIFICACION`. Verificado: `tsc`, `eslint` sobre lo tocado, `npm test`,
`npm run contraste` y `next build`. **No se probó con sesión ni contra la base**: las
migraciones no se ensayaron (falta `SUPABASE_DB_URL`).

**Falta:** ensayar y aplicar las dos migraciones (en orden), desplegar, correr el arranque
(`/api/cron/guardias-viernes?hoy=2026-10-23`, cubre el 26/10 y el 02/11), cargar
`SLACK_WEBHOOK_PLANIFICACION` si se quiere el canal, y probar con sesión: usar una guardia con
una urgencia, deshacer, correrla, pedir y aprobar, correr un día con lluvia sobre una guardia.

## 17/10 — el teléfono de los contactos de obra, a la vista

**Reporte (Pepo, Slack 17/10, con captura):** "No se cargan los teléfonos de los nuevos contactos
que agregamos". Sí se guardaban (Florencia Camacho tiene "11 5105 2353" en
`x_aba_contacto_obra`, y el botón Llamar andaba), pero la ficha mostraba sólo nombre y rol de
la gente agregada, mientras que el contacto de la OT lleva el número debajo del nombre.
**Arreglo:** `ContactosDeObra` (`panel-ot.tsx`) muestra el teléfono debajo del nombre, igual
que el contacto de la OT.

## 17/10 — la cuadrilla de apoyo

**Pedido y diseño:** [apoyo.md](apoyo.md), aprobado por JS el 17/10 con estas respuestas a la
sección 6: el apoyo siempre ayuda a la principal; la duración sigue en días y el sistema
OFRECE achicarla; el parte lo carga sólo la principal (el apoyo no deja fotos); el apoyo que
"no fue" se BORRA; un solo flete precargado, y líneas de flete de más a mano si el apoyo fue con
su camión.

**En producción desde el 17/10** (rama `feat/apoyo-cuadrillas`, merge `808e04e`). Etapas 1 y 2 enteras, y de la 3 la precarga desde la Hoja del apoyo,
el cartel "Hoy apoyás…, el parte lo hace la Cuadrilla 2" (pizarrón, Hoja del celular y mensaje
de la hoja) y correr el día con los apoyos. Revisión del 17/10 aplicada: el editor de jornadas
ya no rebota "saco el martes y junto los días" con apoyo; el formulario de cierre (tablero y
Hoja) lista cada apoyo con su tilde "fue", también al editar un parte; `editarParte` busca los
apoyos por la fecha planificada; "Sumar apoyo" acepta días con parte (queda vinculado); el
tablero marca en rojo "2 principales"; los errores "Invalid field 'x_apoyo'" llegan traducidos.

**Odoo:**
- `scripts/odoo-add-apoyo-a-asignacion.mjs` ya se corrió el 17/10: creó `x_apoyo` y
  `x_aba_mano_obra.x_cuadrilla_id`, y completó 1543 renglones viejos con la cuadrilla de la
  cabecera de su parte. Si en otra base faltan los campos, el tablero, Partes y el contador del
  menú fallan con "Falta correr scripts/odoo-add-apoyo-a-asignacion.mjs".
- **Falta la segunda corrida.** La especificación pide `x_cuadrilla_id` obligatorio, pero el script
  lo deja opcional mientras haya renglones sin cuadrilla. Hoy son 19, en 19 partes sin cuadrilla
  en la cabecera y SIN asignación vinculada (no hay de dónde sacarla): #78, #288, #310, #335,
  #403, #424, #425, #460, #487, #494, #501, #503, #523, #587, #784, #860, #880, #902 y #1060
  (relevado el 17/10, sólo lectura). Hay que cargarles la cuadrilla al parte en Odoo y volver a
  correr el script, que ahí lo deja obligatorio. Mientras sea opcional, editar esos partes desde
  la app sigue andando (manda el renglón sin cuadrilla); obligatorio sin corregirlos, rebotaría.
- Control periódico de roles, sólo lectura: `node --no-warnings --experimental-strip-types
  --env-file=.env.local scripts/odoo-control-apoyos.mjs [desde]` lista dos principales, apoyo
  sin principal, apoyo en la cuadrilla de la principal y apoyo duplicado. Sale con 1 si hay
  algo. Falta colgarlo de un cron.

**Pendiente explícito (no está hecho):**
- "Sumar apoyo" desde la Hoja del día (etapa 2). Hoy sólo desde la ficha de la obra.
- El aviso "Romero figura en dos partes del 12/11" (etapa 3): cruzar los integrantes de las
  Hojas del día de las cuadrillas que cargan partes distintos con horarios que se pisan.
- El arrastre con Alt para crear un apoyo (etapa 3).
- Validar roles al recrear apoyos desde el deshacer del corrimiento y al reprogramar un "no
  ejecutado": esas escrituras no pasan por la validación de la ruta de asignaciones.
- El flete del apoyo es una línea más con cantidad; no dice qué vehículo hizo cada viaje
  (x_aba_flete no tiene ese campo).
- El mensaje de Telegram al capataz no dice que va de apoyo (sí la Hoja y su mensaje).

## 13/10 — el técnico de SyH, visible en el tablero

**Pedido (JS, 13/10):** Planificación se enteraba de que una obra lleva técnico de Seguridad e
Higiene recién al abrir la ficha. El dato ya existía (`x_syh_presencial` en la venta = "si":
NOSOTROS ponemos el técnico; no confundir con `x_hab_syh_*`, el contacto de SyH del cliente).

**Cómo quedó:**
- **`OtTablero.syh`** viaja con el tablero. En `fetchTablero` es una consulta más en el lote
  paralelo, sólo ids: `x_aba_orden_trabajo` con `x_order_id.x_syh_presencial = si` (14 OTs al
  13/10). En `fetchTableroDeFechas` sale de la lectura de la venta que ya se hacía por las
  coordenadas.
- **Casco (`HardHat`)** en la tarjeta de la grilla (junto al pin, en el color del texto) y en la
  de la bandeja (junto a la dirección). Es el mismo ícono de "Qué necesita esta jornada" en la
  ficha.
- **Encabezado del día:** "· 🪖 N con SyH" en rojo cuando caen **dos o más** obras con técnico
  el mismo día, contando todas las cuadrillas (también las filtradas). El tooltip lista las
  direcciones. Con una sola no dice nada.
- Se validó con `tsc`, `eslint` y la consulta contra Odoo; JS lo dio por terminado el 17/10.

**14/10, el casco en amarillo (JS: "de un color fuerte, como si fuera una alerta"):** de tres
variantes (casco amarillo de obra, chip naranja lleno, casco rojo) JS eligió la primera. El
casco va **relleno en amarillo de seguridad con contorno oscuro**, como uno de verdad
(`CascoSyh` en `casco-syh.tsx`, tokens `--tb-casco` y `--tb-casco-borde`, `CASCO` en
`colores.ts`). No es ámbar ni rojo a propósito: el ámbar ya es habilitación en curso, urgencia
media y obra empezada, y el rojo es "algo salió mal". Es el mismo en la grilla (14px, un poco más
grande que el pin de 12px), la bandeja, la ficha y el "N con SyH" del encabezado, que sigue en rojo.
En `npm run contraste` entraron sus pares: en claro lo separa del fondo el contorno y en
oscuro el relleno, así que el script ahora acepta un 4.º elemento que limita un par a un tema.

**Para decidir:** si hay más de un técnico, el umbral de "varias" debería ser la cantidad de
técnicos y no 1. Hoy está fijo en `r.conSyh.length > 1` (`tablero-grid.tsx`).

---

## 09/10 — la ficha de la OT, rediseñada

**Pedido (JS, 08/10):** después de la auditoría, analizar sólo la ficha de una OT abierta desde
la bandeja. Diagnóstico: desde la bandeja servía para leer y no para hacer nada (no tenía
acciones), la duración quedaba debajo del pliegue, el título repetía tipo, orden, cliente y
dirección en tres renglones, había dos historiales con dos formatos de fecha que parecían el
estado actual, y los comentarios vacíos ocupaban ~220px. JS aprobó una maqueta interactiva
(artifact "Ficha de OT — maqueta", https://claude.ai/artifact/RMh1bQmRzYMWMHZYcVMyXK) con un
solo cambio: **observaciones, técnico y vendedor no van ocultos** (las observaciones las carga
Comercial y suelen traer cosas críticas para Operaciones; técnico y vendedor son a quién
recurrir).

**Cómo quedó** (`panel-ot.tsx`, el orden está explicado en el encabezado del archivo):
- **Encabezado fijo**: la dirección como título, "cliente · S0xxxx" con el chip de tipo
  (`ChipTipoOt`, mismo color que la grilla), una **línea de estado** ("Sin planificar · faltan
  5 de 5 jornadas" / "Tentativa · Cuadrilla 4 · mar 13 – sáb 17 oct") y las acciones.
- **Una sola ficha para bandeja y grilla**: cambian sólo el estado y las acciones. Desde la
  bandeja: **Planificar…** (cuadrilla, día de inicio, muestra qué días ocupa y si respeta la
  ventana; pasa por `asignarObra`, la misma función que el drop), duración editable (va a
  `fijarPlan`, igual que el menú de la bandeja), "Ver en el tablero" y Odoo. Desde la grilla:
  Confirmar (lleno si es tentativa), Fijar, Jornadas, Quitar, Odoo y la fracción.
- **Al planificar desde la ficha no se cierra**: el panel guarda `seguir: true` y adopta el
  primer bloque de la obra cuando aparece, así pasa a modo grilla para confirmarla.
- **Flechas ‹ › (y ← →)** para recorrer la bandeja en el orden en que se ve, con búsqueda y
  filtros incluidos (`onOrden` de `PanelSinAsignar` → `ordenBandeja` en el board).
- **"¿Se puede ir?"**: habilitación (la etapa primero; el semáforo y `habAlerta` de detalle, ya
  no "próxima a vencer · ok"), ventana ("ya se puede" / "el plan la respeta"), comprometida,
  duración (lo ejecutado sólo si hay algo), sugerida y cuadrilla prevista.
- **Qué hay que ejecutar** con las **observaciones de comercial adentro** (3 renglones + "ver
  más", prop `observaciones` de `DetalleTecnico`) y los documentos pegados.
- **Contactos** en dos grupos: "En obra" (contacto de la OT con botón Llamar, gente de la obra,
  Maps, referencia) y "En ABA" (técnico y vendedor).
- **Comentarios** de un renglón que crece, con botón de enviar. Ya no publica dos veces con
  dos Enter, respeta la composición de tildes y los botones de fijar/borrar se ven con el foco
  y en pantallas táctiles.
- **Historia**: `historia-ot.tsx` reemplaza a `historial-confirmacion.tsx` y `movimientos-ot.tsx`
  (borrados). Junta las dos tablas en una línea de tiempo plegada, con el último evento a la
  vista y un solo formato de fecha.
- **Errores**: si falla la ficha, "Qué hay que ejecutar" muestra el error con Reintentar (antes
  el esqueleto quedaba para siempre); si fallan los comentarios ya no dice "Sin comentarios";
  si fallan los documentos, lo dice.
- **Celular**: el panel ocupa el ancho completo (antes 75%).

**Ajuste del mismo día (JS, con la ficha publicada):** los comentarios subieron a lo primero del
cuerpo, arriba de "Qué hay que ejecutar" (al pie no se leían). La duración sugerida de
Odoo, que traía un párrafo entero, quedó en un renglón dentro de Duración ("Sugerido: 1 jornada ·
usar · ver cálculo"; "usar" la fija desde la bandeja), y se ocultó el "Sin partes" del período.
Los documentos muestran una fila de 3 y "ver los N documentos" (hay obras con 97 adjuntos que
ocupaban toda la ficha); si una miniatura no carga se ve el ícono y no el nombre del archivo.

**Limpieza visual (JS, 09/10, "por qué hay tantas tipografías y colores"):**
- **Tres tamaños y dos pesos**: 17px el título (único en semibold), 14px el texto, 12px lo
  secundario y los títulos de sección. Había siete tamaños.
- **Bloques separados con una línea** (`divide-y` en el cuerpo, mismo aire en cada uno).
- **Nombres de Odoo en formato normal, sólo para mostrar**: `nombrePropio()` en `titulo.ts`
  ("JUAN CARLOS RODRIGUEZ" → "Juan Carlos Rodriguez", "RIVEROS, Jorge" → "Jorge Riveros",
  "CUADRILLA 3" → "Cuadrilla 3"; deja las siglas como SA/SRL y lo que ya viene bien escrito).
  Se aplica a cliente, cuadrilla, técnico, vendedor y contactos. En Odoo no se toca nada.
- **Color sólo con significado**: rojo = problema (ventana rota), verde = confirmada. La nota
  de duración fijada por Operaciones pasó a gris; el marrón queda para "sin estimar".
- **Encabezado compacto**: una fila (Cerrar jornada · Confirmar · Fijar · Jornadas · ⋯). Quitar
  y Odoo van al ⋯ (también desde la bandeja, para que Odoo esté siempre en el mismo lugar). La
  fracción se cambia desde la línea de estado ("Cuadrilla 3 · mié 14 oct · jornada completa ▾").
  El motivo de una obra fija bajó al cuerpo. Antes el encabezado fijo ocupaba media pantalla.
- "1 de jornada" pasó a "jornada completa", y el foco inicial va al encabezado y no a la X
  (abría remarcada).
- **La ventana del cliente, explicada** (JS no entendía "TERMINA después del 7 oct"): primero lo
  que pidió el cliente ("El cliente la necesita terminada antes del 7 oct") y abajo qué hace el
  plan, en rojo si la rompe ("El plan termina el vie 16 oct, 9 días después."). Usa las mismas
  `violaPiso`/`violaTecho` que la bandeja y la fricción al confirmar.
- **Ojo con Base UI:** un `DropdownMenuLabel` (es un `Menu.GroupLabel`) suelto, fuera de un
  `DropdownMenuGroup`, tira una excepción al abrir el menú y tumba la página entera ("This page
  couldn't load"). Pasó con el selector de fracción y se corrigió el mismo día.

**Quedó afuera:** las miniaturas de los documentos se piden directo a Odoo (`/web/content`) y
sólo cargan si el navegador tiene sesión de Odoo abierta; para que se vean siempre habría que
servirlas a través de la app. También el panel no modal en escritorio (para arrastrar con la
ficha abierta) y los
teléfonos del técnico y el vendedor (no viajan en `DetalleOt`; habría que traerlos de Odoo).

---

## 09/10 — la bandeja "Sin asignar", con la tarjeta nueva

**Pedido (JS, 09/10):** auditoría sólo de la bandeja (con captura) y maqueta de la tarjeta
nueva en el mismo artifact de la ficha (fila "Bandeja: tarjeta propuesta", modo normal y con
"Qué ejecutar" prendido). JS aprobó con dos decisiones: **sin la palabra Armado/Desarme** (la
flecha y el color alcanzan) y **sin el botón "i"** (un clic en la tarjeta abre la ficha).

**Cómo quedó** (`panel-sin-asignar.tsx`, `TarjetaOt`):
- **La dirección primero** (14px, color de texto), con la flecha del tipo. Abajo, en 12px gris,
  "Cliente · S0xxxx" con `nombrePropio()`. Con **"Qué ejecutar"** ese renglón pasa a ser lo que
  hay que hacer (2 renglones, color de texto) y la orden se va al renglón de la duración.
- **Un renglón de condiciones**: duración ("1 jornada ▾", "½ jornada", "3 h", "mínimo (~1,5 h)";
  el menú ahora marca el valor actual) · compromiso · "desde el 14 oct" **sólo si el piso
  todavía no pasó** (sin el candado, que es del permiso municipal) · "sin estimar".
- **Habilitación con texto** cuando no está al día ("Habilitación próxima a vencer", "crítica",
  "vencida"); la habilitada no dice nada. **"Urgencia media" escrita**: la pastilla ámbar
  desaparecía sobre el fondo del desarme.
- **Sin iniciales del técnico** (siguen en la búsqueda y en la ficha). El texto ya no va teñido
  del tipo en tres opacidades: el fondo sí, el texto en los grises de siempre.
- **Un clic abre la ficha, apretar y mover arrastra** (como la grilla); Enter también. El menú
  de duración tiene una guarda (`menuAbierto` / `menuCerradoEn`) porque sus clics suben por el
  portal hasta la tarjeta. Se sacó el botón "i".
- **Encabezado**: contador en gris (el ámbar es de urgencia media), buscador "Dirección, cliente
  u orden…", chips de tipo y de duración en **un solo renglón** con glifos (las horas, con coma
  decimal, en el tooltip) y `aria-pressed`.
- **Arreglos**: la búsqueda es **por palabras en cualquier orden** e incluye qué hay que ejecutar
  (`coincide()`); el grupo "Con habilitación pendiente" **se abre solo** con búsqueda o filtro;
  el balde de duración va a la escala gruesa (se acabó el chip "0.375"); el encabezado de grupo
  tiene `focus-visible` propio (el recuadro coral era el anillo de foco que quedaba puesto).
- Antes, el mismo día: el menú "1 jornada ▾" tumbaba la página (`DropdownMenuLabel` suelto, igual
  que en la ficha). Corregido en `bcd5eb5`.

**Quedó de la auditoría de la bandeja, sin hacer:** bandeja superpuesta también en tablet
(768–1024px); ~~el candado de permiso visible en la bandeja~~ (hecho el 26/11, ver esa
entrada); el fantasma del arrastre muestra el título crudo y no la tarjeta; traer el
cliente de `sale.order` a `OtTablero` para que la búsqueda por cliente funcione siempre;
avisar "el armado no tiene fecha" en un desarme cuyo armado también está en la bandeja (a
validar con Operaciones).

---

## 09/10 — grilla y cajón: auditoría y primeros arreglos

**Pedido (JS):** auditoría de la grilla completa y del cajón de abajo, con capturas. JS aprobó
arrancar por los bugs (entregas 1 y 3) y pidió maqueta de la tarjeta y el encabezado de día
antes de tocarlos (entregas 2 y 4, ver "Pendiente").

**Grilla (hecho):**
- **Dirección tapada por la columna fija**: en un bloque de varios días que arranca antes del
  primer día a la vista, el renglón de la dirección se queda pegado a la derecha de la columna
  de cuadrillas (`pegarA` en `ContenidoTarjeta`, `sticky` + `overflow-clip`: con
  `overflow-hidden` la tarjeta se vuelve contenedor de scroll y el sticky no se pega a la
  grilla). El segundo renglón no se pega (si es largo ocupa todo el ancho y no podría moverse).
- **Soltar sobre una tarjeta**: `detectarColision` deja ganar a la CELDA cuando la tarjeta de
  abajo es de varios días (antes caía en su primer día) o cuando se arrastra desde la bandeja
  (antes no hacía nada). Soltar un bloque sobre sí mismo sigue sin hacer nada.
- **El ⋮ de la tarjeta**: visible con foco y siempre en táctil (`hover:none`), `bg-card` en vez
  de `bg-white` (en oscuro era claro sobre blanco), y Enter sobre el ⋮ ya no abre la ficha.

**Cajón (hecho):**
- La barra dice **"Pendientes · 2 abiertos"** (decía "20/22", hechos sobre el total) y tiene
  `focus-visible` propio (el recuadro coral era el anillo de foco).
- **Alta arriba** de la lista y **sin títulos de columna** (repetían la barra); el estado de las
  notas pasó a la franja de arriba de su columna, alineada con la del alta.
- Si falla el alta, **el texto vuelve al campo** y hay toast. Tildar o borrar un pendiente
  **todavía sin id del servidor** queda deshabilitado unos instantes (antes no se guardaba).
  Errores de tildar/borrar avisan.
- Notas: **se guarda lo pendiente al cerrar el cajón** o al desmontar (refs + limpieza), con
  aviso del navegador si se cierra la pestaña con cambios; un error que no es conflicto muestra
  **"No se guardó · Reintentar"** (antes quedaba en "Sin guardar" para siempre).

**Tarjeta y encabezado (hecho, JS aprobó la maqueta "Grilla: tarjeta y encabezado de día"):**
- **Duración con unidad** (`textoOcupa`): "½ j", "3 h", "1 j", "mín"; varios días "4 d"; tramo de
  obra partida "5 de 22 d", o "1 j +3" si el tramo es de un día. Se acabaron "3/4j" (que se leía
  ¾) y el "1" pegado al número de la calle.
- **Franja izquierda sólo si la habilitación no está al día** (o el violeta de una tarea). La
  habilitada no lleva franja, igual que en la bandeja y la ficha.
- **El problema de la jornada en texto rojo** en el renglón 2 ("No ejecutada · motivo", "Sin
  parte del 8/10" con el primer día sin parte, "Urgente"); en tarjetas de un renglón va corto en
  el renglón 1. Se sacaron los ⚠.
- **Señales a la derecha de la dirección** (candado, pin, comentarios), así las direcciones
  arrancan siempre en el mismo lugar. El chip de comentarios lleva número siempre.
- **Direcciones con `direccionCorta()`** (`titulo.ts`): `nombrePropio`, "Avenida"/"AV." → "Av." y
  sin "CABA"/"Buenos Aires" al final. `nombrePropio` ahora respeta tokens de 1–2 letras ("GS").
- Segundo renglón a 11px sin opacidad (`ALTO_DOS_LINEAS` 38 → 40). El tipo "otro" usa un círculo.
- **Encabezado del día de dos renglones (48px)**: el día (con "· Feriado" o "domingo" en
  palabras) y abajo el clima **con unidad** ("34 km/h", "12 mm") · **"libre X j"** sumando las
  cuadrillas visibles · **"N pasadas"** en rojo. Se sacó el ⚠ de "todas pasadas" y la franja
  ámbar de notas; el chip de notas pasó arriba a la derecha. `MINIMO_GRILLA` del cajón → 48+114.
- **Fila de cuadrilla**: "Cuadrilla 1" (`nombrePropio`) y "4,75 de 6 j · 1 día pasado" en rojo
  (días de la semana con más de una jornada).

**Quedó de la auditoría de grilla, sin hacer:** estados de bloque por día (hoy un día ejecutado
atenúa los 22 y una jornada vencida pone borde rojo a todo el bloque), el segundo renglón de un
bloque que arranca antes de lo visible sigue tapado, buscador en la grilla, "Mover a…" sin
arrastrar (alternativa de teclado), tipo de tarea "Ausencia", color de fila de cuadrilla neutro,
"Qué ejecutar" con estado prendido visible, Quitar/Borrar en rojo en vez de coral.

---

## 08/10 — Auditoría UX y técnica (pendiente de resolver)

Cuatro auditorías de solo lectura (general, grilla y accesibilidad, paneles y diálogos, capa de
datos). Nada de esto está arreglado salvo lo de la ficha de arriba. **Confirmado leyendo el
código:**
- **Candado que falla abierto (crítico).** Depósito y Campo editan planificación pero no tienen
  el módulo habilitaciones (`acceso.ts`, `CIRCUITO`), así que `/api/habilitaciones/candado` les
  da 403. El board ignora el error de `useCandado` y confirma sin fricción. Además el PATCH de
  asignaciones no valida el permiso del lado del servidor.
- **RLS abierta**: `plan_suspensiones`, `tablero_tareas` (y según el reporte notas, jornadas,
  cajón y comentarios) tienen `FOR ALL TO authenticated USING (true)`. Cualquier usuario logueado
  puede escribir contra Supabase aunque tenga el módulo en solo lectura.
- **Carga del tablero**: `if (isLoading || !data)` va antes que `if (error)` en `tablero-board`:
  si falla la primera carga queda el esqueleto para siempre, y si falla una relectura la pantalla
  de error tapa la grilla aunque haya datos.
- **Soltar sobre una tarjeta**: una obra de la bandeja soltada encima de una tarjeta no hace
  nada (la rama `ot:` sólo acepta `celda:`), y un bloque soltado sobre una tarjeta de varios
  días cae en el primer día de esa tarjeta (`otro.fechas[0]`).
- **Editor de jornadas**: compara contra las asignaciones vivas y no contra lo que sembró al
  abrir, así que puede borrar una jornada que otro agregó mientras estaba abierto. También
  cierra antes de guardar y escribe en llamadas sueltas.
- **Correr el día** se rompe si se borra la fecha (`format` sobre fecha vacía).
- **Parte de cierre**: reintentar después de un aviso reenvía todas las fotos.
- **"Hoy" del servidor en UTC** (`jornadas/route.ts`): de 21 a 24 h cuenta jornadas de hoy como
  pasadas y deja cargar el parte de mañana.

**Reportado y sin verificar:** el tablero no usa `usePuedeEditar` (quien tiene solo lectura
arrastra y rebota); "el corrimiento quedó a medias" sale también con 409/400/403; mover un bloque
no es atómico y falta `maxDuration`; dos personas pueden planificar la misma obra a la vez;
carrera en `x_fecha_programada`; correr el día no avisa feriados; ⌘Z deshace otra cosa que el
toast; sin `KeyboardSensor` ni alternativa al arrastre; errores de Odoo en inglés; no hay tests
de `src/lib/tablero` y `npm test` falla con Node 22.16 sin `--experimental-strip-types`.

---

## 02/10 — el día suspendido queda tapado con el motivo

**Pedido (Juan Agustín, Slack 01/10, con captura):** al correr la cuadrilla 1 y la 2 por
lluvia el martes 29 quedó en blanco, "como si no lo hubiéramos utilizado". Ideal una tapa con
el motivo.

**Cómo quedó:**
- **Tabla `plan_suspensiones`** (Supabase): una fila por fecha × cuadrilla (id de Odoo), única,
  con motivo, `lote_id` del corrimiento que la creó y autor. No se deriva de `plan_movimientos`
  porque esas filas son por obra y no dicen qué día se suspendió ni para qué cuadrillas.
- **Quién queda marcado:** las cuadrillas tildadas en "Suspender un día" que tenían algo
  asignado ese día (`suspendidas` en `dialogo-correr-dia.tsx`). La destildada y la que no tenía
  nada no se tapan.
- **Se escribe en `/api/planificacion/corrimiento`** (`suspension: { dia, cuadrillaIds }`), y el
  deshacer la levanta (`levantaLote`). Si la marca falla no se rechaza el corrimiento: las
  jornadas ya se movieron en Odoo.
- **Se lee con `/api/planificacion/suspensiones`** (GET por rango, DELETE por id) y el hook
  `use-suspensiones.ts`. Clave de query **propia** (`suspensiones-tablero`), no bajo `["tablero"]`:
  `aplicarOptimista` reescribe todo lo que cuelga de esa clave como si fuera el payload de
  asignaciones. La invalidan el corrimiento y los avisos en vivo de los demás.
- **La tapa** (`TapaSuspension` en `celda-dia.tsx`), **opción B que eligió JS el 02/10** entre
  dos maquetas (la A era un bloque azul lleno, descartada porque en el tablero todo rectángulo
  lleno es una obra): rayado diagonal con borde punteado, un **sello lleno** con ícono y el
  motivo, y abajo "SUSPENDIDO". Azul de clima con nube si el motivo es lluvia, viento, tormenta o
  granizo; gris con ícono de prohibido para cualquier otro. Colores en tokens
  `--tb-suspendido-*` (claro y oscuro, `SUSPENDIDO` en `colores.ts`) y sus pares en
  `npm run contraste`. No toma el puntero (la celda sigue aceptando drop y doble clic); si
  después se asigna algo, la tarjeta va encima. Al pasar por la celda aparece una cruz para
  **quitar la marca** (no mueve jornadas). El tooltip dice quién la marcó.

**Archivos:** `supabase/migrations/20261002000001_suspensiones_del_tablero.sql`,
`src/lib/planificacion/suspensiones.ts`, `src/lib/tablero/tipos-suspension.ts`,
`src/app/api/planificacion/suspensiones/route.ts`, `src/hooks/use-suspensiones.ts`, y cambios en
`corrimiento/route.ts`, `use-tablero.ts` (`useCorrerDia`), `use-avisos-tablero.ts`,
`dialogo-correr-dia.tsx`, `tablero-board.tsx`, `tablero-grid.tsx` y `celda-dia.tsx`.

**Ideas que quedaron afuera (para decidir):**
- Marcar un día suspendido **sin correr nada** (p. ej. una cuadrilla que no salió y no tenía
  trabajo que mover). Hoy la ruta no tiene POST a propósito.
- Mostrar la suspensión en la ficha de la obra y en el panel de actividad, además de la grilla.
- Que la tapa de lluvia se ofrezca sola cuando el chip de clima del día marca lluvia fuerte.

---

## Mapa del módulo

- **Página:** `src/app/(dashboard)/planificacion/page.tsx` → `TableroBoard`
  (`src/components/tablero/tablero-board.tsx`, el que orquesta: datos, diálogos, deshacer).
- **Grilla:** `tablero-grid.tsx` (encabezado de días con feriados, clima, notas y obras con SyH; una fila por
  cuadrilla), `celda-dia.tsx` (fondo droppable, riel de ocupación, nota de la cuadrilla, tapa
  de suspendido), `tarjeta-asignacion.tsx` (la obra en el día).
- **Ficha de la OT:** `panel-ot.tsx` (Sheet a la derecha, la misma desde la bandeja y desde la
  grilla), con `detalle-tecnico.tsx`, `comentarios-ot.tsx` e `historia-ot.tsx`.
- **Datos:** las asignaciones viven en **Odoo** (`x_aba_asignacion`, cuadrillas `x_aba_cuadrilla`)
  y se leen por `/api/planificacion/tablero` (`use-tablero.ts`, optimista). En **Supabase** viven
  lo que nadie lee desde el ERP: historial de movimientos (`plan_movimientos`, con `lote_id` y
  `motivo` para los corrimientos y los usos de guardias), notas del día (`plan_notas_dia`), días
  suspendidos (`plan_suspensiones`), tareas de Operaciones y guardias (`tablero_tareas`).
- **Correr el día:** cálculo en `src/lib/tablero/corrimiento.ts` (`planearCorrimiento`, la misma
  función para el preview y para ejecutar), diálogo `dialogo-correr-dia.tsx`, ruta
  `/api/planificacion/corrimiento`. Deshacer = corrimiento inverso con `deshace_a`.
- **Apoyo:** `x_aba_asignacion.x_apoyo`. Lógica pura en `src/lib/tablero/apoyo.ts` (`esApoyo`,
  `agruparApoyos`, `apoyosDe`, `planDeApoyos`…) y `src/lib/partes/apoyos.ts`; ficha
  `apoyo-ot.tsx`; el cierre de los apoyos con el parte de la principal en `cerrarJornada`
  (`src/lib/odoo/partes.ts`). El avance de una obra cuenta días distintos sin apoyos.
- **Guardias y comodines:** reglas puras en `src/lib/tablero/guardias.ts`, `comodines.ts` y
  `dias-habiles.ts` (tipos en `guardias-tipos.ts`); servidor en `src/lib/planificacion/guardias.ts`
  y `candado-guardias.ts`; rutas `/api/planificacion/guardias/**` y los crons
  `/api/cron/guardias-viernes` y `/api/cron/guardias-relleno`; pantalla en `tarjeta-guardia.tsx`,
  `ficha-guardia.tsx`, `bandeja-autorizaciones.tsx`, `indicador-protegido.tsx`,
  `grupo-comodines.tsx` y `use-guardias.ts`. La guardia vive en `tablero_tareas` (tipo
  `guardia`); su historia en `plan_guardia_eventos` y los pedidos a JS en
  `plan_guardia_solicitudes`. Detalle en [guardias-handoff.md](guardias-handoff.md).
- **PM de cada obra (19/11):** `plan_pm_ot` en Supabase; `src/lib/tablero/pm.ts` (puro),
  `src/lib/planificacion/pm.ts` (servidor), `/api/planificacion/pm`, `use-pm.ts`,
  `panel-proyectos.tsx`; el renglón y el ⋮ en `tarjeta-asignacion.tsx`, el botón en
  `topbar-tablero.tsx`.
- **En vivo:** `use-avisos-tablero.ts` escucha los cambios de los demás e invalida las queries.
- **Colores:** todo sale de `src/lib/tablero/colores.ts` (tokens `--tb-*` en `globals.css`, claro y
  oscuro). `npm run contraste` controla el contraste del tablero.

## Reglas que no se leen en el código

- **Migraciones:** nunca `supabase db push`. Desde el 02/10 la Mac de JS tiene la CLI logueada y
  el repo vinculado a AndamiosOS (`hrlulbeepyvyjbzjfztu`): se aplican con
  `npx supabase db query --linked -f supabase/migrations/<archivo>.sql` (por la Management API, sin
  `SUPABASE_DB_URL`). Para mirar antes: `npx supabase db query --linked -o table "select …"`.
- **Nada nuevo bajo la query key `["tablero"]`** que no sea el payload de asignaciones (ver arriba).
- Lo que escriba en Odoo se agrupa y se deshace entero o no se deshace (ver los comentarios de
  `correrElDia` y `useCorrerDia`).
