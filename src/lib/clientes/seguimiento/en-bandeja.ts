// La pestaña «Seguimientos» de la bandeja (rediseño de Comercial, etapa 1b; propuesta §2.1): las
// charlas cuyo último movimiento es un seguimiento de propuesta de Tomás, en tres grupos:
//   · Contestaron: el cliente contestó el seguimiento (hace poco) y la sigue Tomás. Qué dijo y
//     qué hizo Tomás (agendó, la marcó perdida o le contestó);
//   · Salieron hoy: el seguimiento de hoy, sin respuesta todavía;
//   · Esperando respuesta: los de antes, sin respuesta (en gris: S0, intento, último envío y el
//     próximo contacto si se conoce).
// Las que contestaron y ahora esperan a una persona («pasada») no se sacan de las otras vistas:
// la pestaña sólo las nombra.
//
// Puro, con tests (en-bandeja.test.ts). Lo que lee la base está en bandeja.ts (listarSeguimientos).
//
// Etapa 4b: la charla guarda el próximo contacto, los salteos con su motivo y lo que decidió una
// persona (Pausar, Cambiar la fecha, Mandar ya, No seguir, «No es así») como avisos del hilo
// (EVENTO_SEGUIMIENTO), sin columna nueva: la corrida los escribe y los lee de ahí, y la bandeja
// los muestra. Odoo sigue siendo el registro de la oportunidad.

import type { EstadoCharla } from "../vista.ts";
import { esContestadorAutomatico } from "../saludo.ts";
import { DIAS_RESPUESTA_RECIENTE, INTENTO_DESPEDIDA, MAX_SIN_RESPUESTA } from "./reglas.ts";

const DIA = 86_400_000;
/** Lo que se mira para atrás: un seguimiento sin respuesta más viejo que esto ya no está en la pestaña. */
export const DIAS_EN_SEGUIMIENTOS = 60;
/** «Contestaron» muestra las respuestas de estos días; después la charla vuelve a las vistas de siempre. */
export const DIAS_CONTESTARON = DIAS_RESPUESTA_RECIENTE;

export type GrupoSeguimiento = "contestaron" | "hoy" | "esperando" | "pasada";
export type TonoAccion = "verde" | "gris" | "ambar";

export type SeguimientoEnBandeja = {
  grupo: GrupoSeguimiento;
  /** Cuándo salió el último seguimiento. */
  enviadoAt: string;
  /** Cuántos seguimientos van sin respuesta hasta ése (1 a 3; 4 es la despedida). null en «Contestaron». */
  intento: number | null;
  /** Los S0 de la propuesta (los seguimientos de antes del 10/12 no los guardan). */
  propuestas: string[];
  /** La obra como la nombró el seguimiento («Alberti 1460»), si se sabe. */
  obra: string | null;
  /** AAAA-MM-DD, si se conoce y no pasó. */
  proximo: string | null;
  /** Contestaron: lo primero que dijo el cliente después del seguimiento. */
  contesto: { texto: string; at: string } | null;
  /** Contestaron: qué hizo Tomás. */
  accion: { texto: string; tono: TonoAccion } | null;
  /** Las oportunidades de Odoo del último seguimiento (para las acciones de una persona). */
  leads?: number[];
  /** «No es así» deshace lo que marcó Tomás (agendó o la dio por perdida). */
  puedeDeshacer?: boolean;
  /** Una persona lo pausó: Tomás no le escribe hasta que lo reanuden. */
  pausa?: QuienYCuando | null;
  /** Una persona decidió que Tomás no la siga (sigue a mano; Odoo queda como está). */
  noSeguir?: QuienYCuando | null;
  /** Después del último envío, la corrida no le escribió: cuándo (AAAA-MM-DD) y por qué. */
  salteo?: { fecha: string; motivo: string } | null;
  /** «No es así»: una persona deshizo lo que hizo Tomás y sigue el seguimiento. */
  corregido?: (QuienYCuando & { que: string }) | null;
};

