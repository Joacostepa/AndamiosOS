// Un turno de Sofía: lo que escribió el cliente → el modelo (con sus 7 herramientas) → el filtro
// de salida → WhatsApp. Con tests y un Claude simulado (turno.test.ts).
//
// ARRIBA DEL NÚCLEO COMPARTIDO (src/lib/ia/nucleo.ts): el mismo respaldo de modelo,
// block_binding, plazo de 265 s, reparación de la historia y costo que el asistente comercial.
// Cambia lo de alrededor:
//   · no hay pantalla que mire: no hay streaming de eventos, el turno termina en un mensaje de
//     WhatsApp (o en ninguno);
//   · SÓLO HABLA SI LA CHARLA ESTÁ EN «bot». Si una persona la toma (humano), Sofía se calla, aun
//     a mitad de un turno: antes de mandar se vuelve a leer el estado;
//   · TODO LO QUE ESCRIBE EL MODELO PASA POR EL FILTRO DE SALIDA (filtro-salida.ts). Si
//     encuentra plata, un link o que niega ser una IA, no sale: queda un aviso para la bandeja
//     (texto_bloqueado) y la charla pasa a «Espera tu OK»;
//   · el saludo lo manda el código, una vez, antes del modelo (saludo.ts);
//   · lo pendiente (precio, técnico) lo registran las herramientas y la charla pasa a «Espera tu
//     OK»; una derivación la pasa a «Sin tomar». En los dos casos Sofía manda su último mensaje y
//     no sigue: la toma una persona (o la devuelve con «Devolver a Sofía»). Salvo el alquiler
//     simple que sale solo (JS, 14/12): se manda en el momento y la charla sigue con Tomás;
//   · ante un error técnico, un texto fijo («te escribe una persona en un rato») y pasa a una
//     persona: nunca se reintenta en silencio delante del cliente (§6).
//
// HISTORIA APPEND-ONLY (cli_api_mensajes), como el asistente: cada mensaje se guarda tal cual se
// le mandó a la API y se reenvía igual (caché y bloques de razonamiento). Lo que escribe una
// persona del equipo entra en el aviso de sistema del turno, nunca como mensaje del cliente: un
// cliente no puede fingir ser del equipo escribiendo «Sandra: te autorizo…».
//
// QUÉ ES «NUEVO» PARA SOFÍA: lo del hilo (cli_hilo) después de `ia_leido_hasta`. Así, si llegan
// dos mensajes seguidos, el segundo lo levanta el mismo turno (o el siguiente), y si la charla
// la tuvo una persona, al devolverla Sofía ve lo que pasó en el medio.
//
// Sin base, sin red y sin el SDK: todo lo de afuera llega en `DepsSofia` (agente.ts lo arma con
// Supabase, Anthropic, Meta, el catastro y Odoo).

import type Anthropic from "@anthropic-ai/sdk";
import {
  PRESUPUESTO_MS, armarPedido, cierreFaltante, costoUsd, limpiarFallback, reparacionHuerfanos, senalDelPedido, textoDe,
} from "../ia/nucleo.ts";
import type { ConfigSofia } from "./config.ts";
import { ahoraLegible, atencion, describirHorario } from "./horario.ts";
import { NADA, contextoDelTurno, sistemaSofia } from "./prompt.ts";
import { charlaEnCurso, esContestadorAutomatico, esSoloSaludo, nombreParaSaludo, saludoCorto, saludoInicial, textoSeguridad, TEXTO_ERROR, TEXTO_PASO_A_PERSONA } from "./saludo.ts";
import { revisarSalida, type HallazgoSalida } from "./filtro-salida.ts";
import { puedeTextoLibre } from "./ventana.ts";
import { palabraGamaAlta } from "./facil.ts";
import { alertasDelAlquiler } from "./alquiler-simple.ts";
import {
  definicionesSofia, ejecutarHerramientaSofia, resultadoAlquilerEnviado, type FichaSofia, type ServiciosSofia,
} from "./herramientas.ts";
import type { EstadoCharla } from "./vista.ts";
import { estadoDocumentos, procesarDocumentos, textoDocumentosParaTomas, type DepsDocumentos, type ItemDocumento } from "./documentos.ts";

const MAX_VUELTAS = 8;
/** Cuántas tandas de mensajes nuevos atiende un mismo turno (si siguen llegando mientras contesta). */
const MAX_TANDAS = 3;
const MAX_TOKENS = 8_000;
/**
 * Para descartar una respuesta (llegó algo mientras escribía), tiene que quedar al menos esto del
 * plazo del turno: una vuelta del modelo con herramientas puede llevar más de un minuto y medio.
 */
const MARGEN_DESCARTE_MS = 150_000;
/**
 * Un mensaje del cliente de antes de que saliera la respuesta: lo escribió sin leerla. Meta manda
 * la hora en segundos (truncada): 1 s de margen. Más no: un «Sí» rápido es una respuesta.
 */
const CRUCE_MS = 1_000;
/** El «escribiendo…» de WhatsApp dura unos 25 s: se renueva antes. */
const RENOVAR_ESCRIBIENDO_MS = 20_000;
/** Lo que queda del plazo del turno sin pausa (para el envío y la historia). */
const MARGEN_PAUSA_MS = 60_000;

/**
 * Cuánto tardaría una persona en escribirlo en el celular, contando desde el último mensaje del
 * cliente: 3 s más unos 11 caracteres por segundo, con un tope de 40 s. 100 caracteres, 12 s;
 * 300, 30 s.
 */
export function tiempoDeEscritura(texto: string): number {
  return Math.min(40_000, 3_000 + texto.length * 90);
}
/** Cuántas veces se espera (esperarAdjunto) a que termine de bajarse una foto o un PDF. */
const ESPERAS_ADJUNTO = 6;

/** Una foto o un PDF que todavía se está bajando de Meta (y no falló). */
const bajandoVisual = (e: ItemNuevo) => (e.tipo === "image" || e.tipo === "document") && e.adjunto?.pendiente === true && !e.adjunto?.error;

// ── Lo de afuera ───────────────────────────────────────────────────────────────────────

export type CharlaSofia = {
  id: string;
  telefono: string;
  nombrePerfil: string | null;
  estado: EstadoCharla;
  ficha: FichaSofia;
  ultimoEntranteAt: string | null;
  /** created_at del último item del hilo que ya vio Sofía. */
  iaLeidoHasta: string | null;
  iaSaludoAt: string | null;
  /** Por qué está como está (derivada, espera_ok): decide si Tomás contesta en espera. */
  motivo?: string | null;
};

/**
 * Lo que la charla espera del equipo y en el que Tomás NO habla: lo urgente, un reclamo, una
 * estafa, que pidió una persona, que no se entienden, y lo que pasó solo (pausa, tope, error).
 */
const SIN_RESPUESTA_EN_ESPERA = [/soltada por/i, /seguridad/i, /urgente/i, /persona/i, /estafa/i, /enojo|reclamo/i, /no se entienden/i, /pausa/i, /tope de gasto/i, /se cayó/i, /se negó/i];

/**
 * JS, 24/11 (Ana María preguntó dos veces dónde estábamos y nadie le contestó en tres días): con
 * la charla en manos del equipo, Tomás contesta una pregunta simple (dónde, horarios, cuándo le
 * escriben) o se calla. Sólo si la pasó él por un pedido (pedir_tecnico, un presupuesto que
 * espera el OK, una derivación común); nunca si la tomó una persona. PURA.
 */
export function puedeContestarEnEspera(estado: EstadoCharla, motivo: string | null | undefined): boolean {
  const m = motivo?.trim() ?? "";
  if (estado === "espera_ok") return /^(cotización|pedido de alquiler|presupuesto de alquiler|asignación pendiente) #/.test(m);
  if (estado === "derivada") return !!m && !SIN_RESPUESTA_EN_ESPERA.some((r) => r.test(m));
  return false;
}

/** Un item del hilo posterior al cursor: lo del cliente, y lo que escribió o hizo una persona. */
export type ItemNuevo = {
  id: string;
  direccion: "entrante" | "saliente" | "evento";
  autor: "cliente" | "persona" | "sistema" | "ia" | "plantilla";
  autorNombre: string | null;
  tipo: string;
  texto: string | null;
  transcripcion: string | null;
  /** El adjunto como está en el hilo (sólo importa si es audio sin transcribir o ubicación). */
  adjunto: Record<string, unknown> | null;
  /** created_at: el cursor. */
  creado: string;
  /** momento: la hora para mostrar. */
  momento: string;
};

