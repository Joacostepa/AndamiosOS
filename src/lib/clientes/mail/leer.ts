// Lo que llega por mail (JS, 08/12): los mails a info@ y el formulario de la web (WPForms, que
// llega desde js@ a js@ con el asunto «Nuevo E-mail Andamios Cotización»). Puro, con tests.

import { telefonoWhatsapp } from "../../panol/whatsapp.ts";
import type { MensajeGmail, ParteGmail } from "./gmail.ts";

export const CASILLA_INFO = "info@andamiosbuenosaires.com.ar";
export const DOMINIO_ABA = "andamiosbuenosaires.com.ar";
export const ASUNTO_FORMULARIO = "Nuevo E-mail Andamios Cotización";
/** La etiqueta que se le pone en Gmail a lo que tomó Tomás. */
export const ETIQUETA_GMAIL = "Tomás";

/**
 * Lo que se lee de la casilla: lo que llega a info@ (de afuera: lo que manda el equipo con copia
 * a info@ no) y el formulario de la web. `desde` en segundos (el momento en que se prendió).
 *
 * Lo enviado se descarta (las respuestas de JS), SALVO el formulario: sale de js@ a js@ y Gmail
 * también lo marca como enviado (09/12: con un `-in:sent` a secas no se leía ninguno). Y salvo
 * los reenvíos a info@ (JS, 09/12: le escriben a su casilla y lo reenvía a info@ para que lo tome
 * Tomás): el primer grupo exige que vaya a info@, así que un reenvío a un cliente no entra.
 */
export function busquedaGmail(desde: number): string {
  const reenvios = ASUNTOS_REENVIO.map((a) => `subject:${a}`).join(" ");
  return `{deliveredto:${CASILLA_INFO} to:${CASILLA_INFO} cc:${CASILLA_INFO} subject:"${ASUNTO_FORMULARIO}"} after:${Math.floor(desde)} {-in:sent subject:"${ASUNTO_FORMULARIO}" ${reenvios}} -in:drafts -in:spam -in:trash`;
}

/** Cómo empieza el asunto de un reenvío (Gmail, Outlook, el celular). */
const ASUNTOS_REENVIO = ["fwd", "fw", "rv", "reenviado"];

export type AdjuntoMail = { nombre: string; mime: string; adjuntoId: string; bytes: number };

export type MailLeido = {
  gmailId: string;
  hiloGmail: string;
  de: string | null;
  nombreDe: string | null;
  responderA: string | null;
  para: string[];
  asunto: string;
  fecha: string;
  messageId: string | null;
  referencias: string | null;
  /** Los Message-ID a los que responde (In-Reply-To y References). */
  respondeA: string[];
  texto: string;
  adjuntos: AdjuntoMail[];
  /** El formulario de la web (WPForms): los campos ya separados. */
  formulario: CamposFormulario | null;
  /**
   * Un mail de un cliente que alguien de ABA reenvió a info@ (JS, 09/12). `de`, `nombreDe`,
   * `asunto` y `texto` ya son los del mail original; acá queda quién lo reenvió y lo que escribió
   * arriba. A ese cliente se le escribe un mail nuevo, no en el hilo del reenvío.
   */
  reenvio: { por: string; nota: string | null } | null;
};

export type CamposFormulario = {
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  tipoTrabajo: string | null;
  mensaje: string | null;
  empresa: string | null;
  direccion: string | null;
};

function cabecera(p: ParteGmail | undefined, nombre: string): string | null {
  const h = p?.headers?.find((x) => x.name.toLowerCase() === nombre.toLowerCase());
  return h?.value?.trim() || null;
}

function decodificar(data: string | undefined): string {
  return data ? Buffer.from(data, "base64url").toString("utf8") : "";
}

const ENTIDADES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü", iexcl: "¡", iquest: "¿", ordm: "º", ordf: "ª", deg: "°" };

export function sinEntidades(t: string): string {
  return t
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTIDADES[n] ?? m);
}