export type QuienYCuando = { nombre: string; at: string };

/** El seguimiento como está en el hilo (la fila de la plantilla). */
export type FilaSeguimientoHilo = {
  momento: string;
  texto?: string | null;
  /** AAAA-MM-DD del día de la corrida. */
  fecha?: string | null;
  propuestas?: unknown;
  obra?: string | null;
  /**
   * El número de intento que calculó la corrida al mandarlo (1 a 4; los de antes de la revisión de
   * la etapa 1b no lo guardan y se estima con el último mensaje del cliente).
   */
  intento?: string | number | null;
  /** Lo que registró Tomás cuando el cliente contestó (agente.ts → agendarSeguimiento), por oportunidad. */
  agendado?: unknown;
  /** Las oportunidades de Odoo de ese seguimiento (adjunto.leads). */
  leads?: unknown;
};

// ── Los avisos del seguimiento en el hilo (etapa 4b) ─────────────────────────────────────
// Un texto fijo por cosa: lo escribe el servidor (correr.ts y acciones.ts) y lo leen la bandeja y
// la corrida. Si se cambia un texto, hay que cambiar su patrón (y los tests lo cuidan).

const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export const EVENTO_SEGUIMIENTO = {
  /** La corrida no le escribió hoy (registrarSalteo). */
  salteo: (motivo: string, proximo: string) => `Tomás no le escribió hoy el seguimiento: ${motivo.replace(/\.+$/, "")}. Próximo contacto: ${fechaCorta(proximo)}.`,
  pausa: (nombre: string) => `${nombre} pausó el seguimiento de la propuesta: Tomás no le escribe hasta que lo reanuden.`,
  reanudar: (nombre: string) => `${nombre} reanudó el seguimiento de la propuesta.`,
  noSeguir: (nombre: string) => `${nombre} decidió que Tomás no siga esta propuesta: sigue a mano. En Odoo queda como está.`,
  retomar: (nombre: string) => `${nombre} volvió a poner la propuesta en el seguimiento de Tomás.`,
  fecha: (nombre: string, proximo: string) => `${nombre} cambió la fecha del seguimiento. Próximo contacto: ${fechaCorta(proximo)}.`,
  mandarYa: (nombre: string) => `${nombre} pidió mandar el seguimiento ya, sin esperar a la corrida.`,
  noEsAsi: (nombre: string, que: string, proximo: string) => `No es así: ${nombre} deshizo lo que hizo Tomás (${que.replace(/[()]/g, "")}). La propuesta sigue en el seguimiento. Próximo contacto: ${fechaCorta(proximo)}.`,
} as const;

const PATRON = {
  salteo: /^Tomás no le escribió hoy el seguimiento: ([\s\S]+)\. Próximo contacto: \d{2}\/\d{2}\.?$/,
  pausa: /^(.+?) pausó el seguimiento de la propuesta:/,
  reanudar: /^(.+?) reanudó el seguimiento de la propuesta\./,
  noSeguir: /^(.+?) decidió que Tomás no siga esta propuesta:/,
  retomar: /^(.+?) volvió a poner la propuesta en el seguimiento de Tomás\./,
  fecha: /^(.+?) cambió la fecha del seguimiento\./,
  mandarYa: /^(.+?) pidió mandar el seguimiento ya,/,
  noEsAsi: /^No es así: (.+?) deshizo lo que hizo Tomás \((.+?)\)\./,
};

type Evento = { texto?: string | null; momento: string };

/**
 * Si una persona pausó el seguimiento o decidió que Tomás no lo siga, según los avisos del hilo
 * (del más viejo al más nuevo): reanudar, cambiar la fecha o «Mandar ya» sacan la pausa; volver a
 * ponerla en el seguimiento (y cambiar la fecha o «Mandar ya») saca el «No seguir».
 */
