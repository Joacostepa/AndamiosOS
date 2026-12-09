# Vencimientos de contratos: Tomás avisa, junta la respuesta y la pasa al equipo

Diseño del 08–09/12/2026 con JS. Todavía no hay código: arranca por la fase 1 cuando estén los datos de pago (ver «Pendiente»).

JS (08/12): «que Tomás pueda enviar un mensaje avisándole que el contrato vence en 10 días, si saben hasta cuándo van a usar el andamio, que reciba esa respuesta y que se la pueda comunicar al equipo para ver si hay que emitir una factura de renovación o directamente hay que coordinar el desarme; para que se pueda desarmar es importante que el cliente no tenga deuda, si tiene deuda Tomás le tiene que pasar el importe que adeuda».

## Lo que hay hoy (Odoo, verificado el 08/12)

- Automatizaciones sobre `rental_return_date` de las órdenes con `x_studio_estado_de_obra` = Armado: actividad «Contactar cliente por renovación» a D-7, D-5 y D-3 (base.automation 3, 13, 14), el mail «Recordatorio de vencimiento de contrato» a D-7 (plantilla 60, acción 1129) y el sello del día 0 (`x_fecha_vencimiento_evento`, automation 19).
- Los clientes contestan el mail de Odoo aunque diga «no responder», y la respuesta llega a info@: Tomás (las consultas por mail) la ve como `sobre_propuesta` y no hace nada.
- Renovar = una línea con un producto «RENOVACIÓN ALQUILER» en la misma orden (158 fachada, 159 bandeja, 162 plataforma, 163 apuntalamiento, 166 tubular, 182 concertina, 193 alquiler simple) y correr `rental_return_date`. Desarmar = la obra pasa a «Pendiente de Desarme».
- 218 contratos armados; 91 vencen en los próximos 30 días (≈ 20 por semana: 69 de obra, 15 simples, 7 sin montaje). De los 84 clientes, 57 tienen celular en Odoo; 18 tienen facturas vencidas impagas (≈ $ 84 M en total).
- Una sola empresa (Emprendimientos y Estructuras) con dos diarios: «Facturación Electrónica» y «Facturación No ARCA». Las No ARCA son de un monotributista («FC C 206 (GS)» en la nota) pero en Odoo tienen cargada la cuenta del Galicia de la empresa: NO sirve para decirle al cliente dónde pagar.

## Decisiones de JS

- **A quién**: siempre al contacto cargado en el cliente de Odoo (quien paga y decide). WhatsApp a su celular; el mail, a facturación (o al mail del cliente si no hay).
- **Las dos vías, en distintas fechas** y una sola charla en la bandeja. El mail sale desde info@ (no «no-responder»: los clientes contestan igual), firmado por Tomás e invitando a responder o escribir por WhatsApp.
- **Cualquier deuda del cliente frena el desarme.** La ve la vendedora que administra la obra (`user_id` de la orden: cada obra la administra su vendedora), que puede autorizar el desarme igual.
- **Datos de pago** fijos en Parámetros, por diario: la empresa para Facturación Electrónica; para No ARCA, los del monotributista que la emitió (iniciales → titular, CBU, alias). Si una factura no tiene datos, Tomás da el importe y dice que el equipo le pasa dónde pagar. Nunca inventa ni reusa una cuenta.
- **Vencido sin respuesta: NO se factura solo.** Es una alerta y escala (abajo).
- El texto de las plantillas se arma con JS antes de mandarlas a Meta (sin botones, como «consulta_recibida»).

## El flujo

