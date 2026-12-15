// Las consultas que llegan por mail (JS, 08/12). SOLO server-side. Lo corre el cron cada 5 minutos.
//
// Para cada mail nuevo de la casilla (lo que llega a info@ y el formulario de la web):
//   1. se anota en cli_mails (una sola vez: el gmail_id es único);
//   2. la IA dice si es un pedido de presupuesto nuevo (clasificar.ts); lo demás no se toca;
//   3. con celular: la charla del teléfono (la abierta, la última cerrada o una nueva) recibe el
//      mail y sus adjuntos como mensajes del cliente (así queda todo en el hilo y Tomás los lee), y
//      sale la plantilla «consulta_recibida». De 21 a 8 espera a las 8, salvo que sea urgente.
//      Si el cliente escribió por WhatsApp en las últimas 24 h, no hay plantilla: el mail se suma y,
//      si la charla la tiene Tomás, contesta él (después de la corrida: `atender`). Si la tiene una
//      persona, se le avisa. Si ya salió una plantilla en las últimas 24 h, sólo se suma;
//   4. sin celular: se le contesta el mail pidiéndolo (con Reply-To a info@), y cuando contesta con
//      un celular (se reconoce por In-Reply-To/References, no por el hilo de Gmail, que junta los
//      formularios), sigue en 3;
//   5. en Gmail queda la etiqueta «Tomás».
// Un error pasajero se reintenta dos veces más; al tercero queda en error y se avisa a JS.
// Con `simular`, lee y clasifica, y devuelve lo que haría sin escribir ni mandar nada.

import type { SupabaseClient } from "@supabase/supabase-js";
import { crearAlertas } from "@/lib/alertas/servicio";
import { numeroClientes, variantesTelefono } from "@/lib/whatsapp/api";
import { mandarConsultaRecibida, YaSalio } from "../envio";
import { extension, nombreSeguro } from "../entrante";
import { iaClientesActiva } from "../interruptor";
import { nombreParaPlantilla } from "../plantilla-propuesta";
import { avisarPush } from "../push";
import { puedeTextoLibre } from "../ventana";
import { telefonoLegible } from "../vista";
import { anotarEvento, BUCKET, charlaPara } from "../webhook";
import { clasificarMail, consultaParaPlantilla, type ClasificacionMail } from "./clasificar";
import type { MailPendiente } from "./vincular";
import { archivarGmail, bajarAdjuntoGmail, buscarMensajes, direccionesPropias, etiquetar, leerMensajeGmail, mandarMail, messageIdDe } from "./gmail";
import {
  aCelular, armarMail, busquedaGmail, CASILLA_INFO, celularConfirmado, celularesDelTexto, DOMINIO_ABA, esDeNoche, esFormulario, ETIQUETA_GMAIL, leerMail,
  PLANTILLA_CONSULTA, sinCitas, textoPidiendoCelular, type MailLeido,
} from "./leer";

/** Por corrida: la función tiene 300 s y cada mail lleva la IA, los adjuntos y la plantilla. */
const MAX_POR_CORRIDA = 8;
/** Un mail que quedó «nuevo» más que esto (la corrida se cortó) se vuelve a tomar. */
const TRABADO_MS = 15 * 60_000;
/** Un error pasajero se reintenta en la corrida siguiente, hasta este número de intentos. */
const MAX_INTENTOS = 3;
/** Los adjuntos que se pasan a la charla: los más pesados quedan sólo en el mail. */
const MAX_ADJUNTOS = 10;
const MAX_ADJUNTO_BYTES = 15 * 1024 * 1024;
const DIA_MS = 24 * 3_600_000;

export type FilaMail = {
  gmailId: string;
  canal: "web" | "mail";
  asunto: string;
  de: string | null;
  resultado: "no_es_pedido" | "pidio_celular" | "espera_8" | "plantilla" | "sumado" | "error" | "reintento" | "simulado";
  detalle: string;
  conversacionId?: string | null;
  telefono?: string | null;
};

export type ResultadoMail = { filas: FilaMail[]; pendientes: FilaMail[]; /** Charlas de Tomás que tienen que contestar (después de responder al cron). */ atender: string[] };

type Contexto = { ahora: Date; simular: boolean; numero: string; iaActiva: boolean; atender: Set<string> };
type Base = Omit<FilaMail, "resultado" | "detalle">;
type FilaCliMail = { id: string; gmail_id: string; estado: string; conversacion_id: string | null; telefono: string | null; datos: Record<string, unknown>; canal: "web" | "mail" };

async function parametro(db: SupabaseClient, clave: string): Promise<number> {
  const { data } = await db.from("cotizacion_parametros").select("valor").eq("clave", clave).maybeSingle();
  return Number(data?.valor ?? 0);
}

export async function mailActivo(db: SupabaseClient): Promise<boolean> {
  try {
    return (await parametro(db, "clientes_mail_activo")) === 1;
  } catch {
    return false;
  }
}

