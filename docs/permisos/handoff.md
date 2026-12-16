# Handoff — Gestoría de permisos de andamio (actualizado 2026-12-16)

Para retomar en una sesión nueva. El diseño completo y todo lo aprendido está en
`docs/permisos/modulo.md`; esto es el estado, **lo que falta para que el circuito
quede 100 % automático** y el orden para seguir.

Para arrancar: "Leé docs/permisos/handoff.md y docs/permisos/modulo.md y
seguimos con lo que falta". **Empezar por § "16/12 — TAD exige el certificado firmado", § "14/12 a la noche — hecho", § "14/12 — en la Mac mini", § "14/12 — mudar el robot", § "14/12", § "10/11", § "03/11", § "02/11", § "22/10", § "20/10", § "17/10", § "15/10 a la noche", § "15/10", § "14/10", § "Rediseño implementado", después § "09/10 a la noche", § "09/10", § "06/10", § "02/10" y § "Estado al 26/09", seguir con
§ "17/09 — primera encomienda cerrada sola", § "Noche 16/09" y § "Estado 16/09 19:00".**

---

## 16/12 — TAD exige el certificado de la encomienda firmado (las 6 presentadas)

Los 6 certificados llegaron solos el 15/12 entre 12:41 y 12:56 y las 6 presentaciones de las 19:00
frenaron en el casillero 4: "El Archivo no se encuentra firmado, por lo tanto no es compatible con
este Tipo de Documento". El certificado del CPAU viene con firma digital (Autoridad Certificante de
Firma Digital) y el robot la aplanaba, como a todo PDF firmado menos el aviso de obra. Aplanado entró
el 27/11 (tarea 138): TAD empezó a exigir la firma en algún momento entre esa fecha y el 15/12, sin
cambiar la versión que muestra (BACK 2.1.6-RC, FRONT 2.1.7-HOTFIX).

- **`0727d9d`:** `FIRMA_QUE_QUEDA` en `robot/tad-presentar.mjs` = aviso de obra + `encomienda_cpau`:
  esos dos se suben con su firma; el resto se sigue aplanando. Ojo si algún día el casillero de la
  encomienda lleva más de un archivo: unirlos en un PDF borra la firma.
- Robot reinstalado. Con OK de JS se presentaron **de mañana** (fuera del horario de 19 a 7) con
  «Empezar de cero» + «Presentar ya», primero Las Heras sola y después las otras 5. Las 6 entraron
  sin un reintento, 08:08–08:44:

| Ficha | Expediente |
| --- | --- |
| Las Heras 2044 (S03111) | EX-2026-56166303 |
| Libertador 4880 (S03161) | EX-2026-56166937 |
| Frías 228 (S03041) | EX-2026-56168125 |
| Av. Congreso 2530 a 2534 (S03186) | EX-2026-56169129 |
| Pasco 450 (S03159) | EX-2026-56170143 |
| Billinghurst 286 (S03214) | EX-2026-56171225 |

- **Quedaron en TAD 6 borradores** del 15/12 (13975955, 13976008, 13976037, 13976059, 13976107,
  13976482), con 3 IF sueltos cada uno (nota, seguro, informe). Descartados en la app: están en
  «Para limpiar en TAD».

---

## 14/12 a la noche — hecho: robot andando y 6 encomiendas cerradas

Pasos 2 a 5 de § "14/12 — en la Mac mini" hechos (falta el 6, Ajustes de la Mac, y el 7, el aviso
de caída). `git pull` + `npm install` (sharp y web-push) y `robot/instalar-launchd.sh`. Vuelta OK a
las 19:09.

| Ficha | R.Nro | Pago ($60.000) | Cómo |
| --- | --- | --- | --- |
| Las Heras 2044 (S03111) | 00329530656 | 296498 | «Reanudar el cierre» desde «firmada» |
| Libertador 4880 (S03161) | 00329530685 | 296499 | «Reanudar el cierre» desde «firmada» |
| Frías 228 (S03041) | 00329531032 | 296501 | «Volver a armarla», después de `c1e5a16` |
| Pasco 450 (S03159) | 00329531033 | 296502 | «Armar la encomienda» (JS dio el OK con el total) |
| Billinghurst 286 (S03214) | 00329531034 | 296503 | «Armar la encomienda» |
| Av. Congreso 2530 a 2534 (S03186) | 00329531035 | 296504 | «Armar», después de `a969bcb` |

Las 6 quedaron cargadas en la Plataforma y esperan el certificado por mail. Pasco y Billinghurst,
además, el endoso de Segucom.

**Dos arreglos:**

- **`c1e5a16` — calle con el grado abreviado** (Frías 228, tareas 133 y 144). El catastro dice
  "FRIAS, EUSTOQUIO, TTE. GENERAL" y el catálogo del CPAU "FRIAS EUSTOQUIO TTE.GRAL.": "GENERAL" no
  empieza como "GRAL" y `elegirCalle` descartaba la única opción. Ahora los dos lados se comparan
  con la abreviatura (general, teniente, coronel, doctor, ingeniero…). Sigue frenando si hay más de
  una calle o ninguna. Toca el robot: reinstalado.
- **`a969bcb` — dirección con rango de alturas** (Congreso). USIG no normaliza "AV CONGRESO 2530 A
  2534", así que «Armar» daba "No se encontraron las puertas del lote" (sin crear tarea ni pagar) y
  el croquis había salido **sin plancheta** (observado, bloquea la presentación). `direccionBuscable`
  deja la primera altura ("a", "y", "/" o "-" entre dos números); el frente sale igual con las dos
  puertas (2530–2534). El croquis se regeneró con POST `/api/permisos-via-publica/tramites/:id/generar`
  (el botón no aparece si el informe ya existe): plancheta 041-144, mismas medidas.

**Quedan a mano:** las 3 subsanaciones (Córdoba 2626: firmas de Sucalesca; Santa Fe 4645: croquis
nuevo como plano con la boca del subte; Uruguay 1290: certificado de la encomienda) y los
recordatorios a clientes de las vendedoras. Nuevas para iniciar: Av. Callao 1751 (S03253) y
Arenales 1750 (S02658).

---

## 14/12 — en la Mac mini, ahora (JS abre el proyecto ahí)

Lo primero, antes de la mudanza: que el robot vuelva a andar en la Mac mini y cierre las dos encomiendas
trabadas por el precio (§ "14/12"). En `~/Desktop/Web-App/44-AndamiosOS`:

1. **Ver por qué paró:** `tail -100 ~/Library/Logs/andamios-robot-tad.log`. La última vuelta en `pvp_robot`
   fue el **12/12 a las 23:13**. El último error anotado (23:56 del 12/12) es un timeout tocando
   «Iniciar sesión» en TAD, pero después de eso hubo una vuelta ok, así que probablemente no es la causa.
   Lo más probable es un corte de luz, un reinicio o la sesión cerrada.
2. **Bajar el código nuevo** (`0fe7b27`, encomienda a $60.000): `git pull`. Si cambió `package.json`
   desde el 10/11 (`git diff --stat <commit anterior> HEAD -- package.json package-lock.json`), correr
   `npm install` antes. Si no, la actualización diaria se traba sola, como pasó en noviembre.
3. **Reiniciar el robot:** `bash robot/instalar-launchd.sh` y ver en el log una vuelta OK.
4. **Ver en `pvp_robot`** que `ultima_revision_at` sea de hoy, y que la tarea **148** (`tad_revisar`,
   pendiente desde el 14/12 a las 12:38) pase a ok.
5. **«Reanudar el cierre»** en las fichas de **Av. Gral. Las Heras 2044** (tarea 145) y **Av. del
   Libertador 4880** (tarea 146). Cada una paga $60.000, se carga en la Plataforma y después espera el
   certificado. Controlar el evento "Encomienda pagada en la tienda del CPAU: $60.000".
6. **Para que un corte no lo vuelva a dejar parado** mientras siga en la Mac: en Ajustes del Sistema →
   Energía, «Arrancar automáticamente después de un corte de luz». En Usuarios y grupos, el inicio de
   sesión automático: el LaunchAgent sólo corre con la sesión abierta. Con FileVault prendido no se puede
   iniciar sesión sola; en ese caso, anotarlo.
7. **Ver si llegó el aviso de caída** de `/api/permisos-via-publica/latido` (Slack / notificaciones) por
   el corte del sábado. Si no llegó, revisar `robot-latido.ts`.

---

## 14/12 — mudar el robot a un servidor en Argentina (decidido por JS, falta contratar)

**Por qué:** en la Mac mini, un corte de luz o de internet, un reinicio o la sesión cerrada dejan el
robot afuera. Pasó del 12/12 al 14/12 sin que nadie se enterara.

**Por qué en Argentina:** TAD, AGIP (que tiene un firewall que ya bloquea pedidos raros) y el pago con
tarjeta en Decidir (antifraude) pueden rechazar una conexión extranjera, y un pago intentado sin
confirmar frena todo. Con un servidor en el país la conexión sale igual que desde la Mac.

**Precios consultados el 14/12/2026** (páginas de los proveedores, a confirmar al contratar):

| Proveedor | Plan | Precio por mes | Comentarios |
| --- | --- | --- | --- |
| **DonWeb** (argentino) | 2 vCPU · 2 GB · 20 GB NVMe | $9.709 con 55 % de descuento ($21.575 sin descuento) | En pesos, con IVA incluido, factura local e IP fija. No dice cuánto dura el descuento. |
| **DonWeb** | 2 vCPU · 8 GB · 20 GB | $12.698 con descuento ($28.219 sin descuento) | **El recomendado.** |
| LightNode (servidor en Buenos Aires) | 2 vCPU · 4 GB · 50 GB | US$14,70 | Cobra por hora y en dólares con tarjeta (más impuestos), sin factura argentina. |
| VPS Argentina (Chacarita) | 2 vCPU · 2 GB · 30 GB | $29.700 | Agotado el 14/12. |
| AWS, zona Buenos Aires (`us-east-1-bue-1a`) | T3 | No publican el precio de esa zona | Más caro y más complejo; descartado. |

El robot abre un Chrome por trámite: 2 GB es el mínimo y 4 GB o más es lo cómodo.

**Lo que necesita el servidor** (Ubuntu 24.04, sin interfaz gráfica):
- Node (la misma versión mayor que en la Mac mini), git, `npm ci` y `npx playwright install --with-deps
  chromium`.
- `qpdf` y `ghostscript` (`apt install qpdf ghostscript`). `tad-presentar.mjs` los busca en
  `/opt/homebrew/bin` y, si no están ahí, en el PATH: en Linux los encuentra sin cambiar nada.
- Zona horaria `America/Argentina/Buenos_Aires`. El robot calcula sus horarios con `Intl`, pero los
  logs quedan más claros.
- **Un servicio de systemd en lugar de `instalar-launchd.sh`:** `Restart=always`, `RestartSec=60` y
  arranque con el sistema, para reemplazar el KeepAlive y el ThrottleInterval. `actualizar.mjs` ya
  funciona así: baja main, se cierra y el que lo administra lo vuelve a arrancar. Falta escribir
  `robot/instalar-systemd.sh` y el `.service`.
- Una deploy key de GitHub **de sólo lectura** para el `git pull` diario.
- Un usuario propio para el robot (no root), con `robot/.env.robot` en modo 600.

