import { test } from "node:test";
import assert from "node:assert/strict";
import { armarMail, busquedaGmail, camposFormulario, celularConfirmado, celularesDelTexto, esDeNoche, esFormulario, htmlATexto, leerMail, mailReenviado, separarDireccion, sinCitas, sinPrefijosReenvio, textoPidiendoCelular } from "./leer.ts";
import type { MensajeGmail } from "./gmail.ts";

// Datos inventados, con la forma del formulario de WPForms de la web.
const celda = (clase: string, t: string) => `<tr><td class="${clase}" style="x">${t}</td></tr>`;
const FORMULARIO = [
  celda("field-name field-value", "Nueva Consulta desde la web:"),
  celda("field-name", "<strong>Nombre</strong>"), celda("field-value", "Marcela"),
  celda("field-name", "<strong>Email</strong>"), celda("field-value", '<a href="mailto:marcela@ejemplo.com">marcela@ejemplo.com</a>'),
  celda("field-name", "<strong>Telefono/Whatsapp</strong>"), celda("field-value", "01155550000"),
  celda("field-name", "<strong>Tipo de trabajo</strong>"), celda("field-value", "Fachadas"),
  celda("field-name", "<strong>Mensaje (detalle de la necesidad)</strong>"), celda("field-value", "Necesito una bandeja para pintar el frente &amp; el balc&oacute;n"),
  celda("field-name", "<strong>Empresa (Razón social)</strong>"), celda("field-value", ""),
  celda("field-name", "<strong>Dirección de la obra</strong>"), celda("field-value", "Los Aromos 1234"),
].join("\n");

const b64 = (t: string) => Buffer.from(t).toString("base64url");

test("mail: el formulario de la web se lee por campos", () => {
  const f = camposFormulario(FORMULARIO);
  assert.deepEqual(f, {
    nombre: "Marcela", email: "marcela@ejemplo.com", telefono: "01155550000", tipoTrabajo: "Fachadas",
    mensaje: "Necesito una bandeja para pintar el frente & el balcón", empresa: null, direccion: "Los Aromos 1234",
  });
  assert.equal(camposFormulario("<p>hola</p>"), null);
  assert.ok(esFormulario("Nuevo E-mail Andamios Cotizacion"));
  assert.ok(!esFormulario("Presupuesto"));
  assert.ok(!esFormulario("Re: Nuevo E-mail Andamios Cotización"));
  assert.ok(!esFormulario("Fwd: Nuevo E-mail Andamios Cotización"));
});

test("mail: leerMail arma el texto, el remitente y los adjuntos", () => {
  const m: MensajeGmail = {
    id: "m1", threadId: "t1", internalDate: "1796485162000",
    payload: {
      mimeType: "multipart/mixed",
      headers: [{ name: "From", value: '"Arq. Ana Pérez" <Ana@Ejemplo.com>' }, { name: "To", value: "info@andamiosbuenosaires.com.ar" }, { name: "Subject", value: "Cotización andamio" }, { name: "Message-ID", value: "<abc@x>" }],
      parts: [
        { mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64("Hola,\r\nnecesito andamio.\r\nCel: 11 5555-0000") } }, { mimeType: "text/html", body: { data: b64("<p>Hola</p>") } }] },
        { mimeType: "application/pdf", filename: "Plano 1.pdf", body: { attachmentId: "a1", size: 1000 } },
      ],
    },
  };
  const l = leerMail(m);
  assert.equal(l.de, "ana@ejemplo.com");
  assert.equal(l.nombreDe, "Arq. Ana Pérez");
  assert.deepEqual(l.para, ["info@andamiosbuenosaires.com.ar"]);
  assert.equal(l.texto, "Hola,\nnecesito andamio.\nCel: 11 5555-0000");
  assert.deepEqual(l.adjuntos, [{ nombre: "Plano 1.pdf", mime: "application/pdf", adjuntoId: "a1", bytes: 1000 }]);
  assert.equal(l.formulario, null);
  assert.equal(l.messageId, "<abc@x>");
  assert.deepEqual(l.respondeA, []);
});

test("mail: el formulario como texto, con el mensaje primero", () => {
  const m: MensajeGmail = { id: "m2", threadId: "t2", payload: { mimeType: "text/html", headers: [{ name: "Subject", value: "Nuevo E-mail Andamios Cotización" }], body: { data: b64(FORMULARIO) } } };
  const l = leerMail(m);
  assert.ok(l.formulario);
  assert.match(l.texto, /^Necesito una bandeja/);
  assert.match(l.texto, /Dirección de la obra: Los Aromos 1234/);
  assert.match(l.texto, /Teléfono: 01155550000/);
});

test("mail: HTML a texto", () => {
  assert.equal(htmlATexto("<style>x{}</style><p>Hola&nbsp;Juan</p><p>Chau<br>gracias</p>"), "Hola Juan\nChau\ngracias");
});