| Cuándo | Canal | Qué |
|---|---|---|
| D-10 (día hábil anterior si cae fin de semana o feriado) | WhatsApp de Tomás (plantilla nueva, UTILITY) | Vence el {fecha} el contrato de {obra}: ¿hasta cuándo lo van a necesitar? Sin celular: sale por mail. |
| D-7 | Mail desde info@ | El aviso formal (reemplaza el de Odoo): vence, las opciones (renovar o desarmar) y, si hay, el saldo con el detalle de facturas. Sólo si no contestó. |
| D-3 | WhatsApp de Tomás (otra plantilla) | Recordatorio corto. Sólo si no contestó. |
| D-1 | Persona | Tarjeta a la vendedora: «Llamar: no contestó por ningún canal». |
| D-0 | Alerta | «Vencido sin definir»: push a la vendedora y al técnico; último mensaje de Tomás por los dos canales. |
| D+3 | Escala | A JS y los socios: lista «Contratos vencidos sin definir» en Dirección (días, qué se intentó). |

La primera respuesta, por cualquier canal, corta los recordatorios. Lo que decide qué hacer (renovar, insistir, desarmar) es siempre una persona.

**La respuesta (WhatsApp o mail):**
- «Lo seguimos usando hasta…» → Tomás confirma que el equipo le manda la renovación; tarjeta a la vendedora «Renovar la S0… hasta el {fecha}» y nota en la orden.
- «Pueden desarmar» → Tomás mira la deuda del cliente en Odoo (facturas y notas de crédito publicadas con saldo).
  - Sin deuda: pregunta desde qué día; tarjeta «Coordinar el desarme de la S0… desde el {fecha}».
  - Con deuda: el total y el detalle (factura, fecha, saldo) con los datos de pago de cada una; «apenas se acredite coordinamos el desarme». Un comprobante → aviso para verificar. Cuando Odoo lo da por pagado, aviso a la vendedora para coordinar. Botón «Autorizar el desarme igual».
- «No sé» o pide una persona → persona.
- Por mail: la respuesta entra a la charla (In-Reply-To del mail de Tomás; las de los recordatorios viejos de Odoo, por el mail del remitente → la orden armada). Fase 1: Tomás deja escrita la respuesta y la persona la manda con un botón desde info@; fase 2: las simples las manda Tomás.

Las actividades D-7/D-5/D-3 y el mail D-7 de Odoo se apagan para los contratos que maneja Tomás; el sello D-0 queda.

## Fases

1. D-10 por WhatsApp (y por mail sin celular), Tomás entiende la respuesta, consulta la deuda, las tarjetas a la vendedora; las respuestas por mail entran a la charla con respuesta sugerida. Renovación y desarme los carga una persona.
2. D-7, D-3, D-1, D-0 y D+3; seguimiento del pago; botones en la tarjeta (pasar a «Pendiente de Desarme», línea de renovación en borrador); Tomás contesta los mails simples.
3. Tomás pasa el monto de la renovación; los vencidos de antes.

## Los 119 armados con la fecha de devolución pasada (08/12)

| Tipo | Total | Devuelto según Odoo (`rental_status` returned) | Afuera y vencidos (return) | Sin entregar (pickup) |
|---|---|---|---|---|
| Obra | 28 | 10 | 17 | 1 |
| Simple | 58 | 47 | 3 | 8 |
| Sin montaje | 33 | 29 | 4 | — |

Los 86 devueltos siguen «Armado» (casi todos de Tamara, de 3 a 12 meses): les falta pasar a «Desarmado» (ensucian también el mapa y Dirección). Los 24 afuera son los primeros «vencidos sin definir». Tomás arranca con los que vencen de acá en adelante.

## Pendiente

- **JS (09/12): los datos de pago de cada monotributista** (iniciales, titular, CBU, alias) y los de la empresa para Facturación Electrónica. Los carga en Parámetros (no por el chat).
- JS: agregar info@ como «Enviar como» en Gmail (Configuración → Cuentas → Enviar correo como → Agregar otra dirección → «Andamios Buenos Aires», info@, tratar como alias → verificar con el código que llega a info@).
- El texto de las plantillas (D-10 y D-3) con JS; mandarlas a Meta.
- Si JS da el OK: marcar los 86 devueltos como «Desarmado» y pasarle a cada vendedora su lista de los 24 afuera.
