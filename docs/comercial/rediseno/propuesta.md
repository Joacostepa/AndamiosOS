# Rediseño de Comercial: bandeja, aprobaciones, cotizador y asistente

Propuesta del 10/12/2026. Junta lo que relevaron cuatro especialistas (bandejas de atención, flujos de aprobación, arquitectura de información y flujo de datos charla → cotizador), corregida después con dos revisiones contra el código. Antes de tocar el código va una maqueta interactiva. **Todavía no se cambió nada.**

Todos los nombres de clientes, teléfonos, direcciones, CUIT y números de orden de este documento son inventados. Los números de orden van en la serie S09xxx y las tarjetas en la #9xxx, para que no se confundan con órdenes reales.

---

## 1. Qué cambia, en una línea por pedido

1. **La bandeja desordenada:** deja de dividirse en «Para vos / Todas / Cerradas» y pasa a organizarse según quién tiene que mover. Las vistas son **«Te necesitan»** (la que abre por defecto y la meta es dejarla vacía), **«Con Tomás»**, **«Seguimientos»** (con lugar propio, sin mezclarse y con acciones) y **«Todo»** (con buscador, filtros por etapa y archivadas).
2. **Las ventanas invasivas:** la tarjeta «Espera tu OK» sale del medio de la charla. Queda como una **barra de decisión arriba de la caja de respuesta** (en el celular, un solo renglón) y el detalle se abre en un panel al costado. En el cotizador, guardar en Odoo **deja de abrir dos ventanas**: se guarda y se manda en un clic desde el panel del resumen.
3. **El asistente separado del cotizador:** el menú pasa a ordenarse por trabajo: **Bandeja · Presupuestos · Clientes · Parámetros**, más un acceso fijo al **Asistente**. «Presupuestos» es el cotizador con la lista de presupuestos, y el chat del asistente pasa a ser un **cajón «Preguntale al asistente»** que se abre desde la bandeja, desde Presupuestos y desde el cotizador.
4. **Llevar la charla al cotizador:** un botón **«Cotizar con estos datos»** en la charla abre el cotizador ya completo con lo que juntó Tomás (cliente, obra, catastro, medida, altura, fechas y fotos) y con los **precios de la tarifa ya puestos**. No hace falta copiar, pegar ni esperar a la IA. El presupuesto queda **atado a esa charla**, así que «Mandar con Tomás» sale por esa misma charla y la charla muestra en qué quedó el presupuesto.

---

## 2. El modelo nuevo

### 2.1 La bandeja: se ordena por quién tiene que mover, no por estado ni por etapa

**El problema de fondo.** Hoy «Todas» junta tres trabajos distintos: lo que atiende Tomás solo, lo que espera a una persona y lo que ya tiene alguien. Además se ordena por el último mensaje de cualquiera, también los de Tomás y las plantillas de seguimiento. Cada vez que Tomás escribe o sale una plantilla, lo que espera a una persona baja en la lista. Los seguimientos no tienen lugar propio: una charla archivada salta arriba de «Cerradas» cuando sale la plantilla, y cuando el cliente contesta, la charla se reabre con Tomás en «Todas», mezclada con las consultas nuevas.

«Para vos» ya junta las charlas sin tomar, las que esperan tu OK y las tuyas, con las prioritarias primero. Lo que falla es el resto: los seguimientos y las consultas que atiende Tomás quedan mezclados en «Todas», y la pastilla «24 h vencida» sale en cualquier fila que no tenga un mensaje del cliente en el día.

**Las cuatro vistas**

| Vista | Qué tiene | Cómo se ve | Orden |
|---|---|---|---|
| **Te necesitan** (abre por defecto) | Sólo lo que espera a una persona. Arriba **Urgente** (tarjeta atrasada, «quiere avanzar», gama alta o ventana de menos de 2 h, sin importar el tipo). Debajo, por acción: **Para aprobar** (tarjetas pendientes) y **Para contestar** (sin tomar, o el cliente escribió último y nadie le contestó, aunque la charla esté archivada). Al final, en gris, **Tuyas, esperando al cliente** | Cada fila con como mucho tres pastillas: de quién es («Tuya», «Sin tomar», «La tiene Sandra»), el reloj «espera hace 3 h» y la ventana de 24 h o «Atrasada». El monto si es una tarjeta | Dentro de cada grupo, la que espera hace más tiempo primero |
| **Con Tomás** | Lo que Tomás atiende solo: consultas nuevas, mails y formularios de la web, charlas juntando datos, alquileres aprobados esperando que el cliente acepte | En gris, sin negritas, con un punto gris si hay algo nuevo. Pastilla «WhatsApp a las 8:00» para los mails programados | Lo más nuevo primero |
| **Seguimientos** | Las propuestas que sigue Tomás, en tres grupos: **Contestaron** (qué dijo el cliente y qué hizo Tomás, con «No es así» para deshacerlo), **Salieron hoy** y **Esperando respuesta** (en gris: S0, intento, último envío, próximo contacto) | Franja arriba: «Hoy, corrida de las 10:00 (terminó 10:45): 5 mandados · 1 salteado» y una línea fija: «Tomás sigue las propuestas de Joaquín. Las demás siguen a mano» | Por fecha del próximo contacto. **La plantilla ya no hace saltar la charla** |
| **Todo** | Todo, con buscador y filtros por etapa: Nuevas · Cotizando · Propuesta enviada · En seguimiento · Archivadas. «Ganadas» llega con el vínculo a Odoo (etapa 6) | Cada fila con la pastilla de etapa y quién la tiene | Último mensaje, con «Ver más» |

**Por qué cuatro vistas y no las cinco pestañas por etapa del 08/12.** La idea del 08/12 era poner «Te necesitan» como bloque fijo arriba y abajo cinco pestañas por etapa (Nuevas · Cotizando · Seguimiento · Clientes · Cerradas). La mantengo en lo central: arriba va lo que necesita a una persona y la meta es vaciarlo. Cambio una cosa. La etapa es un **dato** de la charla, no una **forma de trabajar**: algo que te necesita puede estar en cualquier etapa, y con cinco pestañas tendrías que recorrerlas todas para encontrar lo tuyo. Por eso la etapa pasa a ser una pastilla en cada fila y un filtro dentro de «Todo». La única etapa que se queda con vista propia es **Seguimientos**, porque es otro trabajo, con fechas e intentos, y es justo lo que hoy se mezcla. «Clientes (obras ganadas)» queda como el filtro «Ganadas», que necesita saber desde la charla si la obra se ganó: hoy eso vive sólo en Odoo (`lead_id` existe pero está siempre vacío), así que llega en la etapa 6.

