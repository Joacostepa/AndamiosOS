// WhatsApp de clientes: lo que sale por el número de clientes (texto, foto o documento).
//
// Primero la fila del hilo en «enviando» (así se ve aunque Meta tarde), después Meta, y con
// el wamid que devuelve se cruzan los avisos de entrega (webhook.ts → registrarStatuses).
// Si Meta no lo acepta, la fila queda en «error» con el motivo y el error vuelve a quien llamó.
//
// La ventana de 24 h la chequea la ruta ANTES de llamar acá (ventana.ts): el mensaje fijo de
// la etapa 0 sale como respuesta a un mensaje recién llegado, así que siempre está adentro.

import { sinApertura } from "./sin-apertura";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorWhatsapp, enviarAudio, enviarDocumento, enviarImagen, enviarPlantilla, enviarTexto, numeroClientes, subirMedio } from "@/lib/whatsapp/api";
import { MAX_TEXTO } from "@/lib/whatsapp/formato";
import { explicarError } from "./estados";
import { avisarPush } from "./push";
import { PLANTILLA_PROPUESTA, archivoPropuesta, parametrosPropuesta, textoPropuesta } from "./plantilla-propuesta";
import { PLANTILLA_NUMERO_NUEVO, PLANTILLA_SEGUIMIENTO, PLANTILLAS_SEGUIMIENTO, TOPE_PRESENTACIONES_DIA, textoSeguimiento } from "./seguimiento/reglas";
import { limpiarParametro } from "./plantilla-propuesta";
import { PLANTILLA_CONSULTA, textoConsulta } from "./mail/leer";

const BUCKET = "comercial";
/** Lo que WhatsApp muestra como foto; lo demás sale como documento. */
const IMAGENES = new Set(["image/jpeg", "image/png"]);
/** Lo único Ogg que WhatsApp acepta como audio. */
const OGG_OPUS = "audio/ogg; codecs=opus";
/** Dos clics al botón de Odoo con la misma propuesta en este lapso: sale una sola. */
const REPETIDA_MS = 10 * 60_000;

/** persona: alguien del equipo · sistema: un texto fijo del servidor · ia: lo que escribió Sofía ·
 *  plantilla: una plantilla de Meta (la propuesta con la ventana cerrada o desde Odoo). */
export type Autor = { autor: "persona"; autorId: string; autorNombre: string } | { autor: "sistema" } | { autor: "ia" } | { autor: "plantilla" };
/** Lo que puede escribir texto libre (la plantilla sale sólo con mandarPropuesta). */
export type AutorLibre = Exclude<Autor, { autor: "plantilla" }>;

/** La misma propuesta ya salió (o está saliendo) a esta charla hace poco: no se manda de nuevo. */
export class YaSalio extends Error {}

/** Ya salieron las presentaciones del número de hoy (seguimiento/reglas.ts TOPE_PRESENTACIONES_DIA). */
export class TopeDelDia extends Error {}

export class SinNumeroClientes extends Error {
  constructor() {
    super("El número de clientes no está configurado (falta WHATSAPP_CLIENTES_PHONE_NUMBER_ID).");
  }
}

function numero(): string {
  const n = numeroClientes();
  if (!n) throw new SinNumeroClientes();
  return n;
}