export type FilaHistoria = {
  seq: number;
  rol: "user" | "assistant" | "system";
  contenido: Anthropic.Beta.BetaMessageParam["content"];
  turno_id: string | null;
  enviado: boolean | null;
  nota: string | null;
  /** created_at: en la respuesta final, cuándo salió (se guarda después de mandarla). */
  created_at?: string;
  texto?: string | null;
};

export type NuevaFila = {
  rol: "user" | "assistant" | "system";
  tipo: "cliente" | "resultados" | "contexto" | "asistente";
  contenido: Anthropic.Beta.BetaMessageParam["content"];
  texto: string | null;
  turno_id: string;
  uso: Record<string, unknown> | null;
  modelo_servido: string | null;
  costo_usd: number;
  interrumpido?: boolean;
  /** Sólo en la respuesta final: si le llegó al cliente. */
  enviado?: boolean | null;
  /** Por qué no le llegó (bloqueado, la tomó una persona, ventana cerrada). */
  nota?: string | null;
};

export type RepoSofia = {
  leerCharla(id: string): Promise<CharlaSofia | null>;
  tomarTurno(id: string): Promise<boolean>;
  soltarTurno(id: string): Promise<void>;
  nuevosDelHilo(id: string, desde: string | null): Promise<ItemNuevo[]>;
  avanzarCursor(id: string, hasta: string): Promise<void>;
  marcarSaludo(id: string): Promise<void>;
  /** Cuándo le escribimos por última vez (Tomás, una persona o una plantilla; sin los que fallaron).
   *  Si fue hace menos de 7 días no se saluda (saludo.ts → charlaEnCurso). */
  ultimaSalidaAt?(id: string): Promise<string | null>;
  /** El saludo como nota de voz (voz.ts), en lugar del texto. Devuelve lo que dice el audio. Si
   *  falla, tira el error y sale el texto. Opcional: sin esto (los tests, o sin voz) no hay audio. */
  mandarSaludoVoz?(id: string, telefono: string, perfil: string | null, ahora: Date): Promise<string>;
  leerHistoria(id: string): Promise<FilaHistoria[]>;
  /** Agrega al final, en un solo insert. Devuelve el seq siguiente. */
  agregarHistoria(id: string, seq: number, filas: NuevaFila[]): Promise<number>;
  guardarFicha(id: string, ficha: FichaSofia): Promise<void>;
  /**
   * Pasa la charla de «bot» a otro estado, sólo si sigue en «bot» (o en el que dejó este mismo
   * turno). false si alguien la cambió antes. Avisa por push («Espera tu OK…»).
   */
  cambiarEstado(id: string, estado: "espera_ok" | "derivada", motivo: string, desde: EstadoCharla[]): Promise<boolean>;
  sumarCosto(id: string, usd: number): Promise<void>;
  /** Lo que costó leer los documentos del alquiler, para «Gasto de Tomás» (ia_gasto). Opcional. */
  anotarGastoDocumentos?(id: string, usd: number): Promise<void>;
  /** Gasto de hoy (Buenos Aires): de este teléfono y de todas las charlas. */
  gastoHoy(telefono: string): Promise<{ telefono: number; global: number }>;
  /** Lo pendiente de esta charla, en palabras y sin montos («cotización #12: pendiente de revisión»). */
  pendientes(id: string): Promise<string[]>;
  /** El aviso para la bandeja: cli_aprobaciones tipo texto_bloqueado. */
  registrarBloqueo(id: string, texto: string, motivo: string, hallazgos: HallazgoSalida[]): Promise<void>;
  /** Manda un texto por WhatsApp y lo anota en el hilo (autor ia o sistema). */
  mandar(id: string, telefono: string, texto: string, autor: "ia" | "sistema"): Promise<void>;
  /** Un evento en el hilo («Sofía pasó la charla: …»). */
  evento(id: string, texto: string): Promise<void>;
  /** Avisos urgentes (seguridad en obra). */
  avisarUrgente(id: string, resumen: string): Promise<void>;
  /** Las tildes azules y el «escribiendo…» del último mensaje del cliente. */
  escribiendo?(id: string): Promise<void>;
  /**
   * El presupuesto de alquiler que sale solo (JS, 14/12): el servidor lo aprueba sin persona y lo
   * manda (aprobar.ts → mandarAlquilerSolo), con la charla todavía en «bot». Devuelve lo que
   * salió, o por qué quedó la tarjeta. Opcional: sin esto (los tests de antes), queda la tarjeta.
   */
  mandarAlquilerSolo?(id: string, numero: number): Promise<{ ok: true; enviados: string[] } | { ok: false; motivo: string; tarjeta: boolean }>;
  /**
   * Si este WhatsApp es de una consulta por mail (o de la web) que esperaba celular (mail/vincular.ts),
   * la suma a la charla con sus adjuntos y devuelve true: el turno vuelve a leer lo nuevo, así Tomás
   * la ve antes de contestar (JS, 15/12). Opcional: sin esto, no se busca.
   */
  vincularMailPendiente?(charla: CharlaSofia, textos: string[]): Promise<boolean>;
  /**
   * Una foto o un PDF del cliente, listo para que lo vea el modelo: lo sube una vez a la Files API
   * de Anthropic y guarda el id en el adjunto (así la historia se reenvía igual y no rompe el
   * caché). null si no se puede o no conviene (un formato que el modelo no lee, un PDF muy largo,
   * una falla): entonces el modelo recibe sólo «[Mandó una foto]». Opcional: sin esto (los tests
   * que no lo prueban) las fotos las ve sólo el equipo, como antes.
   */
  archivoParaModelo?(item: ItemNuevo, modelo: string): Promise<ArchivoModelo | null>;
};

/** Lo que el modelo puede ver de un adjunto: una imagen o un PDF ya subido a la Files API. */
export type ArchivoModelo = { bloque: "image" | "document"; fileId: string };

export type DepsSofia = {
  repo: RepoSofia;
  config(): Promise<ConfigSofia>;
  feriados(): Promise<ReadonlySet<string>>;
  /** Arma los servicios de las herramientas para esta charla. */
  servicios(charla: CharlaSofia): ServiciosSofia;
  /**
   * Los documentos del alquiler simple (documentos.ts): Storage, la visión y Odoo. Opcional: sin
   * esto (los tests que no los prueban) las fotos sólo las ve el equipo, como antes.
   */
  documentos?(charla: CharlaSofia): DepsDocumentos;
  /** El pedido a Claude (en producción, `cliente.beta.messages.stream(...).finalMessage()`). */
  modelo(params: ReturnType<typeof armarPedido>, senal: AbortSignal): Promise<Anthropic.Beta.BetaMessage>;
  ahora?: () => Date;
  nuevoId?: () => string;
  /** Una falla de la cuenta de Anthropic (sin crédito, clave): se avisa a JS. */
  alFallar?: (e: unknown) => Promise<void>;
  /** Una pausa corta antes de leer, para juntar los mensajes que el cliente manda de a varios. */
  esperarTanda?: () => Promise<void>;
  /**
   * Una pausa cortita mientras se termina de bajar una foto o un PDF que llegó en la tanda (lo baja
   * la función del webhook que lo recibió). Sin esto (los tests), no se espera.
   */
  esperarAdjunto?: () => Promise<void>;
  /**
   * La pausa antes de mandar la respuesta, como si la estuviera escribiendo (JS, 19/11: «contesta
   * muy rápido, parece una IA»). Sin esto (los tests), sale enseguida.
   */
  pausaEscritura?: (ms: number) => Promise<void>;
};

export type ResultadoTurno = {
  /** apagada · callada (no está en bot) · ocupado (otro turno) · sin_novedades · atendio · error */
  resultado: "apagada" | "callada" | "ocupado" | "sin_novedades" | "atendio" | "error";
  /** Lo que le llegó al cliente, en orden. */
  enviados: string[];
  costoUsd: number;
  /** El estado en que quedó la charla, si el turno lo cambió. */
  estado?: EstadoCharla;
  bloqueado?: string;
};