export function decisionDePersona(eventos: readonly Evento[]): { pausa: QuienYCuando | null; noSeguir: QuienYCuando | null } {
  let pausa: QuienYCuando | null = null;
  let noSeguir: QuienYCuando | null = null;
  for (const e of [...eventos].sort((a, b) => ms(a.momento) - ms(b.momento))) {
    const t = (e.texto ?? "").trim();
    let m: RegExpExecArray | null;
    if ((m = PATRON.pausa.exec(t))) pausa = { nombre: m[1], at: e.momento };
    else if (PATRON.reanudar.test(t)) pausa = null;
    else if ((m = PATRON.noSeguir.exec(t))) noSeguir = { nombre: m[1], at: e.momento };
    else if (PATRON.retomar.test(t)) noSeguir = null;
    else if (PATRON.fecha.test(t) || PATRON.mandarYa.test(t) || PATRON.noEsAsi.test(t)) {
      pausa = null;
      noSeguir = null;
    }
  }
  return { pausa, noSeguir };
}

/**
 * La corrida de las 10 está andando: de 9:58 a 10:55 de Buenos Aires (vercel.json: 10, 10:15,
 * 10:30 y 10:45, cada una hasta 5 minutos).
 */
export function enLaCorrida(ahora: Date): boolean {
  const hm = ahora.toLocaleTimeString("en-GB", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hour12: false });
  return hm >= "09:58" && hm < "10:55";
}

/** Un renglón del hilo, como lo lee la corrida (correr.ts). */
type ItemDelHilo = { direccion: string; tipo?: string | null; texto?: string | null; estado?: string | null; adjunto?: { plantilla?: unknown; nombre?: unknown } | null; momento: string };

/** Salió una propuesta nueva: el PDF «Propuesta …» o la plantilla «propuesta_lista». */
function esPropuestaEnviada(it: ItemDelHilo): boolean {
  if (it.direccion !== "saliente" || it.estado === "error") return false;
  const nombre = typeof it.adjunto?.nombre === "string" ? it.adjunto.nombre : "";
  return it.adjunto?.plantilla === "propuesta_lista" || (it.tipo === "document" && /^Propuesta /i.test(nombre));
}

/**
 * Lo que decidió una persona y sigue valiendo para la corrida (revisión de la etapa 4b): sólo los
 * avisos posteriores a la última propuesta que salió. Una propuesta nueva arranca su seguimiento
 * de cero: un «No seguir» de la anterior no la puede frenar en silencio (la corrida no lo avisa y
 * la bandeja no lo muestra, porque la fila de la anterior ya no está).
 */
export function decisionVigente(items: readonly ItemDelHilo[]): { pausa: QuienYCuando | null; noSeguir: QuienYCuando | null } {
  const desde = items.filter(esPropuestaEnviada).reduce((a, it) => Math.max(a, ms(it.momento)), -Infinity);
  return decisionDePersona(items.filter((it) => it.direccion === "evento" && ms(it.momento) > desde).map((it) => ({ texto: it.texto, momento: it.momento })));
}

/** El último salteo de la corrida entre estos avisos: el día (AAAA-MM-DD) y el motivo. */
export function ultimoSalteo(eventos: readonly Evento[]): { fecha: string; motivo: string } | null {
  const e = [...eventos].sort((a, b) => ms(a.momento) - ms(b.momento)).filter((x) => PATRON.salteo.test((x.texto ?? "").trim())).at(-1);
  if (!e) return null;
  return { fecha: diaBA(new Date(e.momento)), motivo: PATRON.salteo.exec((e.texto ?? "").trim())![1] };
}

/** El último «No es así» entre estos avisos. */
export function ultimaCorreccion(eventos: readonly Evento[]): (QuienYCuando & { que: string }) | null {
  const e = [...eventos].sort((a, b) => ms(a.momento) - ms(b.momento)).filter((x) => PATRON.noEsAsi.test((x.texto ?? "").trim())).at(-1);
  if (!e) return null;
  const m = PATRON.noEsAsi.exec((e.texto ?? "").trim())!;
  return { nombre: m[1], que: m[2], at: e.momento };
}