async function salir(
  db: SupabaseClient,
  conversacionId: string,
  autor: Autor,
  fila: { tipo: string; texto: string | null; adjunto?: Record<string, unknown> | null; transcripcion?: string | null },
  resumen: string,
  mandar: () => Promise<string>,
  /** Corre con la fila ya anotada y antes de Meta. Si tira YaSalio, la fila se borra y no sale nada. */
  antes?: (filaId: string) => Promise<void>,
): Promise<{ id: string; wamid: string }> {
  const momento = new Date().toISOString();
  const { data: creada, error } = await db
    .from("cli_hilo")
    .insert({
      conversacion_id: conversacionId,
      direccion: "saliente",
      autor: autor.autor,
      autor_id: autor.autor === "persona" ? autor.autorId : null,
      tipo: fila.tipo,
      texto: fila.texto,
      adjunto: fila.adjunto ?? null,
      ...(fila.transcripcion ? { transcripcion: fila.transcripcion } : {}),
      estado: "enviando",
      momento,
    })
    .select("id")
    .single();
  if (error || !creada) throw new Error(`No se pudo anotar el mensaje: ${error?.message ?? "sin detalle"}`);
  const id = creada.id as string;
  if (antes) {
    try {
      await antes(id);
    } catch (e) {
      if (e instanceof YaSalio || e instanceof TopeDelDia) {
        await db.from("cli_hilo").delete().eq("id", id);
        throw e;
      }
      await db.from("cli_hilo").update({ estado: "error", estado_at: new Date().toISOString(), error_detalle: (e instanceof Error ? e.message : String(e)).slice(0, 500) }).eq("id", id);
      throw e;
    }
  }
  try {
    const wamid = await mandar();
    await db.from("cli_hilo").update({ wamid: wamid || null, estado: "enviado", estado_at: new Date().toISOString() }).eq("id", id).eq("estado", "enviando");
    const quien = autor.autor === "persona" ? autor.autorNombre : autor.autor === "ia" ? "Tomás" : "ABA";
    // El seguimiento de una propuesta no mueve la charla en la lista (rediseño de Comercial, 1b):
    // vive en la pestaña «Seguimientos» y no salta arriba de «Todas» ni de «Cerradas».
    const esSeguimiento = autor.autor === "plantilla" && PLANTILLAS_SEGUIMIENTO.includes(String(fila.adjunto?.plantilla));
    await db
      .from("cli_conversaciones")
      .update(esSeguimiento ? { updated_at: momento } : { ultimo_mensaje_at: momento, ultimo_resumen: `${quien}: ${resumen}`.slice(0, 160), updated_at: momento })
      .eq("id", conversacionId);
    // Lo que escribe una persona no se avisa (lo escribió ella); lo de Tomás y los textos fijos, sí.
    if (autor.autor !== "persona") await avisarPush(db, { tipo: "tomas", conversacionId, texto: autor.autor === "ia" ? resumen : `ABA: ${resumen}` });
    return { id, wamid };
  } catch (e) {
    const codigo = e instanceof ErrorWhatsapp ? e.codigo : null;
    const detalle = e instanceof ErrorWhatsapp ? explicarError(codigo, e.message) : e instanceof Error ? e.message : String(e);
    await db.from("cli_hilo").update({ estado: "error", estado_at: new Date().toISOString(), error_codigo: codigo, error_detalle: detalle.slice(0, 500) }).eq("id", id);
    throw new Error(detalle);
  }
}

export async function mandarTexto(db: SupabaseClient, conversacionId: string, telefono: string, texto: string, autor: AutorLibre) {
  const t = sinApertura(texto, autor).trim().slice(0, MAX_TEXTO);
  if (!t) throw new Error("El mensaje está vacío.");
  const desde = numero();
  return salir(db, conversacionId, autor, { tipo: "text", texto: t }, t.replace(/\s+/g, " "), async () => {
    const ids = await enviarTexto(telefono, t, desde);
    return ids[0] ?? "";
  });
}

/** Un archivo ya subido a Storage (bucket comercial). WhatsApp lo baja del link firmado. */
export async function mandarArchivo(
  db: SupabaseClient,
  conversacionId: string,
  telefono: string,
  archivo: { path: string; mime: string; nombre: string },
  epigrafe: string | null,
  autor: AutorLibre,
) {
  const desde = numero();
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(archivo.path, 3600);
  if (error || !data?.signedUrl) throw new Error(`No se pudo preparar el archivo: ${error?.message ?? "sin URL"}`);
  const foto = IMAGENES.has(archivo.mime);
  const texto = (epigrafe ? sinApertura(epigrafe, autor) : epigrafe)?.trim().slice(0, 1000) || null;
  return salir(
    db,
    conversacionId,
    autor,
    { tipo: foto ? "image" : "document", texto, adjunto: { path: archivo.path, mime: archivo.mime, nombre: archivo.nombre } },
    foto ? `Foto${texto ? ` · ${texto}` : ""}` : `Archivo: ${archivo.nombre}`,
    () => (foto ? enviarImagen(telefono, data.signedUrl, texto ?? undefined, desde) : enviarDocumento(telefono, data.signedUrl, archivo.nombre, texto ?? undefined, desde)),
  );
}

/** Un audio que grabó alguien del equipo, ya en Ogg con Opus (y guardado en Storage, para verlo
 *  en la charla): se sube a WhatsApp y sale como nota de voz. Por link no: Storage lo sirve como
 *  «audio/ogg» a secas y Meta lo rechaza (131053, JS 26/11). */