**Las claves:** `robot/.env.robot` existe **sólo en la Mac mini**. Tiene `MIBA_USUARIO/CLAVE`,
`CPAU_USUARIO/CLAVE`, `CPAU_TARJETA_*` (la tarjeta), `PERMISOS_BUZON(_CLAVE)` (el mail
permisos-andamio@), `SLACK_WEBHOOK_*`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_APP_URL`, `ODOO_URL` y `CAPTURAS_DIR`. JS lo copia directo, con
`scp robot/.env.robot robot@<ip>:~/AndamiosOS/robot/`, desde la Mac mini. **Nunca por chat ni por git.**
Ajustar `CAPTURAS_DIR` a una ruta de Linux.

**Orden de la mudanza:**

1. JS contrata DonWeb (2 vCPU · 8 GB, Ubuntu) y pasa el acceso SSH (a Claude o a Juan Pablo).
2. Escribir `robot/instalar-systemd.sh` y el `.service` (se puede hacer antes de contratar).
3. Instalar en el servidor y **probar sin pagar ni presentar**: `prueba-tad-acceso.mjs` (login en
   miBA/TAD) y `prueba-cpau.mjs` (login en el RETP), más una consulta a EPOK/USIG. Si TAD o AGIP lo
   rechazan, no seguir: volver a mirar el proveedor.
4. Copiar `.env.robot` (JS).
5. **Cambio:** apagar el robot de la Mac (`bash robot/instalar-launchd.sh --desinstalar`) y **después**
   prender el servicio en el servidor. Nunca los dos a la vez: compiten por la misma cola y la misma
   sesión de TAD.
6. Controlar la primera vuelta en `pvp_robot`: `equipo` tiene que pasar de `Mac-mini.local` al nombre
   del servidor. La primera encomienda real pagada desde el servidor se mira de cerca (antifraude de
   Decidir).
7. La Mac mini queda de respaldo, con el agente desinstalado.

---

## 14/12 — el CPAU subió la encomienda a $60.000

**Qué pasó:** desde el 10/12 la tienda del CPAU le pide a Decidir `MONTO=6000000` ($60.000). El robot
exigía exactamente $50.000 y frenaba antes de «Aceptar», así que **no se pagó nada**. Quedaron frenadas
en «firmada» (finalizadas en el RETP, con el registro firmado y sin pagar):

| Tarea | Trámite | R.Nro |
| --- | --- | --- |
| 145 | `b054163b…` Av. Gral. Las Heras 2044 (S03111) | 00329530656 |
| 146 | `88cd50f2…` Av. del Libertador 4880 | 00329530685 |

Las dos tienen el resto del legajo en ok, póliza incluida. En un reintento de la 145 la tienda no mostró
el producto, pero el siguiente volvió a dar el error del monto: tomarlo como una falla del momento.

**Arreglo (JS confirmó el precio nuevo, $60.000):** `MONTO_CENTAVOS = "6000000"` y `PRECIO_ENCOMIENDA`
exportado desde `cpau-cierre.mjs`, que se usa en el error, el evento y el aviso de pago. El control sigue
exacto: si el CPAU vuelve a cambiar el precio, el robot frena sin pagar y hay que actualizarlo ahí. El
texto de «Armar la encomienda» en la ficha dice $60.000.

**El robot está parado desde el sábado 12/12 a las 23:13** (última vuelta en `pvp_robot`). La tarea 148
(`tad_revisar`, pedida el 14/12 a las 12:38) sigue `pendiente`.

**Pendientes:**

1. **Levantar el robot en la Mac mini y que tome el código nuevo:** `tail ~/Library/Logs/andamios-robot-tad.log`,
   y después `git pull && bash robot/instalar-launchd.sh` en `~/Desktop/Web-App/44-AndamiosOS` (si cambió
   `package.json`, antes `npm install`).
2. **«Reanudar el cierre»** en las fichas de Las Heras 2044 y Libertador 4880: siguen desde «firmada», pagan
   $60.000 cada una y las cargan en la Plataforma.
3. **Frías 228 (`41a3c493…`), aparte:** tareas 133 y 144 frenadas porque la calle "FRIAS, EUSTOQUIO, TTE.
   GENERAL" no coincide con el catálogo del CPAU ("FRIAS EUSTOQUIO TTE.GRAL."). No tiene que ver con el
   precio.

---

## 10/11 — el CPAU ahora manda sólo el certificado (1 hoja)

**Qué cambió en el CPAU:** antes el mail traía un PDF de 5 hojas: el registro firmado y sellado
(×3, con "Número de Registro <R.Nro>"), la certificación y el comprobante. Ahora trae **sólo el
certificado: 1 hoja, sin R.Nro ni comprobante**, generado con FPDF y firmado digitalmente con
pyHanko. Lo que identifica la encomienda es "RETP: <n°>", el comitente y "En el inmueble/predio sito
en: CALLE (desde - hasta)". Muestra: Tres Arroyos 2964 (S02808, tarea 122), RETP 2902298, emitido el
04/11 a las 17:15.

**Qué pasaba:** el robot sólo tomaba PDFs con "Número de Registro" y ≥4 hojas, así que nunca
reconoció ninguno. Quedaron en error, por los 5 días, las tareas **121 Olleros 1641, 122 Tres Arroyos
2964, 123 Cavia 3063 y 124 Humahuaca 4625**, todas en «cargada» (pagadas y cargadas en la
Plataforma). JS confirmó que los certificados están en permisos-andamio@.

**Arreglo (decisión de JS: se carga sólo el certificado, tal cual llega):**
- **`src/lib/permisos-via-publica/certificado-cpau.mjs`** (nuevo, JS puro, lo usan el robot y la app):
  `revisarCertificado(paginas, {registro, frente, calle_cpau}, {aMano})`.
  - El formato viejo se reconoce por el R.Nro, como antes.
  - El formato nuevo se reconoce por CERTIFICA QUE, HABILITACIÓN ESTRUCTURA TRANSITORIA, comitente ABA y
    el inmueble igual a `payload.frente` (o a `resultado.calle_cpau`).
  - Para comparar calles normaliza tildes y AV./AVENIDA, y exige las mismas palabras ("VALLE" ≠
    "VALLEJOS", "PAZ" ≠ "PAZ SOLDAN"). Desde y hasta tienen que ser exactos.
  - Bloquean la matrícula 12658 y el RETP. Tiene 19 tests (`certificado-cpau.test.ts`, `node --test`).
- **Robot** (`cpau-cierre.mjs`, `cpau-encomienda.mjs`):
  - Guarda el RETP en `resultado.cierre.certificado` y en `revision.leido` del documento.
  - Un RETP que ya está en otra tarea o trámite se saltea.
  - Si otra tarea espera certificado del mismo frente, **frena** en vez de adivinar. Cuentan como
    gemelas las tareas en «cargada», o en «pagada» con la carga intentada, que no estén presentadas
    ni tengan ya el certificado ok.
  - Saltea los mails de más de 30 min antes de la carga.
  - Los bytes se suben sin re-guardar.
- **`hastaElFinal` corregido:** cortaba el salto de línea después del último `%%EOF`, y en el
  certificado nuevo eso rompía la firma (`/ByteRange` cubre hasta el último byte).
- **Subida a mano** (`tramites/[id]/certificado`):
  - Acepta un solo PDF. Si el inmueble coincide, la matrícula y el RETP ilegibles quedan sólo como
    aviso. Un inmueble distinto o un RETP de otro trámite lo dejan observado.
  - Cierra la tarea `cpau_encomienda`. Si el robot la tenía tomada, la cierra él en la vuelta
    siguiente al ver el documento ok subido por una persona.
  - El catch del robot ya no baja a observado un documento que está ok.
- **«Reanudar el cierre» en «cargada»:** pone `cierre.espera_desde` y vuelve a contar 5 días desde
  ahí. El mail se sigue buscando desde la carga.
- **`robot/actualizar.mjs`:** el `node --check` de la actualización diaria incluye también el módulo
  compartido de `src/lib`.

**El robot estaba atrasado desde el 17/10:** JS lo actualizó a mano el 10/11 a las 19:05 en la Mac mini
(`git pull && bash robot/instalar-launchd.sh` en `~/Desktop/Web-App/44-AndamiosOS`; vuelta OK a las
19:07). El pull bajó todo lo que había desde el 17/10: la actualización diaria estaba trabada porque
`package.json` cambió ese día (`ce18cdc`, `7ed38d6`), y ante eso no actualiza sola. Desde el 16/10 no
cambió nada del robot salvo `0b0f248`, así que no se perdió ningún arreglo suyo. Para que no se vuelva
a trabar en silencio, correr `npm install` en esa copia cuando cambie `package.json`. Hay que
confirmar si el aviso "El robot de TAD no se pudo actualizar solo" salió todos los días.

**Pendientes:**

**Resuelto el 10/11 a la noche:** JS tocó «Reanudar el cierre» en las 4 fichas a las 19:13. A las
19:16 el robot ya había tomado los 4 certificados del mail, cada uno con su frente, todos con
formato nuevo y ninguno en Spam:

| Tarea | Trámite | Certificado | RETP | Inmueble |
| --- | --- | --- | --- | --- |
| 121 | S02811 Olleros 1641 | certificado-2902147.pdf | 2902147 | OLLEROS 1637–1641 |
| 122 | S02808 Tres Arroyos 2964 | certificado-2902298.pdf | 2902298 | TRES ARROYOS 2964 |
| 123 | S02289 Cavia 3063 | certificado-2902464.pdf | 2902464 | CAVIA 3063–3069 |
| 124 | S00284 Humahuaca 4625 | certificado-2902465.pdf | 2902465 | HUMAHUACA 4625–4629 |

Los 4 trámites quedaron con todos los papeles en ok. La presentación la pide el barrido del cron
`/api/permisos-via-publica/latido` (cada 30 min) y sale de 19 a 7.

**Pueyrredón 1774 (S02454) se presentó:** la tarea 120 (03/11) dio ok, así que TAD aceptó el aviso de
obra aplanado (§ "03/11"). Quedan los pendientes 3 y 4 de esa sección: borrar los borradores 13463506
y 13496948 y proponer el control en `prepararAdjuntos`.

1. ~~Que el robot tome el código nuevo.~~ Hecho el 10/11 a las 19:05 (ver arriba).
2. ~~Reanudar las 4 encomiendas.~~ Hecho el 10/11 a las 19:13; certificados tomados a las 19:16.
3. **Ver que las 4 se presenten.** El barrido de las 19:30 pidió las presentaciones: tareas 125 (Tres
   Arroyos), 126 (Olleros), 127 (Humahuaca) y 128 (Cavia). **Tres Arroyos se presentó a las 19:35:
   EX-2026-50295570** (borrador 13586551). TAD aceptó el certificado nuevo aplanado. Faltan 126 a 128.
4. ~~**Primera presentación con el certificado nuevo:**~~ TAD la aceptó (Tres Arroyos, ver punto 3). Queda
   ver si el GCBA observa la falta del registro y del comprobante. Lo que se había anotado:
   - `prepararAdjuntos` lo aplana con qpdf (tiene `/ByteRange`) y a TAD llega sin firma digital, con
     el sello pegado a la hoja. No se pudo probar acá porque esta Mac no tiene qpdf.
   - Ver que TAD lo acepte y que el GCBA no observe la falta del registro y del comprobante.

---

## 03/11 — Pueyrredón rechazado otra vez (aviso aplanado) y Olleros 1641 frenada por el catastro

### Pueyrredón 1774 (S02454): la copia limpia también fue rechazada

- **Tarea 119 (02/11):** a las 19:00 falló entrando a TAD (no pudo cerrar el selector de a quién
  representar, `expand_more`, 10 s) y el reintento de las 19:30 entró bien. A las 19:33 frenó en el
  sexto casillero con el mismo error del 29/10. Dejó el borrador **13496948** con IF-2026-49168075,
  -49168086, -49168111, -49168126 y RE-2026-49168147.
- **Causa probable, sin confirmar:** los campos del aviso (número, fecha, firmas y sellos: 7 widgets)
  quedaron en las hojas, pero el PDF ya no tiene el índice de campos (`AcroForm`). Samsung lo perdió y
  la copia del 02/11 conservó los widgets a propósito. Se comparó el archivo actual de cada trámite:

  | Aviso | Cantidad | Campos en las hojas | `AcroForm` | Resultado |
  | --- | --- | --- | --- | --- |
  | Original del GCBA, iText | 23 | sí | sí | entró |
  | Reguardado con PDFium | 5 | no | no | entró |
  | Microsoft Print To PDF | 1 | no | no | entró |
  | **Samsung y copia del 02/11** | 2 | **sí** | **no** | **rechazados** |

  Eso descarta la fecha vacía y la tercera hoja que proponía § "02/11". Se confirma recién si TAD
  acepta el aplanado.
- **Versión 3 cargada por script, a pedido de JS:** los 7 campos pegados a la hoja, sin firma digital
  ni objetos viejos (`aviso_obra-1793709168572.pdf`, 14 KB, 2 hojas). Controlada a ojo: número, fecha,
  sellos y texto iguales. En la hoja sigue diciendo "Digitally signed by Comunicaciones Oficiales",
  pero no hay firma verificable. Las versiones 1 y 2 siguen en el bucket.
- **`empezarDeCero` corrido con el usuario de JS:** tarea **120** `pendiente` para las **19:00 del
  03/11**, sin `continuar_borrador`, 11 casilleros, con el mismo archivo controlado por hash. Trámite
  en `listo_para_presentar`.

**Pendientes de Pueyrredón:**

1. **Ver el resultado de la tarea 120.** Tiene que salir "Presentado en TAD" en
   `#permisos-de-andamio-`.
2. **Pedirle a Agustina el PDF original del GCBA**, bajado y enviado sin abrirlo ni guardarlo en el
   celular (no se pidió todavía). Sirve si TAD rechaza el aplanado o si el GCBA observa la firma. Si
   TAD lo rechaza, no insistir con otra copia: cada intento gasta 5 números oficiales.
3. **Borrar en TAD los borradores 13463506 y 13496948**, con el robot frenado y después de ver el
   resultado. Los dos están descartados en la app.
4. **Si el aplanado entra, proponer el arreglo del robot:** detectar en `prepararAdjuntos` un PDF con
   widgets y sin `AcroForm`, y aplanarlo o frenar antes de adjuntar nada. Hoy el aviso de obra queda
   afuera del aplanado a propósito. Reemplaza al control propuesto en § "02/11".

### Av. Olleros 1641 (S02811): "no se encontraron las puertas del lote"

Trámite `ae6270a7…`, consorcio. Tamara tocó "Armar la encomienda" dos veces a las 8:28 del 03/11 y dio
400. No se creó ninguna tarea ni se pagó nada.

- **El lote está bien:** a las 9:30 el catastro daba 023-123-024 (el lote 24 de la plancheta de
  Tamara), puertas 1637 y 1641. Cuatro consultas desde la Mac con la dirección que usa la app
  salieron bien, y el 02/11 a las 18:22 el informe y el croquis se generaron con esos datos.
- **Causa probable: falla momentánea del catastro, sin confirmar.** El código tomaba cualquier falla
  como lote sin puertas y no guardaba el error. Tampoco se pudo probar la consulta desde Vercel: el
  único camino es el botón, que paga.
- **Arreglo (`930249c`, `buscarFrente` en `catastro.ts`, en producción):** si el catastro no da las
  puertas, el frente sale de `revision.leido.puertas` del informe técnico. Si además falta el código
  de la calle, se saca de la puerta con la altura de la dirección; si dos calles tienen esa altura,
  frena. El cartel separa "el catastro no responde" de "no se encontraron las puertas", y el error
  real queda en los registros de Vercel (`[encomienda] El catastro falló…`). 7 tests con caídas
  simuladas en `catastro.test.ts`. El camino de respaldo todavía no se vio en producción: en el
  intento de las 9:46 el catastro contestó.
- **Encomienda cerrada sola (JS confirmó la pantalla de 10 ml, aunque el catastro da 8,67 m de frente
  con dato de AGIP 2008, y tocó el botón a las 9:46):** **tarea 121**, 40 m², frente OLLEROS AV.
  1637–1641, R.Nro **00329527226**, pago **294665** (autorización 011516), cargada en la Plataforma a
  las 9:49.

**Pendientes de Olleros:**

1. **Ver llegar el certificado del CPAU** (el robot revisa el mail cada 15 min). Si tarda, mirar el
   Spam de permisos-andamio@.
2. Con el certificado tendría que presentarse sola de 19 a 7: la póliza y el resto de los papeles
   están en ok. Controlar que salga "Presentado en TAD" en `#permisos-de-andamio-`.

### Para tener en cuenta

- **Valle 510 (S02731) ya tiene una `tad_presentar` en ok:** queda resuelto el pendiente 1 de § "22/10".
- **El push a main publica solo en Vercel:** `930249c` arrancó el build en segundos.
- **Para ver producción desde acá:** `npx vercel logs requests --since <hora> --environment production
  --non-interactive` da método, ruta y estado, sin duración. Los errores de una ruta sólo aparecen si
  el código los escribe.
- **`SUPABASE_DB_URL` no está en `.env.local`:** el `npx supabase db query` de § "Orden sugerido" no
  anda así. Para leer alcanza `fetch` a `/rest/v1` con `SUPABASE_SERVICE_ROLE_KEY`, desde un script en
  el scratchpad con `node --env-file=.env.local`.
- **En esta Mac no se puede renderizar con `pdftoppm`:** un script de Swift con PDFKit deja cada hoja en
  PNG. PDFKit redibuja los campos, así que "DGROC" y "Asesor" salían cortados en el archivo del cliente.

---

## 02/11 — Pueyrredón 1774 (S02454): TAD rechazó un aviso de obra reguardado en un celular

**Actualizado el 03/11:** la copia limpia también fue rechazada y la causa de abajo quedó descartada.
Ver § "03/11".

Trámite `4d25e855…`, consorcio, vendió Agustina. La presentación del 29/10 (tarea 118, borrador
13463506) frenó a las 19:03 en el sexto casillero: *"No pudimos adjuntar tu documento. Error al generar
documento. Error en generación de documento con referencia: Aviso de obra presentado…"*. Es la única
tarea de la base con ese error. Quedó trabado hasta el 02/11.

**El aviso que subió el cliente no era el PDF original del GCBA.** El contenido está bien
(IF-2026-47424491-GCABA-DGROC, dirección correcta), por eso la revisión con IA lo aprobó. Pero lo
volvió a guardar un dispositivo Samsung el 29/10 a las 13:25 (`Producer: Samsung Electronics`).
Comparado con los 31 avisos de la base (los 28 de la tabla, 2 sin presentar y este):

| Avisos de trámites ya presentados | Firma digital | Fecha de creación | Hojas |
| --- | --- | --- | --- |
| Original del GCBA, iText (23) | intacta | correcta | 2 |
| Reguardados con PDFium (4) | rota | correcta | 2 |
| Impreso con Microsoft Print To PDF (1) | no tiene | no se revisó | 2 |
| **Pueyrredón, Samsung: rechazado** | rota | **vacía, `/CreationDate(D:)`** | **3, la última en blanco y de 600 × 848** |

- **La causa no está confirmada.** La firma rota queda descartada, porque otros 4 con la firma rota se
  presentaron. Quedan la fecha vacía o la tercera hoja, y la copia limpia corrige las dos, así que
  aunque entre no va a decir cuál fue. "Se presentó" se tomó de que el trámite tiene una
  `tad_presentar` en ok; no se miró si después el GCBA observó alguno.
- **Copia limpia (pedido de JS, 02/11):** con pdf-lib, una copia con las hojas 1 y 2 y la fecha
  válida. Se conservan los widgets de firma (ahí están el número, la fecha y los sellos: controlado
  a ojo, igual al original). La firma digital no valida, como ya pasaba en el archivo del cliente.
- **Cargada por script como versión 2** del aviso (`aviso_obra-1793638977445.pdf`, con
  `revision.manual` y `revision.correccion` y evento de persona). El archivo del cliente sigue en
  el bucket, en `aviso_obra-1793291353050.pdf`.
- **`empezarDeCero` corrido con el usuario de JS:** borrador 13463506 descartado, tarea **119**
  `pendiente` para las **19:00 del 02/11**, trámite en `listo_para_presentar`. Se controló que el
  payload lleve el archivo nuevo (mismo hash que la copia local).

### Pendientes de Pueyrredón

1. **Ver el resultado de la tarea 119.** Al escribir esto (02/11, 14:05) sigue `pendiente`. Tiene que
   salir "Presentado en TAD" en `#permisos-de-andamio-`, con el número en la ficha.
2. **Si TAD rechaza la copia:** pedirle a Agustina el PDF original del cliente, bajado del GCBA y
   enviado sin abrirlo y guardarlo en el celular. Cargarlo como versión nueva y volver a empezar de
   cero. Otro rechazo deja más IF sueltos y otro borrador para limpiar.
3. **Si el GCBA observa la firma del aviso:** se contesta por subsanación con el original.
4. **Borrar en TAD el borrador 13463506**, con el robot frenado. Sus documentos quedan sueltos:
   IF-2026-48793229, -48793243, -48793276, -48793286 y RE-2026-48793314.

### Propuesto a JS, sin decidir ni hacer

- **Revisión al subir:** avisar si el aviso de obra no es el original o trae hojas de más, para que
  se corrija ese día y no a la noche en TAD.
- **Control del robot antes de empezar** (`prepararAdjuntos`): frenar antes de adjuntar nada si un
  archivo tiene estos problemas, para no gastar IF.
- **Mensaje de la ficha:** cuando TAD rechaza el archivo, pedir que se reemplace. Hoy ofrece "Empezar
  de cero", que vuelve a usar el mismo PDF y frenaría igual.

### Para tener en cuenta

- **Este rechazo no activa el aplanado:** `FIRMADO` en `adjuntar` sólo reconoce "previamente firmado"
  o "espacios de firma", y `prepararAdjuntos` no aplana el aviso de obra a propósito.
- **La ficha no deja reemplazar un aviso aprobado:** sólo la póliza tiene botón de subida, y "Pedir
  corrección" aparece sólo con el documento observado. Es la tercera cosa de la ficha que se resuelve
  por script, junto con "Aprobar igual" y "sólo entregar los papeles".
- **Esta Mac tampoco tiene `qpdf`, `gs` ni `pdfinfo`.** Para mirar un PDF desde acá alcanza con pdf-lib y
  `grep -a`. El estado del robot se ve en `pvp_robot` (`equipo: Mac-mini.local`).

---

## 22/10 — Valle 510 (S02731): acta de empresa rechazada y lote unificado que el catastro no encontraba

ANKA CONSTRUCCIONES S.A., dueña del lote (trámite `1b8dcf88…`, vendedora Tamara). El legajo estaba
completo salvo el acta de directorio, observada desde el 13/10 como "no vigente".