**Quién ve qué: «Mías / Todo el equipo / por persona».** Arriba de la lista hay un selector:
- **Mías** muestra lo de tu pareja (vendedora o técnico asignado), lo que tomaste vos y lo que todavía no tiene dueño.
- **Todo el equipo** muestra todo, con filtro por persona (Rocío, Tamara, Sandra, Agustina…).
- Propuesta: las vendedoras arrancan en «Mías» y los socios, en «Todo el equipo». Lo decide JS (pregunta 1).

**Qué es «para una persona» y qué hace Tomás solo.** Una charla está en «Te necesitan» si se cumple alguna de estas condiciones:
- tiene una **tarjeta pendiente**, la tenga quien la tenga (hoy la pastilla «Espera tu OK» desaparece si alguien toma la charla, y la tarjeta queda colgada);
- Tomás la **pasó a una persona** y nadie la tomó;
- **el cliente escribió último**, no fue un simple «ok» o «gracias», y no la está atendiendo Tomás. Esto incluye las archivadas sin responder y es la regla «le debemos respuesta», que hoy existe pero sólo crea una tarea en Odoo.

Una charla archivada **vuelve sola** si el cliente escribe después (a quien la tenía, o a Tomás si contestaba un seguimiento): eso ya pasa hoy. «Para contestar» atrapa el caso contrario: el cliente preguntó y alguien archivó sin contestarle.

Todo lo demás es de Tomás: en «Con Tomás» si es una consulta y en «Seguimientos» si es una propuesta. Cuando un cliente contesta un seguimiento y Tomás lo resuelve solo (por ejemplo, agenda para la semana que viene), la charla queda en «Seguimientos → Contestaron». Si Tomás la pasa a una persona (por ejemplo, «Pregunta por el presupuesto» o «Regateo, descuento o condiciones de pago»), va a «Te necesitan».

**Las charlas que tomaste no se pierden.** Si tomás una charla y contestás, sale de «Para contestar» sin tocar nada más y queda al final de «Te necesitan», en gris, en «Tuyas, esperando al cliente». Cuando el cliente vuelve a escribir, sube sola.

**Seguimientos: qué sigue Tomás hoy y qué se puede hacer.**
- Hoy Tomás sigue **sólo las oportunidades del técnico Joaquín** («arrancamos con las mías»). Las de otros técnicos siguen a mano. Por eso todas las parejas de la vista dicen «… con Joaquín». Ampliarlo al resto del equipo es una decisión aparte (pregunta 22).
- La corrida es a las **10:00 de lunes a viernes** (cuatro vueltas, hasta las 10:45). El primer contacto es **5 días** después de mandar la propuesta y los siguientes, **7 días** después del último, en día de oficina. Son **3 intentos y una despedida**; si después de la despedida no contesta, se marca perdida. La fila lo dice así: «intento 2 de 3 + despedida · próximo 17/12», «intento 3 de 3 · si no contesta, despedida el 17/12».
- Acciones de una persona sobre el seguimiento, desde la franja de la charla: **Editar el S0**, **Pausar**, **Cambiar la fecha**, **Mandar ya** y **No seguir**. En «Contestaron», **«No es así»** deshace lo que hizo Tomás (por ejemplo, una «Perdida: ganó la competencia» mal puesta).
- Si Tomás pasó la charla a una persona, la franja no dice «seguimiento de Tomás»: dice «Tomás la pasó a una persona: Regateo… · el seguimiento queda en pausa», con «Editar el S0».

**Señales que vuelven a querer decir algo:**
- El número del título de la pestaña y las negritas cuentan **sólo «Te necesitan»**.
- La pastilla de 24 h sale **sólo en «Te necesitan»** y se cuenta desde el último mensaje del cliente.
- Cada fila lleva **como mucho tres pastillas**.
- **Avisos al celular:** las plantillas de seguimiento dejan de mandar un aviso por cliente (hoy pueden ser 40 por corrida; ya existe una alerta de resumen en la app, pero no llega al celular). Llega uno solo al terminar la corrida, «Seguimiento de hoy: 5 mandados · 1 salteado», con el link a la vista. Las respuestas que resuelve Tomás quedan en «Contestaron»; las que te necesitan avisan aparte. Se suma el modo «Sólo lo mío» a los que ya están, «Todo» y «Lo que me necesita».

**«Cerrar» se reemplaza por «Pasar a Tomás» y «Archivar».** Hoy «Cerrar» se lee como «terminó» y en realidad es «ordenar»: Tomás mismo lo interpretó como fin de la charla (el bug del 10/12). Además hoy hay tres verbos («Cerrar», «Devolver a Tomás» y el «Listo» de la primera versión de esta propuesta) para dos cosas.
- **Pasar a Tomás** es la acción principal de una charla tuya: sale de «Te necesitan» y la sigue Tomás (en «Con Tomás» o en «Seguimientos» si tiene un S0).
- **Archivar** queda en el menú «⋯» y dice: «Archivada. Si el cliente escribe, vuelve», con **Deshacer** durante unos 8 segundos.
- Si el cliente preguntó algo y nadie le contestó, al archivar sale un renglón: «Preguntó “y para el sábado?” y nadie le contestó. Archivar igual?».
- Si la charla tiene una tarjeta esperando tu OK: «Tiene la #9072 esperando tu OK: se vence. Archivar igual?». Pasa lo mismo con la tecla «e».
- Archivar vence **sólo las tarjetas «pendiente» y las «error» que no salieron**. Las «falta_plantilla» (por ejemplo, un alquiler simple ya aprobado y en Odoo que espera que el cliente vuelva a escribir) **quedan vivas** y vuelven a «Te necesitan» cuando el cliente escribe. Las «ejecutando» tienen el candado puesto y no se tocan.