/** HTML → texto legible: renglones donde hay bloques, sin estilos ni scripts. */
export function htmlATexto(html: string): string {
  return sinEntidades(
    html
      .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h\d|table|blockquote)>/gi, "\n")
      .replace(/<\/t[dh]>/gi, " ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Las partes del mail, aplanadas. */
function partes(p: ParteGmail | undefined): ParteGmail[] {
  if (!p) return [];
  return [p, ...(p.parts ?? []).flatMap(partes)];
}

const CAMPOS: Record<string, keyof CamposFormulario> = {
  nombre: "nombre",
  email: "email",
  "telefono/whatsapp": "telefono",
  "tipo de trabajo": "tipoTrabajo",
  "mensaje (detalle de la necesidad)": "mensaje",
  "empresa (razon social)": "empresa",
  "direccion de la obra": "direccion",
};

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Los campos del formulario de WPForms: cada «field-name» con el «field-value» que le sigue. */
export function camposFormulario(html: string): CamposFormulario | null {
  const celdas = [...html.matchAll(/<td\s+class="([^"]*)"[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => ({ clase: m[1], texto: htmlATexto(m[2]) }));
  const out: CamposFormulario = { nombre: null, email: null, telefono: null, tipoTrabajo: null, mensaje: null, empresa: null, direccion: null };
  let hay = false;
  for (let i = 0; i < celdas.length; i++) {
    const c = celdas[i];
    if (!/\bfield-name\b/.test(c.clase) || /\bfield-value\b/.test(c.clase)) continue;
    const valor = celdas[i + 1];
    if (!valor || !/\bfield-value\b/.test(valor.clase) || /\bfield-name\b/.test(valor.clase)) continue;
    const clave = CAMPOS[sinTildes(c.texto)];
    if (!clave) continue;
    out[clave] = valor.texto.trim() || null;
    hay = true;
    i++;
  }
  return hay ? out : null;
}

/** «Nombre Apellido <mail@x.com>» → las dos partes. */
export function separarDireccion(v: string | null): { nombre: string | null; mail: string | null } {
  if (!v) return { nombre: null, mail: null };
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(v);
  if (m) return { nombre: m[1].trim() || null, mail: m[2].trim().toLowerCase() };
  return { nombre: null, mail: v.trim().toLowerCase() };
}

/** El asunto exacto del formulario: «Re: …» o «Fwd: …» es una respuesta o un reenvío, no un formulario. */
export function esFormulario(asunto: string | null | undefined): boolean {
  return sinTildes(asunto ?? "").trim().toLowerCase() === sinTildes(ASUNTO_FORMULARIO).toLowerCase();
}

/** La línea que separa la nota de quien reenvía del mail reenviado (Gmail en castellano o inglés, Outlook). */
const MARCA_REENVIO = /^\s*(?:-{5,}\s*(?:Forwarded message|Mensaje reenviado|Mensaje original|Original Message)\s*-{5,}|_{20,})\s*$/i;
const CABECERA_CITADA = /^\s*\*?(De|From|Fecha|Date|Enviado el|Enviado|Sent|Asunto|Subject|Para|To|CC|Cc)\*?:\s*(.*)$/;

/**
 * El mail reenviado que está adentro de un reenvío: el remitente, el asunto y el texto originales,
 * y la nota de arriba. null si no tiene la forma de un reenvío o no se lee el remitente.
 */
export function mailReenviado(texto: string): { de: string; nombreDe: string | null; asunto: string | null; texto: string; nota: string | null } | null {
  const lineas = texto.replace(/\r\n/g, "\n").split("\n");
  const marca = lineas.findIndex((l) => MARCA_REENVIO.test(l));
  if (marca < 0) return null;
  const cab: Record<string, string> = {};
  let i = marca + 1;
  while (i < lineas.length && !lineas[i].trim()) i++;
  let ultima: string | null = null;
  for (; i < lineas.length; i++) {
    const m = CABECERA_CITADA.exec(lineas[i]);
    if (!m) {
      // Un asunto largo sigue en el renglón de abajo (09/12, el de Ralf): es continuación si
      // antes del primer renglón vacío viene otra cabecera.
      const vacia = lineas.findIndex((l, j) => j > i && !l.trim());
      const resto = lineas.slice(i + 1, vacia < 0 ? undefined : vacia);
      if (ultima && lineas[i].trim() && resto.some((l) => CABECERA_CITADA.test(l))) {
        cab[ultima] = `${cab[ultima]} ${lineas[i].trim()}`.trim();
        continue;
      }
      break;
    }
    const clave = ({ from: "de", date: "fecha", fecha: "fecha", "enviado el": "fecha", enviado: "fecha", sent: "fecha", subject: "asunto", to: "para", cc: "cc" } as Record<string, string>)[m[1].toLowerCase()] ?? m[1].toLowerCase();
    if (cab[clave] === undefined) {
      cab[clave] = m[2].replace(/\*/g, "").replace(/\s*<mailto:[^>]+>/gi, "").trim();
      ultima = clave;
    } else ultima = null;
  }
  const de = separarDireccion(cab.de ?? null);
  if (!de.mail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(de.mail)) return null;
  const nota = lineas.slice(0, marca).join("\n").trim();
  return { de: de.mail, nombreDe: de.nombre, asunto: cab.asunto || null, texto: lineas.slice(i).join("\n").trim(), nota: nota || null };
}

/** «Fwd: RV: Consulta» → «Consulta». */
export function sinPrefijosReenvio(asunto: string): string {
  return asunto.replace(/^(\s*(fwd?|rv|reenviado|re)\s*:\s*)+/i, "").trim();
}

export function leerMail(m: MensajeGmail): MailLeido {
  const p = m.payload;
  const todas = partes(p);
  const plano = todas.find((x) => x.mimeType === "text/plain" && !x.filename && x.body?.data);
  const html = todas.find((x) => x.mimeType === "text/html" && !x.filename && x.body?.data);
  const htmlCrudo = decodificar(html?.body?.data);
  const asunto = cabecera(p, "Subject") ?? "";
  const formulario = esFormulario(asunto) && htmlCrudo ? camposFormulario(htmlCrudo) : null;
  const texto = formulario ? textoFormulario(formulario) : (plano ? decodificar(plano.body?.data) : htmlATexto(htmlCrudo)).replace(/\r\n/g, "\n").trim();
  const de = separarDireccion(cabecera(p, "From"));
  const para = [cabecera(p, "To"), cabecera(p, "Cc")].filter(Boolean).join(",").split(",").map((x) => separarDireccion(x).mail).filter((x): x is string => !!x);
  // Lo reenvió alguien de ABA: vale el mail de adentro (si el de adentro también es de ABA, sigue
  // siendo «de alguien de ABA» y no se toma).
  const reenviado = !formulario && de.mail?.endsWith(`@${DOMINIO_ABA}`) ? mailReenviado(texto) : null;
  if (reenviado) {
    return {
      gmailId: m.id,
      hiloGmail: m.threadId,
      de: reenviado.de,
      nombreDe: reenviado.nombreDe,
      responderA: null,
      para,
      asunto: reenviado.asunto ?? sinPrefijosReenvio(asunto),
      fecha: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : new Date().toISOString(),
      messageId: cabecera(p, "Message-ID") ?? cabecera(p, "Message-Id"),
      referencias: cabecera(p, "References"),
      respondeA: [],
      texto: reenviado.texto,
      adjuntos: adjuntosDe(todas),
      formulario: null,
      reenvio: { por: de.mail!, nota: reenviado.nota },
    };
  }
  return {
    gmailId: m.id,
    hiloGmail: m.threadId,
    de: de.mail,
    nombreDe: de.nombre,
    responderA: separarDireccion(cabecera(p, "Reply-To")).mail,
    para,
    asunto,
    fecha: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : new Date().toISOString(),
    messageId: cabecera(p, "Message-ID") ?? cabecera(p, "Message-Id"),
    referencias: cabecera(p, "References"),
    respondeA: [...new Set(`${cabecera(p, "In-Reply-To") ?? ""} ${cabecera(p, "References") ?? ""}`.match(/<[^>\s]+>/g) ?? [])],
    texto,
    adjuntos: adjuntosDe(todas),
    formulario,
    reenvio: null,
  };
}

function adjuntosDe(todas: ParteGmail[]): AdjuntoMail[] {
  return todas
    .filter((x) => x.filename && x.body?.attachmentId)
    .map((x) => ({ nombre: x.filename!, mime: (x.mimeType ?? "application/octet-stream").toLowerCase(), adjuntoId: x.body!.attachmentId!, bytes: x.body?.size ?? 0 }));
}

/** El formulario como texto, en el orden en que lo lee una persona. */
export function textoFormulario(f: CamposFormulario): string {
  const l: string[] = [];
  if (f.mensaje) l.push(f.mensaje);
  const datos = [
    f.tipoTrabajo && `Tipo de trabajo: ${f.tipoTrabajo}`,
    f.direccion && `Dirección de la obra: ${f.direccion}`,
    f.nombre && `Nombre: ${f.nombre}`,
    f.empresa && `Empresa: ${f.empresa}`,
    f.telefono && `Teléfono: ${f.telefono}`,
    f.email && `Mail: ${f.email}`,
  ].filter(Boolean);
  if (datos.length) l.push(datos.join("\n"));
  return l.join("\n\n");
}

/** Lo citado de una respuesta («El lun, 7 dic … escribió:» y las líneas con «>»): afuera. */
export function sinCitas(texto: string): string {
  const lineas = texto.split("\n");
  const corte = lineas.findIndex((l) => /^\s*(El|On)\s.+(escribió|wrote):\s*$/i.test(l) || /^-{2,}\s*(Mensaje original|Original Message)/i.test(l) || /^\s*De:\s.+@/.test(l));
  return (corte >= 0 ? lineas.slice(0, corte) : lineas).filter((l) => !/^\s*>/.test(l)).join("\n").trim();
}

/** Los números de ABA (el de Tomás y el de guardia): aparecen en las firmas y en lo citado. */
const NUMEROS_ABA = ["5491176378551", "5491127344214"];

/**
 * Un número escrito como celular argentino → como lo usa WhatsApp (549…), o null. Con «15» o con
 * «+54 9» es celular seguro; si no, se descartan los fijos del AMBA (11 4…). «15-4045-7971», sin
 * característica, es del AMBA.
 */
export function aCelular(crudo: string | null | undefined, o: { aceptarAmbiguos?: boolean } = {}): string | null {
  const c = crudo ?? "";
  const d = c.replace(/\D/g, "");
  if (d.length < 10) return null;
  const t = /^15\d{8}$/.test(d) ? `54911${d.slice(2)}` : telefonoWhatsapp(c);
  // La característica: 11 o una del interior (2xx, 3xx). «12…», «30-7…» (un CUIT) no.
  if (!t || NUMEROS_ABA.includes(t) || !/^549(11|2[2-9]|3[4-8])/.test(t)) return null;
  const seguro = /^15\d{8}$/.test(d) || /(^|[\s.(-])15[\s.-]*\d{3,4}[\s.-]*\d{4}/.test(c) || /^(\+?\s*)?54[\s.-]*9/.test(c.trim());
  return seguro || esCelular(t) || o.aceptarAmbiguos ? t : null;
}

/**
 * Los celulares argentinos que aparecen en el texto, ya como los usa WhatsApp (549…).
 * `aceptarAmbiguos`: un 11 4… sin el 15 también cuenta. Sólo cuando contesta el mail en el que le
 * pedimos un celular (09/12: Florencia contestó «1144907948» y se descartó como fijo); si no tiene
 * WhatsApp, la plantilla falla y se le vuelve a pedir por mail.
 */
export function celularesDelTexto(texto: string, o: { aceptarAmbiguos?: boolean } = {}): string[] {
  const out = new Set<string>();
  // Sin los CUIT/CUIL (20-12345678-9), que tienen la forma de un teléfono.
  const limpio = texto.replace(/\b(20|23|24|27|30|33|34)[\s.-]?\d{8}[\s.-]?\d\b/g, " ");
  for (const m of limpio.matchAll(/(?:\+?\s*54[\s.-]*)?(?:9[\s.-]*)?\(?0?\d{2,4}\)?[\s.-]*(?:15[\s.-]*)?\d{3,4}[\s.-]*\d{3,4}/g)) {
    const t = aCelular(m[0], o);
    if (t) out.add(t);
  }
  return [...out];
}

/** Los fijos del AMBA (11 4…) no son celulares. No hay forma segura: si WhatsApp no lo tiene, la plantilla falla y se le pide otro por mail. */
export function esCelular(tel549: string): boolean {
  return !/^54911[4]/.test(tel549);
}

/** El celular que dio la IA, sólo si está escrito en el mail (nunca uno inventado). */
export function celularConfirmado(deLaIa: string | null | undefined, texto: string): string | null {
  const candidatos = celularesDelTexto(texto);
  const t = aCelular(deLaIa);
  return t && candidatos.includes(t) ? t : null;
}

/** El mail que le pide el celular (JS: «que responda el mail directamente pidiendo un celular»). */
export function textoPidiendoCelular(nombre: string | null): string {
  return [
    `Hola${nombre ? ` ${nombre}` : ""}, gracias por tu consulta.`,
    "",
    "Para avanzar con la cotización tenemos algunas preguntas para hacerte. Nos pasás un celular de contacto? Te escribimos por WhatsApp para despejar las dudas.",
    "",
    "Si preferís, escribinos directamente al WhatsApp +54 9 11 7637-8551.",
    "",
    "Saludos,",
    "Tomás",
    "Andamios Buenos Aires",
  ].join("\n");
}

function encabezadoMime(t: string): string {
  return /^[\x20-\x7e]*$/.test(t) ? t : `=?UTF-8?B?${Buffer.from(t).toString("base64")}?=`;
}

/** Un mail de texto en RFC 822, listo para Gmail. Con `responde`, queda en el mismo hilo. */
export function armarMail(o: { de: string; para: string; asunto: string; texto: string; responde?: { messageId: string | null; referencias: string | null } }): string {
  const asunto = o.responde && !/^re:/i.test(o.asunto) ? `Re: ${o.asunto}` : o.asunto;
  const h = [
    `From: Andamios Buenos Aires <${o.de}>`,
    // La respuesta del cliente llega a info@, que es lo que se lee (aunque salga desde js@).
    `Reply-To: ${CASILLA_INFO}`,
    `To: ${o.para}`,
    `Subject: ${encabezadoMime(asunto)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ];
  if (o.responde?.messageId) {
    h.push(`In-Reply-To: ${o.responde.messageId}`);
    h.push(`References: ${[o.responde.referencias, o.responde.messageId].filter(Boolean).join(" ")}`);
  }
  return `${h.join("\r\n")}\r\n\r\n${Buffer.from(o.texto).toString("base64").replace(/.{76}/g, "$&\r\n")}`;
}

/** De noche (21 a 8 de Argentina) la plantilla espera a las 8 (JS, 08/12), salvo lo urgente. */
export function esDeNoche(ahora: Date): boolean {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", hourCycle: "h23" }).format(ahora));
  return h >= 21 || h < 8;
}

/** La plantilla del primer WhatsApp (JS, 08/12; Meta id 1996369321340131, UTILITY). */
export const PLANTILLA_CONSULTA = { nombre: "consulta_recibida", idioma: "es_AR" } as const;
export const TEXTO_CONSULTA = "Hola {{1}}, soy Tomás, de Andamios Buenos Aires. Recibimos tu consulta para {{2}}. Para avanzar con la cotización tenemos algunas preguntas para hacerte, te las hago por acá?";

export function textoConsulta(nombre: string, consulta: string): string {
  return TEXTO_CONSULTA.replace("{{1}}", nombre).replace("{{2}}", consulta);
}