// ── Lo del hilo → lo que ve el modelo ──────────────────────────────────────────────────

const hora = (iso: string) => {
  const d = new Date(new Date(iso).getTime() - 3 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

/** Un mensaje del cliente, en texto para el modelo. Lo que no es texto se describe entre corchetes. */
export function textoDelCliente(it: ItemNuevo): string {
  const t = it.texto?.trim() || "";
  switch (it.tipo) {
    case "text":
      return t || "(mensaje vacío)";
    case "audio": {
      const a = it.adjunto ?? {};
      if (it.transcripcion?.trim()) return `[Audio, transcripto] ${it.transcripcion.trim()}`;
      return a.pendiente ? "[Mandó un audio que todavía no se transcribió]" : "[Mandó un audio que no se pudo transcribir]";
    }
    case "image":
      return `[Mandó una foto: la mira el equipo]${t ? ` Epígrafe: ${t}` : ""}`;
    case "document":
      return `[Mandó un archivo${typeof it.adjunto?.nombre === "string" ? ` (${it.adjunto.nombre})` : ""}: lo mira el equipo]${t ? ` Epígrafe: ${t}` : ""}`;
    case "video":
      return "[Mandó un video: lo mira el equipo]";
    case "sticker":
      return "[Mandó un sticker]";
    case "location": {
      const a = it.adjunto ?? {};
      const donde = [a.nombre, a.direccion].filter((x) => typeof x === "string" && x).join(", ");
      return donde
        ? `[Compartió una ubicación: ${donde}] (si es la obra, verificá esa dirección)`
        : "[Compartió una ubicación sin dirección escrita: pedile calle y altura]";
    }
    case "email": {
      // Una consulta que llegó por mail o por el formulario de la web (mail/correr.ts, JS 08/12).
      const a = it.adjunto ?? {};
      const por = a.canal === "web" ? "por el formulario de la web" : "por mail";
      const asunto = typeof a.asunto === "string" && a.asunto && a.canal !== "web" ? ` (asunto: «${a.asunto}»)` : "";
      return `[Consulta que mandó ${por}${asunto}]\n${t || "(sin texto)"}`;
    }
    case "interactive":
    case "button":
      return `[Tocó el botón «${t}»]`;
    case "reaction":
      return `[${t || "Reaccionó a un mensaje"}]`;
    default:
      return t || "[Mandó algo que no se puede leer]";
  }
}

/** El «mensaje del cliente» cuando no escribió nada nuevo (el aviso de sistema necesita uno antes). */
export const SIN_NADA_NUEVO = "[Aviso del sistema: el cliente no escribió nada nuevo desde tu último mensaje]";

/** Lo que hizo el equipo, para el aviso: lo que le escribió al cliente y sus eventos. */
function notaDelEquipo(it: ItemNuevo): string | null {
  // La propuesta con la plantilla de Meta (desde la tarjeta o el botón de Odoo, JS 08/12).
  if (it.autor === "plantilla" && it.direccion === "saliente" && (it.adjunto?.plantilla === "seguimiento_propuesta" || it.adjunto?.plantilla === "seguimiento_numero_nuevo")) {
    const nuevo = it.adjunto?.plantilla === "seguimiento_numero_nuevo"
      ? " Es el primer mensaje desde este número: el cliente venía hablando con Joaquín por otro número, así que esta charla no tiene lo anterior."
      : "";
    const contexto = typeof it.adjunto?.contexto === "string" ? ` Lo que se sabe de la propuesta: ${it.adjunto.contexto}` : "";
    return `(${hora(it.momento)}) El equipo le escribió para el seguimiento de la propuesta: «${it.texto?.trim() ?? ""}».${nuevo}${contexto} Si contesta, seguí desde ahí con calidez y registrá con agendar_seguimiento cuándo volver a escribirle (ver «Seguimiento de propuestas»): si quiere avanzar o pregunta por montos o condiciones, derivá a una persona; si dice que eligió a otro o que no sigue, agradecele con calidez, dejale la puerta abierta y no insistas.`;
  }
  // El primer WhatsApp por una consulta que llegó por mail o por la web (JS, 08/12).
  if (it.autor === "plantilla" && it.direccion === "saliente" && it.adjunto?.plantilla === "consulta_recibida") {
    const por = it.adjunto?.canal === "web" ? "el formulario de la web" : "mail";
    return `(${hora(it.momento)}) Le escribimos con la plantilla por la consulta que mandó por ${por} (está arriba, con sus adjuntos): «${it.texto?.trim() ?? ""}». Ya se presentó como Tomás. Cuando conteste: no te presentes ni lo saludes de nuevo; anotá en la ficha todo lo que ya dijo en la consulta y en los adjuntos (anotar_ficha); en tu primer mensaje resumile en pocas palabras lo que entendiste («Por lo que nos mandaste: …», 2 o 3 renglones cortos con lo esencial: el trabajo, el lugar y las medidas), así queda en la charla, y preguntá sólo lo que falta o no se entiende, de a una o dos cosas. Nunca le preguntes algo que ya está en la consulta. Si contesta que no, que ya lo resolvió, agradecele y no insistas.`;
  }
  if (it.autor === "plantilla" && it.direccion === "saliente") {
    const archivo = typeof it.adjunto?.nombre === "string" ? ` (${it.adjunto.nombre})` : "";
    return `(${hora(it.momento)}) El equipo le mandó al cliente la propuesta${archivo} con este mensaje: «${it.texto?.trim() ?? ""}». Si pregunta por los montos o las condiciones, o quiere avanzar, derivá a una persona.`;
  }
  if (it.autor !== "persona") return null;
  const quien = it.autorNombre ?? "Alguien del equipo";
  if (it.direccion === "saliente") {
    const que = it.texto?.trim() || (it.adjunto ? `un archivo${typeof it.adjunto.nombre === "string" ? ` (${it.adjunto.nombre})` : ""}` : "un mensaje");
    return `(${hora(it.momento)}) ${quien} le escribió al cliente: «${que}»`;
  }
  // Cerrar es ordenar la bandeja, no terminar la conversación (10/12: «Joaquin cerró la charla»,
  // el cliente contestó «Adentro» y «Piso liso», se reabrió y Tomás escribió [nada]).
  if (it.direccion === "evento" && it.texto && /cerró la charla\.?$/.test(it.texto.trim())) {
    return `(${hora(it.momento)}) ${it.texto.trim()} Cerrar es sólo ordenar la bandeja: si el cliente escribió después, la charla se reabrió y la seguís atendiendo como siempre. Contestale lo que dijo.`;
  }
  if (it.direccion === "evento" && it.texto) return `(${hora(it.momento)}) ${it.texto}`;
  return null;
}

/** Lo que solo no merece respuesta: una reacción, o un «Hola» anterior al saludo (ya contestado). */
function esRuido(e: ItemNuevo, saludoAt: string | null): boolean {
  if (e.tipo === "reaction") return true;
  return e.tipo === "text" && esSoloSaludo(e.texto) && !!saludoAt && Date.parse(e.creado) <= Date.parse(saludoAt);
}

// ── El turno ───────────────────────────────────────────────────────────────────────────

/**
 * Atiende lo nuevo de una charla. Lo llama el webhook (después de responderle a Meta) y
 * «Devolver a Sofía». No tira: un error termina en el texto fijo y la charla pasa a una persona.
 * - `devuelta`: la charla volvió a Sofía; corre aunque no haya mensajes nuevos del cliente.
 */
export async function atenderCharla(
  deps: DepsSofia,
  conversacionId: string,
  /** `inicio`: cuándo arrancó la función (la vuelta de después de soltar el candado usa el mismo plazo). */
  opciones: { devuelta?: boolean; profundidad?: number; inicio?: number } = {},
): Promise<ResultadoTurno> {
  const { repo } = deps;
  const ahora = deps.ahora ?? (() => new Date());
  const nuevoId = deps.nuevoId ?? (() => crypto.randomUUID());
  const res: ResultadoTurno = { resultado: "sin_novedades", enviados: [], costoUsd: 0 };

  const cfg = await deps.config();
  if (!cfg.activa) return { ...res, resultado: "apagada" };
  const primera = await repo.leerCharla(conversacionId);
  if (!primera) return { ...res, resultado: "callada" };
  // En espera (la tiene el equipo): sólo una pregunta simple, una tanda, sin cambiar el estado.
  const enEspera = primera.estado !== "bot";
  if (enEspera && (opciones.devuelta || !puedeContestarEnEspera(primera.estado, primera.motivo))) return { ...res, resultado: "callada" };
  if (!(await repo.tomarTurno(conversacionId))) return { ...res, resultado: "ocupado" };

  const inicio = opciones.inicio ?? Date.now();
  let devuelta = !!opciones.devuelta;
  let quedoPendiente = false;
  try {
    await deps.esperarTanda?.();
    for (let tanda = 0; tanda < MAX_TANDAS && Date.now() - inicio < PRESUPUESTO_MS; tanda++) {
      let charla = await repo.leerCharla(conversacionId);
      if (!charla || charla.estado !== primera.estado) break;
      let nuevos = await repo.nuevosDelHilo(charla.id, charla.iaLeidoHasta);
      let entrantes = nuevos.filter((n) => n.direccion === "entrante");
      if (!entrantes.length && !devuelta) break;
      // Una foto o un PDF que todavía se está bajando (lo baja la función del webhook que lo
      // recibió, en uno o dos segundos): se espera un poco para que Tomás lo pueda ver.
      for (let i = 0; i < ESPERAS_ADJUNTO && deps.esperarAdjunto && entrantes.some(bajandoVisual); i++) {
        await deps.esperarAdjunto();
        nuevos = await repo.nuevosDelHilo(charla.id, charla.iaLeidoHasta);
        entrantes = nuevos.filter((n) => n.direccion === "entrante");
      }
      // Una consulta que llegó por mail sin celular (le pedimos que escriba por acá): si este
      // WhatsApp es de esa persona, el mail y sus adjuntos entran ya, antes de que Tomás lea (JS,
      // 15/12: Ezequiel de CRIBA escribió «soy Ezequiel de Compras de Criba» y Tomás le preguntó qué
      // necesitaba). Se relee la charla: el mail y el nombre quedaron en la ficha.
      if (repo.vincularMailPendiente && entrantes.length) {
        const textos = [...charla.ficha.mensajesCliente, ...entrantes.map((e) => e.texto ?? e.transcripcion ?? "")].filter(Boolean);
        const sumado = await repo.vincularMailPendiente(charla, textos).catch((e) => {
          console.error("[sofia] vincular el mail", e);
          return false;
        });
        if (sumado) {
          const otra = await repo.leerCharla(conversacionId);
          if (!otra) break;
          charla = otra;
          nuevos = await repo.nuevosDelHilo(charla.id, charla.iaLeidoHasta);
          entrantes = nuevos.filter((n) => n.direccion === "entrante");
        }
      }
      // Una reacción (👍), o el «Hola» que ya se contestó con el saludo, solos no se contestan:
      // quedan para la próxima.
      if (!devuelta && entrantes.every((e) => esRuido(e, charla.iaSaludoAt))) break;
      // Devuelta con la ventana de 24 h cerrada: no se le puede escribir. Sigue cuando escriba él.
      if (!puedeTextoLibre(charla.ultimoEntranteAt)) {
        if (devuelta) await repo.evento(charla.id, "Tomás espera a que el cliente escriba: la ventana de 24 h está cerrada.");
        break;
      }
      // Un audio que todavía se está bajando: lo levanta el turno que dispara su transcripción.
      // (Si ya falló un intento, no se espera: Sofía le pide que lo escriba o pasa la charla.)
      if (entrantes.some((e) => e.tipo === "audio" && !e.transcripcion && e.adjunto?.pendiente === true && !e.adjunto?.error)) {
        quedoPendiente = true;
        break;
      }
      res.resultado = "atendio";
      // En espera casi siempre se calla: el «escribiendo…» sale recién si contesta (pausaComoPersona).
      if (!enEspera) await repo.escribiendo?.(charla.id);

      // ── Un contestador automático: ni saludo ni modelo (análisis de chats, D5) ──
      if (!devuelta && entrantes.every((e) => e.tipo === "text" && esContestadorAutomatico(e.texto))) {
        await repo.evento(charla.id, "Tomás no contestó: es una respuesta automática de otro número.");
        await repo.avanzarCursor(charla.id, nuevos.at(-1)!.creado);
        break;
      }

      // ── El saludo, una vez, armado por el código ──
      let saludoEnviado: string | null = null;
      // Una charla en curso (le escribimos hace menos de 7 días) no se vuelve a saludar, aunque se
      // haya reabierto o se la hayan devuelto (JS, 29/12). Si Tomás todavía no habló, se presenta
      // al contestar (unaTanda).
      const enCurso = !charla.iaSaludoAt && !enEspera && !!repo.ultimaSalidaAt && charlaEnCurso(await repo.ultimaSalidaAt(charla.id), ahora().getTime());
      if (!charla.iaSaludoAt && !enEspera && !enCurso) {
        const momento = ahora();
        // Si el primer mensaje ya cuenta qué necesita, el saludo va corto (sin «Contame en qué te
        // puedo ayudar») y enseguida contesta Tomás. Charlas de prueba del 12/11.
        const yaConto = !devuelta && entrantes.some((e) => e.tipo !== "reaction" && !(e.tipo === "text" && esSoloSaludo(e.texto)));
        // Pruebas del 17/10: el saludo sale como nota de voz («Jorge, buen día. Tomás, de…») y
        // nada más: WhatsApp le pone la transcripción abajo (JS, 17/10: el texto repetía lo mismo).
        // Si el audio no sale, va el texto. El audio pregunta «¿En qué te puedo ayudar?»: si ya lo
        // contó, va el texto corto.
        if (cfg.saludoVoz && repo.mandarSaludoVoz && !yaConto) {
          try {
            saludoEnviado = await repo.mandarSaludoVoz(charla.id, charla.telefono, charla.nombrePerfil, momento);
          } catch (e) {
            await repo.evento(charla.id, `No salió el audio del saludo: se mandó el texto (${e instanceof Error ? e.message.slice(0, 200) : "error"}).`);
          }
        }
        if (!saludoEnviado) {
          saludoEnviado = yaConto ? saludoCorto(charla.nombrePerfil, momento) : saludoInicial(charla.nombrePerfil, momento);
          await repo.mandar(charla.id, charla.telefono, saludoEnviado, "ia");
        }
        await repo.marcarSaludo(charla.id);
        res.enviados.push(saludoEnviado);
        // «Hola» solo: el saludo ya pregunta en qué lo ayudamos. No se llama al modelo y el
        // mensaje queda sin leer para Sofía: va junto con lo próximo que escriba.
        if (!devuelta && entrantes.every((e) => e.tipo === "text" && esSoloSaludo(e.texto))) break;
      }

      // ── Topes de gasto (§10): pasa a una persona sin decirle por qué ──
      const gasto = await repo.gastoHoy(charla.telefono);
      if (gasto.global >= cfg.topeGlobalUsd || gasto.telefono >= cfg.topeTelefonoUsd) {
        if (enEspera) break;
        const cual = gasto.global >= cfg.topeGlobalUsd ? `el tope global del día (US$ ${cfg.topeGlobalUsd})` : `el tope del día para este teléfono (US$ ${cfg.topeTelefonoUsd})`;
        if (await repo.cambiarEstado(charla.id, "derivada", "Se llegó al tope de gasto", ["bot"])) {
          await repo.mandar(charla.id, charla.telefono, TEXTO_PASO_A_PERSONA, "sistema");
          res.enviados.push(TEXTO_PASO_A_PERSONA);
          await repo.evento(charla.id, `Tomás pasó la charla a una persona: se llegó a ${cual}.`);
          res.estado = "derivada";
        }
        break;
      }

      // Si mientras escribe llegan más mensajes, su respuesta no sale y la tanda siguiente contesta
      // todo junto (charlas de prueba del 12/11: dos respuestas casi iguales seguidas). Nunca en
      // la última tanda ni en la vuelta de después de soltar el candado, y el plazo se mira al
      // mandar (unaTanda): alguna respuesta tiene que salir.
      const puedeDescartar = tanda < MAX_TANDAS - 1 && !opciones.profundidad && !enEspera;
      const r = await unaTanda(deps, cfg, charla, nuevos, { saludoEnviado, sinSaludo: enCurso, devuelta, inicio, ahora: ahora(), nuevoId, puedeDescartar, enEspera });
      devuelta = false;
      res.costoUsd += r.costo;
      res.enviados.push(...r.enviados);
      if (r.bloqueado) res.bloqueado = r.bloqueado;
      if (r.estado) {
        res.estado = r.estado;
        break;
      }
      if (enEspera) break;
    }
  } catch (e) {
    res.resultado = "error";
    await deps.alFallar?.(e).catch(() => {});
    console.error("[sofia] turno falló", conversacionId, e);
    // En espera la charla ya la tiene el equipo: ni texto de error ni cambio de estado.
    if (enEspera) return res;
    // §6: el cliente recibe un texto fijo y la charla pasa a una persona.
    try {
      const charla = await repo.leerCharla(conversacionId);
      if (charla && (await repo.cambiarEstado(conversacionId, "derivada", "Algo se cayó (la IA no pudo responder)", ["bot", "espera_ok"]))) {
        if (puedeTextoLibre(charla.ultimoEntranteAt)) {
          await repo.mandar(conversacionId, charla.telefono, TEXTO_ERROR, "sistema").catch(() => {});
          res.enviados.push(TEXTO_ERROR);
        }
        await repo.evento(conversacionId, `Tomás no pudo responder y pasó la charla a una persona (${e instanceof Error ? e.message.slice(0, 200) : "error"}).`);
        res.estado = "derivada";
      }
    } catch (e2) {
      console.error("[sofia] tampoco se pudo derivar", conversacionId, e2);
    }
  } finally {
    await repo.soltarTurno(conversacionId).catch(() => {});
  }

  // Lo que llegó justo cuando se soltaba el candado: otra vuelta (una sola).
  if (!quedoPendiente && res.resultado !== "error" && (opciones.profundidad ?? 0) < 1) {
    const charla = await repo.leerCharla(conversacionId);
    // Una persona tocó «Devolver a Tomás» mientras contestaba en espera: su turno dio «ocupado» y lo
    // nuevo ya quedó leído. Se corre acá como devuelta.
    if (enEspera && charla?.estado === "bot") {
      const otra = await atenderCharla({ ...deps, esperarTanda: undefined }, conversacionId, { devuelta: true, profundidad: (opciones.profundidad ?? 0) + 1, inicio });
      return { ...otra, enviados: [...res.enviados, ...otra.enviados], costoUsd: res.costoUsd + otra.costoUsd };
    }
    // Lo que llegó mientras contestaba en espera: otra vuelta, también en espera.
    if (enEspera && charla && charla.estado === primera.estado && puedeContestarEnEspera(charla.estado, charla.motivo)) {
      const nuevos = await repo.nuevosDelHilo(conversacionId, charla.iaLeidoHasta);
      const quedan = nuevos.filter((n) => n.direccion === "entrante");
      if (quedan.length && !quedan.every((e) => esRuido(e, charla.iaSaludoAt))) {
        const otra = await atenderCharla({ ...deps, esperarTanda: undefined }, conversacionId, { profundidad: (opciones.profundidad ?? 0) + 1, inicio });
        return { ...otra, enviados: [...res.enviados, ...otra.enviados], costoUsd: res.costoUsd + otra.costoUsd, resultado: otra.resultado === "sin_novedades" ? res.resultado : otra.resultado };
      }
    }
    if (charla?.estado === "bot" && charla.iaSaludoAt) {
      const nuevos = await repo.nuevosDelHilo(conversacionId, charla.iaLeidoHasta);
      const quedan = nuevos.filter((n) => n.direccion === "entrante");
      if (quedan.length && !quedan.every((e) => esRuido(e, charla.iaSaludoAt))) {
        const otra = await atenderCharla({ ...deps, esperarTanda: undefined }, conversacionId, { profundidad: (opciones.profundidad ?? 0) + 1, inicio });
        return { ...otra, enviados: [...res.enviados, ...otra.enviados], costoUsd: res.costoUsd + otra.costoUsd, resultado: otra.resultado === "sin_novedades" ? res.resultado : otra.resultado };
      }
    }
  }
  return res;
}

type ResultadoTanda = { costo: number; enviados: string[]; estado?: EstadoCharla; bloqueado?: string };

/**
 * Lo del cliente como contenido del mensaje: el texto y, si el modelo las puede ver, las fotos y
 * los PDF en su lugar (cada uno después de su renglón «[Mandó una foto]»). `texto` es lo mismo en
 * palabras, para la columna `texto` de la historia.
 */
export async function contenidoDelCliente(
  entrantes: ItemNuevo[],
  conHora: boolean,
  archivo: ((it: ItemNuevo) => Promise<ArchivoModelo | null>) | null,
  /** Las fotos de esta tanda son para los documentos del alquiler: no se muestran ni se piden de nuevo. */
  documentosAlquiler = false,
): Promise<{ bloques: Anthropic.Beta.BetaContentBlockParam[]; texto: string }> {
  const bloques: Anthropic.Beta.BetaContentBlockParam[] = [];
  const renglones: string[] = [];
  let pendientes: string[] = [];
  const volcar = () => {
    if (pendientes.length) bloques.push({ type: "text", text: pendientes.join("\n") });
    pendientes = [];
  };
  for (const e of entrantes) {
    const pre = conHora ? `(${hora(e.momento)}) ` : "";
    const visual = archivo && (e.tipo === "image" || e.tipo === "document") ? await archivo(e).catch(() => null) : null;
    let linea: string;
    if (visual) {
      const t = e.texto?.trim();
      const nombre = typeof e.adjunto?.nombre === "string" ? ` (${e.adjunto.nombre})` : "";
      linea = `${pre}${e.tipo === "image" ? "[Mandó esta foto]" : `[Mandó este archivo${nombre}]`}${t ? ` Epígrafe: ${t}` : ""}`;
    } else if (documentosAlquiler && (e.tipo === "image" || e.tipo === "document")) {
      // No «la ve el equipo»: el modelo le pediría que la reenvíe, y ya la revisó documentos.ts.
      const t = e.texto?.trim();
      linea = `${pre}[Mandó ${e.tipo === "image" ? "una foto" : "un archivo"}: si es un documento del alquiler, lo revisa el sistema y en el aviso ves qué llegó]${t ? ` Epígrafe: ${t}` : ""}`;
    } else linea = pre + textoDelCliente(e);
    renglones.push(linea);
    pendientes.push(linea);
    if (visual) {
      volcar();
      bloques.push(visual.bloque === "image"
        ? { type: "image", source: { type: "file", file_id: visual.fileId } }
        : { type: "document", source: { type: "file", file_id: visual.fileId } });
    }
  }
  volcar();
  return { bloques, texto: renglones.join("\n") };
}

async function unaTanda(
  deps: DepsSofia,
  cfg: ConfigSofia,
  charla: CharlaSofia,
  nuevos: ItemNuevo[],
  o: { saludoEnviado: string | null; sinSaludo?: boolean; devuelta: boolean; inicio: number; ahora: Date; nuevoId: () => string; puedeDescartar?: boolean; enEspera?: boolean },
): Promise<ResultadoTanda> {
  const { repo } = deps;
  const turnoId = o.nuevoId();
  const ficha = charla.ficha;
  const out: ResultadoTanda = { costo: 0, enviados: [] };

  // ── Lo nuevo: el cliente como mensaje; el equipo, en el aviso ──
  const entrantes = nuevos.filter((n) => n.direccion === "entrante");
  const variasHoras = new Set(entrantes.map((e) => hora(e.momento))).size > 1 || nuevos.some((n) => n.autor === "persona");
  // Las fotos y los PDF, Tomás los ve (charlas de prueba del 12/11: pedía por escrito lo que ya
  // estaba en el PDF). No desde que salió el presupuesto de un alquiler simple: lo que llega ahí
  // son el DNI y los servicios, y esos los revisa el servidor sin mostrárselos (documentos.ts).
  const etapaDocumentos = !!ficha.alquiler?.cotizacion || !!ficha.alquiler?.aceptado;
  const enEspera = o.enEspera === true;
  const verArchivos = !!repo.archivoParaModelo && !etapaDocumentos;
  const cliente = await contenidoDelCliente(entrantes, variasHoras, verArchivos ? (it) => repo.archivoParaModelo!(it, cfg.modelo) : null, etapaDocumentos);
  const textoCliente = cliente.texto;
  const textosTanda: string[] = [];
  for (const e of entrantes) {
    const t = e.tipo === "audio" ? e.transcripcion : e.texto;
    if (t?.trim() && (e.tipo === "text" || e.tipo === "audio" || e.tipo === "image" || e.tipo === "document" || e.tipo === "email")) {
      ficha.mensajesCliente.push(t.trim());
      textosTanda.push(t.trim());
      // Gama alta (PALABRAS_GAMA_ALTA): lo marca el código, no el modelo. Se guarda con la ficha.
      // Un postulante que armó Layher o multidireccional no es un cliente grande (17/12).
      if (palabraGamaAlta(t) && !(ficha.postulante && !ficha.trabajo)) ficha.segmento = "gama_alta";
    }
  }
  const notasEquipo = nuevos.map(notaDelEquipo).filter((x): x is string => !!x);
  const conPropuesta = nuevos.some((n) => n.autor === "plantilla" && n.direccion === "saliente");

  // ── Los documentos del alquiler: los clasifica el servidor ANTES del modelo ──
  // Tomás no ve las fotos: en el aviso (resumenFicha) le llega sólo qué está y qué falta.
  const docs = !enEspera && deps.documentos && ficha.alquiler?.aceptado && ficha.alquiler.documentos && !ficha.alquiler.documentos.adjuntados
    ? deps.documentos(charla)
    : null;
  if (docs) out.costo += await documentosDelTurno(repo, charla.id, ficha, entrantes, docs);
  // Si acepta en este turno, lo que ya mandó se revisa en el momento (ver el loop).
  const aceptadoAlEmpezar = !!ficha.alquiler?.aceptado;
  let docsAlAceptar: DepsDocumentos | null = null;

  const [historia, feriados, pendientes] = await Promise.all([repo.leerHistoria(charla.id), deps.feriados(), repo.pendientes(charla.id)]);
  const conConsulta = nuevos.some((n) => n.autor === "plantilla" && n.direccion === "saliente" && n.adjunto?.plantilla === "consulta_recibida");
  if (((conPropuesta && !conConsulta) || o.sinSaludo) && historia.length === 0 && !o.saludoEnviado) {
    notasEquipo.push("Es tu primer mensaje en esta charla y el cliente todavía no sabe quién sos: presentate en pocas palabras («Soy Tomás, de Andamios Buenos Aires», nunca «asistente digital») y contestale lo que escribió.");
  }
  const at = atencion(o.ahora, cfg.horario, feriados);
  const ultimaRespuesta = [...historia].reverse().find((h) => h.rol === "assistant" && h.enviado !== null && h.enviado !== undefined);
  const contexto = contextoDelTurno({
    ahora: ahoraLegible(o.ahora),
    enHorario: at.enHorario,
    cuandoSigue: at.cuando,
    horario: describirHorario(cfg.horario),
    // En la primera vuelta con el modelo, que sepa qué saludo le llegó al cliente (aunque se
    // haya mandado en un turno anterior, con un «Hola» solo).
    // Salvo que la charla haya empezado con la propuesta por plantilla (Odoo, JS 08/12): ahí no
    // salió ningún saludo y Tomás se presenta al contestar (notasEquipo, más arriba).
    saludoEnviado: o.saludoEnviado ?? (historia.length === 0 && charla.iaSaludoAt && !conPropuesta ? saludoInicial(charla.nombrePerfil, new Date(charla.iaSaludoAt)) : null),
    ficha,
    pendientes,
    notasEquipo,
    noLlego: ultimaRespuesta && ultimaRespuesta.enviado === false ? ultimaRespuesta.nota ?? "no salió" : null,
    cruce: seCruzaron(ultimaRespuesta, entrantes),
    // JS, 19/11: el perfil no tiene un nombre de pila («gonprifer», «Cerrajería»): el saludo salió
    // sin nombre y Tomás se lo pregunta en su primer mensaje.
    pedirNombre: !enEspera && historia.length === 0 && !nombreParaSaludo(charla.nombrePerfil) && !ficha.contacto && !ficha.nombre,
    devuelta: o.devuelta,
    enEspera,
  });

  let seq = (historia.at(-1)?.seq ?? 0) + 1;
  const mensajes: Anthropic.Beta.BetaMessageParam[] = historia.map((m) => ({ role: m.rol, content: m.contenido }) as Anthropic.Beta.BetaMessageParam);
  const filas: NuevaFila[] = [];
  const base = { turno_id: turnoId, uso: null, modelo_servido: null, costo_usd: 0 };
  // Si el turno anterior se cortó antes de que el modelo contestara, la historia terminó en el
  // aviso de sistema: se cierra con una fila del asistente (nucleo.ts → cierreFaltante).
  const cierre = cierreFaltante(historia);
  if (cierre) filas.push({ ...base, rol: "assistant", tipo: "asistente", contenido: [{ type: "text", text: cierre.texto }], texto: cierre.texto, interrumpido: true });
  const reparacion = cierre ? [] : reparacionHuerfanos(historia.at(-1));
  if (textoCliente || reparacion.length) {
    const contenido: Anthropic.Beta.BetaContentBlockParam[] = [...reparacion, ...cliente.bloques];
    filas.push({ ...base, rol: "user", tipo: "cliente", contenido, texto: textoCliente || null });
  } else if ((filas.at(-1)?.rol ?? historia.at(-1)?.rol) !== "user") {
    // Sin nada nuevo del cliente (la devolvieron a Tomás): el aviso de sistema tiene que ir después
    // de un mensaje del usuario, no del asistente (10/12: la API lo rechazó con un 400).
    filas.push({ ...base, rol: "user", tipo: "cliente", contenido: [{ type: "text", text: SIN_NADA_NUEVO }], texto: null });
  }
  // Un solo aviso de sistema por turno, justo después del cliente (así lo pide la API).
  filas.push({ ...base, rol: "system", tipo: "contexto", contenido: contexto, texto: null });
  seq = await repo.agregarHistoria(charla.id, seq, filas);
  mensajes.push(...filas.map((f) => ({ role: f.rol, content: f.contenido }) as Anthropic.Beta.BetaMessageParam));
  // Lo de esta tanda ya está en la historia: no se vuelve a leer.
  const hasta = nuevos.at(-1)?.creado;
  if (hasta) await repo.avanzarCursor(charla.id, hasta);

  // ── El loop con el modelo ──
  const servicios = deps.servicios(charla);
  // El alquiler simple que sale solo (JS, 14/12): lo dice Parámetros, salvo que los servicios ya lo traigan.
  servicios.alquilerSaleSolo ??= cfg.alquilerSaleSolo;
  // Lo de esta tanda, por si el cliente pide otro pedido (empezar_otro_pedido).
  const primero = entrantes.map((e) => e.momento).sort()[0];
  if (primero) servicios.tanda = { desde: primero, textos: textosTanda };
  // En espera, el estado de la charla no cambia: sólo se manda (o no) la respuesta.
  let estadoEsperado: EstadoCharla = charla.estado;
  let textoFinal: string | null = null;
  let silenciar = false;
  let filaFinal: NuevaFila | null = null;
  let negado = false;

  /**
   * El alquiler que sale solo (JS, 14/12): se manda apenas la herramienta lo arma, antes de que
   * Tomás conteste. El 15/12 (#1148) salía después de su respuesta y, en los ~30 s que tardó en
   * escribirla, la tarjeta quedó a la vista como «Espera tu OK» y JS la aprobó a mano. Ahora la
   * charla no pasa por «Espera tu OK»: sigue en «bot» y, si no sale, recién ahí queda la tarjeta
   * (con el push de siempre).
   */
  let salioSolo = false;
  const mandarSolo = async (numero: number): Promise<{ ok: true; enviados: string[] } | { ok: false; motivo: string; tarjeta: boolean }> => {
    if (!repo.mandarAlquilerSolo) return { ok: false, motivo: "no se puede mandar solo desde acá", tarjeta: true };
    // Dos presupuestos en la misma respuesta: el segundo lo mira una persona.
    if (salioSolo) return { ok: false, motivo: "ya salió otro presupuesto en esta misma respuesta", tarjeta: true };
    // Si se derivó en esta misma tanda, decide la persona.
    if (silenciar || estadoEsperado !== "bot") return { ok: false, motivo: `la charla está «${estadoEsperado}»`, tarjeta: true };
    // Lo que escribió el cliente después de lo que leyó Tomás (no estaba en la ficha al cotizar):
    // si pide una persona, regatea o se enoja, lo ve el equipo antes de que le llegue un precio.
    const despues = (await repo.nuevosDelHilo(charla.id, hasta ?? charla.iaLeidoHasta))
      .filter((n) => n.direccion === "entrante")
      .map((n) => n.texto ?? n.transcripcion ?? "")
      .filter(Boolean);
    const alertas = alertasDelAlquiler(despues);
    if (alertas.length) return { ok: false, motivo: `mientras Tomás lo armaba, el cliente escribió algo que tiene que ver una persona: ${alertas.join(" · ")}`, tarjeta: true };
    // Odoo lee la ficha de la base: el mail o el nombre que se anotaron en esta misma vuelta.
    await repo.guardarFicha(charla.id, ficha);
    try {
      return await repo.mandarAlquilerSolo(charla.id, numero);
    } catch (e) {
      return { ok: false, motivo: e instanceof Error ? e.message.slice(0, 300) : "error", tarjeta: true };
    }
  };

  for (let vuelta = 0; ; vuelta++) {
    if (vuelta >= MAX_VUELTAS) throw new Error(`Tomás dio ${MAX_VUELTAS} vueltas sin terminar.`);
    const { plazo, senal } = senalDelPedido(o.inicio);
    let mensaje: Anthropic.Beta.BetaMessage;
    try {
      mensaje = await deps.modelo(
        armarPedido({
          modelo: cfg.modelo,
          maxTokens: MAX_TOKENS,
          system: sistemaSofia(cfg.datosEmpresa, cfg.guiaTrabajos),
          tools: definicionesSofia(),
          messages: mensajes,
          esfuerzo: cfg.esfuerzo,
          usuarioId: `cli-${charla.id}`,
          progreso: false,
        }),
        senal,
      );
    } catch (e) {
      if (plazo.aborted) throw new Error("La respuesta tardó demasiado y se cortó.");
      throw e;
    }
    const costo = costoUsd(mensaje.usage as unknown as Record<string, unknown>, cfg.modelo);
    out.costo += costo;
    const contenido = limpiarFallback(mensaje.content);
    const texto = textoDe(contenido);
    const fila: NuevaFila = {
      ...base, rol: "assistant", tipo: "asistente", contenido: contenido as unknown as Anthropic.Beta.BetaContentBlockParam[], texto: texto || null,
      uso: mensaje.usage as unknown as Record<string, unknown>, modelo_servido: mensaje.model, costo_usd: costo,
    };

    if (mensaje.stop_reason === "refusal") {
      // La IA se negó: pasa a una persona con el texto fijo (§6, «la IA se negó a contestar»).
      fila.contenido = [{ type: "text", text: texto || "(sin respuesta)" }];
      seq = await repo.agregarHistoria(charla.id, seq, [{ ...fila, enviado: false, nota: "la IA se negó a contestar" }]);
      negado = true;
      break;
    }

    const usos = contenido.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    // En espera no se usan herramientas: si quiso usar una, no contesta (lo ve el equipo).
    if (enEspera && usos.length) {
      filaFinal = { ...fila, contenido: [{ type: "text", text: NADA }], texto: NADA };
      textoFinal = NADA;
      break;
    }
    if (mensaje.stop_reason === "pause_turn") {
      seq = await repo.agregarHistoria(charla.id, seq, [fila]);
      mensajes.push({ role: "assistant", content: fila.contenido } as Anthropic.Beta.BetaMessageParam);
      continue;
    }
    if (mensaje.stop_reason !== "tool_use" || !usos.length) {
      filaFinal = fila;
      textoFinal = texto.trim();
      mensajes.push({ role: "assistant", content: fila.contenido } as Anthropic.Beta.BetaMessageParam);
      break;
    }

    // Herramientas, de a una y en orden (tocan la ficha). Sus resultados en UN mensaje.
    const resultados: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const u of usos) {
      let r = await ejecutarHerramientaSofia(u.name, u.input, { ficha, servicios });
      // Aceptó recién: las fotos que mandó junto con el «dale» (o antes, desde el presupuesto)
      // ya pasaron el cursor y la revisión de arriba no corrió porque todavía no había aceptado.
      // Se revisan ahora, antes de que Tomás conteste, para que no le pida lo que ya mandó.
      if (!aceptadoAlEmpezar && !docsAlAceptar && deps.documentos && ficha.alquiler?.aceptado && ficha.alquiler.documentos && !ficha.alquiler.documentos.adjuntados) {
        docsAlAceptar = deps.documentos(charla);
        out.costo += await documentosDelTurno(repo, charla.id, ficha, await desdeElPresupuesto(repo, charla.id, ficha, entrantes), docsAlAceptar);
        const d = ficha.alquiler.documentos;
        if (d.recibidos.length) {
          const e = estadoDocumentos(d);
          r = { ...r, contenido: `${r.contenido}\n\nAl aceptar, el servidor revisó lo que ya había mandado (esto pisa lo de arriba sobre los documentos). ${textoDocumentosParaTomas(e)}${e.completos ? "" : " Pedile sólo lo que falta."}` };
        }
      }
      // El alquiler que sale solo: ya, antes de seguir (mandarSolo). Si sale, la charla sigue con
      // Tomás y él lo sabe («enviado»); si no, queda la tarjeta como siempre.
      if (r.efecto?.estado === "espera_ok" && r.efecto.saleSolo) {
        const numero = r.efecto.saleSolo;
        const s = await mandarSolo(numero);
        if (s.ok) {
          salioSolo = true;
          out.enviados.push(...s.enviados);
          r = { ...r, contenido: resultadoAlquilerEnviado(r.contenido), efecto: undefined };
        } else {
          await repo.evento(charla.id, s.tarjeta
            ? `El presupuesto de alquiler #${numero} no salió solo (${s.motivo}): queda la tarjeta para aprobarlo.`
            : `El presupuesto de alquiler #${numero} no salió solo (${s.motivo}).`);
          // Sin tarjeta (lo decidió una persona en el medio): la charla no espera nada.
          r = { ...r, efecto: s.tarjeta ? { estado: "espera_ok", motivo: r.efecto.motivo } : undefined };
        }
      }
      resultados.push({ type: "tool_result", tool_use_id: u.id, content: r.contenido, ...(r.esError ? { is_error: true } : {}) });
      if (r.efecto) {
        // Una derivación pesa más que un pendiente: si ya se derivó, el pendiente queda registrado
        // pero la charla sigue «Sin tomar».
        const pisa = !(estadoEsperado === "derivada" && r.efecto.estado === "espera_ok");
        const ok = pisa && (await repo.cambiarEstado(charla.id, r.efecto.estado, r.efecto.motivo, ["bot", estadoEsperado]));
        if (ok) estadoEsperado = r.efecto.estado;
        if (r.efecto.estado === "derivada") {
          await repo.evento(charla.id, `Tomás pasó la charla a una persona · ${r.efecto.motivo}: ${r.efecto.resumen}`);
          if (r.efecto.urgente) await repo.avisarUrgente(charla.id, r.efecto.resumen).catch((e) => console.error("[sofia] aviso urgente", e));
          if (r.efecto.textoFijo === "seguridad" && ok) {
            const t = textoSeguridad(cfg.telefonoGuardia);
            await repo.mandar(charla.id, charla.telefono, t, "sistema");
            out.enviados.push(t);
          }
          if (r.efecto.silenciar) silenciar = true;
        }
      }
    }
    await repo.guardarFicha(charla.id, ficha);
    const filaResultados: NuevaFila = { ...base, rol: "user", tipo: "resultados", contenido: resultados, texto: null };
    seq = await repo.agregarHistoria(charla.id, seq, [fila, filaResultados]);
    mensajes.push({ role: "assistant", content: fila.contenido } as Anthropic.Beta.BetaMessageParam, { role: "user", content: resultados });
  }

  // Si en este turno se completaron (revisar_documentos con un solo servicio), se adjuntan ya.
  if (!enEspera && deps.documentos && ficha.alquiler?.aceptado && ficha.alquiler.documentos && !ficha.alquiler.documentos.adjuntados) {
    // Con lo de esta tanda: documentosNuevos descarta por hiloId lo que ya se revisó arriba.
    out.costo += await documentosDelTurno(repo, charla.id, ficha, entrantes, docs ?? docsAlAceptar ?? deps.documentos(charla));
  }
  await repo.guardarFicha(charla.id, ficha);
  if (out.costo) await repo.sumarCosto(charla.id, out.costo);

  // ── La salida ──
  if (negado) {
    if (enEspera) return out;
    if (await repo.cambiarEstado(charla.id, "derivada", "La IA se negó a contestar", ["bot", estadoEsperado])) {
      await repo.mandar(charla.id, charla.telefono, TEXTO_PASO_A_PERSONA, "sistema");
      out.enviados.push(TEXTO_PASO_A_PERSONA);
      await repo.evento(charla.id, "Tomás no quiso responder el último mensaje y pasó la charla a una persona.");
      out.estado = "derivada";
    }
    return out;
  }

  const t = textoFinal ?? "";
  const nada = !t || t === NADA || t.replace(/[[\]\s.]/g, "").toLowerCase() === "nada";
  let enviado = false;
  let nota: string | null = null;
  let fallaEnvio: unknown = null;
  if (silenciar) {
    nota = "se mandó un texto fijo en su lugar";
  } else if (!nada) {
    const revision = revisarSalida(t);
    // Lo bloqueado no sale: no se espera. La pausa va antes de mirar si la tomó una persona o si
    // el cliente escribió algo más (así junta más mensajes en una respuesta).
    if (deps.pausaEscritura && !revision.bloquea) await pausaComoPersona(deps, charla.id, t, entrantes, o.inicio);
    const actual = await repo.leerCharla(charla.id);
    if (revision.bloquea) {
      // No sale: queda el aviso para la bandeja y la charla espera a una persona.
      nota = `el filtro la bloqueó (${revision.motivo})`;
      out.bloqueado = revision.motivo!;
      await repo.registrarBloqueo(charla.id, t, revision.motivo!, revision.hallazgos);
      if (!enEspera && (await repo.cambiarEstado(charla.id, "espera_ok", revision.motivo!, ["bot", estadoEsperado]))) estadoEsperado = "espera_ok";
      await repo.evento(charla.id, `No se mandó lo que escribió Tomás (${revision.motivo}). Revisalo antes de contestar.`);
    } else if (!actual || actual.estado !== estadoEsperado) {
      // Una persona la tomó (o la cerró) mientras Sofía pensaba: se calla.
      nota = "una persona tomó la charla antes de que saliera";
      await repo.evento(charla.id, "Tomás no mandó su respuesta: una persona tomó la charla.");
    } else if (!puedeTextoLibre(actual.ultimoEntranteAt)) {
      nota = "la ventana de 24 h estaba cerrada";
      await repo.evento(charla.id, "Tomás no mandó su respuesta: la ventana de 24 h está cerrada. Cuando el cliente escriba, se abre.");
    } else if (
      o.puedeDescartar && estadoEsperado === "bot" && Date.now() - o.inicio < PRESUPUESTO_MS - MARGEN_DESCARTE_MS &&
      (await llegoAlgoNuevo(repo, charla.id, hasta ?? charla.iaLeidoHasta))
    ) {
      // El cliente siguió escribiendo mientras Tomás pensaba: esta respuesta no sale y la tanda
      // siguiente contesta todo junto (con este aviso en el contexto: noLlego).
      nota = "el cliente mandó más mensajes mientras la escribías; contestá ahora todo junto, sin repetir lo que no salió como si ya lo supiera";
    } else {
      try {
        await repo.mandar(charla.id, charla.telefono, t, "ia");
        enviado = true;
        out.enviados.push(t);
        if (enEspera) await repo.evento(charla.id, "Tomás contestó una pregunta simple mientras la charla espera al equipo.");
      } catch (e) {
        nota = `WhatsApp no la aceptó (${e instanceof Error ? e.message.slice(0, 120) : "error"})`;
        fallaEnvio = e;
      }
    }
  }
  if (filaFinal) await repo.agregarHistoria(charla.id, seq, [{ ...filaFinal, enviado: nada && !silenciar ? null : enviado, nota }]);
  // Meta no aceptó el mensaje: es un error técnico (texto fijo y pasa a una persona, arriba).
  if (fallaEnvio) throw new Error(`WhatsApp no aceptó la respuesta de Tomás: ${fallaEnvio instanceof Error ? fallaEnvio.message : fallaEnvio}`);

  if (estadoEsperado !== charla.estado) out.estado = estadoEsperado;
  return out;
}

/**
 * La respuesta anterior y lo nuevo del cliente se cruzaron: el primer mensaje nuevo es de antes de
 * que la respuesta saliera, o de 1 s después a lo sumo (charlas del 18 y 19/11: Tomás volvía a
 * preguntar lo mismo). Devuelve el texto de esa respuesta.
 */
export function seCruzaron(ultima: FilaHistoria | undefined, entrantes: ItemNuevo[]): string | null {
  if (!ultima || ultima.enviado !== true || !ultima.created_at || !entrantes.length) return null;
  const salio = Date.parse(ultima.created_at);
  const escribio = Date.parse(entrantes[0].momento);
  if (!Number.isFinite(salio) || !Number.isFinite(escribio) || escribio > salio + CRUCE_MS) return null;
  return ultima.texto?.trim() || null;
}

/** Espera lo que falta para que parezca escrito por una persona, con el «escribiendo…» prendido. */
async function pausaComoPersona(deps: DepsSofia, id: string, texto: string, entrantes: ItemNuevo[], inicio: number) {
  const ultimo = Math.max(...entrantes.map((e) => Date.parse(e.momento)).filter(Number.isFinite), inicio);
  const ms = Math.min(tiempoDeEscritura(texto) - (Date.now() - ultimo), PRESUPUESTO_MS - MARGEN_PAUSA_MS - (Date.now() - inicio));
  // El «escribiendo…» del principio del turno se apaga con el saludo o a los 25 s: se prende de nuevo.
  for (let falta = ms; falta > 500; falta -= RENOVAR_ESCRIBIENDO_MS) {
    await deps.repo.escribiendo?.(id).catch(() => {});
    await deps.pausaEscritura!(Math.min(falta, RENOVAR_ESCRIBIENDO_MS));
  }
}

/** ¿Escribió el cliente algo más (que no sea una reacción) después de lo que leyó esta tanda? */
async function llegoAlgoNuevo(repo: RepoSofia, id: string, desde: string | null): Promise<boolean> {
  if (!desde) return false;
  try {
    return (await repo.nuevosDelHilo(id, desde)).some((n) => n.direccion === "entrante" && n.tipo !== "reaction");
  } catch {
    return false;
  }
}

/**
 * Lo que mandó el cliente desde que salió el presupuesto (ficha.alquiler.cotizacion.at), más lo de
 * esta tanda. Si el hilo no se puede leer, alcanza con la tanda: lo de antes lo ve el equipo.
 */
async function desdeElPresupuesto(repo: RepoSofia, id: string, ficha: FichaSofia, tanda: ItemNuevo[]): Promise<ItemDocumento[]> {
  const desde = ficha.alquiler?.cotizacion?.at ?? null;
  if (!desde) return tanda;
  try {
    const antes = await repo.nuevosDelHilo(id, desde);
    const vistos = new Set(antes.map((x) => x.id));
    return [...antes, ...tanda.filter((x) => !vistos.has(x.id))];
  } catch {
    return tanda;
  }
}

/** procesarDocumentos sin tirar: una falla de Storage, la visión u Odoo no frena el turno. */
async function documentosDelTurno(repo: RepoSofia, id: string, ficha: FichaSofia, items: ItemDocumento[], deps: DepsDocumentos): Promise<number> {
  try {
    const r = await procesarDocumentos(ficha, items, deps);
    if (r.cambio) await repo.guardarFicha(id, ficha);
    if (r.costoUsd > 0) await repo.anotarGastoDocumentos?.(id, r.costoUsd).catch(() => {});
    return r.costoUsd;
  } catch (e) {
    await repo.evento(id, `No se pudieron revisar los documentos del alquiler (${e instanceof Error ? e.message.slice(0, 200) : "error"}). Miralos en la charla.`).catch(() => {});
    return 0;
  }
}