export async function correrMail(db: SupabaseClient, o: { simular?: boolean; ahora?: Date } = {}): Promise<ResultadoMail> {
  const ahora = o.ahora ?? new Date();
  const simular = !!o.simular;
  const numero = numeroClientes();
  if (!numero) throw new Error("Falta WHATSAPP_CLIENTES_PHONE_NUMBER_ID.");
  let desde = await parametro(db, "clientes_mail_desde");
  if (!desde) {
    if (!simular) return { filas: [], pendientes: [], atender: [] };
    desde = Math.floor(ahora.getTime() / 1000) - 3 * 86_400;
  }
  const c: Contexto = { ahora, simular, numero, iaActiva: await iaClientesActiva(db), atender: new Set() };

  const ids = await buscarMensajes(busquedaGmail(desde));
  const vistos = new Map<string, { estado: string; updated_at: string }>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await db.from("cli_mails").select("gmail_id, estado, updated_at").in("gmail_id", ids.slice(i, i + 100).map((x) => x.id));
    for (const v of (data ?? []) as { gmail_id: string; estado: string; updated_at: string }[]) vistos.set(v.gmail_id, v);
  }
  const porHacer = ids
    .filter((x) => {
      const v = vistos.get(x.id);
      return !v || (v.estado === "nuevo" && ahora.getTime() - Date.parse(v.updated_at) > TRABADO_MS);
    })
    .reverse() // del más viejo al más nuevo
    .slice(0, MAX_POR_CORRIDA);

  const filas: FilaMail[] = [];
  for (const x of porHacer) {
    try {
      const f = await unMail(db, x.id, c);
      if (f) filas.push(f);
    } catch (e) {
      const detalle = e instanceof Error ? e.message : String(e);
      console.error("[mail]", x.id, e);
      filas.push(simular ? { gmailId: x.id, canal: "mail", asunto: "", de: null, resultado: "error", detalle } : await fallo(db, x.id, detalle));
    }
  }
  const pendientes = esDeNoche(ahora) ? [] : await mandarLosDeLaNoche(db, c);
  return { filas, pendientes, atender: [...c.atender] };
}

/** Un error: se reintenta (la fila vuelve a «nuevo», vieja) hasta MAX_INTENTOS; después, error y aviso. */
async function fallo(db: SupabaseClient, gmailId: string, detalle: string): Promise<FilaMail> {
  const { data } = await db.from("cli_mails").select("intentos, canal, asunto, de").eq("gmail_id", gmailId).maybeSingle();
  const intentos = Number(data?.intentos ?? 0) + 1;
  const base = { gmailId, canal: (data?.canal as "web" | "mail") ?? "mail", asunto: (data?.asunto as string) ?? "", de: (data?.de as string) ?? null };
  if (!data) return { ...base, resultado: "error", detalle };
  if (intentos < MAX_INTENTOS) {
    // Vieja a propósito: la corrida siguiente la toma como trabada.
    await db.from("cli_mails").update({ estado: "nuevo", intentos, error: detalle.slice(0, 500), updated_at: new Date(Date.now() - TRABADO_MS - 1000).toISOString() }).eq("gmail_id", gmailId);
    return { ...base, resultado: "reintento", detalle: `se reintenta: ${detalle}` };
  }
  await db.from("cli_mails").update({ estado: "error", intentos, error: detalle.slice(0, 500), updated_at: new Date().toISOString() }).eq("gmail_id", gmailId);
  await avisarJS(db, gmailId, `No se pudo procesar un mail: ${base.asunto || "(sin asunto)"}`, `De: ${base.de ?? "?"}\n${detalle}`);
  return { ...base, resultado: "error", detalle };
}

/** Un aviso a JS (Alertas): lo que tiene que ver una persona y no tiene charla donde avisar. */
async function avisarJS(db: SupabaseClient, gmailId: string, titulo: string, descripcion: string): Promise<void> {
  try {
    const { data } = await db.from("user_profiles").select("id").ilike("nombre", "joaqu%").ilike("apellido", "stepansky").eq("activo", true);
    const js = data?.length === 1 ? (data[0].id as string) : null;
    await crearAlertas(db, [{
      tipo: "asistente_aviso",
      clave: `mail_clientes:${gmailId}`,
      titulo: titulo.slice(0, 200),
      descripcion: `${descripcion}\n\nEstá en tu casilla con la etiqueta «${ETIQUETA_GMAIL}».`.slice(0, 3000),
      prioridad: "alta",
      enlace: "/comercial/clientes",
      ...(js ? { destinatarioId: js } : { destinatarioRol: "comercial" as const }),
    }]);
  } catch (e) {
    console.error("[mail] aviso", e);
  }
}

/** Anota el mail como «nuevo» (gana una sola corrida). false si otra ya lo tomó. */
async function tomar(db: SupabaseClient, l: MailLeido, canal: "web" | "mail"): Promise<boolean> {
  const fila = { gmail_id: l.gmailId, hilo_gmail: l.hiloGmail, message_id: l.messageId, canal, de: l.formulario?.email ?? l.de, asunto: l.asunto.slice(0, 300), recibido_at: l.fecha, estado: "nuevo", updated_at: new Date().toISOString() };
  const { error } = await db.from("cli_mails").insert(fila);
  if (!error) return true;
  if (error.code !== "23505") throw new Error(`No se pudo anotar el mail: ${error.message}`);
  // Ya estaba: sólo si quedó trabado en «nuevo» (una corrida cortada o un reintento).
  const { data } = await db.from("cli_mails").update({ updated_at: new Date().toISOString() }).eq("gmail_id", l.gmailId).eq("estado", "nuevo").lt("updated_at", new Date(Date.now() - TRABADO_MS).toISOString()).select("id");
  return !!data?.length;
}

