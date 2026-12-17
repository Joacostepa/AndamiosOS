// El seguimiento de las propuestas por Tomás (JS, 08/12): las reglas que NO dependen del modelo.
// Puro, con tests (reglas.test.ts).
//
// JS: «andamios es una pyme familiar, no quiero que pierda la cercanía con los clientes, y
// siempre es importante que antes de enviar nada lea la charla». Va en automático (sin
// aprobación), así que lo que nunca tiene que pasar lo decide el código, no el modelo: los
// «bloqueos». Con un bloqueo no sale nada, diga lo que diga el modelo. El modelo lee la charla
// igual, para la nota de Odoo y para lo que sólo se ve leyendo (contrató a otro, dio una fecha).
//
// Los criterios salen de la skill de seguimiento manual de JS
// (~/.claude/skills/seguimiento-whatsapp/SKILL.md): próximo contacto a 7 días después de
// escribir, 10 si se saltea, nunca fin de semana, y a los 3 mensajes sin respuesta se le
// propone a JS cerrarla (nunca se marca perdida sola).

import { diaIso, sumarDias, type Feriados } from "../../tablero/dias-habiles.ts";
import { esContestadorAutomatico } from "../saludo.ts";

/** De lunes a viernes sin feriados (el «hábil» del tablero incluye el sábado; acá no: JS). */
export function esDiaDeOficina(fecha: string, feriados: Feriados): boolean {
  return diaIso(fecha) <= 5 && !feriados.has(fecha);
}

function siguienteDeOficina(fecha: string, feriados: Feriados): string {
  let f = fecha;
  for (let i = 0; i < 31 && !esDiaDeOficina(f, feriados); i++) f = sumarDias(f, 1);
  return f;
}

export const PLANTILLA_SEGUIMIENTO = { nombre: "seguimiento_propuesta", idioma: "es_AR" } as const;
/**
 * El primer seguimiento a un cliente que venía hablando por el celular de JS (08/12: «que todo el
 * seguimiento pase por el número de Tomás»): presenta el número nuevo. Después, la de siempre.
 */
export const PLANTILLA_NUMERO_NUEVO = { nombre: "seguimiento_numero_nuevo", idioma: "es_AR" } as const;
export const PLANTILLAS_SEGUIMIENTO: string[] = [PLANTILLA_SEGUIMIENTO.nombre, PLANTILLA_NUMERO_NUEVO.nombre];
/**
 * Las presentaciones del número nuevo por día. JS (08/12): «lo del tope no hace falta, podés hacer
 * todas mañana». Queda alto como cinturón (Meta mide las quejas de cada número).
 */
export const TOPE_PRESENTACIONES_DIA = 200;

/** El texto fijo de la plantilla; {{3}} es la pregunta que escribe Tomás. */
export const TEXTO_SEGUIMIENTO =
  "Hola {{1}}, cómo estás? Te escribo de Andamios Buenos Aires por la propuesta de {{2}}. {{3}} Quedamos atentos, saludos.";
export const TEXTO_NUMERO_NUEVO =
  "Hola {{1}}, cómo estás? Te escribo de Andamios Buenos Aires desde nuestro nuevo número para el seguimiento de las propuestas (agendalo así nos encontrás por acá). Por la propuesta de {{2}}: {{3}} Quedamos atentos, saludos.";

export const DIAS_DESPUES_DE_ESCRIBIR = 7;
export const DIAS_SI_SE_SALTEA = 10;
/** Si el cliente escribió en estos días, no se le hace seguimiento: la charla está viva. */
export const DIAS_RESPUESTA_RECIENTE = 7;
/** Si le escribimos (Tomás, alguien del equipo o una plantilla) en estos días, tampoco. */
export const DIAS_NUESTRO_RECIENTE = 4;
/**
 * JS (08/12): a los 3 sin respuesta, «una última pero muy sutil, dando a entender que se cierra el
 * seguimiento», y si tampoco contesta, se cierra. El 4º es la despedida; después del 4º, perdida.
 */