export async function mandarAudio(db: SupabaseClient, conversacionId: string, telefono: string, archivo: { path: string; nombre: string; datos: Buffer }, autor: AutorLibre) {
  const desde = numero();
  return salir(
    db,
    conversacionId,
    autor,
    { tipo: "audio", texto: null, adjunto: { path: archivo.path, mime: "audio/ogg", nombre: archivo.nombre } },
    "Audio",
    async () => enviarAudio(telefono, { id: await subirMedio(archivo.datos, OGG_OPUS, archivo.nombre, desde) }, true, desde),
  );
}

/** El saludo con voz (voz.ts): ya está en Storage, firmado. En la charla se ve el audio y, abajo,
 *  lo que dice. */
export async function mandarNotaDeVoz(
  db: SupabaseClient,
  conversacionId: string,
  telefono: string,
  audio: { path: string; url: string; mime: string; guion: string },
  autor: AutorLibre,
) {
  const desde = numero();
  return salir(
    db,
    conversacionId,
    autor,
    { tipo: "audio", texto: null, adjunto: { path: audio.path, mime: audio.mime, nombre: "saludo.ogg" }, transcripcion: audio.guion },
    `Audio: ${audio.guion}`,
    () => enviarAudio(telefono, audio.url, true, desde),
  );
}

/**
 * La propuesta con la plantilla de Meta «propuesta_lista» (plantilla-propuesta.ts): el PDF de
 * encabezado y el texto que eligió JS. Sale con la ventana de 24 h abierta o cerrada. En la
 * charla queda como un documento de ABA con el texto de la plantilla abajo, y Tomás lo ve.
 *
 * `odooAdjunto` (el botón de Odoo): la fila del hilo se anota PRIMERO y, si en los últimos
 * 10 minutos ya hay otra con el mismo PDF que no falló (salió o está saliendo), gana la más vieja
 * y ésta se borra con YaSalio, así dos clics seguidos no la mandan dos veces. Recién después
 * corre `archivo.subir` (el PDF a Storage) y sale.
 */
export async function mandarPropuesta(
  db: SupabaseClient,
  conversacionId: string,
  telefono: string,
  archivo: { path: string; subir?: () => Promise<void> },
  p: { nombre: string; numero: string; odooAdjunto?: number },
) {
  const desde = numero();
  const nombreArchivo = archivoPropuesta(p.numero);
  const texto = textoPropuesta(p.nombre, p.numero);
  const antes = p.odooAdjunto || archivo.subir
    ? async (filaId: string) => {
        if (p.odooAdjunto) {
          const { data } = await db
            .from("cli_hilo")
            .select("id, created_at, adjunto")
            .eq("conversacion_id", conversacionId)
            .eq("autor", "plantilla")
            .neq("estado", "error")
            .gte("created_at", new Date(Date.now() - REPETIDA_MS).toISOString());
          const mismas = ((data ?? []) as { id: string; created_at: string; adjunto: { odooAdjunto?: number } | null }[])
            .filter((h) => h.adjunto?.odooAdjunto === p.odooAdjunto)
            .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
          if (mismas.length && mismas[0].id !== filaId) throw new YaSalio("Esta misma propuesta ya salió a este cliente hace menos de 10 minutos.");
        }
        await archivo.subir?.();
      }
    : undefined;
  return salir(
    db,
    conversacionId,
    { autor: "plantilla" },
    { tipo: "document", texto, adjunto: { path: archivo.path, mime: "application/pdf", nombre: nombreArchivo, plantilla: PLANTILLA_PROPUESTA.nombre, ...(p.odooAdjunto ? { odooAdjunto: p.odooAdjunto } : {}) } },
    `Propuesta ${p.numero} (plantilla)`,
    async () => {
      const { data, error } = await db.storage.from(BUCKET).createSignedUrl(archivo.path, 3600);
      if (error || !data?.signedUrl) throw new Error(`No se pudo preparar el PDF: ${error?.message ?? "sin URL"}`);
      return enviarPlantilla(telefono, PLANTILLA_PROPUESTA, { documento: { link: data.signedUrl, nombre: nombreArchivo }, cuerpo: parametrosPropuesta(p.nombre, p.numero) }, desde);
    },
    antes,
  );
}

/**
 * El seguimiento de una propuesta con la plantilla «seguimiento_propuesta» (seguimiento/): el
 * nombre, la obra y la pregunta que escribió Tomás después de leer la charla. Uno solo por charla
 * y día, aunque el cliente tenga varias propuestas: la fila se anota primero y, si ya hay otra de
 * hoy en la charla que no falló, gana la más vieja (YaSalio).
 */