**Encabezado de la charla.** Hoy tiene hasta 8 botones y en el celular quedan como íconos sueltos. Pasa a tener:
- el nombre, la pastilla de estado (en el celular, debajo del nombre) y **como mucho una acción principal**: «Tomar» si no tiene dueño, «Pasar a Tomás» si es tuya y **ninguna** si espera un OK (la decisión está sólo en la barra de abajo);
- un botón **«Datos»**, que abre la ficha (en la compu, un panel a la derecha; en el celular, una hoja desde abajo);
- un menú **«⋯»** con Asignar, Pasar a Tomás, Cotizar con estos datos, Copiar para Slack, Compartir link, Bajar archivos, Archivar y Borrar.

**Un nombre por cosa.** Pastilla «Con Tomás» y acción «Pasar a Tomás» (no «Tomás atiende», «Sigue Tomás» ni «Devolver a Tomás»). «No mandar, lo hago yo» descarta la tarjeta y te deja la charla; «Tomar» sólo te hace dueño. Estado nuevo: **«Para una persona · sin tomar»**, en ámbar, para lo que Tomás pasó y nadie tomó.

**La misma regla para escribir en todos los estados: si no es tuya, primero se toma.** En una charla sin tomar, la caja dice «Nadie la tomó todavía. Tomala para contestar» con el botón «Contestar» (la toma, abre la caja y pone el foco). Con una tarjeta pendiente, tomar no manda la tarjeta: sigue esperando tu OK.

Las confirmaciones que hoy dependen de un aviso que se va solo («Tomarla igual», «Cerrarla igual», que dura 15 s) pasan a un **renglón en el encabezado que queda hasta que decidís**.

**La vista elegida queda en la dirección de la página** (`?v=necesitan&c=…`). Así, al recargar o al entrar desde un aviso del celular, se abre la vista correcta. En la compu hay atajos: j/k para moverse, t para tomar, e para archivar.

### 2.2 Aprobar sin que te invadan

**La barra de decisión.** La tarjeta sale del hilo. La charla termina en el último mensaje del cliente, como en WhatsApp. Entre el hilo y la caja de respuesta queda una barra fija:

> **Cotización #9072 · Bandeja peatonal 12 m.l. · $ 1.380.000 + IVA · quedan 22 h**  [Aprobar y mandar] [Corregir] [Abrir en el cotizador] [No mandar, lo hago yo] · Ver detalle

- En el celular la barra es **un solo renglón**: «#9072 · $ 1.380.000 · 22 h  [Aprobar]  ⌃». Al tocarla se abre la hoja de detalle con Corregir y «No mandar, lo hago yo».
- Con varias pendientes dice «2 esperan tu OK ‹ 1/2 ›», y cada una se aprueba por su lado.
- Lo que bloquea se ve en rojo en la misma barra y apaga «Aprobar».
- Los estados intermedios (guardando, error con «Reintentar», «ya lo aprobó Sandra», falta la plantilla) se muestran en la misma barra y también en el pie del panel de detalle. Mientras guarda, el botón queda apagado: un segundo clic no aprueba dos veces.
- En el alquiler simple la barra muestra siempre la ventana de 24 h y, como segundo dato, la entrega («quedan 21 h · entrega jueves de 8 a 12»).

**Si el cliente escribió después de que Tomás armó la tarjeta**, la barra lo dice en rojo («Escribió después: “y si hacemos sólo 20 m?”»), «Corregir» pasa a ser el botón principal y «Aprobar igual» queda como secundario. Así no sale una propuesta de 28 m cuando el cliente ya pidió 20.

**El detalle, al costado.** «Ver detalle» abre un panel a la derecha (en el celular, una hoja desde abajo), y la charla se sigue viendo. Arriba va lo que importa para decidir:
1. **lo último que dijo el cliente**, con la cita y la hora;
2. el mensaje exacto que le va a llegar, con el PDF. Si la ventana de 24 h se cerró, la cotización sale con la plantilla «propuesta_lista» y el PDF, y el panel muestra ese texto. El alquiler simple con la ventana cerrada no sale: al aprobar queda en Odoo y sale cuando el cliente vuelve a escribir, y el botón lo dice («Aprobar: sale cuando el cliente escriba»);
3. el total, grande;
4. **«Lo que tenés que mirar»**: sólo lo que está en contra (tarifa vieja, sin CUIT, plataforma en un peldaño, escribió después).

Todo lo demás queda plegado en «Más datos»: renglones, tildes verdes, pareja, vendedora, método de envío, la racha y qué pasa después de aprobar.

**Corregir donde está el número.** Tocás «12 m.l.» (o, en el alquiler simple, los módulos y los días), lo cambiás y se recalcula solo: «$ 1.380.000 → $ 1.265.000». El motivo se elige con botones rápidos: «Pasé por la obra», «Cliente frecuente», «Error de Tomás» u «Otro». Son 2 o 3 toques en lugar de 6 o 7. Para lo que «Corregir» no cubre (un descuento, la gestoría, la duración), **«Abrir en el cotizador»** abre el presupuesto con los renglones y montos de la tarjeta, con la etiqueta «Tomás», y al mandarlo la tarjeta queda «Resuelta: la reemplazó el S0».

**Menos decisiones por tarjeta:**
- «Después: Sigue Tomás / Queda con vos» se saca: queda lo que viene por defecto, con un link chico para cambiarlo. Por defecto: el alquiler simple vuelve a «Con Tomás» (espera que el cliente acepte y pida la entrega); una cotización entra en «Seguimientos» si el técnico es Joaquín (primer contacto a 5 días) y, si no, la sigue la vendedora a mano.
- «No mandar, lo hago yo» se hace con un solo toque.
- Si la ventana está por vencer, el botón ya dice «Mandar ya · quedan 1 h 40» y no hace falta tocarlo dos veces.
- Asignar técnico es una tarea de rutina y deja de ir en rojo. El rojo queda para lo que falló o está bloqueado.

**Las tarjetas se ordenan solas:**
- al archivar la charla, sus tarjetas pendientes pasan a «Vencida» (con confirmación, ver 2.1);
- un texto bloqueado nuevo reemplaza al anterior de la misma charla, en lugar de apilarse;
- pasadas X horas sin OK, la tarjeta se marca **«Atrasada»** (en rojo) y sube a «Urgente». No se vence sola: vencerla en silencio sería peor que verla atrasada. Las horas las decide JS.