export const MAX_SIN_RESPUESTA = 3;
export const INTENTO_DESPEDIDA = MAX_SIN_RESPUESTA + 1;

export type ItemSeguimiento = {
  direccion: "entrante" | "saliente" | "evento";
  autor: "cliente" | "persona" | "sistema" | "ia" | "plantilla";
  momento: string;
  texto?: string | null;
  transcripcion?: string | null;
  adjunto?: Record<string, unknown> | null;
  /** «error»: no le llegó (Meta lo rechazó): no cuenta como escrito. */
  estado?: string | null;
  tipo?: string | null;
};

export type Bloqueo =
  | "dio_de_baja"
  | "le_debemos_respuesta"
  | "respondio_hace_poco"
  | "le_escribimos_hace_poco"
  | "pendiente_nuestro"
  | "sin_respuesta_tras_despedida"
  | "charla_con_persona"
  | "seguimiento_manual_reciente";

/**
 * Los frenos que son sólo de tiempo («hablaron hace poco»). Con «Mandar ya» no van: una persona ya
 * decidió que es el momento (JS, 15/12: «que le pregunte directo Tomás» y «Mandar ya» lo salteaba
 * porque el cliente había escrito el viernes). Los demás (dio de baja, le debemos una respuesta,
 * una cotización esperando, la despedida, la charla con una persona) frenan igual.
 */
export const FRENOS_DE_TIEMPO: ReadonlySet<Bloqueo> = new Set<Bloqueo>(["respondio_hace_poco", "le_escribimos_hace_poco", "seguimiento_manual_reciente"]);

/** Los bloqueos sin los de tiempo, si lo pidió una persona con «Mandar ya». */
export const bloqueosParaMandarYa = (b: readonly Bloqueo[]): Bloqueo[] => b.filter((x) => !FRENOS_DE_TIEMPO.has(x));

export const TEXTO_BLOQUEO: Record<Bloqueo, string> = {
  dio_de_baja: "pidió no recibir más mensajes",
  le_debemos_respuesta: "el cliente hizo una pregunta y nadie le contestó",
  respondio_hace_poco: `el cliente escribió en los últimos ${DIAS_RESPUESTA_RECIENTE} días`,
  le_escribimos_hace_poco: `le escribimos en los últimos ${DIAS_NUESTRO_RECIENTE} días`,
  pendiente_nuestro: "hay una cotización esperando aprobación en la bandeja",
  sin_respuesta_tras_despedida: `no contestó ${INTENTO_DESPEDIDA} seguimientos, el último avisando que se cerraba`,
  charla_con_persona: "la charla está esperando a una persona del equipo o la tiene alguien",
  seguimiento_manual_reciente: `en Odoo figura un seguimiento enviado en los últimos ${DIAS_NUESTRO_RECIENTE} días (seguramente desde un celular)`,
};

/** Los estados de la charla en los que no se le escribe solo: la tiene o la espera una persona. */
export const ESTADOS_CON_PERSONA = ["derivada", "espera_ok", "humano"];

/** Lo que vale para las reglas: lo que le llegó (sin los rechazados) y no las respuestas automáticas. */
function vigentes(hilo: ItemSeguimiento[]): ItemSeguimiento[] {
  return hilo
    .filter((it) => it.estado !== "error")
    // Una reacción (👍) o una respuesta automática del cliente no es una respuesta.
    .filter((it) => !(it.direccion === "entrante" && (it.tipo === "reaction" || esContestadorAutomatico(it.texto))))
    .sort((a, b) => a.momento.localeCompare(b.momento));
}