export async function mandarSeguimiento(
  db: SupabaseClient,
  conversacionId: string,
  telefono: string,
  p: { nombre: string; obra: string; pregunta: string; leads: number[]; fecha: string; numeroNuevo?: boolean; contexto?: string; propuestas?: string[]; intento?: number },
) {
  const desde = numero();
  const params = [limpiarParametro(p.nombre) || "cómo estás", limpiarParametro(p.obra, 80), limpiarParametro(p.pregunta, 160)];
  const plantilla = p.numeroNuevo ? PLANTILLA_NUMERO_NUEVO : PLANTILLA_SEGUIMIENTO;
  const texto = textoSeguimiento(params[0], params[1], params[2], !!p.numeroNuevo);
  return salir(
    db,
    conversacionId,
    { autor: "plantilla" },
    {
      tipo: "text",
      texto,
      // propuestas, obra e intento: para la pestaña «Seguimientos» de la bandeja (seguimiento/en-bandeja.ts).
      adjunto: { plantilla: plantilla.nombre, lead: p.leads[0], leads: p.leads, fecha: p.fecha, obra: params[1], ...(p.intento ? { intento: p.intento } : {}), ...(p.propuestas?.length ? { propuestas: p.propuestas } : {}), ...(p.contexto ? { contexto: p.contexto.slice(0, 1200) } : {}) },
    },
    texto.replace(/\s+/g, " "),
    () => enviarPlantilla(telefono, plantilla, { cuerpo: params }, desde),
    async (filaId) => {
      const { data } = await db
        .from("cli_hilo")
        .select("id, created_at, adjunto")
        .eq("conversacion_id", conversacionId)
        .eq("autor", "plantilla")
        .neq("estado", "error")
        .in("adjunto->>plantilla", PLANTILLAS_SEGUIMIENTO)
        .eq("adjunto->>fecha", p.fecha);
      const mismas = ((data ?? []) as { id: string; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      if (mismas.length && mismas[0].id !== filaId) throw new YaSalio("A este cliente ya le salió un seguimiento hoy.");
      // El tope de presentaciones del día se cuenta con la fila ya anotada (dos corridas a la vez
      // no lo pasan): si la mía no entra entre las primeras, no sale (revisión 08/12).
      if (p.numeroNuevo) {
        const { data: deHoy } = await db
          .from("cli_hilo")
          .select("id, created_at")
          .eq("autor", "plantilla")
          .eq("adjunto->>plantilla", PLANTILLA_NUMERO_NUEVO.nombre)
          .eq("adjunto->>fecha", p.fecha)
          .neq("estado", "error");
        const orden = ((deHoy ?? []) as { id: string; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
        if (orden.findIndex((f) => f.id === filaId) >= TOPE_PRESENTACIONES_DIA) throw new TopeDelDia("Ya salieron las presentaciones de hoy.");
      }
    },
  );
}

/**
 * La plantilla «consulta_recibida» (mail/correr.ts): el primer WhatsApp a quien escribió por mail o
 * por el formulario de la web. Una sola por mail: si ya salió (o está saliendo) la de ese mail, gana
 * la más vieja (YaSalio).
 */
export async function mandarConsultaRecibida(
  db: SupabaseClient,
  conversacionId: string,
  telefono: string,
  p: { nombre: string; consulta: string; gmailId: string; canal: "web" | "mail" },
) {
  const desde = numero();
  const params = [limpiarParametro(p.nombre) || "cómo estás", limpiarParametro(p.consulta, 100)];
  const texto = textoConsulta(params[0], params[1]);
  return salir(
    db,
    conversacionId,
    { autor: "plantilla" },
    { tipo: "text", texto, adjunto: { plantilla: PLANTILLA_CONSULTA.nombre, gmail: p.gmailId, canal: p.canal } },
    texto.replace(/\s+/g, " "),
    () => enviarPlantilla(telefono, PLANTILLA_CONSULTA, { cuerpo: params }, desde),
    async (filaId) => {
      const { data } = await db
        .from("cli_hilo")
        .select("id, created_at")
        .eq("conversacion_id", conversacionId)
        .eq("autor", "plantilla")
        .neq("estado", "error")
        .eq("adjunto->>gmail", p.gmailId);
      const mismas = ((data ?? []) as { id: string; created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
      if (mismas.length && mismas[0].id !== filaId) throw new YaSalio("La plantilla de este mail ya salió.");
    },
  );
}