**Y la cola de aprobaciones.** Uno de los especialistas propuso una página aparte con todas las pendientes. La resuelvo así: **la cola es el grupo «Para aprobar» de «Te necesitan»**. Al tocar una fila de ese grupo, en la compu se abren **la charla y el panel de detalle juntos**, así se aprueba viendo lo que dijo el cliente. No hay una pantalla más. La aprobación de varias juntas (sólo las limpias, cada una recalculada por su lado) queda para una etapa posterior y sólo si JS la quiere.

**El cotizador, sin ventanas y en un clic.** «Guardar en Odoo» no abre nada encima. Arriba del botón queda siempre a la vista lo que se va a crear: «Se crea en Odoo · cliente nuevo Marcela Ruiz · 3 renglones · base $ 1.998.000 + IVA». El panel Resumen pasa por estos estados, siempre en el mismo lugar:

1. **[Guardar y mandar con Tomás]** como botón principal y **[Sólo guardar en Odoo]** como secundario
2. **Guardando en Odoo…**
3. Con «Sólo guardar»: **Quedó como S09251**, con [Mandar con Tomás a Marcela (esta charla)] y «Desde mi WhatsApp», «Ver PDF» y «Ver en Odoo» como secundarias
4. **Mandando con Tomás…** y **S09251 salió por WhatsApp** · primer seguimiento de Tomás el 15/12
5. Si falla: **«Odoo no respondió. No se perdió nada»** · [Reintentar]

Así se saca el paso «Confirmar», que aparecía en el mismo lugar que «Guardar» (un doble clic confirmaba sin leer). Si JS prefiere mantener una confirmación, el botón «Confirmar» va en otro lugar y queda apagado un segundo (pregunta 15). Un clic afuera no descarta nada. Hoy cerrar la ventana descarta lo preparado sin avisar.

### 2.3 Asistente y cotizador: una sola casa para los presupuestos

**Hoy** son dos puertas al mismo presupuesto. Por adentro, cada presupuesto del cotizador ya es una conversación del asistente, con el título fijo «Cotizador». Según por dónde entres, el mismo presupuesto se abre como un chat vacío o como el formulario. El cotizador no está en el menú, y adentro de un presupuesto hay tres cajas de IA que se comportan distinto.

**El modelo nuevo:**
- **Menú de Comercial:** «Bandeja» (con el número de «Te necesitan») · «Presupuestos» · «Clientes» · «Parámetros» · «Asistente» (acceso fijo que abre el cajón, así Gabriel y Jorge no lo pierden).
- **Presupuestos** junta todo en una pantalla:
  - arriba, la entrada de siempre: «Pegá lo que tengas», Bandeja / Desglosado / Fachada y «Abrir un S0»;
  - abajo, **una sola lista** con las pestañas En curso · Guardados · Enviados;
  - cada fila trae cliente y obra, total, origen (charla de WhatsApp, chat o a mano), quién lo hizo, hace cuánto y el link a la charla;
  - hay buscador por S0, cliente o dirección;
  - abrir un presupuesto **siempre lleva al formulario**;
  - desaparecen «Para seguir» (8) y «Seguir con una reciente» (5).
- **Permisos: hoy cada uno ve sólo sus presupuestos.** El cotizador devuelve «no existe» si el presupuesto no es tuyo, y la lista del asistente es por usuario. Ver en la lista los presupuestos del equipo, o abrir desde la franja el que empezó otra persona, **es un cambio de permisos** y se decide en la pregunta 12. Si no se cambia, la lista muestra sólo los tuyos y la franja dice quién lo tiene, sin abrirlo.
- **El chat pasa a ser un ayudante:** un cajón **«Preguntale al asistente»**, que se abre desde Bandeja, desde Presupuestos y desde la banda del cotizador (al lado de «← Charla de Marcela»), también en el celular.
  - Con un presupuesto abierto, trabaja sobre ese: «armá un plan de pagos en 3 cuotas», «sumá una tribuna».
  - Sin presupuesto, contesta consultas: pendientes, deudas, estado de obra.
- **Una sola caja de IA dentro del presupuesto:** «Pegá, adjuntá o pedí un cambio».
  - Si es un dato o una corrección («poné 20 m, sin técnico de SyH»), llena los campos.
  - Si es otra cosa, lo pasa al cajón del chat y avisa.
- **Las direcciones viejas siguen andando.** `/comercial/asistente/cotizar` redirige a Presupuestos con el mismo presupuesto abierto. `/comercial/asistente` sigue existiendo como pantalla completa para el celular, por si Gabriel y Jorge lo usan así (pregunta 9).
- **Quien atiende la bandeja necesita también el cotizador** para usar «Cotizar». Si no lo tiene, el botón no aparece y queda una línea: «Pedile a JS el cotizador».

### 2.4 «Cotizar con estos datos» desde la charla

**Hoy:** «Copiar para Slack», ir al cotizador, pegar y esperar unos 5 segundos a que la IA lo lea. Con ese camino:
- los datos que Tomás ya tenía ordenados se pasan a texto y otra IA los vuelve a leer, lo que cuesta plata y se puede equivocar;
- **las fotos no llegan**, porque son links y la IA no los abre;
- una charla larga pasa el tope de 20.000 caracteres y falla entera, y deja un presupuesto vacío tirado;
- lo que Tomás ya verificó (catastro, dirección) vuelve como «la IA lo leyó» y hay que confirmarlo con ✓;
- el presupuesto no sabe de qué charla vino, así que «Mandar con Tomás» busca la charla por teléfono y puede terminar en otra.

**A qué charlas apunta.** Al cotizador se va con lo que Tomás no cotiza solo: una bandeja que no salió fácil (por ejemplo, Tomás la pasó por «Trabajo no fácil»), una fachada, un pedido que Tomás pasó al técnico o una escalera sin precio. Si la charla ya tiene una tarjeta de Tomás con precio, la decisión está en la barra (aprobar o corregir), y el cotizador se abre desde «Abrir en el cotizador» con los renglones de la tarjeta.