/** Un pedido o una duda: con «?» o con estas palabras («mandame», «necesito», «no nos llegó»…). */
const PIDE = /\?|^\[(foto|archivo|audio)|\b(mand[aá]me|mand[aá]nos|envi[aá]me|envi[aá]nos|pas[aá]me|pas[aá]nos|pas[aá]s|decime|dec[ií]s|me confirm|confirm[aá]s|ten[eé]s|necesit|quiero|quisiera|queremos|cotiz[aá]|agreg[aá]|cambi[aá]|podr[ií]as|podr[ií]an|pod[eé]s|me falt|nos falt|no (me|nos) (lleg|mand)|incluy|cu[aá]nto (sale|cuesta|es|ser[ií]a)|precio|costo)/i;

/**
 * ¿El cliente pide algo? Si no (un «👍», «gracias», «feliz noche», «te aviso cuando tenga la
 * fecha»), no frena el seguimiento: lo pesa el modelo leyendo la charla. Si pide, frena.
 */
export function esAcuse(t: string): boolean {
  return !PIDE.test(t.trim());
}

const DIA = 24 * 3_600_000;

export const esSeguimiento = (it: ItemSeguimiento) => it.direccion === "saliente" && it.autor === "plantilla" && PLANTILLAS_SEGUIMIENTO.includes(String(it.adjunto?.plantilla));

/** Los seguimientos que salieron después del último mensaje del cliente. */
export function seguimientosSinRespuesta(hilo: ItemSeguimiento[]): number {
  let n = 0;
  for (const it of vigentes(hilo)) {
    if (it.direccion === "entrante") n = 0;
    else if (esSeguimiento(it)) n++;
  }
  return n;
}

/** Lo que frena el seguimiento de hoy, decida lo que decida el modelo. */
/**
 * Lo que escribió el cliente desde nuestro último mensaje, si hay algo (el último mensaje es suyo).
 * Un «👍» o «la veo y te digo» no pide respuesta: eso lo pesa el modelo. Una pregunta sí.
 */
export function ultimoDelCliente(hilo: ItemSeguimiento[]): string[] {
  const mensajes = vigentes(hilo).filter((it) => it.direccion !== "evento");
  const out: string[] = [];
  for (let i = mensajes.length - 1; i >= 0 && mensajes[i].direccion === "entrante"; i--) {
    const it = mensajes[i];
    const t = (it.transcripcion || it.texto || "").trim();
    // Una foto, un plano, un PDF o un audio sin transcribir que nadie miró cuenta como pedido
    // (revisión 08/12: antes no frenaba y le llegaba «Pudiste verla?»).
    if (it.tipo === "image" || it.tipo === "document" || it.tipo === "video" || (it.tipo === "audio" && !it.transcripcion)) out.unshift(`[${it.tipo === "audio" ? "audio" : it.tipo === "image" ? "foto" : "archivo"}]${t ? ` ${t}` : ""}`);
    else if (t) out.unshift(t);
  }
  return out;
}

/** `tarjetasPendientes`: SÓLO cotizaciones esperando el OK (las de técnico abiertas no frenan). */
export function bloqueos(o: {
  hilo: ItemSeguimiento[];
  optOut: boolean;
  tarjetasPendientes: number;
  ahora: Date;
  estadoCharla?: string | null;
  /** Fechas (ISO) de los «Mensaje de seguimiento enviado» que registró alguien en Odoo. */
  seguimientosOdoo?: string[];
  /**
   * Tomás agendó esta fecha con el cliente después de su última respuesta (agendar_seguimiento):
   * no se saltea por «escribió hace poco» ni «le escribimos hace poco» (revisión 08/12).
   */
  fechaAcordada?: boolean;
}): Bloqueo[] {
  const b: Bloqueo[] = [];
  const t = o.ahora.getTime();
  const mensajes = vigentes(o.hilo).filter((it) => it.direccion !== "evento");
  const ultimo = mensajes.at(-1);
  const ultimoEntrante = mensajes.filter((it) => it.direccion === "entrante").at(-1);
  const ultimoNuestro = mensajes.filter((it) => it.direccion === "saliente").at(-1);
  if (o.optOut) b.push("dio_de_baja");
  if (ultimo?.direccion === "entrante" && !ultimoDelCliente(o.hilo).every(esAcuse)) b.push("le_debemos_respuesta");
  if (!o.fechaAcordada && ultimoEntrante && t - Date.parse(ultimoEntrante.momento) < DIAS_RESPUESTA_RECIENTE * DIA) b.push("respondio_hace_poco");
  if (!o.fechaAcordada && ultimoNuestro && t - Date.parse(ultimoNuestro.momento) < DIAS_NUESTRO_RECIENTE * DIA) b.push("le_escribimos_hace_poco");
  if (o.tarjetasPendientes > 0) b.push("pendiente_nuestro");
  if (seguimientosSinRespuesta(o.hilo) >= INTENTO_DESPEDIDA) b.push("sin_respuesta_tras_despedida");
  if (o.estadoCharla && ESTADOS_CON_PERSONA.includes(o.estadoCharla)) b.push("charla_con_persona");
  if ((o.seguimientosOdoo ?? []).some((f) => t - Date.parse(f) < DIAS_NUESTRO_RECIENTE * DIA)) b.push("seguimiento_manual_reciente");
  return b;
}

/** Qué número de seguimiento sería el de hoy (1, 2 o 3). */
export function intentoDeHoy(hilo: ItemSeguimiento[]): number {
  return Math.min(seguimientosSinRespuesta(hilo) + 1, INTENTO_DESPEDIDA);
}

/** Dentro de `dias` días, y si cae sábado, domingo o feriado, el día de oficina siguiente. */
export function proximoContacto(hoy: string, dias: number, feriados: Feriados): string {
  return siguienteDeOficina(sumarDias(hoy, dias), feriados);
}

/** La fecha que propuso el modelo, si sirve (hábil, de 3 días a 6 meses); si no, la de siempre. */
export function fechaParaPosponer(propuesta: string | null | undefined, hoy: string, feriados: Feriados): string {
  if (propuesta && /^\d{4}-\d{2}-\d{2}$/.test(propuesta) && propuesta >= sumarDias(hoy, 3) && propuesta <= sumarDias(hoy, 183)) {
    return siguienteDeOficina(propuesta, feriados);
  }
  return proximoContacto(hoy, DIAS_SI_SE_SALTEA, feriados);
}

/**
 * La pregunta de Tomás ({{3}}) tal como la va a ver el cliente, o el motivo por el que no sirve.
 * Meta: un renglón, sin más de 4 espacios seguidos. Nosotros: corta, una pregunta, sin «¿»,
 * sin montos, links ni ofertas (precios, descuentos, visitas, plazos).
 */
export function validarPregunta(p: string | null | undefined, o: { despedida?: boolean } = {}): { ok: true; texto: string } | { ok: false; motivo: string } {
  const t = (p ?? "").replace(/[¿¡]\s*/g, "").replace(/[\n\r\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (t.length < 8) return { ok: false, motivo: "la pregunta quedó vacía o muy corta" };
  if (t.length > 160) return { ok: false, motivo: "la pregunta es muy larga" };
  // La despedida (4º) es una frase de cierre, no una pregunta.
  if (!o.despedida && !t.includes("?")) return { ok: false, motivo: "no es una pregunta" };
  if (/[$%@]|https?:|www\.|\d{4,}/i.test(t)) return { ok: false, motivo: "tiene montos, números o links" };
  if (/\b(descuento|bonific|precio|promo|oferta|visita|plazo|gratis|rebaja)/i.test(t)) return { ok: false, motivo: "habla de precios, ofertas, visitas o plazos" };
  if (/\b(tom[aá]s|asistente|ia|inteligencia artificial|bot)\b/i.test(t)) return { ok: false, motivo: "se presenta o habla del asistente" };
  return { ok: true, texto: t };
}

/** «Propuesta S03220 — Cliente — Alberti 1460 (CABA) — Trabajo» → «Alberti 1460». */
export function obraDelTitulo(titulo: string): string | null {
  const partes = titulo.split(/\s+[—–-]\s+/).map((p) => p.trim()).filter(Boolean);
  if (partes.length < 3 || !/^propuesta\b/i.test(partes[0])) return null;
  const dir = partes[2].replace(/\s*\([^)]*\)\s*$/, "").trim();
  return dir && /\d/.test(dir) ? dir : null;
}

/** «Propuesta S03220 — …» → «S03220». */
export function propuestaDelTitulo(titulo: string): string | null {
  return titulo.match(/\bS\d{4,6}\b/)?.[0] ?? null;
}

/** El mensaje como lo ve el cliente, para el hilo. */
export function textoSeguimiento(nombre: string, obra: string, pregunta: string, numeroNuevo = false): string {
  return (numeroNuevo ? TEXTO_NUMERO_NUEVO : TEXTO_SEGUIMIENTO).replace("{{1}}", nombre).replace("{{2}}", obra).replace("{{3}}", pregunta);
}

/**
 * La fecha que eligió Tomás al agendar el próximo seguimiento cuando el cliente contestó: de 2
 * días a 6 meses, corrida al día de oficina siguiente si cae sábado, domingo o feriado. Si no
 * sirve, null (la herramienta le pide otra).
 */
export function fechaParaAgendar(cuando: string | null | undefined, hoy: string, feriados: Feriados): string | null {
  if (!cuando || !/^\d{4}-\d{2}-\d{2}$/.test(cuando)) return null;
  if (cuando < sumarDias(hoy, 2) || cuando > sumarDias(hoy, 183)) return null;
  return siguienteDeOficina(cuando, feriados);
}

// ── La propuesta salió por WhatsApp: la oportunidad pasa a «Propuesta Enviada» (JS, 08/12) ──

/**
 * El primer seguimiento después de mandar la propuesta por WhatsApp. La automatización de Odoo lo
 * pone a 2 días, pero la propuesta cuenta como «le escribimos» y frena el seguimiento
 * DIAS_NUESTRO_RECIENTE días: a los 2 días Tomás la salteaba y la corría 10. Con un día más que
 * ese freno (la corrida es a las 10 y la propuesta puede salir más tarde), y en día de oficina.
 */
export const DIAS_PRIMER_SEGUIMIENTO = DIAS_NUESTRO_RECIENTE + 1;

/** Las etapas del CRM de ABA (crm.stage). «Frizado» (23) se borró el 08/12 (JS). */
export const ETAPA = { propuestaEnviada: 20, negociacion: 21, ganado: 22 } as const;
/** New, Calificando, Asignado a Técnico, Visita Técnica, Para presupuestar: antes de mandar la propuesta. */
export const ETAPAS_ANTES_DE_LA_PROPUESTA = [1, 16, 17, 18, 19];

export type LeadAlMandar = {
  active: boolean;
  type: string;
  stageId: number | null;
  segEstado: string | false | null;
  proximo: string | false | null;
  /** Alquiler simple (etiqueta SIMPLE o «SIMPLE» en el título): Odoo no le arranca seguimiento. */
  simple: boolean;
};

export type QueHacerAlMandar =
  | { accion: "mover"; proximo: string | null }
  | { accion: "arrancar"; proximo: string }
  | { accion: "reprogramar"; proximo: string }
  | { accion: "nada"; motivo: string };

/**
 * Qué hacer con la oportunidad cuando la propuesta sale por WhatsApp (bandeja u Odoo):
 * · antes de «Propuesta Enviada» → se mueve (Odoo arranca el seguimiento) y el primer contacto
 *   pasa a `primer`;
 * · en «Propuesta Enviada» o «Negociación» con el seguimiento andando → el próximo contacto, como
 *   temprano `primer` (si ya era después, no se toca);
 * · ahí mismo sin seguimiento (nunca arrancó o se cerró) → se arranca, como lo haría Odoo;
 * · ganada, perdida o archivada → no se toca.
 */
/** La etiqueta SIMPLE de Odoo (crm.tag 4). */
export const TAG_SIMPLE = 4;

/**
 * Alquiler simple: la etiqueta SIMPLE o «simple» en el título, salvo que la orden que se manda sea
 * de obra (17/12: S03309, «una estructura tubular simple…», quedó sin seguimiento; Odoo hace lo
 * mismo desde ese día en las automatizaciones 24 y 37) o que sea «sociedad simple».
 */
export function esAlquilerSimple(nombre: string, tagIds: number[], contratoOrden: string | null): boolean {
  if (contratoOrden?.trim() === "Obra") return false;
  const n = nombre.toLowerCase();
  const porTitulo = (n.match(/simple/g)?.length ?? 0) > (n.match(/sociedad simple/g)?.length ?? 0);
  return tagIds.includes(TAG_SIMPLE) || porTitulo;
}

export function queHacerAlMandar(l: LeadAlMandar | null, primer: string): QueHacerAlMandar {
  if (!l) return { accion: "nada", motivo: "la orden no tiene oportunidad en el CRM" };
  if (!l.active) return { accion: "nada", motivo: "la oportunidad está perdida o archivada" };
  if (l.type !== "opportunity") return { accion: "nada", motivo: "es un lead, no una oportunidad" };
  if (l.stageId === ETAPA.ganado) return { accion: "nada", motivo: "la oportunidad ya está ganada" };
  if (l.stageId === null || ETAPAS_ANTES_DE_LA_PROPUESTA.includes(l.stageId)) return { accion: "mover", proximo: l.simple ? null : primer };
  if (l.stageId !== ETAPA.propuestaEnviada && l.stageId !== ETAPA.negociacion) return { accion: "nada", motivo: "la oportunidad está en una etapa que no se conoce" };
  if (l.simple) return { accion: "nada", motivo: "es un alquiler simple: no lleva seguimiento" };
  if (l.segEstado === "en_curso" || l.segEstado === "en_espera") {
    return l.proximo && l.proximo >= primer ? { accion: "nada", motivo: "ya está en seguimiento, con el próximo contacto más adelante" } : { accion: "reprogramar", proximo: primer };
  }
  return { accion: "arrancar", proximo: primer };
}

/** El primer contacto: DIAS_PRIMER_SEGUIMIENTO días después de hoy, en día de oficina. */
export function primerSeguimiento(hoy: string, feriados: Feriados): string {
  return siguienteDeOficina(sumarDias(hoy, DIAS_PRIMER_SEGUIMIENTO), feriados);
}

/**
 * El motivo de pérdida de Odoo (crm.lost.reason) según lo que contestó el cliente al seguimiento
 * (JS, 10/12): la obra no se hace → 13 «Obra no se ejecutó / postergada», o 14 «Resolvió sin
 * andamios / cambió alcance» si lo resolvió de otra forma; eligió a otro por el precio → 12 «El
 * precio no cerró»; por los tiempos → 8 «Timing – llegamos tarde»; si no → 11 «Ganó la competencia».
 */
export const MOTIVOS_PERDIDA = ["precio", "tiempos", "otro", "no_dijo", "sin_andamios"] as const;
export type MotivoPerdida = (typeof MOTIVOS_PERDIDA)[number];

export function motivoPerdidaOdoo(resultado: "eligio_a_otro" | "no_sigue", motivo: MotivoPerdida | null | undefined): number {
  if (resultado === "no_sigue") return motivo === "sin_andamios" ? 14 : 13;
  if (motivo === "precio") return 12;
  if (motivo === "tiempos") return 8;
  return 11;
}