- **El acta estaba bien.** Asamblea del 25/10/2023 que elige el directorio "por tres ejercicios";
  el ejercicio cierra el 30/06 (estatuto, acta constitutiva), así que el mandato llega hasta la
  asamblea del balance de junio de 2026 (hasta fines de octubre) y, por el art. 257 de la Ley
  19.550, el director sigue hasta que lo reemplacen.
- **Por qué la rechazó:** para `acta_directorio` el código no calculaba la vigencia y quedaba lo que
  contestara la IA (dijo `vigente: false` sin fecha). La misma acta, dentro del PDF del poder, había
  pasado como correcta 24 minutos antes. Y el cliente no tiene mail en Odoo: nunca le llegó el pedido
  de corrección, así que quedó trabado sin que nadie se enterara.
- **Arreglo (`d6afab3`, `vigenciaDelMandato`):** sin fecha de fin escrita, el acta de una empresa vale
  **tres años** desde la designación (tope del art. 257), como el año de los consorcios. Con esa
  regla el acta de Valle vence el **25/10/2026**.
- **Aprobada a mano (JS, 22/10)** por script: `estado ok`, `revision.manual` con el motivo y el
  estado anterior, chequeo de vigencia en ok y evento `documento_revisado` con actor `persona`.
- **Segundo problema: el catastro.** EPOK da vacío para Valle 510 y 516 por calle y altura, aunque
  la parcela **040-070-002A** (unificada en 2024) ya tiene las dos puertas cargadas (DGROC, 09/10).
  Por SMP la trae bien; por coordenadas no sirve (el punto de USIG cae en el eje de la calle). Sin
  parcela el croquis salió sin plancheta (observado) y `pedirEncomienda` frenaba con "No se
  encontraron las puertas del lote".
- **Arreglo (`41707b8`, `parcelaPorDireccion` → `parcelaPorVecinas`):** si la altura da vacío, busca
  la manzana con una altura vecina de la misma vereda (±2 hasta ±30) y recorre sus lotes hasta el que
  tiene esa puerta. Probado con Valle 510, Valle 516 y Trelles 1086 (igual que antes). Lo usan
  también la revisión del legajo, la encomienda y la presentación.
- **Después:** se regeneraron informe técnico y croquis (ok, con plancheta) y se pidió la encomienda
  (**tarea 111**, 70 m², frente VALLE 510–516, `finalizar: true`: firma, paga y carga sola).

### Pendientes de Valle

1. **Ver que el robot tome la tarea 111.** No se pudo mirar el latido desde esta sesión. Si la
   encomienda queda en "pedida", el robot no está corriendo.
2. Con el certificado del CPAU y la póliza (ok desde el 15/10) se presenta sola de 19 a 7.
3. **Si se presenta después del 25/10**, el acta queda fuera de los tres años: pedirle a ANKA (por
   Tamara) el acta de la asamblea de este año por si el GCBA la observa.
4. **Cargarle el mail al cliente en Odoo** (ANKA no tiene): sin eso no le llega ningún aviso.

### Para tener en cuenta

- **Esta Mac no tiene el robot.** Se trabajó desde `~/Desktop/Proyectos/AndamiosOS`; acá no existe
  `~/Desktop/Web-App/44-AndamiosOS` ni el LaunchAgent ni el log. El robot corre en otra máquina.
- Los scripts con `tsx` tienen que estar dentro del repo (en `scripts/`, como `_tmp-…`): desde el
  scratchpad no encuentran `@supabase/supabase-js`. Correr con
  `npx tsx --env-file=.env.local --tsconfig tsconfig.json scripts/_tmp-….mts` y borrarlos después.
- Sigue faltando en la ficha el botón "Aprobar igual" (§ "14/10"): es la segunda vez que se aprueba
  un documento por script.

---

## 20/10 — Rosario 575 (S02847): sólo los papeles, la gestoría la hace el cliente

- Caso nuevo: el cliente tramita el permiso y ABA sólo le entrega **informe técnico, croquis y
  encomienda del CPAU**. ELE JOTA SRL; dueño CONSORCIO DE PROPIETARIOS ROSARIO 571 575 579 (CUIT
  33-53867623-9). Trámite `dba5a909…`, encomienda tarea 105, R.Nro 00329525805, pago 293973.
  El certificado llegó el 21/10 a las 10:57.
- **Cómo se hizo (por script, no hay botón):** `pvp_tramites` con `titular_nombre`/`titular_cuit` y
  **sin `tipo_dueno`**, así nunca queda listo para presentar en TAD. Sin link al cliente, sin endoso y
  sin `cargarTitular`. Después `generarDocumentosAba` + `pedirEncomienda`, y a JS se le dieron links
  firmados de Supabase (30 días, con `download`).
- **Si se repite:** mismo camino; JS confirma el pago de $50.000 cada vez. No mandar links del portal
  ni mails al cliente.
- **Falta en la app:** un botón "sólo entregar los papeles" en la ficha.

---

## 17/10 — tres permisos que no se hacen

- **Decisión de JS:** Doblas 141 (S02685), Av. La Plata 2552 (S02348) y Av. Entre Ríos 149 (S01235)
  no se tramitan. Las tres ventas quedaron en `pvp_config.descartes.ventas` con el motivo (salen de
  "Ventas para iniciar"; se vuelven con "No se tramita acá" → deshacer).
- **Doblas tenía trámite abierto** (25/09, link mandado a am@, el cliente abrió el portal el 13/10,
  sin papeles ni tareas). Se borró desde la Mac (trámite `503bc792…`, cascada de documentos y
  eventos; no había archivos): el link del cliente ya no anda.
- **Falta en la app:** cancelar un trámite real con motivo (hoy el DELETE sólo acepta pruebas).

### Subsanaciones al 17/10

Ninguna tarea pendiente en TAD; 4 expedientes en SUBSANACION ya contestados (a mano, fuera de la app).

- **Corrientes 985 (S02711):** el GCBA observó acta y nota por el DNI de Leticia Aquino: tipeó
  2757770 en el portal, el real es 27577709 (DNI y poder). **Decisión de JS:** corregirlo nosotros
  con la misma firma. Se sacó la firma del PDF original y se rearmaron los dos con
  `generarActaCompromiso`/`generarNotaAutorizacion` (mismos datos y fecha del 01/10, sólo cambia el
  DNI). Quedaron como v3 en la ficha, con la anterior en `revision.leido.correccion` y evento de
  persona. Si el GCBA vuelve a pedirlo, subir esos.
- **Uruguay 1275 (S01966):** presentado a mano el 01/09, antes del robot (la app lo conoce desde la
  carga inicial del 14/09, sin trámite): la póliza nunca pasó por la revisión. El 16/10 pasó por
  TRAMITACION (Odoo quedó "emitido") y a las horas volvió a SUBSANACION pidiendo reglamento y el
  consorcio como coasegurado. Sigue en "dejar de seguir" (Tamara, 13/10). No hay permiso
  descargado (`permiso_path` vacío): el "emitido" salió sólo de TRAMITACION.
  **Pendiente (JS dijo que sí, 17/10; no se corrió por falta de permiso en la sesión):** Odoo
  S01966 (id 1966) → `x_tramite_estado: "presentado"`, `x_permiso_fecha: false` (con
  `scripts/odoo-rpc.mjs`); `odoo_escrito.x_tramite_estado` del expediente `f17f5518…` a
  "presentado"; sacarlo de `pvp_config.descartes.expedientes` (o "Volver a seguir" en la ficha);
  evento de persona en cada paso.
- **El robot trata TRAMITACION como permiso emitido** (`deseadoEnOdoo` en `worker-tad.mjs`) y Uruguay
  muestra que puede volver atrás. Conviene exigir el PDF del permiso (RS-) antes de escribir "emitido".
- **Acuña de Figueroa 1312 (S02521):** se deja como está (JS).
- **Falta en el portal:** que la firma frene si el DNI tipeado no coincide con el del DNI o el poder.

---

## 15/10 a la noche — el robot vuelve a entrar y Paraná 631 se presenta solo

- **La Mac mini es la máquina donde se desarrolla.** El robot corre desde este mismo repo
  (`~/Desktop/Web-App/44-AndamiosOS`, el `WorkingDirectory` del plist); `~/Desktop/Proyectos/AndamiosOS`
  no existe. Se reinstala desde acá con `bash robot/instalar-launchd.sh`, entre vueltas y sin tarea
  `tomada` (en el log, "se reintenta sola a las HH:MM" es una tarea pendiente: se puede).
- **`1bbedb6` no alcanzaba.** Reinstalado a las 19:08: elegía bien a Emprendimientos y Estructuras
  (la captura muestra el chip con el tilde), pero el desplegable quedaba abierto debajo de
  "Representando a:" y tapaba las solapas. El clic en "Tareas pendientes" caía en el chip de
  TECNO ESTRUCTURAS S.A. Ni Escape ni un clic en el margen lo cierran.
- **Arreglo (`9edc7e4`):** `entrar` toca la flecha `expand_more` del selector (nunca la X `close` de
  al lado, que borra la elección), controla que se haya cerrado y que diga EMPRENDI, y si no frena
  con un error claro. En `tad-presentar.mjs` el clic en la empresa del modal de "Iniciar trámite" es
  forzado, por si ese modal también trae chips (no se sabe: la presentación pasó igual).
- **Probado contra TAD:** reinstalado a las 19:12, vuelta OK a las 19:16 (16 en curso, 621
  finalizados) y todas las de la noche OK. A las 19:31 se presentó solo **Paraná 631 (S02695):
  EX-2026-46197413**, borrador 13311324, los 11 adjuntos en 2 min y Odoo escrito a las 19:37. Es el
  del poder en vez del acta (§ "14/10").
- **Lo que trajo la primera vuelta buena:**
  - S02663 (Sarmiento 2530, EX-2026-43549558) pasó a **emitido** en Odoo.
  - Carátula de **EX-2026-46108150, Av. Juramento 1733**, creado el 15/10 y **no por el robot**
    (no está en el log): lo presentó alguien a mano. El anterior, EX-2026-44967803, es uno de los
    archivados sin permiso. Mirar en la lista si quedó vinculado a la venta y confirmar el vínculo,
    porque sin eso no se escribe Odoo.
- **Actualización diaria:** el 16/10 a las 8:00 avisó "la copia del robot tiene cambios locales sin
  subir" (el arreglo estaba sin commitear). Ese control va **antes** del `git fetch` y el intento
  cuenta aunque falle, así que **el fetch con las credenciales de GitHub desde launchd sigue sin
  verse**. El próximo intento es el 17/10 desde las 8: buscar en el log "Actualización:".
- **Riesgo:** como el robot corre desde la copia donde se desarrolla, una sesión que deje cambios sin
  commitear o una rama que no sea main a las 8 traba la actualización (con aviso al canal), y si
  launchd lo reinicia con otra rama en uso, arranca con ese código. Conviene un clon aparte sólo
  para el robot (con su `.env.local` y su `robot/.env.robot`) y reinstalar desde ahí.

---

## 15/10 — el robot no entra a TAD: cambió la pantalla de "a quién representar"

- **Síntoma:** la lista muestra "El robot no revisa TAD hace N h" con
  `locator.click: Timeout 30000ms exceeded … getByText(/EMPRENDIMIENTOS Y ESTRUCTURAS/i) …
  <input type="radio" class="radio-chip-input"`. La última vuelta buena fue el 15/10 a las 6:46.
  Desde ahí falla en cada vuelta, **en el login**: no revisa expedientes, no presenta y no cierra
  encomiendas (lo que entra queda en la cola).
- **Causa:** TAD cambió la pantalla de elegir a quién representar (ahora chips de Angular). El
  `<input type="radio">` del chip está encima del texto y se queda con el clic; Playwright espera 30 s
  a que el texto lo reciba y se rinde. Nuestro código no cambiaba desde el 15/09.
- **Arreglo (`1bbedb6`, en `main`):** `entrar` en `robot/tad-comun.mjs` hace clic forzado en el radio
  del chip (o en el texto si no hay radio) y, si la pantalla pide "Confirmar/Continuar/Aceptar/Ingresar",
  lo toca. Probado a la noche: elegía bien pero no alcanzaba (§ "15/10 a la noche", `9edc7e4`).
- ~~Pendiente: reinstalar en la Mac mini.~~ Hecho el 15/10 a las 19:08 desde la misma Mac (la ruta
  que figuraba acá era otra, ver § "15/10 a la noche").
- **Cómo saber si anduvo:** el aviso amarillo desaparece de la lista en la vuelta siguiente. Si sigue,
  el error nuevo (`pvp_robot.ultimo_error`, se corta a ~500 caracteres) dice en qué paso quedó.
- **Actualización diaria del robot (`robot/actualizar.mjs`):** una vez por día, en la primera vuelta
  entre las 8 y las 18 (fuera de la ventana de presentación) y sin tarea en curso, el robot hace
  `git fetch` de main; si hay código nuevo avanza con `--ff-only` y se cierra, y launchd lo vuelve a
  arrancar (KeepAlive) con el código nuevo. Trabas: sólo en main con el árbol limpio; si cambian
  `package.json`/`package-lock.json` no actualiza (hay que `npm install` y reinstalar a mano); si algún
  `robot/*.mjs` no pasa `node --check` vuelve al commit anterior. Cada traba deja aviso "El robot de
  TAD no se pudo actualizar solo" (uno por día) y sigue con el código que tenía. **Ojo:** `node --check`
  sólo ve errores de sintaxis; un error al correr (import mal escrito) igual llega al robot. Probado en
  un clon (actualiza y vuelve atrás con código roto); en la Mac mini empieza a andar **después de la
  próxima reinstalación a mano**. Falta ver que `git fetch` tenga las credenciales de GitHub corriendo
  desde launchd.

---

## 14/10 — Paraná 631 (S02695) liberado con un poder en vez del acta

- Consorcio Paraná 627/31/35, administrador Ricardo Rabadán Paz. El acta de designación que subió
  el cliente es de 2010 (vencida). El 13/10 subió en el mismo casillero (`acta_asamblea`, v2) el
  **poder por escritura n° 141 (04/07/2008, Reg. 44 Tres de Febrero)** a Rabadán Paz, y la IA lo
  observó por no ser el documento pedido (y le volvió a mandar el mail de corrección al cliente).
- **Decisión de JS:** el poder alcanza para presentar. Se pasó el documento a `ok` desde la Mac
  (script temporal, ya borrado): `revision.manual` con el motivo y evento `documento_revisado`
  con actor `persona`. Mismo criterio que el libro de actas de S02202 (17/09).
- Después JS generó informe técnico y croquis y siguió con la encomienda desde la ficha. Falta la
  póliza de Segucom (endoso pedido el 13/10); con eso se presenta sola de 19 a 7. **Presentado solo
  el 15/10 a las 19:37: EX-2026-46197413.**
- **Riesgo:** en consorcios el mismo documento va a los casilleros "Designación de autoridades" y
  "Poder" de TAD, así que el GCBA recibe el poder como designación. Si lo observa, entra por
  subsanación con el acta vigente.
- **Pendiente:** el mail automático del 13/10 le pidió de nuevo el acta al cliente; avisarle (por
  Agustina) que el poder alcanzó.
- **Falta en la app:** no hay botón para que una persona apruebe un documento observado
  ("Aprobar igual", con motivo). Hoy se hace por script; conviene agregarlo a la ficha, sólo para
  gestores, y que corra `siLegajoCompletoGenerar` al aprobar.

---

## Rediseño implementado (09/10, después de la revisión de UX)

Se hizo todo `docs/permisos/rediseno.md` (§ 4 a § 7) salvo los avisos por persona. Resumen de lo
que cambió y dónde vive:

- **Un solo módulo.** "Seguimiento de permisos" ya no existe (redirige a la lista). La lista de
  "Permisos de andamio" tiene **Te toca** (con nombre de persona por acción, ventas para iniciar
  incluidas), **Esperando a otros** (cliente, Segucom, robot), **En el Gobierno**, y plegados
  Emitidos, Archivados sin permiso, Historial, Pruebas y "Ventas que no se tramitan acá". Filtro
  Mías/Todas (se recuerda en el navegador) y por vendedora.
- **Una ficha por permiso.** La del expediente redirige a la del trámite cuando hay trámite. Arriba,
  la tarjeta de estado: etapa, qué falta, quién lo mueve, desde cuándo, la estimación y el único
  botón principal. Papeles con los problemas primero, el robot (encomienda e intentos en TAD), los
  datos (dueño, portal, venta, expediente, borradores para limpiar, latido del robot) e historial
  unido con filtros.
- **El cálculo es uno solo:** `src/lib/permisos-via-publica/estado.ts` (etapas, quién, acciones,
  estimado; 17 tests con casos reales). La lista (`lista.ts`) y la ficha (`ficha.ts`) lo usan igual.