**El modelo nuevo**, en tres pasos.

**Paso 1. Precarga directa, sin IA (1 o 2 segundos).** Una función nueva lleva la ficha de Tomás a los campos del cotizador. Cada campo lleva una etiqueta de origen: **Charla** (lo anotó Tomás), **Catastro**, **El cliente dijo**, **Tarifa**, **Tomás** (viene de su tarjeta), **IA** o **Falta**.

| De la ficha de Tomás | Al cotizador | Origen |
|---|---|---|
| Nombre | Razón social y contacto | Charla |
| Contacto (si es otro) | Contacto | Charla |
| Teléfono | Celular | Charla |
| Mail, CUIT, cliente de Odoo | Mail, CUIT, cliente (si ya está en Odoo, no lo busca de nuevo) | Charla |
| Dirección (verificada con USIG) y si es CABA | Obra: dirección y CABA. Fuera de CABA, gestoría «no» | Charla |
| Lote del catastro (frentes, esquina, pisos), si sigue valiendo para esa dirección | Obra: lote, **sin volver a consultar el catastro** | Catastro |
| Frente del lote, o los metros que dijo el cliente si no cubre todo el frente o no hay lote | Bandeja: metros. **Si los dos no coinciden, va uno preseleccionado según la regla de la pregunta 16 y se avisa para elegir** | Catastro o El cliente dijo |
| Frentes del lote | Fachada: frentes | Catastro |
| Trabajo: bandeja, fachada, alquiler simple u otro | Tipo: Bandeja, Fachada o Desglosado (alquiler simple y otro van a Desglosado) | Charla |
| Altura de la bandeja (3 o 6), y si la puso la foto | Altura, con la nota «por la foto» | Charla |
| Tarea y descripción de la obra | Alcance del desglosado y tipo de obra | Charla |
| Para cuándo arranca (fecha aproximada) | Fecha de necesidad en obra | Charla |
| Duración en días | Duración estimada (la opción que corresponde) | Charla |
| Tipo de cliente y cómo nos conoció | Perfil comercial | Charla |
| DNI | Se guarda con el presupuesto, como ya hace la tarjeta de Tomás | Charla |
| Alertas, esquina, «necesita andamio», trabajo no fácil | **Avisos arriba del formulario, no campos** | Charla |
| Precio por m.l. | **La tarifa vigente de esa altura**, como hace hoy el cotizador cuando el precio queda en blanco. Editable; si se cambia, se pide el motivo. Si la tarifa es un rango, se muestra el rango para elegir | Tarifa |
| Alquiler simple | **Los renglones y precios que ya calcula el motor** (piezas, flete, mínimo operativo y recargo), los mismos de la tarjeta de Tomás | Tarifa |
| Escalera o pedido simple | Las piezas, **sin precio**: «el precio lo ponés vos» | Falta |
| Tarjeta de Tomás (si se abre desde la barra) | Sus renglones y montos | Tomás |
| Jornadas de armado y desarme | **Vacías, en rojo «Falta»** (en una bandeja que no salió fácil no aplica la regla fácil) | Falta |
| Técnico de Seguridad e Higiene y memoria de cálculo | Como en el cotizador de hoy: base, opcional o no | Charla |

**Qué bloquea y qué no.** Abajo del formulario se separan dos cosas:
- **«Falta para guardar»** (en rojo, apaga el botón y lo dice): las jornadas, el precio si se borró, las caras de una esquina.
- **«Conviene pedir»** (en ámbar, no bloquea): el CUIT o DNI. En el alquiler simple el DNI se pide recién cuando el cliente acepta.

Lo que Tomás ya verificó **no se pide confirmar con ✓**. Sólo se avisa lo que choca, por ejemplo: «Metros: la clienta dijo 12, el catastro da 12,40. Va 12 por defecto: no pidió “todo el frente” → [12] [12,40]».

**Paso 2. Las fotos y los planos de la charla.** Al crear el presupuesto se copian las imágenes y los PDF de la charla (las últimas 12) a los adjuntos del presupuesto. Aparecen en una tira **«De la charla»**, con la foto de la fachada que marcó Tomás primera. Cada archivo tiene «Usar en el PDF» y «Leer con IA». Los videos quedan como «miralo en la charla» y los audios ya llegan transcriptos.

**Paso 3. La IA, sólo para lo que falta.** Apenas abre el cotizador, aparece un renglón «Leyendo la charla y 3 fotos…» que se completa solo.
- La IA lee **sólo los mensajes del cliente**, separados de los de Tomás, más los adjuntos.
- Llena **únicamente lo vacío**: una medida dicha de pasada, «sin técnico», «con gestoría».
- Si algo choca con lo que anotó Tomás, **no pisa nada**: aparece en «La IA propone cambiar», con Aplicar o Descartar.
- Nunca pone precios ni jornadas que nadie dijo.

**Resuelvo así la diferencia entre los dos especialistas.** Uno proponía sólo la precarga directa y el otro, la precarga más la IA automática. Va la precarga primero, que es instantánea y alcanza para la mayoría. La IA se suma en una segunda entrega y sólo propone. Si JS prefiere, la IA se dispara con un botón en lugar de sola (pregunta 14).

**El vínculo charla ↔ presupuesto, en los dos sentidos.** El presupuesto guarda de qué charla vino. Con ese vínculo:
- **En el cotizador**, arriba: «← Charla de Marcela Ruiz · WhatsApp», con la pastilla del estado de la charla y el botón «Preguntale al asistente».
- **En la charla**, debajo del encabezado, una franja «Presupuesto». Es la casa del botón «Cotizar» y cambia según el estado:
  - con una tarjeta de Tomás: «Tomás armó #9072 · $ 1.380.000 + IVA · espera tu OK · Abrir en el cotizador» (el botón principal es el de la barra; acá queda sólo el link);
  - «Todavía no se cotizó · **[Cotizar con estos datos]**»;
  - «Faltan medida y CUIT · **[Cotizar igual]**»;
  - «Joaquín está cotizando · borrador $ 2.418.000 · Abrir»;
  - «Rocío está cotizando esta charla · Ver el suyo / Empezar otro» («Ver el suyo» depende de la pregunta 12);
  - «S09251 · $ 2.480.000 + IVA · guardado, sin mandar · [Mandar con Tomás]»;
  - «S09251 enviada hoy 11:42 por Joaquín · primer seguimiento de Tomás el 15/12 · Abrir»;
  - en un seguimiento: «S09233 · intento 2 de 3 + despedida · próximo 17/12 · [Editar el S0] [⋯ Seguimiento]».