/** Lo que pasó en la charla después del último seguimiento. */
export type FilaDespues = {
  direccion: "entrante" | "saliente" | "evento";
  autor: string;
  tipo?: string | null;
  texto?: string | null;
  transcripcion?: string | null;
  estado?: string | null;
  /** adjunto.plantilla, si salió con una plantilla («propuesta_lista»: otra propuesta). */
  plantilla?: string | null;
  momento: string;
};

/**
 * Después del seguimiento la charla siguió por otro lado: le escribió alguien del equipo o le
 * llegó otra propuesta (el mismo criterio que agendarSeguimiento en agente.ts).
 */
function siguioPorOtroLado(f: FilaDespues): boolean {
  return f.direccion === "saliente" && f.estado !== "error" && (f.autor === "persona" || f.plantilla === "propuesta_lista");
}

export type CharlaParaSeguimiento = {
  estado: EstadoCharla;
  ultimoEntranteAt: string | null;
  ultimoMensajeAt: string | null;
};

const CON_PERSONA: EstadoCharla[] = ["derivada", "espera_ok", "humano"];
const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
export const diaBA = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** El más nuevo de los seguimientos de una charla. */
export function ultimoSeguimiento<T extends { momento: string }>(filas: T[]): T | null {
  return filas.reduce<T | null>((a, f) => (!a || ms(f.momento) > ms(a.momento) ? f : a), null);
}

/**
 * Sin leer el hilo, ya se sabe que no va en la pestaña: el cliente contestó hace más de
 * DIAS_CONTESTARON días, o el seguimiento es de hace más de DIAS_EN_SEGUIMIENTOS.
 */
export function descartarSinHilo(c: CharlaParaSeguimiento, ultimo: { momento: string }, ahora: Date): boolean {
  const s = ms(ultimo.momento);
  if (ahora.getTime() - s > DIAS_EN_SEGUIMIENTOS * DIA) return true;
  const entrante = ms(c.ultimoEntranteAt);
  return entrante > s && ahora.getTime() - entrante > DIAS_CONTESTARON * DIA;
}

/** Una respuesta de verdad: no una reacción, ni un contestador automático, ni algo que no llegó. */
function esRespuesta(f: FilaDespues): boolean {
  return f.direccion === "entrante" && f.estado !== "error" && f.tipo !== "reaction" && !esContestadorAutomatico(f.texto);
}

function textoDe(f: FilaDespues): string {
  const t = (f.transcripcion || f.texto || "").replace(/\s+/g, " ").trim();
  const que = f.tipo === "image" ? "[foto]" : f.tipo === "document" ? "[archivo]" : f.tipo === "audio" && !f.transcripcion ? "[audio]" : f.tipo === "video" ? "[video]" : f.tipo === "location" ? "[ubicación]" : "";
  return [que, t].filter(Boolean).join(" ") || "[mensaje]";
}

const recortar = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/** «Próximo contacto: 17/12» (lo anota la corrida) → AAAA-MM-DD, con el año del seguimiento. */
export function proximoDelAviso(texto: string | null | undefined, base: string): string | null {
  const m = /Próximo contacto: (\d{2})\/(\d{2})/.exec(texto ?? "");
  if (!m) return null;
  const anio = Number(base.slice(0, 4));
  const f = `${anio}-${m[2]}-${m[1]}`;
  return f < base ? `${anio + 1}-${m[2]}-${m[1]}` : f;
}

/** «… por la propuesta de Alberti 1460. Pudiste verla? …» → «Alberti 1460» (los de antes no guardan la obra). */
export function obraDelTexto(texto: string | null | undefined): string | null {
  const m = /por la propuesta de (.+?\d[^.:]*)[.:]\s/.exec(texto ?? "");
  return m ? m[1].trim() : null;
}

type Agendado = { resultado?: string; fecha?: string | null; competidor?: string | null; motivo?: string | null };