- **Acciones nuevas:** recordarle al cliente (mail o "le avisé por WhatsApp", con fecha), corregir el
  dueño del lote desde la ficha, **reabrir acta y nota en el portal para subsanar** (mail al
  cliente con el motivo del Gobierno), "Ya los borré" para los borradores de TAD descartados,
  "No se tramita acá" en las ventas para iniciar, "Dejar de seguir" en expedientes viejos o
  archivados, y **Empezar de cero** en un paso (frena, descarta el borrador y pide la presentación).
- **Frenos:** armar la encomienda, presentar y empezar de cero sólo para administrador o para los
  **gestores** elegidos en Configuración (lista vacía = cualquiera con permiso de editar). Todas con
  diálogo que dice qué sale y a quién. El endoso automático **no sale si el nombre del dueño tiene
  caracteres raros** (queda como "Corregir y mandar el endoso").
- **Errores E1–E9 de la revisión:** todos corregidos salvo E1 en sí (el dato de Echeverría hay que
  corregirlo desde la ficha, botón "Corregir y mandar el endoso"). El portal avisa (sin bloquear) un
  DNI de 7 cifras. Pedir endoso en un expediente cuya venta ya tiene trámite da error en vez de
  abrir otro. El aviso "Elegir el expediente" ahora lleva a un expediente candidato.
- **Robot** (hay que reinstalarlo después de cada cambio): cuando el borrador no abre, no reintenta
  y dice "Empezá de cero desde la ficha"; lee "por el término de 6 meses" y vuelve a leer del
  bucket los permisos sin vencimiento (eran 16 de 25; probado contra los 25 PDF: lee todos).
- **Sin migraciones:** descartes y gestores van en `pvp_config`; recordatorios y "el cliente abrió
  el link" son eventos; "ya los borré" va en el resultado de la tarea.

### Lo que tiene que hacer JS

1. **Configuración → Qué sale solo → prender "Endoso a Segucom".** Hoy está apagado, por
   eso Florida 868, Pueyrredón 1774 y Paraná 631 muestran "Pedir el endoso" para Tamara.
2. **Configuración → Gestores:** elegir quiénes pueden armar la encomienda, presentar y empezar de cero.
3. Echeverría 2931: "Corregir y mandar el endoso" y arreglar el nombre roto antes de que salga el endoso.
4. Decidir los 3 expedientes viejos (S00153, Salcedo, S02259) y mirar en TAD los 6 archivados sin
   permiso (Uruguay 1275, Córdoba 2914, Bolívar 548, Juramento 1733, Triunvirato 4528, Corrientes 2810).

### Queda pendiente

- **Avisos por persona** (§ 6, grande 6). La RLS de `alertas` ya filtra por `destinatario_id`, pero
  los pasos pendientes son de "los gestores" (varios) y una alerta tiene un solo destinatario: hay
  que decidir si va una por persona (clave por persona) o si alcanza con "Te toca → Mías". Se
  postergó hasta tener los gestores elegidos.
- **La tarea `tad_subsanar` del robot:** por ahora la corrección se sube a mano en TAD con los
  papeles que el cliente vuelve a cargar.

---

## 09/10 a la noche — las dos presentadas de cero; «Seguir desde el borrador» no sirve

| Venta | Expediente | Hora | Borrador |
| --- | --- | --- | --- |
| S02597 San Martín de Tours 2949 | **EX-2026-45490614** | 20:36 | 13259325 |
| S02437 C.R Escalada de San Martín 2138 | **EX-2026-45490918** | 20:44 | 13259366 |

Las dos escribieron Odoo solas ("trámite presentado"). Cada una tardó ~7 min de punta a punta.

- **Arreglo de "SAN" (`5322c15`): probado.** TAD dio SAN MARTIN DE TOURS 2949 → Palermo, 021-101-001A.
- **Arreglo de las fechas (`sincronizarFechas`): sin probar.** En las dos TAD registró las fechas de
  entrada; el log sólo corrigió los campos de texto de siempre.

### «Seguir desde el borrador» no abre nunca

Se tocó en las dos fichas (tareas 92 y 93): 3 intentos cada una, siempre "TAD no terminó de cargar
los documentos del borrador en 3 minutos", y los reintentos automáticos iban a fallar igual.

- **Lo que muestra TAD** (captura `92-01-error.png` en el storage): abre el borrador en "Paso 2 de 3"
  con Persona Jurídica marcada, pero la lista tiene **sólo "Datos del Trámite"**; los 11 casilleros
  con sus IF no aparecen, sin ningún "Cargando...". No es el robot esperando mal.
- **Historial en el log:** abrió sólo 2 veces, las dos el 15/09 a minutos de haber frenado
  (12984454 a las 14:28 y 12988373 a las 17:39). Desde entonces **0 de 8 borradores**, en días y
  horarios distintos, y ninguno se recuperó después de fallar una vez. Los borradores nuevos, en
  cambio, entran bien la misma noche.
- **Qué hacer:** con la tarea en reintento, "Dejar de reintentar" → "Empezar de cero" → "Volver a
  presentar". Cuesta los IF del borrador viejo.

### Escalada frenó una vez más antes de salir (tarea 94)

Borrador nuevo 13259218: entraron Nota y Seguro y el **Informe Técnico** frenó a los 13 min con "el
pedido para generar el documento no llegó a salir". La captura `94-01-error.png` muestra el casillero
vacío con "Adjuntar" disponible y ningún diálogo abierto: TAD no generó IF. El mismo archivo entró en
14 s en San Martín de Tours a las 20:32 y en la tarea 96 a las 20:40, así que fue un clic que TAD no
tomó. "Empezar de cero" otra vez y salió.

### Borradores descartados (todavía en TAD) y sus IF sueltos

- **13232997** (S02437, 07/10): IF-2026-45085586, -45085603, -45085656, -45085674, RE-2026-45085706,
  IF-2026-45085715, RE-2026-45085733, IF-2026-45085773, -45085813, -45085833, -45085868.
- **13258719** (S02597, 09/10 19:03): IF-2026-45485453, -45485460, -45485479, -45485485,
  RE-2026-45485497, IF-2026-45485501, RE-2026-45485513, IF-2026-45485529, -45485535, -45485552,
  -45485556.
- **13259218** (S02437, 09/10 20:15): IF-2026-45489765, IF-2026-45489771.

### Permisos falsos, S02521 y la revisión de UX (21:00–22:00)

- **Dos "permisos emitidos" eran nuestra nota de solicitud:** Triunvirato 4528 (S02563) y Corrientes 2810 (S02128). A las 17:36 pasaron a Guarda temporal sin resolución; `bajarPermiso` buscaba "PERMISO", que está en el nombre del trámite. Guardó IF-2026-42727758 e IF-2026-41876699 como permiso, y a las 17:38 escribió `emitido` en Odoo. Había un tercero histórico, sin venta: EX-2026-31668214, una nota de prórroga.
- **Corregido** con `scripts/_tmp-corregir-permisos-falsos.mjs`:
  - Odoo de las dos ventas volvió a "presentado" sin fecha de permiso.
  - Se sacó el permiso falso de los 3 expedientes, con un evento en cada uno.
  - S02521 quedó atado a EX-2026-44242731 y en "presentado", para que no se presente sola otra vez.
- **Robot:** ahora exige la notificación "NOTIFICACION PERMISO" con resolución `RS-` (`worker-tad.mjs`, `bajarPermiso`). Reinstalado a las 21:23 y verificado: la vuelta terminó OK y no tocó esas ventas.
- **Ojo al reinstalar después de corregir datos:** una vuelta que ya arrancó tiene los expedientes viejos en memoria y al final sincroniza Odoo con ellos. Hay que frenar el robot, corregir y recién ahí reinstalar.
- **Revisión de UX completa** del módulo, con tres revisores en paralelo: `docs/permisos/rediseno.md`, con diagnóstico, errores, propuesta y textos. Maqueta: https://claude.ai/artifact/1heoqTfpqPKBvfZy8M3enr.
- **Pendiente de personas:**
  - Avisarle a Agustina que Triunvirato no tiene permiso.
  - Ver en TAD por qué se archivaron esos dos expedientes.
  - "Confirmar venta" de EX-2026-44242731 (S02521), para que Odoo lo sepa.

### Lo primero en la sesión nueva

1. **Borrar en TAD los 3 borradores de arriba** con el robot frenado (`bash robot/instalar-launchd.sh
   --desinstalar`, `node --env-file=robot/.env.robot robot/borrar-tad-borrador.mjs <id>` uno por uno,
   y `bash robot/instalar-launchd.sh`). La app ya los tiene descartados.
2. **Decidir qué hacer con «Seguir desde el borrador»:** sacar el botón y ofrecer directo «Empezar de
   cero», o que el robot complete "Datos del Trámite" primero y vea si así aparecen los casilleros
   (sin probar; riesgo de tocar "Confirmar trámite" sin los documentos).
3. Ver que el robot guarde la fecha del seguro cuando TAD no la registre (todavía no pasó).
4. **Rediseño:** decidir lo de `docs/permisos/rediseno.md` § 7 y arrancar por los cambios chicos de § 6. El primero que conviene es el nombre roto del dueño del lote de Echeverría 2931 (E1), antes de pedir su endoso.

---

## 09/10 — dos presentaciones frenadas en el formulario de TAD

Las dos frenaron **después** de adjuntar los 11 casilleros, al llenar "Datos del trámite". Los
adjuntos quedaron en el borrador: se sigue desde ahí, no de cero. Arreglo en `robot/tad-presentar.mjs`.

### C.R Escalada de San Martín 2138 (S02437, tarea 87, borrador 13232997, 07/10 19:00)

- "El formulario no se pudo guardar después de tres intentos: TAD marca el campo Vigencia del
  seguro de responsabilidad social (vencimiento)". La captura `87-02-error.png` muestra
  **30/06/2027 escrito** y el aviso "No se permite vacío o espacios en blanco": el widget ZK no
  registró lo tipeado (lo mismo que "Razón social" el 15/09). El valor era correcto: Vallese y
  Medrano se presentaron con la misma fecha.
- Los tres reintentos no corregían nada porque `sincronizarZk` sólo cubre los campos de texto de
  ABA y la compañía; las fechas son `datebox` (el widget guarda un Date, no el texto).
- **Arreglo:** `sincronizarFechas` controla antes de cada Guardar las tres fechas
  (`fecha_desde_instalado`, `fecha_hasta_instalado`, `vigencia_seguro`) y, si lo registrado no es
  la fecha esperada, la escribe en el input y llama a `updateChange_` (lo que hace el blur). Si
  corrige algo, el log dice "corregidos por ZK".

### San Martín de Tours 2949 (S02597, tarea 90, borrador 13258719, 09/10 19:06)

- "TAD no ofrece SAN MARTIN DE TOURS con la altura 2949": el robot buscaba con la primera
  palabra (`buscar` = "SAN", de `presentacion.ts`) y **TAD muestra sólo 10 sugerencias**; la calle
  no entraba.
- **Arreglo:** si la sugerencia no aparece, `direccionUnaVez` vuelve a buscar con más palabras de
  la calle ("SAN MARTIN", "SAN MARTIN DE", "SAN MARTIN DE TOURS") hasta encontrarla. Sólo en el
  robot; la app no cambia.

**Contra TAD (09/10 a la noche):** el de "SAN" anduvo; el de las fechas todavía no tuvo que actuar.

### La bandeja, rediseñada por urgencia (`15bfdbe`)

Pedido de JS: revisión de UX de `/permisos-via-publica` y rediseño completo. Validado por JS
andando con datos reales en local antes de subirlo. La bandeja ahora va por lo que hay que hacer:

| Sección | Qué entra |
| --- | --- |
| Encabezado | "N necesitan acción · N esperan a ABA · N ventas por iniciar — TAD revisado hace X"; "Probar el circuito" pasó al menú "⋯"; "Revisar ahora" se llama "Revisar TAD" |
| Necesitan acción (rojo) | subsanaciones con tarea en TAD; vacía = "Ninguna subsanación pendiente" |
| Esperan a ABA (ámbar) | botón pendiente del modo supervisado, robot frenado, documento observado, link sin mandar |
| Ventas para iniciar | sin dirección repetida, "vendida hace N días"; si la modalidad dice que ya se inició, "Revisar e iniciar…" con confirmación |
| En curso | lo tiene el cliente, Segucom, el CPAU o el robot |
| Esperando al Gobierno | expedientes en el GCBA |
| Plegados | permiso emitido, historial, pruebas |

- Cada fila dice etapa, qué falta, **quién lo tiene** y hace cuánto. Sale de `etapasDe`
  (`seguimiento.ts`, ahora exportada), así la bandeja y Seguimiento no pueden contar distinto el
  mismo trámite. La API arma todo en `bandeja.ts → armarBandeja`.
- Seguimiento ahora también marca "Lo tiene: ABA" cuando hay un botón pendiente (pedir endoso,
  armar la encomienda, finalizar en el CPAU, presentar ahora).
- Colores: rojo sólo para bloqueos, ámbar con ícono para advertencias, naranja sólo para "Iniciar
  trámite". `chip-estado` y `status-badge` con pares claro/oscuro (antes en claro no se leían).
- El buscador encuentra también por EX-.
- **Aproximado:** "Presentar ahora" pendiente = legajo, póliza y encomienda hechos y sin tarea de
  presentación; no repite todos los controles de `presentacion.ts`. **Sin tocar:** el chip ámbar de
  "Iniciación" (lo usa también la ficha); si en "Esperando al Gobierno" molesta, pasarlo a gris.

### Lo primero en la sesión nueva

1. **Hecho:** el robot quedó reinstalado en la Mac mini el 09/10 a las 19:37 con el código de
   `acc863f`, que incluye `5322c15` (fechas y calles con "SAN") y `ee334e8` (reintento de la
   encomienda). Se reinició entre vueltas, con 0 tareas `tomada` o `pendiente`: Honduras 4586
   (S02078, tarea 91) ya estaba presentado a las 19:14 (EX-2026-45486213). La vuelta de las 19:27,
   todavía con el código viejo, frenó en el login de miBA ("Tareas pendientes" no apareció). Con
   el código nuevo entró bien: 19:38:50 "Leídos: 13 en curso, 1 tareas, 621 finalizados".
2. ~~"Seguir desde el borrador" en las fichas de S02437 y S02597.~~ No abrió: se presentaron de
   cero el 09/10 a la noche (ver § "09/10 a la noche").
3. Siguen en pie los pendientes de § "06/10" y anteriores.

---

## 06/10 — encomienda que se reintenta sola y calles con iniciales

### Medrano 317 (S01847): el CPAU no respondió antes de empezar

- 9:36, tarea **80**: `page.goto: Timeout 30000ms` en `FrmHisto.aspx`, la lectura del Histórico
  **antes** de abrir el asistente (`cpau-encomienda.mjs`, `antes = filasHistorico`). No se cargó nada
  ni se tocó Finalizar (`finalizado: false`). Era el CPAU lento: a las 10:10 Corrientes 4285 pasó entera.
- **Arreglo (`ee334e8`):** un timeout o corte de red **antes de Finalizar** deja la tarea `pendiente`
  con `reintentar_desde` +10 min, hasta 3 veces (`esFallaDelCpau`, `resultado.reintentos_armado`).
  La ficha dice "El CPAU no respondió… vuelve a intentar solo a las HH:MM (n de 3)". Errores de datos
  (calle, resumen, login, matrícula) y todo lo posterior a Finalizar siguen sin reintento solo.
  Instalado en la Mac mini el 09/10 a las 19:37 (ver § "09/10").
- JS tocó "Volver a armarla" (tarea **82**): finalizada 11:33 (R.Nro **00329524258**), firmada,
  pagada (operación **293201**) y cargada en la Plataforma a las 11:35. Espera el certificado por mail
  y la póliza (endoso pedido a Segucom a las 9:36).

### Av. Corrientes 4285 (S02328, tarea 81)

Cierre entero solo a las 10:10–10:13: R.Nro **00329524224**, operación **293186**, cargada. Espera el
certificado por mail.

### C.R Escalada de San Martín 2138 (S02437): croquis sin plancheta

- USIG contesta "Calle inexistente" a **"C.R Escalada…"**; sin calle no hay SMP y el croquis quedó
  observado ("la dirección no se encontró en el normalizador"). La plancheta de Ciudad 3D tampoco
  carga, pero **no hace falta**: el croquis se dibuja con la geometría de EPOK, que sí está.
- **Arreglo (`73769cc`, `catastro.ts → normalizar`):** si no encuentra la dirección, reintenta sin las
  iniciales del principio ("C.R", "Gral.", "Dr."). Da **067-121A-004C** (lote 4c, esquina La Fronda) y
  los 24 lotes de la manzana. Lo usan también la encomienda, la presentación y la revisión del legajo.
- **Pendiente:** tocar "Generar informe técnico y croquis" en la ficha de S02437 (JS) y ver que el
  croquis salga ok.

### Pantalla de seguimiento (`5b23c95`)