- En el celular la franja ocupa dos líneas: el texto arriba y la acción abajo a la derecha.
- **«Mandar con Tomás» sale por esa misma charla**, sin buscar por teléfono. Si el presupuesto vino de una charla, es el botón principal y «Desde mi WhatsApp» queda como secundario. Al mandarlo:
  - el hilo muestra el aviso «Joaquín mandó la propuesta S09251 desde el cotizador»;
  - si la charla tenía una tarjeta (de técnico o de Tomás), se cierra como **«tomada»**, un estado que ya existe; si se prefiere un estado nuevo «Resuelta: se cotizó», hay que agregarlo;
  - la charla vuelve a Tomás y arranca el seguimiento (primer contacto a 5 días), si el técnico es Joaquín.
- Si tocás «Cotizar» en una charla que **ya tiene un presupuesto en curso, se abre ese** y no se crea otro.

**Dónde va el botón: lo resuelvo así.** Un especialista quería un solo botón principal en el encabezado y «Cotizar» en el menú «⋯». Otros dos querían «Cotizar» como botón principal del encabezado. Mi solución es la franja «Presupuesto»: el botón queda siempre a la vista, sin competir con «Tomar» o «Pasar a Tomás» en el encabezado. En el celular la franja también se ve, y además «Cotizar» está en el menú «⋯» y en la hoja «Datos».

**Entran en la etapa 1**, porque usan el mismo vínculo charla ↔ presupuesto:
- **«Editar el S0» desde la charla** de un seguimiento, sin tipear el número (mismo número en Odoo);
- **«Abrir en el cotizador» desde la tarjeta de Tomás**, para cambios que «Corregir» no cubre.

**Para más adelante (etapa 6):** «Traer lo nuevo de la charla»: si el cliente escribe mientras cotizás, aparece «2 mensajes nuevos de Marcela · Traer» y lo nuevo entra como propuesta de cambio.

**«Copiar para Slack»** queda para Slack, en el menú «⋯».

---

## 3. Pantallas de la maqueta

La maqueta es una sola página interactiva, con datos inventados, en dos tamaños: **compu** (lista a la izquierda, charla al medio y panel a la derecha) y **celular de 390 px**. Arriba hay un selector de pantalla y un interruptor **«Antes / Después»** donde vale la pena comparar. El reloj de la maqueta marca las 11:30 del jueves 10/12, después de la corrida de seguimientos.

| # | Pantalla | Qué tiene que mostrar |
|---|---|---|
| A | **Bandeja · Te necesitan** | Cuatro vistas con su número y el selector Mías / Todo el equipo / por persona. Grupos Urgente, Para aprobar, Para contestar y, en gris, «Tuyas, esperando al cliente». Contestar saca la charla de la lista. Estado vacío: «Nadie te necesita. Tomás atiende 7 charlas y sigue 14 propuestas». El Antes muestra «Para vos» con la regla de hoy. |
| B | **Bandeja · Con Tomás** | Filas en gris, la franja del día, la pastilla «WhatsApp a las 8:00». |
| C | **Bandeja · Seguimientos** | Contestaron (con «No es así») / Salieron hoy / Esperando respuesta. La franja de la corrida y la línea «Tomás sigue las propuestas de Joaquín». |
| D | **Bandeja · Todo** | Filtros por etapa con su número, pastilla de etapa y dueño, «Ver más». «Ganadas» marcada como etapa 6. |
| E | **Charla con tarjeta pendiente** | Antes: la tarjeta tapa el hilo. Después: la barra de decisión (un renglón en el celular) y el panel de detalle con lo último que dijo el cliente. Corregir en el lugar (también en el alquiler). Todos los estados de la barra, la tarjeta atrasada con «escribió después» y el pedido sin precio. |
| F | **Charla con la franja «Presupuesto»** | Los estados de la franja (también con tarjeta de Tomás y en seguimiento), el encabezado con una acción principal, «⋯» y «Datos», y los renglones de confirmación. |
| G | **De la charla al cotizador** | La carga corta, el formulario precargado con etiquetas de origen y la tarifa puesta, los metros preseleccionados, la tira de fotos, «La IA propone cambiar», «Falta para guardar» y «Conviene pedir». Variantes de alquiler simple (con tarifa) y escalera (sin precio). «Así era antes» muestra el texto de Slack pegado. |
| H | **Guardar y mandar sin ventanas** | Los estados del panel Resumen con «Guardar y mandar con Tomás» en un clic y la vuelta a la charla. |
| I | **Presupuestos y el cajón del asistente** | El menú nuevo (antes y después), la lista única con la columna «Quién» marcada como permiso nuevo y el cajón con y sin presupuesto. |
| J | **Avisos** | Los modos Todo / Lo que me necesita / Sólo lo mío y la opción «Seguimientos: un resumen por día». |

El detalle de estados de cada pantalla está en la maqueta, en el recuadro «Demo»; las preguntas de cada pantalla, escritas en el recuadro «Qué cambia».

---

## 4. Plan por etapas

Cada etapa se puede entregar sola y a producción, en el orden que JS prefiera. La propuesta pone primero lo que más tiempo le ahorra a JS en el día a día y lo que menos depende de sus decisiones.