async function terminar(db: SupabaseClient, gmailId: string, cambios: Record<string, unknown>): Promise<void> {
  await db.from("cli_mails").update({ ...cambios, updated_at: new Date().toISOString() }).eq("gmail_id", gmailId);
}

async function unMail(db: SupabaseClient, gmailId: string, c: Contexto): Promise<FilaMail | null> {
  const l = leerMail(await leerMensajeGmail(gmailId));
  const deLaWeb = esFormulario(l.asunto);
  const canal: "web" | "mail" = deLaWeb ? "web" : "mail";
  const base: Base = { gmailId, canal, asunto: l.asunto, de: l.formulario?.email ?? l.de };

  // Lo que manda alguien de ABA (con copia a info@) no es de un cliente. El formulario sí: sale de js@.
  if (!deLaWeb && l.de?.endsWith(`@${DOMINIO_ABA}`)) {
    if (!c.simular) {
      if (!(await tomar(db, l, canal))) return null;
      await terminar(db, gmailId, { estado: "no_es_pedido", datos: { motivo: "lo mandó alguien de ABA" } });
    }
    return { ...base, resultado: c.simular ? "simulado" : "no_es_pedido", detalle: "lo mandó alguien de ABA" };
  }
  if (!c.simular && !(await tomar(db, l, canal))) return null;

  // ¿Responde a un mail nuestro (el que le pidió el celular) o a uno que ya está en una charla?
  // Por In-Reply-To/References: el hilo de Gmail junta los formularios de clientes distintos.
  if (!deLaWeb && l.respondeA.length) {
    const sel = "id, gmail_id, estado, conversacion_id, telefono, datos, canal";
    const [{ data: aNuestro }, { data: aSuyo }] = await Promise.all([
      db.from("cli_mails").select(sel).in("respuesta_message_id", l.respondeA).neq("gmail_id", gmailId).order("created_at").limit(1),
      db.from("cli_mails").select(sel).in("message_id", l.respondeA).neq("gmail_id", gmailId).not("conversacion_id", "is", null).order("created_at").limit(1),
    ]);
    const pidio = (aNuestro?.[0] as FilaCliMail | undefined) ?? null;
    // Le pedimos un celular (también si el WhatsApp no le llegó y ya hay charla): su respuesta lo trae.
    if (pidio?.estado === "pidio_celular") return await respuestaAlPedido(db, l, pidio, c, base);
    const conCharla = pidio?.conversacion_id ? pidio : ((aSuyo?.[0] as FilaCliMail | undefined) ?? null);
    if (conCharla) return await respuestaConCharla(db, l, conCharla, c, base);
  }

  const clas = await clasificarMail(l);
  if (clas.tipo !== "pedido_nuevo") {
    if (!c.simular) await terminar(db, gmailId, { estado: "no_es_pedido", datos: clas });
    return { ...base, resultado: c.simular ? "simulado" : "no_es_pedido", detalle: `${clas.tipo}: ${clas.motivo}` };
  }

  const telefono = celularDelMail(l, clas);
  if (!telefono) return await pedirCelular(db, l, clas, c, base);
  return await conCelular(db, [l], telefono, clas, canal, c, base);
}

/** El celular del formulario (si es celular) o el que está escrito en el mail y dio la IA. */
function celularDelMail(l: MailLeido, clas: ClasificacionMail): string | null {
  return aCelular(l.formulario?.telefono) ?? celularConfirmado(clas.celular, l.texto);
}