Pedido de JS: ver cada trámite como una línea de tiempo. Validada primero como maqueta con datos
reales. `/permisos-via-publica/seguimiento` (Gestorías → Seguimiento de permisos, y botón en la
bandeja). Una fila por trámite con 7 etapas (abierto, legajo, póliza, encomienda, TAD, GCBA,
permiso), **quién lo tiene que mover** (Cliente, Segucom, CPAU, Robot, GCBA, ABA), hace cuánto está
en la etapa y la **fecha estimada** (mediana de abierto→presentado ~2 días y presentado→permiso
~13 días, con 7 emitidos). Agrupa: necesitan algo / armando / en el GCBA / emitido. Filtro por
vendedora. Todo se calcula en `seguimiento.ts` con lo que ya hay en la base; no tiene estado propio.
Al 06/10: los certificados de S01847, S02328 y S02437 llegaron solos (12:00–12:06); a los tres les
falta sólo la póliza.

**Arreglo (`924b8f3`), avisado por JS:**
- **S02599 (Santa Fe 3085, Scampini)** figuraba como subsanación pendiente. Ya se había subsanado: la
  tarea desapareció de TAD el 29/09, pero TAD deja el estado en SUBSANACION hasta que el GCBA revise.
  El seguimiento ahora usa `tarea_pendiente`, no el estado: sin tarea dice "Subsanado, espera que
  el GCBA revise la corrección" y queda en "En el GCBA".
- **S02521 (Acuña de Figueroa 1312)** se presentó **a mano** en TAD el 02/10 (EX-2026-44242731),
  con la constancia de CUIT todavía observada en la app. El robot lo vinculó a la venta por
  dirección, sin confirmar, y `pvp_tramites.expediente_id` quedó vacío. El seguimiento ahora toma
  también el expediente de la misma venta (`odoo_venta_id`, no histórico); las etapas sin terminar
  en la app quedan como "Se presentó a mano". **Pendiente de JS:** "Confirmar venta" en la bandeja,
  porque sin eso el robot no escribe Odoo.
- Al 06/10 quedan 2 que necesitan algo: S02727 (póliza observada) y S02672 (acta de asamblea
  observada).

### Lo primero en la sesión nueva

1. Reinstalar el robot en la Mac mini (código de `ee334e8`). Hecho el 09/10 a las 19:37.
2. Ver llegar los certificados de Medrano 317 y Corrientes 4285 (si tardan, mirar Spam de
   permisos-andamio@: sigue faltando el filtro para Hougassian).
3. S02437: croquis regenerado con plancheta (hecho 11:40) y encomienda cerrada sola (pago 293204).
4. S02521: confirmar la venta del expediente EX-2026-44242731 en la bandeja.
5. Siguen en pie los pendientes de § "02/10" y § "Estado al 26/09".

---

## 02/10 — la primera empresa inquilina: Av. Corrientes 985 (S02711)

Primer trámite con una **empresa** que **alquila** el lote (CORRIENTES 999 SRL, CUIT 30619093115).
El legajo del portal salió mal por dos cosas:

1. **La lista de empresa no estaba bien.** Pedía la nota del dueño a la inquilina y a la dueña no le
   pedía el título. **Lista de JS (02/10):**

   | Empresa dueña del lote | Empresa inquilina |
   | --- | --- |
   | Aviso de obra · Constancia de CUIT · Estatuto · Poder · Acta de directorio con la designación de autoridades · DNI del apoderado · Acta de compromiso · Nota de compromiso | lo mismo |
   | **Título de propiedad** | **Contrato de alquiler** (sin nota del dueño) |

   La "nota de compromiso" es la nota de solicitud que se firma en el portal (JS). Consorcio y
   persona no cambian: inquilinos de esos siguen con contrato + nota del dueño.
   En TAD, "Otra documentación" de una empresa lleva acta de compromiso, constancia de CUIT y el
   título o el contrato. Los criterios de la IA para estatuto, poder y acta de directorio dicen
   "dueña del lote o inquilina".
2. **Cambiar el tipo de dueño arrastraba lo de antes.** El cliente se cargó primero como persona
   (19:58) y después como empresa (20:47): le quedaron DNI (observado, 6 versiones), título,
   nota de autorización y nota del dueño, y como `siLegajoCompletoGenerar` exige **todos** los
   documentos de origen cliente en ok, el legajo no se completaba nunca. Ahora `cargarTitular`
   borra los documentos del cliente que no están en la lista nueva y deja evento "Ya no se piden: …".

**S02711 limpiado desde la Mac (02/10, 13:10).** Se borraron de `pvp_documentos` (trámite
`366f11cf-4bd8-4f52-92b1-1bc6afb51dd5`, origen cliente) `dni`, `titulo_propiedad`,
`nota_autorizacion` y `nota_dueno`, con evento "Ya no se piden: …", y se corrió
`siLegajoCompletoGenerar`: los 9 documentos de empresa inquilina ok, **informe técnico y croquis
generados** (pantalla 25 × 8). El aviso de "encomienda pendiente" (modo supervisado) **no salió**:
desde la Mac falta `PERMISOS_MAIL_CLAVE` (§ "Noche 16/09").

### Copia del endoso a gcastellano@segucom.com.ar (02/10)

Pedido de JS: que el colaborador de Gonzalo reciba el mismo pedido de endoso, **en copia del mismo
mail** y no en uno aparte. `COPIAS_PRODUCTOR` en `endosos.ts` (por productor: `segucom` →
gcastellano@), sumado a las copias de vendedor y gestor en `mandarAProductor`. Lo reciben el pedido
(botón o automático) y los recordatorios; los de prueba no (van al productor `prueba`). Las
respuestas siguen yendo al vendedor. Sin probar con un mail real: el primero sale con el próximo
pedido.

### Lo primero en la sesión nueva

1. **S02711: "Armar la encomienda ahora"** en la ficha (JS lo toca el 02/10). Es la primera
   encomienda de una empresa inquilina: mirar frente y metros, y seguir el cierre. Después faltan
   el certificado del CPAU y la póliza para presentar.
2. **Reinstalar el robot en la Mac mini** (`git pull && bash robot/instalar-launchd.sh`) para que
   quede con el código de `02dacb0`. No es urgente: lo que va en cada casillero lo arma la app
   (`CASILLEROS` en `presentacion.ts`, ya publicado). Si S02711 se presenta antes, controlar en la
   ficha que "Otra documentación" lleve el contrato de alquiler.

---

## Estado al 26/09 — 12 expedientes presentados y el circuito andando solo

Desde el 17/09 el circuito viene funcionando sin que nadie toque TAD ni el CPAU. **12 expedientes
presentados**, todos por el robot:

| Día | Ventas presentadas |
| --- | --- |
| 15–16/09 | S02466 (Guido 1923), S02128 (Corrientes 2810) |
| 17/09 | S02465 (Salguero 359) |
| 18/09 | S01826 (Nahuel Huapi 5100) · S02202 (Av. Córdoba 950) · S02086 (Gascón 21) · S02516 (Tucumán 969), las cuatro seguidas a partir de las 19:00 |
| 21/09 | S02571 (Bolívar 542) |
| 22/09 | S02563 (Av. Triunvirato 4528) |
| 24/09 | S01845 (Tres Sargentos 436) · S02629 (Av. Jujuy 1761) · S02599 (Santa Fe 3085), las tres entre las 19:07 y las 19:21 |

**Dos ya volvieron con subsanación** (las primeras del circuito nuevo): S02599, con el motivo
*"DEBERA SUBSANAR NOTA DE SOLICITUD Y ACTA COMPROMISO, AMBAS SIN FIRMA DE PUÑO Y LETRA DEL SR ADM
SCAMPINI JORGE"*, y S01845. Subsanar sigue siendo a mano (§ C).

**Botón "Descargar carátula" en la ficha del expediente (`5ceb456`).** El robot bajaba la carátula
desde el 14/09 y la guardaba, pero la ficha sólo firmaba el permiso y los documentos del legajo: no
había forma de bajarla de la app.

### El corte de luz del 22/09 y lo que dejó

Se cortó la luz en la Mac mini a las 16:28, con **dos reinicios, 20:14 y 21:08**. Qué aguantó y qué no:

- **Las dos encomiendas de esa tarde se habían pagado y cargado antes del corte** (Jujuy 1761 a las
  16:22, operación 292453; Tres Sargentos a las 16:27, 292454). Ningún pago a medias.
- **El latido avisó bien:** "no da señales hace 1 h 18" a las 17:30 y "volvió, estuvo 4 h 33" a las
  21:00.
- **Lo que falló:** la encomienda de Tres Sargentos quedó `tomada` y el robot no la volvió a tomar
  nunca (`tomarTarea` sólo mira las pendientes). Era el pendiente anotado desde el 15/09. Se
  destrabó a mano y a los 20 segundos encontró el certificado en el mail.
- Después del segundo reinicio, el robot presentó Triunvirato solo a las 21:21.

**Arreglado (`6009c69`):** al arrancar, cualquier tarea `tomada` es huérfana —el worker es uno
solo— y se resuelve según el tipo (`recuperarTareasCortadas` en `worker-tad.mjs`):

| Tarea cortada | Qué hace |
| --- | --- |
| Encomienda con el cierre empezado | vuelve a la cola: las etapas están anotadas y el pago y la carga tienen su traba (`intentado_at`) |
| Encomienda cortada dentro del asistente | queda en error: pudo quedar finalizada en el CPAU, lo mira una persona en el Histórico |
| Presentación en TAD | queda en error, **nunca se reintenta sola**: puede haber quedado un borrador o confirmada |
| Escritura en Odoo | vuelve a la cola |

Cada una deja evento en la ficha y aviso de prioridad alta. Probado con dos tareas falsas: la
presentación quedó en error con el motivo y la encomienda volvió a la cola.

**Fecha de presentación en hora de Buenos Aires (`6009c69`).** Se tomaba en UTC, y como se presenta
de 19 a 7, **lo presentado después de las 21 quedaba con la fecha del día siguiente**. Pasó con
S02563 (presentada el 22 a las 21:21, decía 23/09): se corrigió en `pvp_expedientes` y en
`x_expediente_fecha` de la venta. Las que salen entre las 19 y las 21 —la mayoría— nunca se vieron
afectadas; revisadas una por una en Odoo, están bien.

### Lo primero en la sesión nueva

1. **Subsanaciones:** S02599 y S01845 esperan corrección a mano. Es lo más pesado que queda sin
   automatizar (§ C).
2. **El aviso del certificado del CPAU miente un poco:** dice "con esto el trámite queda listo para
   presentar" sin mirar el resto del legajo. El 21/09 JS leyó eso para Triunvirato y esperó una
   presentación que no salía, porque faltaba la póliza. Conviene que el texto mire si falta algo.
3. **Mandar la carátula al cliente y a la vendedora cuando aparece el número** (pedido de JS,
   17/09). `enviarMail` todavía no manda adjuntos (nodemailer sí, es agregar el campo) y el webhook
   de Slack **no puede subir archivos**: ahí va un link. Falta decidir si ese mail sale directo al
   cliente o a la vendedora para que lo reenvíe.
4. Siguen en pie los pendientes de § "17/09" y de § "Noche 16/09".

---

## 17/09 — primera encomienda cerrada sola (S01826, Nahuel Huapi 5100)

**El cierre automático de la encomienda funcionó de punta a punta con un caso real.** No fue
S02086 como estaba previsto: Tamara tocó "Armar la encomienda ahora" en **S01826** a las 9:24
(tarea **51**, pedida por tam@). Sin que nadie tocara el CPAU:

| Hora | Etapa | Detalle |
| --- | --- | --- |
| 9:25:28 | Resumen OK | 100 m², NAHUEL HUAPI 5082–5100 (pantalla de 25 ml) |
| 9:25:40 | Finalizada | R.Nro **00329522249** |
| 9:25:52 | Firmada | registro bajado del Histórico y firmado (JS y Hougassian) |
| 9:26:38 | Pagada | **operación 292177**, autorización 008017. Pantalla de Decidir (`live.decidir.com/forms/Transaccion`): *"¡Su operación fue realizada con éxito!"* |
| 9:27:00 | Cargada | Plataforma: *"Su tramite fue informado con exito. ¿Desea cargar otro tramite para el mismo Profesional? Si No"* (diálogo "ATENCION" dentro de la página) |
| 9:44 | Visada | el CPAU le manda a Hougassian "Certificado de Encomienda Profesional" desde atencion@cpau.org |
| 10:05 / 10:13 | Reenvío | Hougassian lo reenvía a rr@ y después a permisos-andamio@ (**a mano** desde Outlook, "RV: Encomienda") |
| 11:29:47 | Certificado | `2897802.pdf` (RETP 2897802), 6 hojas: registro ×3, certificación ×2, comprobante ("EVHA Reg.Habilit. Hasta 120 · Enc Nº:2933/329522249 · 50000.00") |

Los avisos "pagada", "cargada" y "certificado recibido" salieron a `#permisos-de-andamio-`.

**Lo que se aprendió:**
- **El reenvío de Hougassian cayó en Spam** de permisos-andamio@ y quedó ahí de 10:13 a ~11:25, hasta
  que alguien lo movió a Recibidos. Por eso el certificado y el aviso llegaron 1 h 16 tarde.
  **Arreglo (`643d2b0`):** el robot busca en todo el correo ("Todos", incluye lo archivado) y en Spam;
  si lo encuentra en Spam, el aviso lo dice. **Pendiente de JS:** filtro de Gmail en
  permisos-andamio@ para `edyhougassian@hotmail.com` → "Nunca enviarlo a Spam". No se sabe si
  Hougassian armó una regla o reenvía a mano (el de hoy fue a mano, reenvío de un reenvío).
- **Con el código del 16/09 a la noche el robot habría frenado después de pagar:** no reconocía
  "realizada con éxito" (buscaba "exitos" sin tilde). Se corrigió a la mañana, antes de la corrida
  (`643d2b0`): "éxito" cuenta como aprobado; si la pantalla dice aprobado y rechazado a la vez es
  dudoso y frena **sin** liberar la traba del pago (un rechazo la libera y "Reanudar" vuelve a
  cobrar); el comprobante se guarda en el bucket antes de decidir.