/** Lo que registró Tomás con agendar_seguimiento, en una línea. */
export function accionAgendada(agendado: unknown): { texto: string; tono: TonoAccion; fecha: string | null } | null {
  if (!agendado || typeof agendado !== "object") return null;
  const valores = Object.values(agendado as Record<string, Agendado>).filter((a): a is Agendado => !!a && typeof a === "object" && typeof a.resultado === "string");
  // Si hay varias oportunidades, la que cierra pesa más que la que se agenda.
  const a = valores.find((v) => v.resultado === "eligio_a_otro" || v.resultado === "no_sigue") ?? valores[0];
  if (!a) return null;
  const fecha = typeof a.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.fecha) ? a.fecha : null;
  if (a.resultado === "eligio_a_otro") return { texto: a.competidor ? `Perdida: eligió a ${a.competidor} (lo marcó Tomás)` : "Perdida: eligió a otro (lo marcó Tomás)", tono: "gris", fecha: null };
  if (a.resultado === "no_sigue") return { texto: a.motivo === "sin_andamios" ? "Perdida: lo resolvió sin andamios (lo marcó Tomás)" : "Perdida: la obra no se hace (lo marcó Tomás)", tono: "gris", fecha: null };
  return { texto: fecha ? `Tomás agendó el ${ddmm(fecha)}` : "Tomás agendó el próximo contacto", tono: "verde", fecha };
}

/**
 * Lo que registró Tomás con agendar_seguimiento, por oportunidad de Odoo: qué resultado y la
 * fecha. Lo usa «No es así» para saber qué deshacer.
 */
export function agendadoPorLead(agendado: unknown): { leadId: number; resultado: string; fecha: string | null }[] {
  if (!agendado || typeof agendado !== "object") return [];
  return Object.entries(agendado as Record<string, Agendado>).flatMap(([k, a]) => {
    const leadId = Number(k);
    if (!Number.isInteger(leadId) || leadId <= 0 || !a || typeof a !== "object" || typeof a.resultado !== "string") return [];
    return [{ leadId, resultado: a.resultado, fecha: typeof a.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.fecha) ? a.fecha : null }];
  });
}

/** Los ids de oportunidad de un seguimiento (adjunto.leads). */
export const leadsDe = (x: unknown): number[] => (Array.isArray(x) ? x.filter((n): n is number => Number.isInteger(n) && n > 0) : []);

const propuestasDe = (x: unknown): string[] => (Array.isArray(x) ? x.filter((p): p is string => typeof p === "string" && /^S\d{4,6}$/.test(p)) : []);

/**
 * Si la charla va en «Seguimientos» y en qué grupo. `seguimientos`: los de la charla de los
 * últimos DIAS_EN_SEGUIMIENTOS días (sin los que fallaron). `despues`: lo que pasó en la charla
 * después del último. null: la charla sigue en las vistas de siempre.
 */