test("mail: celulares del texto, como los usa WhatsApp, sin los números de ABA", () => {
  assert.deepEqual(celularesDelTexto("Mi celu es 11 5555 0000"), ["5491155550000"]);
  assert.deepEqual(celularesDelTexto("Cel: 011-5555-0000"), ["5491155550000"]);
  assert.deepEqual(celularesDelTexto("+54 9 11 5555-0000"), ["5491155550000"]);
  assert.deepEqual(celularesDelTexto("011 15 5555-0000"), ["5491155550000"]);
  assert.deepEqual(celularesDelTexto("Administración\n15-4045-0000"), ["5491140450000"]);
  // Un fijo de CABA (11 4…), un CUIT y el número de Tomás no.
  assert.deepEqual(celularesDelTexto("Tel 4555-0000 / 011 4555-0000, CUIT 20328004292, WhatsApp +54 9 11 7637-8551"), []);
  assert.deepEqual(celularesDelTexto("CUIT 30-71234567-8, expediente 1234567890"), []);
  assert.deepEqual(celularesDelTexto("cel 0221 15 555-0000"), ["5492215550000"]);
  // Contestando el pedido de celular, un 11 4… sin el 15 cuenta; si no, es un fijo.
  assert.deepEqual(celularesDelTexto("1144550000"), []);
  assert.deepEqual(celularesDelTexto("1144550000", { aceptarAmbiguos: true }), ["5491144550000"]);
  assert.deepEqual(celularesDelTexto("CUIT 20328004292", { aceptarAmbiguos: true }), []);
});

test("mail: el celular de la IA vale sólo si está en el texto", () => {
  const texto = "Llamame al 11 5555 0000";
  assert.equal(celularConfirmado("1155550000", texto), "5491155550000");
  // Si la IA no dio el celular (o dio otro), ninguno: nunca uno que sólo «parece» teléfono.
  assert.equal(celularConfirmado("1166660000", texto), null);
  assert.equal(celularConfirmado(null, texto), null);
  assert.equal(celularConfirmado("1166660000", "sin teléfono"), null);
  // El de quien escribe, aunque haya otro (y con «15-» sin característica).
  assert.equal(celularConfirmado("15-4045-0000", "Encargado: 11 3778-0000\nAdministración\n15-4045-0000"), "5491140450000");
});

test("mail: sin lo citado de la respuesta", () => {
  assert.equal(sinCitas("Mi celu es 11 5555 0000\n\nEl lun, 7 dic 2026 a las 10:00, ABA <info@x> escribió:\n> Hola"), "Mi celu es 11 5555 0000");
  assert.equal(sinCitas("Hola\n> citado\nchau"), "Hola\nchau");
});

test("mail: separar la dirección", () => {
  assert.deepEqual(separarDireccion("Juan <J@X.com>"), { nombre: "Juan", mail: "j@x.com" });
  assert.deepEqual(separarDireccion("j@x.com"), { nombre: null, mail: "j@x.com" });
});