function mailDelCliente(l: MailLeido, clas: ClasificacionMail | null): string | null {
  const candidatos = [l.formulario?.email, clas?.mail_cliente, l.responderA, l.de].map((x) => x?.trim().toLowerCase() ?? "");
  return candidatos.find((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && !x.endsWith(`@${DOMINIO_ABA}`)) ?? null;
}

async function pedirCelular(db: SupabaseClient, l: MailLeido, clas: ClasificacionMail, c: Contexto, base: Base, conversacionId: string | null = null): Promise<FilaMail> {
  const para = mailDelCliente(l, clas);
  if (!para) {
    if (!c.simular) {
      await terminar(db, l.gmailId, { estado: "error", datos: clas, conversacion_id: conversacionId, error: "Pedido de presupuesto sin celular ni mail para contestar." });
      await avisarJS(db, l.gmailId, `Consulta sin celular ni mail: ${clas.consulta ?? l.asunto}`, `${clas.resumen ?? ""}\nTomás no tiene cómo contestarle: lo ve una persona.`);
    }
    return { ...base, resultado: c.simular ? "simulado" : "error", detalle: "pedido sin celular ni mail para contestar" };
  }
  if (c.simular) return { ...base, resultado: "simulado", detalle: `pedido sin celular: le contestaría el mail a ${para} pidiéndolo (${clas.consulta ?? ""})` };
  // Se anota ANTES de mandar: si la función se corta, mejor que no salga a que salga dos veces.
  await terminar(db, l.gmailId, { estado: "pidio_celular", conversacion_id: conversacionId, datos: { ...clas, mail_cliente: para } });
  const propias = await direccionesPropias().catch(() => [] as string[]);
  const de = propias.includes(CASILLA_INFO) ? CASILLA_INFO : propias[0] ?? CASILLA_INFO;
  // El formulario llega de js@ a js@, y el reenvío es de alguien de ABA: la respuesta va como un
  // mail nuevo al cliente (no en ese hilo).
  const nuevo = esFormulario(l.asunto) || !!l.reenvio;
  const crudo = armarMail({
    de,
    para,
    asunto: esFormulario(l.asunto) ? "Tu consulta en Andamios Buenos Aires" : l.reenvio ? `Re: ${l.asunto || "Tu consulta"}` : l.asunto || "Tu consulta",
    texto: textoPidiendoCelular(clas.nombre ?? l.formulario?.nombre?.split(/\s+/)[0] ?? null),
    ...(nuevo ? {} : { responde: { messageId: l.messageId, referencias: l.referencias } }),
  });
  try {
    const enviado = await mandarMail(crudo, nuevo ? null : l.hiloGmail);
    const respuesta = await messageIdDe(enviado.id).catch(() => null);
    await terminar(db, l.gmailId, { respuesta_message_id: respuesta });
  } catch (e) {
    await terminar(db, l.gmailId, { estado: "error", error: `No salió el mail pidiendo el celular: ${e instanceof Error ? e.message : e}`.slice(0, 500) });
    throw e;
  }
  await etiquetar(l.gmailId, ETIQUETA_GMAIL).catch(() => {});
  return { ...base, resultado: "pidio_celular", detalle: `se le contestó a ${para} pidiendo un celular`, conversacionId };
}

/** Contestó el mail en el que le pedimos el celular. */
async function respuestaAlPedido(db: SupabaseClient, l: MailLeido, pidio: FilaCliMail, c: Contexto, base: Base): Promise<FilaMail> {
  const texto = sinCitas(l.texto);
  // Le pedimos un celular: un 11 4… sin el 15 también vale (si no tiene WhatsApp, la plantilla falla y se le vuelve a pedir).
  const candidatos = celularesDelTexto(texto, { aceptarAmbiguos: true });
  const clas = pidio.datos as unknown as ClasificacionMail;
  if (candidatos.length !== 1) {
    const detalle = candidatos.length ? "contestó con más de un número" : "contestó el mail sin un celular";
    if (!c.simular) {
      await terminar(db, l.gmailId, { estado: "error", datos: { respuesta_a: pidio.gmail_id }, error: detalle });
      await etiquetar(l.gmailId, ETIQUETA_GMAIL).catch(() => {});
      await avisarJS(db, l.gmailId, `Consulta por mail: ${detalle}`, `${clas.consulta ?? ""}\nLo que contestó: ${texto.slice(0, 500)}`);
    }
    return { ...base, resultado: c.simular ? "simulado" : "error", detalle };
  }
  const original = leerMail(await leerMensajeGmail(pidio.gmail_id));
  const r = await conCelular(db, [original, { ...l, texto }], candidatos[0], clas, pidio.canal, c, base);
  if (!c.simular) {
    await terminar(db, pidio.gmail_id, { estado: r.resultado === "reintento" ? "error" : r.resultado, conversacion_id: r.conversacionId ?? null, telefono: candidatos[0] });
    await terminar(db, l.gmailId, { estado: "sumado", conversacion_id: r.conversacionId ?? null, telefono: candidatos[0], datos: { respuesta_a: pidio.gmail_id } });
    await etiquetar(l.gmailId, ETIQUETA_GMAIL).catch(() => {});
  }
  return r;
}

/** Otro mail que responde a uno que ya está en una charla: se suma (reabriéndola si se cerró) y se avisa. */
async function respuestaConCharla(db: SupabaseClient, l: MailLeido, anterior: FilaCliMail, c: Contexto, base: Base): Promise<FilaMail> {
  if (c.simular) return { ...base, resultado: "simulado", detalle: "responde a un mail que ya está en una charla: se sumaría ahí" };
  let id = anterior.conversacion_id!;
  const { data: charla } = await db.from("cli_conversaciones").select("estado, telefono, ultimo_entrante_at, asistente_id").eq("id", id).maybeSingle();
  if (charla?.estado === "cerrada") {
    id = (await charlaPara(db, charla.telefono as string, c.numero, null, { iaActiva: c.iaActiva, reabrirCon: "Se reabrió: el cliente contestó por mail." })).id;
  }
  await sumarMails(db, id, [{ ...l, texto: sinCitas(l.texto) || l.texto }], base.canal);
  const deTomas = c.iaActiva && charla?.estado === "bot" && puedeTextoLibre(charla.ultimo_entrante_at as string | null, c.ahora.getTime());
  if (deTomas) c.atender.add(id);
  else {
    await anotarEvento(db, id, "El cliente contestó por mail (arriba). Tomás no contesta mails: si no escribe por WhatsApp, lo ve una persona.").catch(() => {});
    await avisarPush(db, { tipo: "necesita", conversacionId: id, texto: `Contestó por mail: ${l.asunto}`.slice(0, 120), soloPara: (charla?.asistente_id as string | null) ?? null });
  }
  await terminar(db, l.gmailId, { estado: "sumado", conversacion_id: id, telefono: anterior.telefono });
  await etiquetar(l.gmailId, ETIQUETA_GMAIL).catch(() => {});
  return { ...base, resultado: "sumado", detalle: "responde a un mail de una charla: se sumó ahí", conversacionId: id };
}

type CharlaAbierta = { id: string; estado: string; ultimo_entrante_at: string | null; asistente_id: string | null; opt_out: boolean };

/** ¿Ya salió (o espera las 8) una «consulta_recibida» en esta charla en las últimas 24 h? */
async function consultaReciente(db: SupabaseClient, conversacionId: string, ahora: Date): Promise<boolean> {
  const [{ count: salidas }, { count: esperando }] = await Promise.all([
    db.from("cli_hilo").select("id", { count: "exact", head: true }).eq("conversacion_id", conversacionId).eq("autor", "plantilla").eq("adjunto->>plantilla", PLANTILLA_CONSULTA.nombre).neq("estado", "error").gte("created_at", new Date(ahora.getTime() - DIA_MS).toISOString()),
    db.from("cli_mails").select("id", { count: "exact", head: true }).eq("conversacion_id", conversacionId).eq("estado", "espera_8"),
  ]);
  return (salidas ?? 0) + (esperando ?? 0) > 0;
}

async function conCelular(
  db: SupabaseClient,
  mails: MailLeido[],
  telefono: string,
  clas: ClasificacionMail,
  canal: "web" | "mail",
  c: Contexto,
  base: Base,
): Promise<FilaMail> {
  const principal = mails[0];
  const consulta = consultaParaPlantilla(clas.consulta);
  const nombre = nombreParaPlantilla([clas.nombre, principal.formulario?.nombre], { soloPersonas: true });
  const { data: abierta } = await db
    .from("cli_conversaciones")
    .select("id, estado, ultimo_entrante_at, asistente_id, opt_out")
    .in("telefono", variantesTelefono(telefono))
    .eq("phone_number_id", c.numero)
    .neq("estado", "cerrada")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const charlaAbierta = abierta as CharlaAbierta | null;
  const ventanaAbierta = !!charlaAbierta && puedeTextoLibre(charlaAbierta.ultimo_entrante_at, c.ahora.getTime());
  const deNoche = esDeNoche(c.ahora) && !clas.urgente;
  const deQuien = canal === "web" ? "el formulario de la web" : "mail";

  if (c.simular) {
    const que = charlaAbierta
      ? ventanaAbierta ? `se suma a la charla abierta (escribió por WhatsApp hace poco)${charlaAbierta.estado === "bot" ? " y contesta Tomás" : ""}` : charlaAbierta.estado === "bot" ? "se suma a la charla abierta y sale la plantilla" : "se suma a la charla abierta, que tiene una persona: se le avisa"
      : "charla nueva y sale la plantilla";
    return { ...base, resultado: "simulado", detalle: `${que}${deNoche ? " (a las 8)" : ""} · ${telefonoLegible(telefono)} · «${nombre}» · «${consulta}»`, telefono };
  }

  // Ya habla por WhatsApp (ventana abierta), la tiene una persona o Tomás está apagado: se suma, sin plantilla.
  if (charlaAbierta && (ventanaAbierta || charlaAbierta.estado !== "bot" || !c.iaActiva)) {
    const id = charlaAbierta.id;
    await sumarMails(db, id, mails, canal, { mailCliente: mailDelCliente(principal, clas), nombre: clas.nombre });
    if (ventanaAbierta && charlaAbierta.estado === "bot" && c.iaActiva) {
      await anotarEvento(db, id, `Llegó también una consulta de este cliente por ${deQuien} (arriba): la lee Tomás.`).catch(() => {});
      c.atender.add(id);
    } else {
      await anotarEvento(db, id, `Llegó una consulta de este cliente por ${deQuien} (arriba). No salió ningún WhatsApp: ${charlaAbierta.estado === "bot" ? "Tomás está apagado" : "la charla la tiene una persona"}.`).catch(() => {});
      await avisarPush(db, { tipo: "necesita", conversacionId: id, texto: `Consulta por ${deQuien}: ${consulta}`.slice(0, 120), soloPara: charlaAbierta.asistente_id });
    }
    await terminar(db, principal.gmailId, { estado: "sumado", conversacion_id: id, telefono, datos: clas });
    await etiquetar(principal.gmailId, ETIQUETA_GMAIL).catch(() => {});
    return { ...base, resultado: "sumado", detalle: ventanaAbierta ? "escribió por WhatsApp hace poco: se sumó a la charla" : "la charla la tiene una persona: se sumó y se le avisó", conversacionId: id, telefono };
  }

  // Charla nueva (o la última cerrada, que se reabre): la consulta es nueva, así que la atiende Tomás.
  const charla = charlaAbierta
    ? { id: charlaAbierta.id, nueva: false, reabierta: false, optOut: charlaAbierta.opt_out }
    : await charlaPara(db, telefono, c.numero, null, { iaActiva: c.iaActiva, reabrirCon: `Se reabrió por una consulta nueva que llegó por ${deQuien}.` });
  if (charla.reabierta && c.iaActiva) await db.from("cli_conversaciones").update({ estado: "bot", motivo: null }).eq("id", charla.id).eq("estado", "humano");
  // Otra consulta del mismo cliente hace poco (el formulario y un mail, dos mails): una sola plantilla.
  const repetida = await consultaReciente(db, charla.id, c.ahora);
  await sumarMails(db, charla.id, mails, canal, { mailCliente: mailDelCliente(principal, clas), nombre: clas.nombre, origen: true });
  await etiquetar(principal.gmailId, ETIQUETA_GMAIL).catch(() => {});

  if (charla.optOut || repetida) {
    const por = charla.optOut ? "el cliente había pedido que no le escribamos (BAJA)" : "ya le salió (o le sale a las 8) el WhatsApp por otra consulta";
    await anotarEvento(db, charla.id, `Llegó otra consulta por ${deQuien} (arriba). No salió otro WhatsApp: ${por}.`).catch(() => {});
    if (charla.optOut) await avisarPush(db, { tipo: "necesita", conversacionId: charla.id, texto: `Consulta por ${deQuien} (pidió BAJA): ${consulta}`.slice(0, 120) });
    await terminar(db, principal.gmailId, { estado: "sumado", conversacion_id: charla.id, telefono, datos: clas });
    return { ...base, resultado: "sumado", detalle: por, conversacionId: charla.id, telefono };
  }
  if (deNoche) {
    await anotarEvento(db, charla.id, "Llegó de noche: el WhatsApp a este cliente sale a las 8.").catch(() => {});
    await terminar(db, principal.gmailId, { estado: "espera_8", conversacion_id: charla.id, telefono, datos: { ...clas, plantilla: { nombre, consulta } } });
    return { ...base, resultado: "espera_8", detalle: `sale a las 8 · «${consulta}»`, conversacionId: charla.id, telefono };
  }
  return await mandarPlantilla(db, { gmailId: principal.gmailId, conversacionId: charla.id, telefono, nombre, consulta, canal, clas }, base);
}

async function mandarPlantilla(
  db: SupabaseClient,
  p: { gmailId: string; conversacionId: string; telefono: string; nombre: string; consulta: string; canal: "web" | "mail"; clas: ClasificacionMail },
  base: Base,
): Promise<FilaMail> {
  try {
    await mandarConsultaRecibida(db, p.conversacionId, p.telefono, { nombre: p.nombre, consulta: p.consulta, gmailId: p.gmailId, canal: p.canal });
  } catch (e) {
    if (e instanceof YaSalio) {
      await terminar(db, p.gmailId, { estado: "plantilla", conversacion_id: p.conversacionId, telefono: p.telefono });
      return { ...base, resultado: "plantilla", detalle: "ya había salido", conversacionId: p.conversacionId, telefono: p.telefono };
    }
    const m = e instanceof Error ? e.message : String(e);
    await terminar(db, p.gmailId, { estado: "plantilla", conversacion_id: p.conversacionId, telefono: p.telefono, datos: p.clas, error: m.slice(0, 500) });
    // Meta no la aceptó: lo mismo que si no llega (sin WhatsApp → se le pide otro celular por mail).
    await plantillaNoLlego(db, p.gmailId, m);
    return { ...base, resultado: "error", detalle: `no salió la plantilla: ${m}`, conversacionId: p.conversacionId, telefono: p.telefono };
  }
  // Si contesta, Tomás no lo saluda como a un cliente nuevo: la plantilla ya lo presentó.
  await db.from("cli_conversaciones").update({ ia_saludo_at: new Date().toISOString() }).eq("id", p.conversacionId).is("ia_saludo_at", null).then(() => {}, () => {});
  await terminar(db, p.gmailId, { estado: "plantilla", conversacion_id: p.conversacionId, telefono: p.telefono, datos: p.clas, plantilla_at: new Date().toISOString() });
  return { ...base, resultado: "plantilla", detalle: `salió la plantilla · «${p.consulta}»`, conversacionId: p.conversacionId, telefono: p.telefono };
}

/**
 * La plantilla de un mail no le llegó (Meta no la aceptó, o avisó después que falló: el número no
 * tiene WhatsApp, webhook.ts → registrarStatuses). Si hay un mail para contestarle, se le pide otro
 * celular; si no, se avisa. Una sola vez por mail.
 */
export async function plantillaNoLlego(db: SupabaseClient, gmailId: string, motivo: string): Promise<void> {
  const { data } = await db.from("cli_mails").update({ estado: "error", error: `No le llegó el WhatsApp: ${motivo}`.slice(0, 500), updated_at: new Date().toISOString() }).eq("gmail_id", gmailId).eq("estado", "plantilla").select("conversacion_id, datos, canal, asunto, de");
  const fila = data?.[0] as { conversacion_id: string | null; datos: Record<string, unknown>; canal: "web" | "mail"; asunto: string | null; de: string | null } | undefined;
  if (!fila) return;
  const clas = fila.datos as unknown as ClasificacionMail;
  const base: Base = { gmailId, canal: fila.canal, asunto: fila.asunto ?? "", de: fila.de };
  try {
    const l = leerMail(await leerMensajeGmail(gmailId));
    if (mailDelCliente(l, clas)) {
      await pedirCelular(db, l, clas, { ahora: new Date(), simular: false, numero: "", iaActiva: false, atender: new Set() }, base, fila.conversacion_id);
      if (fila.conversacion_id) await anotarEvento(db, fila.conversacion_id, "No le llegó el WhatsApp: se le contestó el mail pidiendo otro celular.").catch(() => {});
      return;
    }
  } catch (e) {
    console.error("[mail] plantillaNoLlego", gmailId, e);
  }
  if (fila.conversacion_id) await avisarPush(db, { tipo: "necesita", conversacionId: fila.conversacion_id, texto: `No le llegó el WhatsApp de una consulta por mail: ${clas.consulta ?? ""}`.slice(0, 120) });
  await avisarJS(db, gmailId, `No le llegó el WhatsApp a una consulta por mail: ${clas.consulta ?? fila.asunto ?? ""}`, `${motivo}\nNo hay un mail para pedirle otro celular: lo ve una persona.`);
}

/** Los que llegaron de noche: la plantilla sale desde las 8 (si nada cambió en la charla). */
async function mandarLosDeLaNoche(db: SupabaseClient, c: Contexto): Promise<FilaMail[]> {
  const { data } = await db.from("cli_mails").select("gmail_id, conversacion_id, telefono, datos, canal, asunto, de").eq("estado", "espera_8").order("created_at").limit(20);
  const out: FilaMail[] = [];
  for (const f of (data ?? []) as { gmail_id: string; conversacion_id: string | null; telefono: string | null; datos: Record<string, unknown>; canal: "web" | "mail"; asunto: string | null; de: string | null }[]) {
    const base: Base = { gmailId: f.gmail_id, canal: f.canal, asunto: f.asunto ?? "", de: f.de };
    const plantilla = (f.datos?.plantilla ?? {}) as { nombre?: string; consulta?: string };
    if (!f.conversacion_id || !f.telefono || !plantilla.consulta) continue;
    if (c.simular) {
      out.push({ ...base, resultado: "simulado", detalle: `saldría la plantilla de la noche · «${plantilla.consulta}»`, conversacionId: f.conversacion_id, telefono: f.telefono });
      continue;
    }
    const { data: charla } = await db.from("cli_conversaciones").select("estado, ultimo_entrante_at, opt_out, asistente_id").eq("id", f.conversacion_id).maybeSingle();
    // Escribió por WhatsApp durante la noche, la tomó una persona, se cerró o pidió BAJA: sin plantilla.
    const motivo = !charla ? "la charla ya no existe"
      : puedeTextoLibre(charla.ultimo_entrante_at as string | null, c.ahora.getTime()) ? "escribió por WhatsApp durante la noche"
      : charla.opt_out ? "pidió BAJA"
      : charla.estado !== "bot" ? `la charla está ${charla.estado === "cerrada" ? "cerrada" : "con una persona"}`
      : null;
    if (motivo) {
      await terminar(db, f.gmail_id, { estado: "sumado" });
      if (charla && charla.estado !== "bot" && charla.estado !== "cerrada") await avisarPush(db, { tipo: "necesita", conversacionId: f.conversacion_id, texto: `Consulta por mail sin contestar: ${plantilla.consulta}`.slice(0, 120), soloPara: (charla.asistente_id as string | null) ?? null });
      out.push({ ...base, resultado: "sumado", detalle: `sin plantilla: ${motivo}`, conversacionId: f.conversacion_id, telefono: f.telefono });
      continue;
    }
    out.push(await mandarPlantilla(db, { gmailId: f.gmail_id, conversacionId: f.conversacion_id, telefono: f.telefono, nombre: plantilla.nombre ?? "cómo estás", consulta: plantilla.consulta, canal: f.canal, clas: f.datos as unknown as ClasificacionMail }, base));
  }
  return out;
}

// ── El WhatsApp de una consulta que esperaba celular (JS, 15/12) ──────────────────────────

/** Las consultas por mail (o de la web) sin celular a las que les pedimos que escriban, de los últimos 3 días. */
export async function mailsEsperandoCelular(db: SupabaseClient, ahora: Date): Promise<MailPendiente[]> {
  const { data, error } = await db
    .from("cli_mails")
    .select("id, de, recibido_at, datos")
    .eq("estado", "pidio_celular")
    .gte("recibido_at", new Date(ahora.getTime() - 3 * DIA_MS).toISOString())
    .order("recibido_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(`No se pudieron leer las consultas por mail: ${error.message}`);
  return ((data ?? []) as { id: string; de: string; recibido_at: string; datos: Record<string, unknown> | null }[]).map((f) => ({
    id: f.id, recibido: f.recibido_at, de: f.de,
    nombre: typeof f.datos?.nombre === "string" ? f.datos.nombre : null,
    empresa: typeof f.datos?.empresa === "string" ? f.datos.empresa : null,
    mailCliente: typeof f.datos?.mail_cliente === "string" ? f.datos.mail_cliente : null,
  }));
}

/**
 * Este WhatsApp es de una consulta que esperaba celular (vincular.ts): el mail y sus adjuntos entran
 * a la charla como si hubiera llegado con el celular (el mail y el nombre a la ficha, origen «mail»
 * o «web»), la consulta queda «sumada» con este teléfono y en Gmail se etiqueta y se archiva. Se
 * toma la fila primero: dos turnos a la vez no la suman dos veces. Si Gmail falla, vuelve a esperar.
 */
export async function vincularMailACharla(db: SupabaseClient, p: { mailId: string; conversacionId: string; telefono: string }): Promise<boolean> {
  const { data } = await db.from("cli_mails").select("id, gmail_id, estado, conversacion_id, telefono, datos, canal, recibido_at").eq("id", p.mailId).maybeSingle();
  const fila = data as (FilaCliMail & { recibido_at: string }) | null;
  if (!fila || fila.estado !== "pidio_celular") return false;
  const { data: tomada } = await db.from("cli_mails")
    .update({ estado: "sumado", conversacion_id: p.conversacionId, telefono: p.telefono, updated_at: new Date().toISOString() })
    .eq("id", fila.id).eq("estado", "pidio_celular").select("id");
  if (!tomada?.length) return false;
  try {
    const original = leerMail(await leerMensajeGmail(fila.gmail_id));
    const clas = (fila.datos ?? {}) as unknown as ClasificacionMail;
    const mailCliente = typeof fila.datos?.mail_cliente === "string" ? fila.datos.mail_cliente : mailDelCliente(original, clas);
    await sumarMails(db, p.conversacionId, [original], fila.canal, { mailCliente, nombre: clas.nombre, origen: true });
    await etiquetar(fila.gmail_id, ETIQUETA_GMAIL).catch(() => {});
    const hora = new Date(fila.recibido_at).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    await anotarEvento(db, p.conversacionId, `Este WhatsApp es de la consulta que llegó por ${fila.canal === "web" ? "el formulario de la web" : "mail"} el ${hora} sin celular (le pedimos que nos escriba por acá): se sumó a la charla con sus adjuntos.`).catch(() => {});
    return true;
  } catch (e) {
    await db.from("cli_mails").update({ estado: "pidio_celular", conversacion_id: null, telefono: null, error: `No se pudo sumar a la charla del WhatsApp: ${e instanceof Error ? e.message : e}`.slice(0, 500), updated_at: new Date().toISOString() }).eq("id", fila.id);
    throw e;
  }
}

/**
 * Los mails en la charla, como mensajes del cliente: el texto (tipo «email») y cada adjunto (foto o
 * archivo, en Storage como los de WhatsApp). Tomás los lee cuando le toca; la ventana de 24 h no
 * cambia (no tocan ultimo_entrante_at). Un mail que ya está en la charla no se vuelve a sumar (una
 * corrida cortada que se retoma). La ficha: el mail y el nombre, si no estaban.
 */
async function sumarMails(
  db: SupabaseClient,
  conversacionId: string,
  mails: MailLeido[],
  canal: "web" | "mail",
  o: { mailCliente?: string | null; nombre?: string | null; origen?: boolean } = {},
): Promise<void> {
  // Ya en la bandeja: se archivan en Gmail (JS, 09/12: «así ya sé que se están continuando desde
  // la app»). Sólo sale de Recibidos; la etiqueta «Tomás» y el mail quedan. Si falla, no importa.
  const archivar = () => Promise.all(mails.map((l) => archivarGmail(l.gmailId).catch((e) => console.error("[mail] archivar", l.gmailId, e))));
  let sumados = 0;
  for (const l of mails) {
    const { count } = await db.from("cli_hilo").select("id", { count: "exact", head: true }).eq("conversacion_id", conversacionId).eq("tipo", "email").eq("adjunto->>gmail", l.gmailId);
    if (count) continue;
    const { error } = await db.from("cli_hilo").insert({
      conversacion_id: conversacionId,
      direccion: "entrante",
      autor: "cliente",
      tipo: "email",
      texto: l.texto.slice(0, 20_000) || "(mail sin texto)",
      adjunto: { canal, asunto: l.asunto.slice(0, 300), de: l.formulario?.email ?? l.de, gmail: l.gmailId },
      estado: "recibido",
      momento: l.fecha,
    });
    if (error) throw new Error(`No se pudo anotar el mail en la charla: ${error.message}`);
    sumados++;
    let n = 0;
    for (const a of l.adjuntos) {
      if (n >= MAX_ADJUNTOS || a.bytes > MAX_ADJUNTO_BYTES) continue;
      try {
        const datos = await bajarAdjuntoGmail(l.gmailId, a.adjuntoId);
        const nombre = a.nombre || `archivo.${extension(a.mime)}`;
        const path = `clientes/${conversacionId}/mail-${l.gmailId}-${n}-${nombreSeguro(nombre)}`;
        const { error: e1 } = await db.storage.from(BUCKET).upload(path, datos, { contentType: a.mime, upsert: true });
        if (e1) throw new Error(e1.message);
        const foto = /^image\/(jpeg|png|webp|gif)$/.test(a.mime);
        await db.from("cli_hilo").insert({
          conversacion_id: conversacionId,
          direccion: "entrante",
          autor: "cliente",
          tipo: foto ? "image" : "document",
          texto: null,
          adjunto: { path, mime: a.mime, nombre, bytes: datos.length, canal },
          estado: "recibido",
          momento: l.fecha,
        });
        n++;
      } catch (e) {
        console.error("[mail] adjunto", l.gmailId, a.nombre, e);
      }
    }
  }
  if (!sumados) {
    await archivar();
    return;
  }
  await archivar();
  const ultimo = mails.at(-1)!;
  // La ficha y sin_leer se leen recién ahora (lo más cerca posible de escribirlos).
  const { data: actual } = await db.from("cli_conversaciones").select("sin_leer, origen, ficha").eq("id", conversacionId).maybeSingle();
  const ficha = { ...((actual?.ficha as Record<string, unknown> | null) ?? {}) };
  if (o.mailCliente && !ficha.mail) ficha.mail = o.mailCliente;
  if (o.nombre && !ficha.contacto) ficha.contacto = o.nombre;
  await db.from("cli_conversaciones").update({
    ultimo_mensaje_at: new Date().toISOString(),
    ultimo_resumen: `${canal === "web" ? "Formulario web" : "Mail"}: ${ultimo.asunto && !esFormulario(ultimo.asunto) ? ultimo.asunto : ultimo.texto}`.replace(/\s+/g, " ").slice(0, 160),
    sin_leer: Number(actual?.sin_leer ?? 0) + sumados,
    ...(o.origen && !actual?.origen ? { origen: canal } : {}),
    ficha,
    updated_at: new Date().toISOString(),
  }).eq("id", conversacionId);
}