| Etapa | Qué | Resuelve | Esfuerzo | Depende de |
|---|---|---|---|---|
| **0** | Maqueta y decisiones de JS | Todo | Chico | — |
| **1** | **«Cotizar con estos datos» desde la charla:** precarga directa sin IA (con la tarifa), copia de fotos y planos, vínculo charla ↔ presupuesto, franja «Presupuesto», «Mandar con Tomás» por la misma charla, cierre de la tarjeta como «tomada», «Editar el S0» desde la charla y «Abrir en el cotizador» desde la tarjeta | Pedido 4 | Medio | Preguntas «para arrancar» (11, 12, 13, 15, 16 y 18) |
| **1b** | **Seguimientos aparte, en chico:** la pestaña «Seguimientos» sobre la bandeja de hoy, la plantilla que no reordena la lista y un solo aviso al celular por corrida, sin esperar las cuatro vistas | Pedido 1 | Chico | — |
| **2** | **Cotizador sin ventanas:** «Guardar y mandar» en el panel Resumen; arreglo del pegado (no deja presupuestos vacíos y recorta en lugar de fallar) | Pedido 2 (cotizador) | Chico | Pregunta 15 |
| **3** | **Tarjetas sin invadir:** barra de decisión (un renglón en el celular), panel de detalle con lo último que dijo el cliente, «escribió después», «Lo que tenés que mirar», menos decisiones, el técnico sin rojo; tarjetas pendientes que vencen al archivar; bloqueos que no se apilan; «atrasada» después de X h | Pedido 2 (bandeja) | Medio | Preguntas 5 a 7 |
| **3b** | Corregir en el lugar del número (también módulos y días del alquiler), con motivos rápidos | Pedido 2 | Medio | Pregunta 8 |
| **4** | **Bandeja en cuatro vistas:** «Te necesitan» con Urgente / Para aprobar / Para contestar y las tuyas esperando al cliente, «le debemos respuesta», pastilla según las tarjetas, Mías / Todo el equipo, «Pasar a Tomás» y «Archivar» con Deshacer, encabezado nuevo, la misma regla para escribir, vista en la dirección de la página, número del título y negritas sólo para «Te necesitan». Filtros de «Todo»: Nuevas · Cotizando · Propuesta enviada · En seguimiento · Archivadas | Pedido 1 | Medio | Preguntas 1 a 4 |
| **4b** | **Seguimientos completos:** la charla guarda la fecha del próximo contacto y los salteos con su motivo (hoy viven sólo en Odoo, por `registrarEnviado` y `registrarSalteo`), en el renglón de la plantilla o en la ficha; acciones Pausar, Cambiar la fecha, Mandar ya, No seguir y «No es así» | Pedido 1 | Medio | Etapa 1b |
| **5** | **Comercial por trabajo:** menú Bandeja · Presupuestos · Clientes · Parámetros · Asistente, lista única de presupuestos, el asistente como cajón (también desde el cotizador), una sola caja de IA, redirecciones; si JS lo decide, el permiso para ver los presupuestos del equipo | Pedido 3 | Medio | Preguntas 9, 10 y 12 |
| **6** | Extras: la IA sólo para lo que falta (al abrir desde la charla), «Traer lo nuevo», etapa comercial con Odoo (llenar `lead_id`) y el filtro «Ganadas», aprobar varias juntas, franja «Hoy, Tomás…», atajos de teclado | Los cuatro | Medio a grande | Lo que se use de lo anterior |

El pedido 1 es la queja principal; por eso la **1b** sale chica y temprano, sin esperar el rediseño completo de la bandeja.

**Arreglos chicos que salen en cualquier momento**, sin esperar al rediseño:
- archivar una charla vence sus tarjetas **pendientes** y las «error» que no salieron (es el caso de la tarjeta colgada del handoff); las «falta_plantilla» quedan vivas y las «ejecutando» no se tocan;
- un texto bloqueado reemplaza al anterior;
- las plantillas de seguimiento dejan de mandar un aviso al celular por cliente;
- «Cerrar» avisa si el cliente preguntó algo y nadie le contestó.

Cada uno es un cambio de pocas líneas.

**Lo que no cambia en el servidor:** el candado para que se decida una sola vez, el recálculo al aprobar (si cambió el monto no sale), la ventana de 24 h con el aviso de las 2 h y el registro en Odoo. Sólo cambia dónde y cómo se muestran.

---

## 5. Decisiones para JS

### Lo que decidió JS (10/12)

| # | Pregunta | Decisión |
|---|---|---|
| 11 | Quiénes cotizan desde las charlas | Todos los que atienden la bandeja (se les da el cotizador) |
| 12 | Presupuesto armado desde una charla | Lo ve todo el equipo desde la franja y otro puede «Seguir yo» (permiso nuevo) |
| 13 | Al salir la propuesta desde el cotizador | La charla vuelve sola a Tomás y la tarjeta se cierra como «tomada» |
| 15 | Guardar en el cotizador | «Guardar y mandar con Tomás» en un clic, con el resumen a la vista; «Sólo guardar» secundario |
| 16 | Medida del cliente vs catastro | El catastro si Tomás anotó «todo el frente»; si no, la del cliente; siempre con el aviso para elegir |
| 18 | Alquiler simple y escaleras | También con «Cotizar» (alquiler con la tarifa del motor; escalera/pedido simple sin precio) |
| 1 | Vista al entrar | Vendedoras «Mías», socios «Todo el equipo» |
| 2 | Seguimientos | Vista propia |
| 3 | Seguimiento resuelto por Tomás | Queda en «Contestaron» (con «No es así»), no va a «Te necesitan» |
| 4 | Charlas que no son ventas | **Para más adelante** (JS: vamos a seguir agregando funciones). Alquiler simple: pastilla y filtro, sin vista aparte |
| 22 | Ampliar los seguimientos al equipo | Después de un par de semanas con los de Joaquín, de a uno |
| 5 | «Invasivas» | Las dos cosas: la tarjeta de la charla y las ventanas del cotizador |
| 6 | Tarjeta «Atrasada» | A las 24 h sube a Urgente y cambia de color; no se vence sola (sólo al archivar, con confirmación) |
| 7 | Quién sigue después de aprobar | Regla fija (alquiler → Tomás; cotización → seguimiento de Tomás si el técnico es Joaquín, si no la vendedora; técnico/pedido → quien aprobó), cambiable en el detalle |
| 8 | Motivos al corregir | Botones rápidos + «Otro» |
| 9 | Asistente en el celular | Gabriel y Jorge lo usan: en el celular queda pantalla completa; en la compu, cajón |
| 10 | Nombres | «Presupuestos» y «Bandeja» |
| 14 | IA al abrir desde la charla | Lee sola y sólo propone, nunca pisa (la etapa 1 va sin IA) |
| 17 | Jornadas de una bandeja no fácil | Vacías y marcadas «Falta» |
| 19 | Fotos para la IA / fachada en el PDF | Las últimas, la fachada primero, cambiables con un tilde / la fachada se ofrece para el PDF |
| 20 | Dónde abre el cotizador | Misma pestaña con «← Charla» |
| 21 | Avisos al celular | **Seguir con todo** (no el resumen por corrida): la etapa 1b no cambia los avisos |