test("mail: armar la respuesta en el mismo hilo", () => {
  const crudo = armarMail({ de: "info@andamiosbuenosaires.com.ar", para: "ana@ejemplo.com", asunto: "Cotización", texto: textoPidiendoCelular("Ana"), responde: { messageId: "<abc@x>", referencias: null } });
  assert.match(crudo, /Subject: Re: Cotizaci|Subject: =\?UTF-8\?B\?/);
  assert.match(crudo, /In-Reply-To: <abc@x>/);
  assert.match(crudo, /Reply-To: info@andamiosbuenosaires\.com\.ar/);
  const cuerpo = Buffer.from(crudo.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8");
  assert.match(cuerpo, /Hola Ana/);
  assert.match(cuerpo, /celular de contacto/);
  assert.ok(!/[¡¿]/.test(cuerpo));
});

test("mail: de noche es de 21 a 8 de Argentina", () => {
  assert.ok(esDeNoche(new Date("2026-12-09T01:00:00Z"))); // 22 h
  assert.ok(esDeNoche(new Date("2026-12-09T10:59:00Z"))); // 7:59
  assert.ok(!esDeNoche(new Date("2026-12-09T11:00:00Z"))); // 8 h
  assert.ok(!esDeNoche(new Date("2026-12-09T23:59:00Z"))); // 20:59
});

test("mail: la búsqueda de Gmail", () => {
  const q = busquedaGmail(1796485162);
  assert.match(q, /deliveredto:info@andamiosbuenosaires\.com\.ar/);
  assert.match(q, /subject:"Nuevo E-mail Andamios Cotización"/);
  assert.match(q, /after:1796485162/);
  // El formulario sale de js@ a js@ (Gmail lo marca como enviado): no se descarta.
  // Y los reenvíos a info@ (también salen como enviados).
  assert.match(q, /\{-in:sent subject:"Nuevo E-mail Andamios Cotización" subject:fwd subject:fw subject:rv subject:reenviado\}/);
  assert.doesNotMatch(q, / -in:sent /);
});

// Datos inventados. Así queda en texto plano un reenvío de Gmail en castellano.
const EQUIPO = "vendedora@andamiosbuenosaires.com.ar";
const REENVIO_GMAIL = [
  "Este es para Tomás, gracias",
  "",
  "---------- Forwarded message ---------",
  "De: *Rodolfo Prueba* <Rodolfo.Prueba@ejemplo.com>",
  "Date: mié, 9 dic 2026 a las 15:20",
  "Subject: Consulta por andamio",
  `To: <${EQUIPO}>`,
  "",
  "",
  "Buenas, necesito andamio para pintar un frente en Los Aromos 1234.",
  "Mi cel 11 5555-0000",
].join("\r\n");

const mensaje = (de: string, asunto: string, texto: string): MensajeGmail => ({
  id: "f1", threadId: "t9", internalDate: "1796485162000",
  payload: {
    mimeType: "multipart/mixed",
    headers: [{ name: "From", value: de }, { name: "To", value: "info@andamiosbuenosaires.com.ar" }, { name: "Subject", value: asunto }, { name: "Message-ID", value: "<fwd@x>" }, { name: "In-Reply-To", value: "<viejo@x>" }],
    parts: [{ mimeType: "text/plain", body: { data: b64(texto) } }, { mimeType: "image/jpeg", filename: "frente.jpg", body: { attachmentId: "a9", size: 500 } }],
  },
});

test("mail: un reenvío de alguien de ABA a info@ se lee como el mail del cliente (JS, 09/12)", () => {
  const l = leerMail(mensaje(`Vendedora <${EQUIPO}>`, "Fwd: Consulta por andamio", REENVIO_GMAIL));
  assert.equal(l.de, "rodolfo.prueba@ejemplo.com");
  assert.equal(l.nombreDe, "Rodolfo Prueba");
  assert.equal(l.asunto, "Consulta por andamio");
  assert.equal(l.texto, "Buenas, necesito andamio para pintar un frente en Los Aromos 1234.\nMi cel 11 5555-0000");
  assert.deepEqual(l.reenvio, { por: EQUIPO, nota: "Este es para Tomás, gracias" });
  assert.equal(l.responderA, null);
  // No responde a nada nuestro: no se confunde con el hilo del reenvío.
  assert.deepEqual(l.respondeA, []);
  assert.equal(l.adjuntos.length, 1);
  assert.deepEqual(celularesDelTexto(l.texto), ["5491155550000"]);
});

test("mail: el reenvío de Outlook y el del celular", () => {
  const outlook = [
    "________________________________",
    "De: Rodolfo Prueba <rodolfo@ejemplo.com>",
    "Enviado: miércoles, 9 de diciembre de 2026 15:20",
    `Para: Vendedora <${EQUIPO}>`,
    "Asunto: Andamio",
    "",
    "Hola, quiero cotizar.",
  ].join("\n");
  assert.deepEqual(mailReenviado(outlook), { de: "rodolfo@ejemplo.com", nombreDe: "Rodolfo Prueba", asunto: "Andamio", texto: "Hola, quiero cotizar.", nota: null });
  const original = "-----Mensaje original-----\nFrom: rodolfo@ejemplo.com\nSubject: Andamio\n\nHola.";
  assert.equal(mailReenviado(original)?.de, "rodolfo@ejemplo.com");
  assert.equal(mailReenviado("Hola, sin reenvío.\nDe: alguien@ejemplo.com"), null);
  assert.equal(mailReenviado("---------- Forwarded message ---------\nDate: hoy\n\nsin remitente"), null);
  assert.equal(sinPrefijosReenvio("Fwd: RV: Consulta"), "Consulta");
  // Un asunto largo que sigue en el renglón de abajo (09/12): no entra en el texto.
  const largo = [
    "---------- Forwarded message ---------",
    "De: Constructora Prueba <obras@ejemplo.com>",
    "Date: mié, 9 dic 2026 a las 15:20",
    "Subject: SOLICITO COTIZACION ALQUILER PANTALLA DE PROTECCION - LOS AROMOS 12,",
    "CABA",
    `To: <${EQUIPO}>`,
    "",
    "",
    "Buenas tardes.",
    "Solicito un presupuesto.",
  ].join("\n");
  const r = mailReenviado(largo);
  assert.equal(r?.asunto, "SOLICITO COTIZACION ALQUILER PANTALLA DE PROTECCION - LOS AROMOS 12, CABA");
  assert.equal(r?.texto, "Buenas tardes.\nSolicito un presupuesto.");
});

test("mail: el reenvío sólo cuenta si lo reenvió alguien de ABA y el original es de afuera", () => {
  // Un cliente que nos reenvía algo: sigue siendo su mail.
  const deAfuera = leerMail(mensaje("Rodolfo <rodolfo@ejemplo.com>", "Fwd: Consulta", REENVIO_GMAIL));
  assert.equal(deAfuera.de, "rodolfo@ejemplo.com");
  assert.equal(deAfuera.reenvio, null);
  assert.deepEqual(deAfuera.respondeA, ["<viejo@x>"]);
  // Un mail del equipo reenviado: el de adentro es de ABA, así que se descarta como siempre.
  const interno = REENVIO_GMAIL.replace("*Rodolfo Prueba* <Rodolfo.Prueba@ejemplo.com>", "Tamara <tamara@andamiosbuenosaires.com.ar>");
  assert.equal(leerMail(mensaje(EQUIPO, "Fwd: Consulta", interno)).de, "tamara@andamiosbuenosaires.com.ar");
});
