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
// El próximo contacto y los salteos viven en Odoo (etapa 4b): acá sale del aviso «Próximo
// contacto: dd/mm» que deja la corrida en la charla, o de lo que agendó Tomás.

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
};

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
};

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
  const base = {
    enviadoAt: s.momento,
    propuestas: propuestasDe(s.propuestas),
    obra: (typeof s.obra === "string" && s.obra.trim()) || obraDelTexto(s.texto),
  };
  const vigente = (f: string | null) => (f && f >= hoy ? f : null);

  const respuestas = despues.filter(esRespuesta);
  if (respuestas.length) {
    const primera = respuestas[0];
    if (o.ahora.getTime() - ms(primera.momento) > DIAS_CONTESTARON * DIA) return null;
    // La atendió una persona o salió otra propuesta: ya no es un seguimiento de Tomás (si quedó
    // cerrada, va a «Cerradas»; si no, a las vistas de siempre).
    if (despues.some(siguioPorOtroLado)) return null;
    const contesto = { texto: recortar(textoDe(primera), 140), at: primera.momento };
    if (CON_PERSONA.includes(o.charla.estado)) return { ...base, grupo: "pasada", intento: null, proximo: null, contesto, accion: null };
    const agendada = accionAgendada(s.agendado);
    const tomas = despues.filter((f) => f.direccion === "saliente" && f.autor === "ia" && f.estado !== "error" && ms(f.momento) > ms(primera.momento)).at(-1);
    const accion = agendada
      ? { texto: agendada.texto, tono: agendada.tono }
      : tomas
        ? { texto: `Tomás contestó: «${recortar(textoDe(tomas), 90)}»`, tono: "gris" as const }
        : { texto: o.charla.estado === "cerrada" ? "Nadie le contestó" : "Tomás todavía no contestó", tono: "ambar" as const };
    return { ...base, grupo: "contestaron", intento: null, proximo: vigente(agendada?.fecha ?? null), contesto, accion };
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
  const aviso = eventos.map((e) => proximoDelAviso(e.texto, diaSeguimiento)).filter((x): x is string => !!x).at(-1) ?? null;
  return { ...base, grupo: diaSeguimiento === hoy ? "hoy" : "esperando", intento, proximo: vigente(aviso), contesto: null, accion: null };
}

/** La línea gris de la fila: «intento 2 de 3 + despedida · próximo 17/12». */
export function lineaSeguimiento(s: Pick<SeguimientoEnBandeja, "intento" | "proximo">): string {
  const n = s.intento ?? 1;
  const p = s.proximo ? ddmm(s.proximo) : null;
  if (n >= INTENTO_DESPEDIDA) return `despedida enviada${p ? ` · si no contesta, se marca perdida el ${p}` : ""}`;
  if (n === MAX_SIN_RESPUESTA) return `intento ${n} de ${MAX_SIN_RESPUESTA}${p ? ` · si no contesta, despedida el ${p}` : ""}`;
  return `intento ${n} de ${MAX_SIN_RESPUESTA} + despedida${p ? ` · próximo ${p}` : ""}`;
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