- **Plataforma:** la carga ya no se da por hecha si la pantalla trae un error ("el número
  ingresado no existe" también decía "ingresad"). El POST a `/grabar` es un formulario común, no
  AJAX; las validaciones del navegador salen en el diálogo "ATENCION" ("Regrese haciendo click en
  volver…").
- El CPAU visó en 17 minutos (9:27 → 9:44), en horario de oficina.

**Estado de S01826:** encomienda `ok` (subida por `robot`), pero **no se presenta todavía**: la póliza
está pedida a Segucom desde las 9:13. El informe técnico y el croquis se generaron a mano a las 9:14,
con el acta todavía observada; el acta quedó ok a las 13:14 (§ siguiente).

### Actas de asamblea rechazadas estando vigentes (17/09, mediodía)

- **Tucumán 969 (S02516)** (asamblea del 04/11/2025 que ratifica a Staino SA) y **Nahuel Huapi 5100
  (S01826)** (asamblea del 07/11/2025, mandato de Abálsamo del 01/11/2025 al 31/03/2027) quedaron
  "no vigente" en el portal y a los dos clientes les salió el mail de corrección (Tucumán dos veces).
  La IA decidía la vigencia sola y le erraba: con el mismo PDF dio vencida y vigente.
- **Arreglo:** la IA lee las fechas y el código calcula; si el acta fija un final, vale ese plazo
  aunque pase el año (JS). Detalle en el diseño, § "Noche 16/09 — revisión con IA…".
- Las dos actas se volvieron a revisar desde la Mac con el código nuevo y quedaron **ok**. A los
  clientes no les llegó ningún aviso de que ya está bien: avisarles (vendedor).
- **S01826 queda con el legajo completo;** falta sólo la póliza de Segucom para presentarse.

### El libro de actas que no entraba en la revisión (17/09, tarde)

- El cliente de **Av. Córdoba 950 (S02202)** subió el libro de actas completo (32,8 MB, 92 hojas) y la
  API lo rechazó por tamaño: el documento quedó "cargado" y nadie se enteró hasta mirar la ficha.
- La revisé a mano: la asamblea del 17/12/2025, en la última hoja, renueva por un año a Mario Alberto
  Lopez (RPA 5308), que es el administrador cargado. **Quedó ok** (JS: dejarla pasar), con el detalle
  en el historial. Ese trámite tiene todo salvo la póliza.
- **Arreglo:** tope de 20 MB al subir, avisado en el portal y en la revisión, con un motivo distinto
  según el documento (§ "Noche 16/09 — revisión con IA…" del diseño).

### Lo primero en la sesión nueva

1. **S02086 (Gascón 21): sigue sin encomienda.** Tocar "Armar la encomienda ahora" en horario de
   oficina (datos: pantalla 21 ml → 84 m², frente GASCON 21–35, consorcio CUIT 30711216258). Sigue
   esperando el endoso de la póliza.
2. **S01826:** el acta ya quedó ok (ver arriba); falta la póliza de Segucom y con eso se presenta
   sola (de 19 a 7).
3. **S02465 (Salguero 359):** la póliza quedó lista a las 11:22 y hay una `tad_presentar`
   (tarea 52) programada para las 19:00.
4. Filtro anti-Spam en permisos-andamio@ (JS).

---

## Noche 16/09 — saldo de Claude, correcciones automáticas y horario de TAD

### Lo primero mañana

1. **S02086 (Gascón 21): primera corrida real del cierre automático de la encomienda.** Antes:
   confirmar que Hougassian armó la regla de reenvío a `permisos-andamio@` (se le mandó el
   instructivo el 16/09). Después, en horario de oficina, tocar **"Armar la encomienda ahora"** y
   seguirla (§ "Cierre automático de la encomienda" abajo). S02086 además **espera el endoso de
   la póliza** ("Pedir endoso a Segucom", sigue con botón): sin eso no se presenta aunque llegue el
   certificado.
2. **S01826 (Nahuel Huapi 5100): esperar el acta de renovación del administrador.** Se le pidió al
   cliente por mail a las 22:20 (ver abajo). Cuando la suba se revisa sola; si queda ok, el legajo
   se completa y se generan informe técnico y croquis.
3. **Ver pasar solos, con un caso real**, el mail de corrección y el aviso a Slack de un documento
   observado, y una presentación programada a las 19:00. Hasta ahora sólo se probó el cálculo.
4. Siguen en pie los pendientes de § "Estado 16/09 19:00" y el cierre de la encomienda del CPAU.

### Cierre automático de la encomienda del CPAU (construido 16/09 a la noche)

**Decisión de JS:** tocar "Armar la encomienda" hace todo sin frenar. Código: `robot/cpau-cierre.mjs`
(piezas) y `continuarCierre` en `robot/cpau-encomienda.mjs` (etapas en `resultado.cierre.etapa`:
`finalizada → firmada → pagada → cargada → certificado`). `pedirEncomienda` manda `finalizar: true`.

- **Registro sin firmas:** Histórico → botón "ver" de la fila, **apenas se finaliza** (después el
  CPAU lo muestra procesado). Controla R.Nro, CUIT del propietario y 3 hojas.
- **Firmas:** JS (comitente) y Hougassian "Firma 01" (matriculado) con pdf-lib en las 3 hojas; la
  columna "Firma CPAU" nunca se toca. **JS propuso agregar el sello del CPAU nosotros: se descartó**
  (falsificar la validación del Consejo); el PDF sellado llega por mail.
- **Pago:** tienda → Comprar Ahora → Finalizar Compra → Visa Crédito → Procesar Pago → Decidir con la
  tarjeta de `robot/.env.robot` (`CPAU_TARJETA_*`, cargada el 16/09). Controla `MONTO=5000000` y
  comercio `00050711`; el n° de operación sale del POST a Decidir. **Antes de "Aceptar" anota
  `pago.intentado_at`**: si no queda confirmado, no se repite nunca solo. Sin capturas con la
  tarjeta a la vista (se suben al bucket). Comprobante = PDF de la pantalla final.
- **Plataforma** (mapeada completa del HTML): `#matricula` 12658, `#dni` 11816203, `#tyc`,
  `#validarPaso1` (POST `/Check/`) → `#tipoEnco`=`HE`, `#nroForm`=R.Nro sin ceros, `#enco` → `#tipopago`=
  `PAGO`, `#pagoseguro`=operación, `#comprobante` → `#submit_data` (POST `/grabar`). PDF ≤ 3 MB. Misma
  traba que el pago (`plataforma.intentado_at`).
- **Certificado** (**desde noviembre el CPAU manda sólo el certificado de 1 hoja: ver § "10/11"**):
  el CPAU se lo manda a Hougassian; él lo reenvía a **permisos-andamio@** (IMAP, clave
  de aplicación en `robot/.env.robot`). La tarea queda `pendiente` y se revisa cada 15 min (hasta 5
  días). Toma el PDF que trae "Número de Registro <R.Nro>" + "CERTIFICA QUE", lo sube como
  `encomienda_cpau` ok (subido_por `robot`) y avisa. El cron del latido ahora también corre
  `barridoPresentaciones`, así que la presentación sale sola.
- **Errores:** antes de pagar o cargar se reintenta solo 3 veces (10 min). `CierreFrenado` (pago o
  carga intentados sin confirmar, pago rechazado, PDF incompleto) → error + aviso alto. En la ficha:
  etapas del cierre y botón **"Reanudar el cierre"** (acción `reanudar`). **No se puede "Volver a
  armar" ni "Descartar" una encomienda finalizada** (sería otra encomienda y otro pago).
- **Probado sin pagar ni enviar:** firma sobre el registro de S02128 (bien ubicada); Plataforma
  completa hasta antes de "Enviar"; pago hasta el formulario de Decidir completo sin "Aceptar"
  (operación 292168 quedó sin pagar, como la 292118 del mapeo); mail: búsqueda y chequeos con el
  PDF de S02128; **tramo final de punta a punta con el worker** (tarea de prueba 50 en "cargada":
  esperó, encontró el mail, subió el certificado y quedó `ok`; todo borrado después).
- **Sin ver todavía (primera corrida real):** la pantalla después de "Aceptar" (se reconoce por
  "aprobad…", "rechazad…"; si no dice nada claro, frena) y la de después de "Enviar" en la Plataforma
  (idem). Mirar las capturas `k..` de la tarea.
- **Presentación automática prendida** (`pvp_config.supervision.presentacion_automatica = true`, 16/09
  23:20). Al prenderla no había ningún trámite listo.
- Pruebas manuales: `robot/probar-cpau-cierre.mjs firma|plataforma|pago|mail` (ninguna paga ni envía).

**Seguridad:** la tarjeta y las dos claves de aplicación de la casilla se pasaron por el chat. La
primera clave quedó creada en otra cuenta (probablemente js@): borrarla. Cambiar la de
permisos-andamio@ cuando se pueda.

### La API de Claude se quedó sin saldo (12:32 → 22:00)

- Desde las 12:32 **todas las revisiones con IA fallaron** con `400 credit balance is too low`.
  Quedaron 7 documentos del portal en "cargado": S02086 (DNI del administrador y constancia de
  CUIT) y S01826 (constancia de CUIT, DNI del administrador, reglamento, acta de asamblea y aviso
  de obra). **El cliente vio el JSON de la API en inglés** en el portal y nadie se enteró.
- JS cargó saldo en https://console.anthropic.com/settings/billing (conviene la recarga
  automática). La clave de `.env.local` es de la misma cuenta.
- Se volvieron a revisar los 7 desde la Mac: 6 ok y el acta de S01826 observada.
- **Arreglo (`2db08a9`, `falla-ia.ts`):** quien sube el archivo (cliente o Segucom) ve sólo "No se
  pudo revisar automáticamente. Lo revisa una persona de ABA."; el error va al historial. Si la
  falla es de la cuenta (sin saldo, clave rechazada, límite de uso o API caída), sale **un aviso
  por día y por tipo** a `#permisos-de-andamio-` con qué hacer. Probado con la API real sin saldo.

### Mail automático al cliente cuando un documento queda observado

- **Pedido de JS:** que sea automático, directo al cliente y también en modo supervisado, y que lo
  que suban mal se avise por Slack.
- **Cómo quedó (`d206fa1`, `539c11b`, `1656dce`):**
  - Cuando la revisión observa un documento del portal, `pedirCorreccionAlCliente` le escribe al
    cliente con el documento, el motivo y el link del portal ("Reemplazar"). Copia a gestor y
    vendedor; respuestas al vendedor. Una vez por versión del documento (evento `link_cliente`
    con `documento_id` y `version`).
  - Aviso a Slack "Documento observado — <dirección>" con el motivo y si el mail salió
    (prioridad media) o no (alta, con el motivo: mail vacío o mal escrito).
  - Póliza de Segucom observada: aviso "Póliza observada — <dirección>". A Gonzalo no le sale
    nada automático (lo manda una persona, como siempre).
  - Botón **"Pedir corrección"** en los observados del legajo, sólo para **reenviar**; relee de
    Odoo el mail del cliente antes de mandar.
- **Vigencia del acta de asamblea con la Ley 941:** en la Ciudad el mandato del administrador dura
  un año y lo renueva la asamblea (art. 13, texto de la Ley 5932). Está en el criterio de la
  revisión y en el motivo que ve el cliente. Antes la IA decidía la vigencia sin regla.
- **S01826:**
  - El acta es de la asamblea del 13/09/2024 (designa a Matías Abálsamo desde esa fecha, sin plazo;
    el reglamento, art. 13, tampoco fija plazo), así que venció el 13/09/2025.
  - El mail del cliente estaba mal en Odoo (`@gmai.com`): se corrigió a
    `consorciosmanhuapi5100@gmail.com` en el contacto 7948 y en el trámite.
  - El pedido de corrección salió a las 22:20 con el botón (copia am@ y tam@).
- **Mandar mails desde la Mac no se puede:** `PERMISOS_MAIL_CLAVE` es variable protegida en
  Vercel y `vercel env pull` la trae vacía. Lo que tenga que mandar mail se dispara desde la app.

### Horario de presentación en TAD: de 19 a 7

- **Decisión de JS (`b5eba2a`):** a la tarde TAD falla seguido (15/09: 12 fallas de 14:10 a 18:52 y
  presentado 19:09; 16/09: 8 fallas de 12:31 a 14:27 y presentado 18:57). Son pocos datos y
  mezclados con arreglos del robot: **revisar el horario hacia el 30/09** con las horas de
  `tomada_at` y el resultado de cada `tad_presentar`.
- **Cómo quedó:**
  - Pedida fuera de horario (botón o automática), la tarea queda `pendiente` con
    `reintentar_desde` = 19:00 de ese día (`horario.ts`). La ficha dice "Programada" con
    **"Presentar ya"** (pide confirmación) y **"No presentar"**.
  - Los reintentos del robot por TAD caído siguen cada 30 min, pero dentro del horario
    (`dentroDelHorario` en `robot/tad-presentar.mjs`, duplicado a propósito).
  - Las pruebas (sólo formulario) no esperan. De 7 a 19 no se presenta: de la mañana no hay datos.
- El robot quedó reinstalado a las 22:16 con este código.

### Commits de la noche del 16/09

| Commit | Qué hace |
| --- | --- |
| `15a2b60` | Handoff al 16/09 19:00 |
| `2db08a9` | Sin saldo en Claude: el cliente no ve el error técnico y se avisa al canal |
| `d206fa1` | Mail al cliente cuando un documento queda observado; vigencia del acta con la Ley 941 |
| `539c11b` | Botón "Pedir corrección" para reenviar |
| `1656dce` | Aviso a Slack de documento o póliza observados |
| `b5eba2a` | Presentaciones en TAD de 19 a 7; fuera de horario quedan programadas |
| `c3ac518` + `93b9522` | Certificado del CPAU: une encomienda y certificación y exige registro + certificación |
| `13dc88a` | Script para cargar la tarjeta y mapeo del Histórico visado |
| `b97eb83` | Cierre automático de la encomienda: finaliza, firma, paga, carga y toma el certificado del mail |

---

## Estado 16/09 19:00 — S02128 presentado: EX-2026-41877012

**S02128 (Av. Corrientes 2810 esq. Pueyrredon) quedó presentado en TAD con número en el acto.**
Tarea **49**, borrador 13004673: a las 18:53 armó el borrador, en 2 minutos adjuntó los 11
casilleros (el estatuto de 57 páginas entró en 22 s), llenó el formulario (Balvanera, Comuna 3,
SMP 013-098-001A; corrigió por ZK 8 campos que el formulario no había registrado) y a las 18:57:03
confirmó: **EX-2026-41877012- -GCABA-SSGOU**. A las 18:57:12 escribió Odoo (S02128 presentado el
2026-09-16) y salió el aviso "Presentado en TAD" a `#permisos-de-andamio-`. El trámite quedó
`presentado` con el expediente vinculado por `numero`.

Se presentó **sin la administradora como coasegurada** en la póliza (quedaba la advertencia
`coasegurado_administrador`). Si el GCBA lo observa, entra por Subsanación.

**Costó toda la tarde. Lo que pasó, en orden:**
1. **12:31, 13:06, 13:11 y 13:35 — TAD cerraba la sesión apenas empezaba la presentación.** El
   robot caía en el login de miBA; a las 13:11 y 13:35, aunque al recargar la página dijera
   "Representando a:". La
   única que pasó el inicio (13:18) venía de un login recién hecho. **Arreglo (`70742f9`):** cada
   presentación cierra el navegador, abre uno nuevo y hace login completo. Y si TAD lo saca al
   login en el medio, es `TadNoCarga` y se reintenta sola desde el borrador. Desde entonces no
   volvió a pasar.
2. **13:24 — el estatuto (reglamento del consorcio, 9,9 MB) no quedó en el casillero** del
   borrador 12998722: TAD no contestó `personaDocumento/save`. **Arreglo (`9242a87`):** el robot
   comprime con **Ghostscript** todo PDF de más de 4 MB (`/ebook` y, si no alcanza, `/screen`, sin
   rotar y con la misma cantidad de páginas): quedó en 3,9 MB. **Ghostscript quedó instalado con
   Homebrew en la Mac mini** (como qpdf: si el robot se muda, instalarlo).
3. **13:44 y 13:48 — "Seguir desde el borrador" no abrió 12998722** (la lista de documentos no
   cargaba). Se frenó la tarea 46, se borró el borrador desde la Mac mini y se empezó de cero.
4. **14:03–14:11 — borrador nuevo 12999516:** 7 adjuntos bien y **el estatuto comprimido tampoco
   tuvo respuesta en 5 minutos**. Se descartó que fuera el peso (el de S02466 tenía 5 MB y 21
   páginas y entró). **Cambio (`c3ac552`):** la espera sube a 10 min y el motivo dice si el pedido
   salió, si el navegador lo cortó o si TAD no contestó.
5. **14:28–14:44 — "Seguir desde el borrador" tampoco abrió 12999516** (3 intentos). El tercero
   frenó con un clic tapado por el "Cargando..." de TAD (`divLoading`), que no se toma como TAD
   lento: la tarea 48 quedó en `error` sin reintento. A esa hora también falló una vuelta de
   lectura por lo mismo.
6. **18:50 — se borró 12999516, se descartó en la app y se pidió de cero** (tarea 49, a pedido de
   JS, todo desde la Mac mini). Entró todo de una.

**Conclusiones (detalle en el diseño, § "Presentación automática — 16/09"):**
- **Un adjunto que queda colgado rompe el borrador para siempre** (ya no es sospecha: 12998722 y
  12999516). "Seguir desde el borrador" no sirve: hay que borrarlo y empezar de cero.
- **TAD a la tarde no procesaba el estatuto; a la noche sí, en 22 s.** No eran las 57 páginas.
  Si un documento pesado se cuelga de día, conviene reintentar a la noche con borrador nuevo
  antes que gastar borradores a la tarde.
- **Borrar un borrador real desde acá:** frenar el robot, `node --env-file=robot/.env.robot
  robot/borrar-tad-borrador.mjs <id>` (la traba sólo deja pasar el DELETE de ese id), marcar
  `resultado.borrador_descartado` en la tarea que lo dejó y reinstalar el robot. Se hizo con
  12998722 (13:55) y 12999516 (18:48).

**Números sueltos en GDE que dejaron los dos borradores borrados:**
- de 12998722: IF-2026-41795544, IF-2026-41795589, IF-2026-41795724, IF-2026-41795817,
  RE-2026-41795950, IF-2026-41795973 y RE-2026-41796000;
- de 12999516: IF-2026-41809878, IF-2026-41809960, IF-2026-41810095, IF-2026-41810164,
  RE-2026-41810264, IF-2026-41810287 y RE-2026-41810322.

Los de la presentación (13004673) van de IF-2026-41876699 a IF-2026-41876871.

**Pendientes nuevos del robot de TAD:**
- **Clic tapado por `divLoading`** ("… intercepts pointer events"): tratarlo como `TadNoCarga`
  para que la presentación se reintente sola (tarea 48).
- **Adjunto colgado:** hoy frena con `Trabado` y el botón ofrece "Seguir desde el borrador", que
  ya se sabe que no abre. Evaluar que la ficha proponga directamente borrar y empezar de cero
  (o que el robot lo reintente de noche).
- El arreglo de `fea6fd0` (recargar para verificar la sesión) quedó reemplazado por `70742f9`.

---

## Estado 16/09 11:30 — S02466 con expediente: el circuito salió entero solo

**Lo grande del día: se presentó el primer permiso entero sin que nadie tocara TAD.** El robot
armó el borrador 12989635, adjuntó los 11 casilleros, llenó y guardó el formulario y tocó
"Confirmar trámite" a las 19:09. TAD contestó *"Generación de trámite pendiente · Número de
expediente en espera · Tenemos problemas para generar el expediente electrónico de tu trámite…
podrás visualizarlo en Trámites en curso"* (captura `39-03-confirmar-1.png`). O sea: la
presentación entró y **falta que el GCBA le asigne el número**.

**El número apareció a la madrugada y se vinculó solo.** A las 00:08:08 el robot leyó el
expediente nuevo en "En curso" y lo cruzó con la presentación por la parcela (11-63-21A):
**EX-2026-41680986- -GCABA-SSGOU**, en INICIACION, creado el 15/09. A las 00:08:14 escribió en
Odoo `x_tramite_estado = presentado`, `x_expediente_nro` y `x_expediente_fecha = 2026-09-15`
(verificado contra Odoo, sin `odoo_error`), y a las 00:08:15 salieron los avisos al canal. La
tarea **39** quedó `ok` con `etapa: presentado` y el trámite con su `expediente_id`.

**Así que el circuito completo funcionó sin que nadie tocara TAD:** encomienda, legajo,
presentación, expediente y Odoo. `vincularPresentaciones` se vio funcionando con un caso real.

### Lo primero en la sesión nueva

1. **Seguir los expedientes EX-2026-41680986 (S02466) y EX-2026-41877012 (S02128).** Ahora
   manda el GCBA: el robot mira cada 30 min y avisa cuando pasen a **Subsanación** (hay que
   corregir, ver § C) o a **Tramitación** (salió el permiso). Nada que hacer hasta entonces.
2. **S02465 (Salguero 359): falta sólo el CPAU** (trámite `abierto` al 16/09 19:00). Tiene el
   Registro Web 00329521985 y espera que se firme, pague y cargue la encomienda en
   tramites.cpau.org y se suba el certificado visado en la ficha. Con eso se presenta.
   - **S02128** ya está presentado (§ "Estado 16/09 19:00"). Era una venta de julio habilitada
     como excepción (`VENTAS_A_INICIAR_ADEMAS` en `portal.ts`), Registro Web 00329522116, primer
     trámite real con administradora coasegurada (Patricia Beatriz Saggese, CUIT 27066992220),
     que la póliza no traía: se presentó con esa advertencia.
3. **Terminar la automatización del cierre de la encomienda del CPAU** (ver la sección que
   sigue). Cuando esté, las próximas encomiendas se cierran con el robot en vez de a mano.
4. **Pendientes nuevos del robot de TAD** (§ "Estado 16/09 19:00"): el clic tapado por
   `divLoading` y qué ofrecer cuando un adjunto queda colgado.

## Cierre de la encomienda del CPAU — mapeo (16/09; construido a la noche, ver § "Noche 16/09")

**Objetivo (JS, 16/09):** que el robot haga solo lo que hoy se hace a mano después de
"Finalizar" en el RETP: bajar la encomienda, firmarla, **pagarla** y cargarla en la Plataforma
del CPAU, **sin botón de aprobación**, pago incluido. Siempre es el producto de $50.000.

**Decisiones de JS:**
- Las cuentas de perfil.cpau.org y tramites.cpau.org son **las mismas del RETP** (`CPAU_USUARIO` /
  `CPAU_CLAVE`, la cuenta de Hougassian).
- Firmas: **"Firma JS"** para el comitente y **"Firma 01"** (Hougassian) para el matriculado.
  Están en el bucket: `plantillas/comun/firma-js.png` y `firma-hougassian-encomienda.png`. La
  `firma-hougassian.png` de siempre sigue para el informe técnico.
- La tarjeta la carga JS en `robot/.env.robot`. Los 9 campos están vacíos, cada uno con su
  formato en el comentario de arriba (titular, número, vencimiento MMAA, código, mail, DNI,
  calle, número de puerta, nacimiento DDMMAAAA). Sin comillas y sin comentarios en la línea.

**Ya mapeado** (detalle técnico en el diseño, § "Cierre de la encomienda — mapeo 16/09"):
1. **Bajar la encomienda sin firmas:** del Histórico del RETP, botón de la ventana ("Show") de la
   fila → registro de 3 hojas. El CPAU le pega HTML detrás del PDF: se corta en el último `%%EOF`.
2. **Firmar:** posiciones medidas en las 3 hojas y **probado** con el registro de S02128 (en una
   copia local, no se cargó nada).
3. **Pagar:** producto 51 → Comprar Ahora → carrito → Finalizar Compra → checkout (Visa Crédito ya
   elegida) → Procesar Pago → formulario de Decidir (SPS). Sin código por SMS ni app del banco a la
   vista. **Queda sin ver lo que pasa después de "Aceptar"** (resultado y comprobante): sólo se
   ve con un pago real.
4. **Plataforma:** no tiene login. Paso 1 = matrícula + DNI del matriculado + aceptar la
   declaración jurada. **Pasos 2 y 3 sin mapear.**

**Lo que falta, en orden:**
1. **Parte 2 — mapear los pasos 2 y 3 de la Plataforma** hasta antes de "Enviar" (instructivo:
   Habilitación de Est. Trans. + n° de encomienda + PDF firmado → Siguiente → Pago electrónico +
   n° de comprobante + PDF del comprobante → Enviar).
2. **Parte 3 — construir el robot** que encadene todo después de Finalizar. El registro sin
   firmas se baja **apenas se finaliza**: después de que el CPAU lo procesa, el mismo "Show" lo
   muestra distinto (ver "El propietario" abajo).
3. **Primera corrida real** (con la tarjeta cargada): ver la pantalla después de "Aceptar", de
   dónde sale el comprobante y el número que pide la Plataforma.
4. **Seguir el visado:** lo que va a TAD como "Certificado de Encomienda Profesional" son **5
   hojas en un PDF**: el registro firmado y sellado por el CPAU (3 hojas), la certificación ("EL
   CONSEJO PROFESIONAL … CERTIFICA QUE", con QR) y el comprobante de pago de $50.000. Según JS
   (16/09), **la certificación aparece apenas se carga todo en la Plataforma y la encomienda final
   30-40 minutos después**, y hay que unir los dos PDF. Hoy se bajan a mano y se suben en la ficha
   ("1. Encomienda" + "2. Certificación", la app los une: `c3ac518`). Falta ver de qué pantalla
   salen para que el robot los baje solo.

**Cosas a tener en cuenta:**
- **El propietario: falsa alarma (revisado el 16/09 a la noche).** Los PDF que se subieron a TAD
  de S02465 y S02128, hechos por el robot, dicen "CUIT/CUIL" y el CUIT del consorcio, igual que
  Guido 1923 y los de Tamara del 01/09 (Uruguay 1275, Córdoba 2914, Anchorena 1170); todos con
  "Usuario Reg/Ins/Upd NA hougassian hougassian". Lo que decía "Documento Único 36684541" (el DNI
  de JS) era el registro de S02128 **bajado del Histórico después de que el CPAU lo procesó**
  (usuario "cristian cristian cristian", con n° de encomienda): el CPAU lo muestra así, pero no es
  lo que se presenta. No hay nada que arreglar en el robot.
- **Quedó una intención de pago sin pagar** en la cuenta de Hougassian (operación 292118), del
  mapeo. Autorizado por JS; no genera cargos.
- **Seguridad:** el PDF "INSTRUCTIVO ENCOMIENDA (pendiente de revisión)" en Descargas de la Mac
  mini tiene en texto plano la clave del CPAU y los datos completos de la tarjeta, código incluido.
  Recomendado: borrarlo, cambiar la clave del CPAU y evaluar una tarjeta virtual para el robot.
- Scripts de mapeo (sólo lectura o sin pagar): `robot/mapear-cpau-cierre.mjs` (Histórico, tienda
  y Plataforma) y `robot/mapear-cpau-compra.mjs` (compra hasta el formulario de Decidir).
  Capturas en `robot/capturas/cpau-cierre/` y `cpau-compra/`, ignoradas por git.

### Lo que se aprendió a la tarde-noche (15/09, implementado salvo lo marcado)

- **"Volver a presentar" que no crea la tarea:** la ruta corta a los 60 s (504) cuando USIG no
  responde (`normalizar`, 3 × 20 s). No quedan ni tarea ni evento: volver a tocarlo.
  *Pendiente:* usar la obra de la presentación anterior si USIG falla.
- **Abrir TAD en el navegador corta la sesión del robot**, aunque se cierre enseguida.
  `sesionViva` mira la página sin recargar, y el robot cae en el login de miBA (tarea 36).
  *Resuelto el 16/09 (`70742f9`):* cada presentación entra con navegador nuevo y login completo,
  y un login a mitad de camino se reintenta solo.
- **TAD rechaza algunos PDF con firma digital:** "No pudimos adjuntar tu documento. El archivo
  se encuentra previamente firmado o con espacios de firma". Pasó con el acta de asamblea
  (certificación digital del Colegio de Escribanos); el aviso de obra, firmado en GDE, entra.
  El robot aplana con `qpdf` todo PDF con `/ByteRange` menos el aviso de obra antes de subirlo.
  Si igual lo rechazan, elige la copia aplanada en la misma ventana.
- **No cerrar la ventana de Adjuntar:** abre "¿Abandonar el proceso de carga de
  documentación?" y tapa la página (tarea 38).
- **Sospecha confirmada:** un borrador con un adjunto rechazado o a medias no carga sus
  documentos al reabrirlo (12988373, 12989045). Con uno así, empezar de cero.
- **Borradores descartados a la noche:** 12989045 y 12989495, borrados a mano por JS.
- **Números sueltos en GDE:**
  - de 12989045: IF-2026-41668406, IF-2026-41668420, IF-2026-41668449, IF-2026-41668463,
    RE-2026-41668490, IF-2026-41668495, RE-2026-41668501 e IF-2026-41668540;
  - de 12989495: IF-2026-41670550, IF-2026-41670556, IF-2026-41670573, IF-2026-41670581,
    RE-2026-41670589, IF-2026-41670593, RE-2026-41670594 e IF-2026-41670612.
- Los de la presentación (12989635) van de IF-2026-41671148 a IF-2026-41671261.

### Cambios pedidos por JS a la noche (15/09)

- **Avisos del módulo a `#permisos-de-andamio-`** (ya no a #syh): los tres tipos (`permiso_novedad`,
  `permiso_robot` y `permiso_endoso`), desde la app y desde el robot, con `SLACK_WEBHOOK_PERMISOS`
  (en `.env.local` y en Vercel). Sin esa variable vuelven a #syh.
- **Administrador del consorcio como coasegurado:** el cliente lo carga en el primer paso del
  portal, junto con el consorcio, y sale en el pedido a Gonzalo. Si la póliza no lo trae, es una
  advertencia. Sólo obras nuevas. Detalle en el diseño, § Póliza.
- **El cliente puede leer el acta y la nota antes de firmar** ("Leer el Acta de compromiso" /
  "Leer la Nota": el PDF sin firma, marcado como borrador) y abrir lo que ya subió o firmó con
  un link de 10 minutos.
- **Aviso si el robot deja de dar señales:** cron `/api/permisos-via-publica/latido` cada 30 min
  → `#permisos-de-andamio-`. Detalle en el diseño, § Fase 1c.
- **Pendiente en la Mac (lo hace JS):** inicio de sesión automático y encendido después de un
  corte de luz, cable de red, UPS chico y frenar las actualizaciones automáticas de macOS.

### Lo que se aprendió hoy de TAD (implementado; detalle en el diseño, § Presentación automática)

- **Orden de Tamara:**
  1. Adjuntar lo que aparece **sin tocar** Persona Jurídica ni "Datos del trámite".
  2. Persona Jurídica y sus 4 casilleros nuevos.
  3. "Datos del trámite" y Confirmar.
  
  En otro orden TAD falla. El robot arma cada tanda con lo que ve en pantalla.
- **El número del adjunto puede ser RE, no sólo IF:** el croquis y "Otra documentación" salieron
  RE. El robot acepta cualquier sigla menos EX.
- **TAD sube el archivo apenas se elige** y "Adjuntar" queda desactivado hasta que termina
  (máx. 20 MB). El robot espera hasta 3 min (commit `bed4c04`).
- **Cartel "No se pudo establecer comunicación con el servicio" = TAD caído, no borrador roto.**
  El robot guarda `resultado.tad_caido` y la ficha oculta "Empezar de cero".
- **TAD caído es común (Tamara):** si la presentación frena por TAD y no se tocó Confirmar,
  vuelve sola a la cola cada 30 min, hasta 16 veces (`pvp_tareas.reintentar_desde`, migración
  `20260915000008`, ya aplicada). En la ficha aparecen "Probar ahora" y "Dejar de reintentar".
- **Sospecha confirmada el 16/09** (12998722 y 12999516, § "Estado 16/09 19:00"): un borrador
  deja de cargar sus documentos (el robot espera 3 × 3 min y frena) cuando **una subida falla o
  queda a medias**:
  - **12984454:** póliza encriptada;
  - **12988373:** el robot se cortó con el reglamento todavía subiendo;
  - **12986313:** fue durante la caída de TAD.
  
  Si vuelve a pasar con subidas completas, la sospecha es falsa.
- **Borradores descartados hoy:** 12984454, 12986313 y 12988373. Todos borrados a mano por JS.
- **Números de documento que quedaron sueltos en GDE:**
  - IF-2026-41611319 (nota);
  - de 12988373: IF-2026-41662510, IF-2026-41662519, IF-2026-41662561, IF-2026-41662588,
    RE-2026-41662633, IF-2026-41663879 y RE-2026-41663885.

### Supabase cayó y se subió a Small

A las 16:35 todo el proyecto quedó Unhealthy: API, login, storage con 544 y timeouts del
pooler. La base era NANO y tenía el Disk IO agotado. JS reinició y subió el compute a **Small**
(~US$15/mes). **Si la app o el robot se cuelgan con `fetch failed` o timeouts, probar Supabase
con curl antes de buscar en el código.**

### Operar el robot (se hizo varias veces hoy)

- **Frenar:** `launchctl bootout gui/$(id -u)/ar.com.andamiosbuenosaires.robot-tad` y esperar a
  que no quede `worker-tad.mjs`. Si cortó una presentación, la tarea queda `tomada`: pasarla a
  `pendiente` para retomarla, o a `error` con `resultado.borrador` para poder descartarla desde
  la ficha. El log muestra "Target page, context or browser has been closed".
- **Reinstalar** después de tocar el robot: `bash robot/instalar-launchd.sh`, con 0 tareas
  `tomada`.
- **No abrir TAD en el navegador mientras el robot presenta:** es la misma cuenta. Para borrar
  un borrador, frenar antes el robot. El link es https://tad.buenosaires.gob.ar/tramitesadistancia/
- **Botones de la ficha:**
  - "Seguir desde el borrador";
  - "Empezar de cero": primero se borra el borrador en TAD;
  - "Volver a presentar";
  - durante un reintento, "Probar ahora" y "Dejar de reintentar";
  - con la presentación programada para las 19:00 (desde el 16/09), "Presentar ya" y "No
    presentar";
  - en un documento observado del legajo, "Pedir corrección" (reenvía el mail al cliente).

### Pendientes chicos que salieron hoy

- **Tarea `tomada` para siempre:** si se para el robot en medio de una presentación, la tarea
  queda así. Arreglarlo al arrancar el worker (devolver las tomadas viejas) o en el SIGTERM.
- **Salir ordenado de la ventana de Adjuntar** cuando el robot se frena ahí, si se confirma la
  sospecha de los borradores.
- **Bajar lo que el robot escribe en Supabase en cada vuelta.**
- **Rotar `PERMISOS_MAIL_CLAVE`:** se escribió en el chat el 15/09.
- **Mensaje engañoso del login (16/09 11:18):** miBA aceptó la clave, pero TAD quedó en blanco en
  `tramitesadistancia/?init=` y `entrar()` tiró "miBA no dejó entrar (sigue en el login)"
  (`robot/tad-comun.mjs:93-94`). La vuelta de las 11:30 entró bien. En una vuelta no importa,
  pero **en una presentación ese mensaje no se reintenta** (`frenarPresentacion`). Separar los dos
  casos: login rechazado (no reintentar, para no bloquear la cuenta) y TAD que no carga después
  del login (`TadNoCarga`, reintentar).
- **Regenerar `SLACK_WEBHOOK_PERMISOS`** (canal `#permisos-de-andamio-`): la URL se escribió en
  el chat el 15/09. Después de regenerarlo, cambiarlo en `.env.local` (lo usa el robot) y en
  Vercel, y reinstalar el robot.

**Commits de la tarde:**

| Commit | Qué hace |
| --- | --- |
| `c0c251f` | Empezar de cero |
| `4456577` | Aviso de TAD caído |
| `2639d71` | Reintento automático |
| `4a2adc2` | Orden de Tamara |
| `92c697d` | Números RE |
| `bed4c04` | Espera de la subida |

**Commits de la noche:**

| Commit | Qué hace |
| --- | --- |
| `9c2a445` | TAD rechaza el PDF con firma digital: se aplana y se vuelve a adjuntar |
| `3ab1e89` | Aplanar antes de subir y no cerrar la ventana de Adjuntar |
| `9f7f25f` | Presentación sin número de expediente, vinculada sola cuando aparece |
| `72bda5f` | Los avisos del módulo van a `#permisos-de-andamio-` |
| `2b8d5cb` | El administrador del consorcio, también coasegurado |
| `89314b3` | El cliente puede leer el acta y la nota antes de firmarlas |
| `1f2ef33` + `b9ed63a` | Aviso a Slack cuando el robot deja de dar señales (y su arreglo en el proxy) |
| `2e22de6` | El latido también avisa cuando el robot vuelve |

**Commits del 16/09:**

| Commit | Qué hace |
| --- | --- |
| `63f46c3` | Un solo aviso "Ya tiene número de expediente" cuando se vincula una presentación |
| `dc9ae8e` | S02128 aparece para iniciar aunque sea de julio (excepción puntual) |
| `5479fce` + `f279dbf` | Handoff de las 11:30 y mapeo del cierre de la encomienda del CPAU |
| `fea6fd0` | Verificar la sesión recargando antes de presentar (reemplazado por `70742f9`) |
| `9242a87` | Los PDF de más de 4 MB se comprimen con Ghostscript antes de adjuntar |
| `70742f9` | Cada presentación entra con sesión nueva; login a mitad de camino = reintento |
| `c3ac552` | El adjunto espera 10 min y el motivo dice si el pedido salió, se cortó o no hubo respuesta |

Todos publicados. El robot de la Mac quedó reinstalado con el código de `c3ac552` (el de
`dc9ae8e` es sólo de la app). Aparte, en main hay un commit de otra sesión que no es de este
módulo: `78df0bf`, perfil Comercial para las asistentes comerciales (con su migración).

---

## Objetivo

Que nadie haga a mano el permiso de uso de andamio en vía pública (GCBA/TAD + encomienda
CPAU) que hoy hace Tamara. Hougassian autorizó su firma; Jorge Riveros Zanetta sabe que el
robot usa su cuenta miBA. Los primeros ~10 trámites van **supervisados** (el robot deja todo
listo y una persona aprueba el último clic).

## El circuito y dónde está cada paso

| # | Paso | Estado |
| --- | --- | --- |
| 1 | Venta confirmada con `x_lleva_permiso = sí` → se abre el trámite | 🟡 con botón "Iniciar trámite" (automatismo de Odoo id 52 desactivado a propósito) |
| 2 | Link del portal al cliente (mail + copiar para WhatsApp) | ✅ |
| 3 | Cliente carga el dueño del lote → pedido de endoso a Segucom (portal, recordatorios, revisión con IA de la póliza) | ✅ |
| 4 | Cliente carga el legajo → revisión con IA; acta y nota firmadas en el portal | ✅ (falta plantilla de nota del dueño para inquilinos; faltan recordatorios al cliente) |
| 5 | Legajo completo → informe técnico y croquis generados solos | ✅ (sólo multidireccional) |
| 6 | Encomienda del CPAU | 🟡 el robot completa y frena en Confirmar; "Finalizar en el CPAU" desde la ficha. **Falta firma, pago, carga y certificado** |
| 7 | **Presentar en TAD** → EX → `presentado` en Odoo | ✅ **presentó sola la primera real (S02466, 15/09)**. Si TAD deja el número "en espera", el robot lo vincula cuando aparece (falta verlo pasar una vez) |
| 8 | Seguimiento diario de TAD (estados, motivo, permiso, Odoo) | ✅ |
| 9 | **Subsanación** (clasificar el motivo, corregir, subsanar en TAD) | ❌ sólo lee el motivo y avisa |
| 10 | Permiso emitido → al cliente | 🟡 se descarga y escribe Odoo; **no se le manda al cliente** |
| 11 | **Renovación** (vence − 30 días) | ❌ |

Último commit: `2e22de6` (el latido del robot también avisa cuando vuelve), publicado en Vercel
y el robot de la Mac reinstalado con ese código.

---

## Actualización 2026-09-15 (mediodía)

- **Presentación en TAD construida, automática** (§ A). Probada por la cola en modo prueba
  (llena y guarda el formulario, verifica la parcela, borra el borrador); hoy no llega ningún
  trámite real porque falta el certificado de la encomienda.
- **591 expedientes finalizados históricos** quedaron guardados como historial (decisión de
  JS) después de que el robot empezara a leer Finalizados entero. El robot no los sigue ni abre
  su detalle. Ver diseño § "Historial de finalizados y robustez del robot".
- **IF-2026-41508096-GCABA-SSGOU** quedó creado en GDE por la prueba de Adjuntar (PDF "PRUEBA —
  NO PRESENTAR"). No se vuelve a probar Adjuntar.
- **Cada vez que se para el robot en medio de una vuelta** el log muestra "Target page, context
  or browser has been closed": no es una falla, es la interrupción.

## Actualización 2026-09-15 (tarde) — modo supervisado

- **JS quiere probar con ventas reales.** Para las primeras ~2 semanas: el link va al
  **vendedor** (no al cliente), y el endoso, la encomienda y la presentación se disparan con
  botones de la ficha; la app avisa cuando están para hacerse. Interruptores en la bandeja
  ("Modo supervisado"). Todos los mails con copia al vendedor y al gestor; respuestas al vendedor.
- **Tarjeta del CPAU:** no hace falta todavía. En la primera encomienda real, firma/pago/carga
  se hacen a mano; el robot captura lo que aparece después de Finalizar. El certificado visado
  se sube en la ficha ("Certificado visado") y eso habilita la presentación.
- **Para la prueba:** avisar a Tamara qué venta es (que no mande el Google Form ni lo tramite en
  paralelo).

## Lo que falta, en detalle

### A. Presentar en TAD (lo más importante)

Hoy es lo único que obliga a que una persona haga el trámite.

**Lo que ya se sabe** (modulo § Fase 0 y § Carátula):
- Trámite *"Solicitud de permiso para la instalación de andamios en el espacio publico"*
  (organismo SSGOU, `idTipoTramite=324`). Se entra con miBA (`robot/tad-comun.mjs → entrar`)
  y se navega **siempre con el menú**.
- **Iniciar trámite** → modal "Seleccionar representación" → EMPRENDIMIENTOS Y ESTRUCTURAS
  S.A. → Confirmar → asistente de 3 pasos:
  1. *Datos del solicitante* (razón social, CUIT, mail de aviso, teléfono, apoderado) → Continuar.
  2. *Adjuntá documentación*: botón **Completar** de "Datos del trámite" + un **Adjuntar**
     por casillero.
  3. *Resumen* → **Confirmar trámite** → sale el EX.
- Lo que va en "Datos del trámite" (sale de la carátula de trámites presentados): carácter
  Representante Técnico · Andamio · Persona Jurídica · calle y altura, barrio, comuna,
  **sección / manzana / parcela**, CP · representante legal JS (apoderado) · contacto
  `tam@` · fechas desde hoy hasta +6 meses (`pvp_tramites.permiso_hasta`) · seguro:
  compañía y vencimiento (salen de la revisión de la póliza) · declaración jurada Sí.
- Casilleros y a qué documento del trámite va cada uno: modulo § 1 ("Mapeo a los casilleros
  de TAD") y § Fase 0 (lista con los nombres exactos). En consorcios: estatuto → Reglamento;
  designación de autoridades y poder → Acta de Asamblea; DNI del apoderado → administrador;
  Otra documentación → Acta de compromiso.
- Todo en PDF; la póliza no puede pedir contraseña (las de La Mercantil con `/Encrypt` pasan).

**Mapeado el 15/09 con borradores de prueba (decisión de JS), después borrados.** Todo en
`docs/permisos/modulo.md` § "Presentación en TAD — mapeo": borradores (llegar al
paso 1 crea uno; la solapa carga en ~18 s y permite borrar), paso 2 con el radio Persona
Física/Jurídica y los 12 casilleros, y el formulario "Datos del trámite" (iframe ZK, 53
campos con su `name`, opciones de cada desplegable, fechas dd/mm/aaaa, y **cómo cargar la
dirección para que Autocompletar llene comuna/barrio/SMP**). Los valores de ABA salen de la
carátula presentada de EX-2026-30158135. Lo único sin ver: "Guardar", los "Adjuntar" y el
Resumen/Confirmar.

**Construido el 15/09 — automática, sin aprobación (decisión de JS).** Ver
`docs/permisos/modulo.md` § "Presentación automática". Se dispara sola cuando el
trámite está listo; hoy no llega ninguno porque falta el certificado de la encomienda (B).
Lo único sin ver es la pantalla después de "Confirmar trámite": la muestra la primera real.
Adjuntar crea un IF oficial en GDE aunque sea borrador: **no probar Adjuntar**.

**Lo que se había planeado (queda como referencia):**
- Tarea `tad_presentar` en `pvp_tareas` (migración: agregar el tipo) con `esperando_aprobacion`
  antes de "Confirmar trámite". Robot nuevo `robot/tad-presentar.mjs`, lo toma `worker-tad.mjs`
  (usa la misma sesión de TAD o una propia: decidir; hoy la sesión queda abierta entre vueltas).
- Datos catastrales: USIG + EPOK ya dan SMP (`src/lib/permisos-via-publica/catastro.ts`).
  **Verificar** de dónde salen barrio, comuna y CP (EPOK `parcela` no los trae; probar USIG
  "datos útiles" con las coordenadas de `normalizar`).
- **"Listo para presentar"**: hoy no hay máquina de estados en `pvp_tramites.estado` (queda
  `abierto`). Regla del diseño: legajo del cliente ok + póliza ok + encomienda con
  certificado + informe + croquis. Disparar la tarea ahí.
- Al salir el EX: crear/vincular `pvp_expedientes` y `pvp_tramites.expediente_id`, vínculo
  con la venta como seguro (`odoo_vinculo_por = 'numero'`), y dejar que `sincronizarOdoo`
  escriba `presentado`.
- Ojo: **abrir el detalle de un expediente agrega una Constancia de Consulta**. El paso 2 de
  una subsanación ya muestra "Confirmar trámite": nunca tocar sin aprobación.

### B. Terminar la encomienda del CPAU

Construido hasta Finalizar (`robot/cpau-encomienda.mjs`, ficha, `encomienda.ts`). Falta lo
que viene después, que **sólo se ve con la primera encomienda real**:
1. **JS carga la tarjeta en `robot/.env.robot`** (nunca por el chat ni en el repo).
2. Primera encomienda real: tocar "Finalizar en el CPAU" mirando. El robot deja las capturas
   de después de Finalizar en el bucket (`tramites/<id>/cpau/<tarea>-f*.png`) y el texto en
   `pvp_tareas.resultado.texto_final`.
3. Con eso, automatizar (según el instructivo de Tamara): **firma** (hoy la pega con
   ilovepdf), **compra** "Encomienda de habilitación de cartel o estructuras transitorias"
   ($50.000, concepto "EVHA Reg.Habilit. Hasta 120", siempre igual), **carga en
   tramites.cpau.org** con n° de encomienda y comprobante, y **bajar el certificado visado**
   desde el Histórico (columna Certificado) como documento `encomienda_cpau` (PDF completo:
   registro ×3 + certificado + comprobante de pago).
- Para probar cambios sin gastar: `node --env-file=.env.local --env-file=robot/.env.robot robot/probar-encomienda.mjs`.
- Diferencia a mirar: el frente sale de las puertas del catastro (Trelles da 1084–1090; la
  presentada decía 1084–1088).

### C. Subsanaciones

Hoy el robot lee el motivo (`pvp_expedientes.motivo_subsanacion`) y avisa. Falta:
- **IA que clasifique el motivo** en acciones: póliza → volver a pedir el endoso solo
  (`motivoDePoliza` en `tipos.ts` ya lo detecta por palabras; la póliza exige coasegurado =
  titular Y no repetición a favor del GCBA, dos cosas distintas); croquis / informe →
  regenerar; documento del cliente → pedírselo en el portal con el motivo exacto.
- **Robot `tad_subsanar`**: Tareas pendientes → ícono `build` → asistente de 3 pasos; el
  paso 2 pide **sólo los casilleros observados** y ya muestra "Confirmar trámite".
  Supervisado.
- Expedientes viejos (anteriores al portal) no tienen legajo en la app: la ficha del
  expediente ya permite pedir endoso y subir PDF a mano; decidir si alcanza.

### D. Cierre y renovación

- **Permiso al cliente:** cuando el robot baja la RS del permiso (`pvp_expedientes.permiso_path`),
  mandarla por mail al cliente del trámite (`enviarMail` en `src/lib/mail.ts`; verificar si
  soporta adjunto o mandar link firmado) y cerrar el trámite.
- **Renovación:** `pvp_expedientes.permiso_vence` ya está. En el cron `/api/alertas/barrido`
  (L–V 8 h), a vence − 30 días corridos abrir la renovación. **Averiguar** si en TAD es el
  mismo trámite o uno distinto, y qué documentos se repiten (póliza con vigencia nueva seguro).
- Vigencia otorgada puede ser menor a la pedida: usar siempre la del PDF.

### E. Cosas chicas

- **Apertura sola:** reactivar el automatismo de Odoo "AndamiosOS permisos de venta" (id 52)
  corriendo `scripts/odoo-webhook-ventas-permiso.mjs` sin `--desactivar`. JS lo dejó manual
  "por las dudas"; decidir cuándo.
- **Recordatorios al cliente** si no carga el legajo (cadencia a definir; mismo cron).
- **Nota del dueño para inquilinos:** redactar la plantilla (en el Drive sólo hay una de YPF
  Gas de 2021).
- **Interruptor de supervisión** en Configuración (encomienda y presentación) para después
  de ~10 trámites bien.
- **"Probar el circuito" de punta a punta** con JS: la prueba ya llega hasta Confirmar en el
  CPAU (con el frente de Trelles porque la dirección es inventada) y nunca finaliza.
- Vínculos del 14/09: **verificar si JS confirmó los 16 vínculos por dirección** y vinculó a
  mano los 3 sin altura (Salcedo, Parana, Pellegrini Carlos); sin eso no se escribe Odoo.

### F. Operativo

- **El robot sólo corre con la Mac mini prendida** (LaunchAgent, `robot/instalar-launchd.sh`;
  reinstalar después de cambiar código). Después: servidor en la nube, probando antes si TAD
  y AGIP aceptan IPs de afuera de Argentina.
- **Rotar credenciales:** Clave Ciudad, CPAU (Hougassian), miBA de Jorge y
  `PERMISOS_MAIL_CLAVE` (clave de aplicación de js@, quedó escrita en el chat del 15/09).
- **Casilla propia** en vez de js@: cambiar `PERMISOS_MAIL`, el mail de aviso de TAD y el
  domicilio electrónico del acta de compromiso.

---

## Orden sugerido para mañana

1. **Verificar que todo sigue vivo:** `tail ~/Library/Logs/andamios-robot-tad.log` (vueltas
   OK) y en la base `select tipo, estado, error, created_at from pvp_tareas order by created_at desc limit 5;`
   (con `npx supabase db query --db-url "$SUPABASE_DB_URL" "…"` tras `set -a; . ./.env.local; set +a`).
2. **Decidir con JS** cómo mapear el paso 2 de TAD (A: real supervisado o borrador de prueba).
3. **Construir la presentación en TAD** (A), empezando por el mapeo y los datos catastrales
   que faltan (barrio, comuna, CP).
4. En paralelo, cuando haya una encomienda real: **terminar la encomienda** (B).
5. Subsanaciones (C) → cierre y renovación (D) → chicas (E).

## Decisiones pendientes de JS

- Mapeo del paso 2 de TAD: con trámite real supervisado o con un borrador de prueba.
- Cuándo reactivar la apertura automática desde Odoo.
- Cadencia de recordatorios al cliente.
- Si los expedientes viejos se subsanan con la app o siguen a mano.
- Rotación de credenciales y casilla propia ("más adelante").
- ¿Se importan los expedientes de la planilla DOCS TRACKER?

## Reglas que no se leen en el código

- **Nunca `supabase db push`** (historial remoto vacío). Migraciones con `db query`, sin
  comentarios `--`, en un bloque `DO $mig$`.
- **TAD:** navegar siempre con el menú (URL directa rebota); sólo filas `tr:visible`; abrir
  el detalle de un expediente **agrega una Constancia de Consulta**; el paso 2 de una
  subsanación ya muestra "Confirmar trámite" → no tocar sin aprobación.
- **Firewall de AGIP:** bloquea URLs inventadas y user agent headless. No probar URLs a ciegas.
- **SUBSANACIÓN ≠ hay que corregir:** manda la tarea pendiente.
- **CPAU:** desde la pantalla 4 del asistente el botón de salir dice **"Guardar Borrador"**:
  salir por URL. Los intentos sin terminar aparecen en el Histórico sin RETP Nro: comparar
  por R.Nro (`robot/revisar-cpau-historico.mjs`). Una tarea que tocó Finalizar **nunca** se
  reintenta sola.
- **Endoso:** siempre por el portal de Segucom / mail a gcosta@segucom.com.ar (con copia a gcastellano@segucom.com.ar desde el 02/10), nunca Slack.
- **Pruebas:** un trámite de prueba no le escribe a nadie de afuera, no crea alertas y nunca
  finaliza la encomienda.
- La tarjeta y las credenciales viven sólo en `robot/.env.robot` (ignorado por git).