Cada pregunta trae entre corchetes la opción que recomiendo. Están partidas en dos: las que hacen falta para arrancar la etapa 1 y las que pueden esperar.

### Para arrancar ya (etapa 1)

11. Quiénes cotizan desde las charlas: sólo vos, o también Rocío, Tamara y Sandra? Si son ellas también, a quien tiene la bandeja le damos el cotizador? **[Sí, a todo el que atiende la bandeja]**
12. Hoy cada uno ve sólo los presupuestos que armó. El presupuesto que se arma desde una charla: (a) lo ve todo el equipo desde la franja y otro puede «Seguir yo», que queda registrado; (b) cada uno ve sólo los suyos y la franja dice quién lo tiene, sin abrirlo. **[(a) para los que salen de una charla; es un permiso nuevo]**
13. Cuando la propuesta sale desde el cotizador, la charla vuelve sola a Tomás (seguimiento) y la tarjeta que tuviera se cierra como «tomada»? **[Sí]**
15. En el cotizador: «Guardar y mandar con Tomás» en un clic, con lo que se va a crear siempre a la vista, o un paso de confirmación aparte? **[Un clic, con el resumen a la vista y «Sólo guardar» como secundario. Si querés confirmación, en otro lugar y con el botón apagado un segundo]**
16. Si el cliente dijo 12 m y el catastro da 12,40 m, cuál va por defecto? **[El del catastro si Tomás anotó «todo el frente»; si no, el que dijo el cliente. Siempre con el aviso para elegir]**
18. Alquiler simple y escaleras, también con «Cotizar»? **[Sí. El alquiler simple, con los renglones y los precios de la tarifa que ya calcula el motor. La escalera o el pedido simple, con las piezas sin precio y el pie «el precio lo ponés vos»]**

### Más adelante

**Bandeja**

1. Al entrar, qué ve cada uno? (a) las vendedoras «Mías» y los socios «Todo el equipo»; (b) todos «Todo el equipo»; (c) todos «Mías». **[a]**
2. «Seguimientos» va como vista propia o dentro de «Con Tomás»? **[Vista propia: es otro trabajo, con fechas e intentos]**
3. Un cliente contesta un seguimiento y Tomás lo resuelve solo (agenda, pierde). Va a «Te necesitan»? (a) no: queda en «Contestaron», con «No es así» para deshacerlo, y entra en el aviso de resumen; (b) sí, siempre. **[a]**
4. Las charlas que no son ventas («Obra en curso», «Facturas, pagos o cobranzas»), van a una persona fija en lugar de a «Te necesitan» de todos? **[Sí: obra en curso a la vendedora de la obra; facturas y cobranzas a administración]**. Y el alquiler simple: vista aparte o pastilla? **[Pastilla y filtro, sin vista aparte]**
22. Tomás sigue sólo las propuestas del técnico Joaquín. Se amplía al resto del equipo, y desde cuándo? **[Primero ver un par de semanas cómo funciona la vista con las tuyas; después sumar al resto de a uno]**

**Aprobaciones**

5. Cuando decís «invasivas», hablás de la tarjeta grande dentro de la charla, de las dos ventanas del cotizador o de las dos cosas? **[Asumo que de las dos y la propuesta arregla ambas]**
6. A cuántas horas sin OK una tarjeta pasa a «Atrasada»? (a) 4 h hábiles; (b) 24 h; (c) 48 h. Se vence sola o sólo cambia de color y sube? **[24 h, sólo cambia de color y sube a «Urgente». Se vence únicamente al archivar la charla, con confirmación]**
7. Quién sigue después de aprobar, con una regla fija? **[Alquiler simple: vuelve a Tomás, que espera que acepte. Cotización: entra en el seguimiento de Tomás si el técnico es Joaquín; si no, la sigue la vendedora. Técnico y pedido a mano: queda con quien aprobó. El link para cambiarlo queda en el detalle]**
8. Te alcanzan los motivos rápidos al corregir («Pasé por la obra», «Cliente frecuente», «Error de Tomás», «Otro: …»)? **[Sí]**

**Asistente y cotizador**

9. Gabriel y Jorge, usan el asistente desde el celular? **[Si es así, `/comercial/asistente` queda como pantalla completa en el celular. En la compu, el chat pasa a ser el cajón]**
10. En el menú, «Presupuestos» o «Cotizador»? Y «Bandeja» o «WhatsApp de clientes»? **[«Presupuestos» y «Bandeja»: ya no es sólo WhatsApp, también llegan mails y la web]**

**Cotizar desde la charla**

14. La IA lee la charla sola al abrir el cotizador o con un botón «Leer la charla»? **[Sola, pero sólo propone y nunca pisa. En la etapa 1 va sin IA]**
17. En una bandeja que no salió fácil, se precargan las jornadas de la regla fácil (1 de armado y 1 de desarme) o quedan vacías? **[Vacías y marcadas «Falta»]**
19. Las fotos para la IA (el tope es 6): las últimas del cliente o elegís vos? **[Las últimas, con la de la fachada primera. Se pueden cambiar con un tilde en la tira]**. La foto de la fachada marcada se ofrece como imagen para el PDF? **[Sí, como opción]**
20. El cotizador se abre en la misma pestaña con «← Charla» o al lado de la charla en la compu? **[Misma pestaña con «← Charla». Al lado queda muy apretado]**

**Avisos**

21. Seguís con «Todo», o te sirve «Lo que me necesita» más un resumen por corrida de los seguimientos? **[Lo segundo]**

**Dato que falta:** no se consultó la base. Antes de cerrar el diseño conviene saber cuántas charlas abiertas hay en un día normal y cuántos seguimientos salen por corrida, para ver si «Con Tomás» y «Seguimientos» necesitan más grupos.