export function seguimientoEnBandeja(o: {
  charla: CharlaParaSeguimiento;
  seguimientos: FilaSeguimientoHilo[];
  despues: FilaDespues[];
  ahora: Date;
}): SeguimientoEnBandeja | null {
  const s = ultimoSeguimiento(o.seguimientos);
  if (!s) return null;
  const t = ms(s.momento);
  const despues = o.despues.filter((f) => ms(f.momento) > t).sort((a, b) => ms(a.momento) - ms(b.momento));
  const eventos = despues.filter((f) => f.direccion === "evento");
  // La corrida cerró el seguimiento (no contestó la despedida): terminó.
  if (eventos.some((e) => /^Tomás cerró el seguimiento/.test(e.texto ?? ""))) return null;

  const hoy = diaBA(o.ahora);
  const diaSeguimiento = s.fecha && /^\d{4}-\d{2}-\d{2}$/.test(s.fecha) ? s.fecha : diaBA(new Date(t));
  // Lo que decidió una persona y lo que hizo la corrida después del último envío (etapa 4b).
  const persona = decisionDePersona(eventos);
  const base = {
    enviadoAt: s.momento,
    propuestas: propuestasDe(s.propuestas),
    obra: (typeof s.obra === "string" && s.obra.trim()) || obraDelTexto(s.texto),
    leads: leadsDe(s.leads),
    pausa: persona.pausa,
    noSeguir: persona.noSeguir,
    salteo: ultimoSalteo(eventos),
    corregido: null as SeguimientoEnBandeja["corregido"],
    puedeDeshacer: false,
  };
  const vigente = (f: string | null) => (f && f >= hoy ? f : null);
  // El próximo contacto: el último aviso que lo dice (la corrida, un salteo o una persona).
  const aviso = eventos.map((e) => proximoDelAviso(e.texto, diaSeguimiento)).filter((x): x is string => !!x).at(-1) ?? null;

  const respuestas = despues.filter(esRespuesta);
  if (respuestas.length) {
    const primera = respuestas[0];
    if (o.ahora.getTime() - ms(primera.momento) > DIAS_CONTESTARON * DIA) return null;
    // La atendió una persona o salió otra propuesta: ya no es un seguimiento de Tomás (si quedó
    // cerrada, va a «Cerradas»; si no, a las vistas de siempre).
    if (despues.some(siguioPorOtroLado)) return null;
    const contesto = { texto: recortar(textoDe(primera), 140), at: primera.momento };
    if (CON_PERSONA.includes(o.charla.estado)) return { ...base, grupo: "pasada", intento: null, proximo: null, contesto, accion: null };
    // «No es así» (etapa 4b): una persona deshizo lo que hizo Tomás; vuelve a «Esperando respuesta».
    const corregido = ultimaCorreccion(eventos);
    if (corregido && ms(corregido.at) > ms(primera.momento)) {
      return { ...base, corregido, grupo: "esperando", intento: null, proximo: vigente(aviso), contesto, accion: null };
    }
    const agendada = accionAgendada(s.agendado);
    const tomas = despues.filter((f) => f.direccion === "saliente" && f.autor === "ia" && f.estado !== "error" && ms(f.momento) > ms(primera.momento)).at(-1);
    const accion = agendada
      ? { texto: agendada.texto, tono: agendada.tono }
      : tomas
        ? { texto: `Tomás contestó: «${recortar(textoDe(tomas), 90)}»`, tono: "gris" as const }
        : { texto: o.charla.estado === "cerrada" ? "Nadie le contestó" : "Tomás todavía no contestó", tono: "ambar" as const };
    return { ...base, puedeDeshacer: !!agendada, grupo: "contestaron", intento: null, proximo: vigente(agendada?.fecha ?? null), contesto, accion };
  }

  // Sin respuesta. Si después le escribió alguien (una persona, Tomás, otra propuesta), la charla
  // siguió por otro lado; si la tiene o la espera una persona, está en las otras vistas.
  if (despues.some((f) => f.direccion === "saliente" && f.estado !== "error")) return null;
  if (CON_PERSONA.includes(o.charla.estado)) return null;
  // Sin respuesta: cuántos van desde lo último del cliente (la respuesta de antes del primero).
  // El que guardó la corrida; si no está (los de antes), se estima con lo último del cliente.
  const guardado = Number(s.intento);
  const desdeCliente = ms(o.charla.ultimoEntranteAt);
  const intento = Number.isInteger(guardado) && guardado >= 1
    ? Math.min(guardado, INTENTO_DESPEDIDA)
    : Math.min(Math.max(o.seguimientos.filter((f) => !(ms(f.momento) <= desdeCliente)).length, 1), INTENTO_DESPEDIDA);
  return { ...base, grupo: diaSeguimiento === hoy ? "hoy" : "esperando", intento, proximo: vigente(aviso), contesto: null, accion: null };
}

/**
 * La línea gris de la fila: «intento 2 de 3 + despedida · próximo 17/12». Si una persona lo pausó,
 * dijo que no siga o deshizo lo de Tomás, eso primero (etapa 4b).
 */
export function lineaSeguimiento(s: Pick<SeguimientoEnBandeja, "intento" | "proximo"> & Partial<Pick<SeguimientoEnBandeja, "pausa" | "noSeguir" | "corregido">>): string {
  const n = s.intento ?? 1;
  const p = s.proximo ? ddmm(s.proximo) : null;
  if (s.noSeguir) return `Tomás ya no la sigue (lo decidió ${s.noSeguir.nombre})`;
  if (s.pausa) return `en pausa (la pausó ${s.pausa.nombre})`;
  if (s.corregido) return `corregido por ${s.corregido.nombre}: sigue el seguimiento${p ? ` · próximo ${p}` : ""}`;
  if (n >= INTENTO_DESPEDIDA) return `despedida enviada${p ? ` · si no contesta, se marca perdida el ${p}` : ""}`;
  if (n === MAX_SIN_RESPUESTA) return `intento ${n} de ${MAX_SIN_RESPUESTA}${p ? ` · si no contesta, despedida el ${p}` : ""}`;
  return `intento ${n} de ${MAX_SIN_RESPUESTA} + despedida${p ? ` · próximo ${p}` : ""}`;
}

/** «hoy no se le escribió: el cliente pidió tiempo» / «el 09/12 no se le escribió: …». */
export function lineaSalteo(s: Pick<SeguimientoEnBandeja, "salteo">, hoy: string): string | null {
  if (!s.salteo) return null;
  return `${s.salteo.fecha === hoy ? "hoy" : `el ${ddmm(s.salteo.fecha)}`} no se le escribió: ${s.salteo.motivo}`;
}

/**
 * La franja de la corrida de hoy: cuántos salieron y cuántos se saltearon (de lo que guarda la
 * charla; las oportunidades sin charla en el número de clientes no cuentan). null si hoy no hubo.
 */
export function resumenCorrida<T extends { seguimiento?: SeguimientoEnBandeja | null }>(charlas: T[], hoy: string): { mandados: number; salteados: number } | null {
  const mandados = charlas.filter((c) => c.seguimiento?.grupo === "hoy").length;
  const salteados = charlas.filter((c) => c.seguimiento?.salteo?.fecha === hoy).length;
  return mandados || salteados ? { mandados, salteados } : null;
}

/** «S09251 · Alberti 1460», o lo que haya. */
export function deQuePropuesta(s: Pick<SeguimientoEnBandeja, "propuestas" | "obra">): string | null {
  return [s.propuestas.join(", "), s.obra].filter(Boolean).join(" · ") || null;
}

export const diaCorto = ddmm;

/**
 * Los grupos de la pestaña, cada uno en su orden: «Contestaron» lo más nuevo arriba, «Salieron
 * hoy» por hora, «Esperando respuesta» por el próximo contacto (los que no se sabe, al final, el
 * más viejo primero).
 */
export function gruposSeguimiento<T extends { seguimiento?: SeguimientoEnBandeja | null }>(charlas: T[]) {
  const de = (g: GrupoSeguimiento) => charlas.filter((c) => c.seguimiento?.grupo === g);
  const s = (c: T) => c.seguimiento!;
  return {
    contestaron: de("contestaron").sort((a, b) => ms(s(b).contesto?.at) - ms(s(a).contesto?.at)),
    hoy: de("hoy").sort((a, b) => ms(s(b).enviadoAt) - ms(s(a).enviadoAt)),
    esperando: de("esperando").sort((a, b) => {
      const pa = s(a).proximo, pb = s(b).proximo;
      if (pa && pb && pa !== pb) return pa < pb ? -1 : 1;
      if (!!pa !== !!pb) return pa ? -1 : 1;
      return ms(s(a).enviadoAt) - ms(s(b).enviadoAt);
    }),
    pasadas: de("pasada"),
  };
}

/** Las charlas que viven en la pestaña (no en «Todas» ni en «Cerradas»). */
export function enPestanaSeguimientos(s: SeguimientoEnBandeja | null | undefined): boolean {
  return !!s && s.grupo !== "pasada";
}
