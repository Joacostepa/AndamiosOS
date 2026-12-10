// La barra de decisión de la charla (rediseño de Comercial, etapas 3 y 3b; JS, 10/12): las
// tarjetas «Espera tu OK» salen del medio del hilo y quedan en una barra fija arriba de la caja
// de respuesta, con el detalle en un panel al costado. Puro (sin base ni red), con tests
// (barra-aprobacion.test.ts): lo importa la pantalla.
//
// docs/comercial/rediseno/propuesta.md §2.2, con las decisiones de JS:
//   · 6: a las 24 h sin OK la tarjeta pasa a «Atrasada» (cambia de color y sube); no se vence sola;
//   · 7: quién sigue después de aprobar es una regla fija (aprobacion.ts → quienSigue);
//   · 8: corregir en el lugar del número (los metros; en el alquiler, módulos, torres y días),
//     con motivos rápidos: «Pasé por la obra», «Cliente frecuente», «Error de Tomás», «Otro: …».
// El servidor no cambia sus garantías: el candado, el recálculo al aprobar y la ventana de 24 h.

import { duracion, ventana } from "./ventana.ts";
import { tarjetaAtrasada, type ItemHilo } from "./vista.ts";
import type { CorreccionAlquilerPedida, CorreccionPedida, TarjetaAprobacion } from "./vista-aprobacion.ts";

// ── Qué va en la barra ──────────────────────────────────────────────────────────────────

/** Lo que espera una decisión o quedó a medio camino (guardando, falló, falta la plantilla). */
const EN_LA_BARRA = new Set(["pendiente", "ejecutando", "error", "falta_plantilla"]);

type TarjetaMinima = Pick<TarjetaAprobacion, "id" | "estado" | "creada"> & { bloqueado?: unknown };

/**
 * Las tarjetas de la barra, de la más vieja a la más nueva. Los textos que frenó el filtro no se
 * apilan: queda sólo el último pendiente (el servidor ya vence el anterior, agente.ts →
 * registrarBloqueo; esto cubre los que quedaron de antes).
 */
export function tarjetasDeLaBarra<T extends TarjetaMinima>(tarjetas: T[]): T[] {
  const enBarra = tarjetas.filter((t) => EN_LA_BARRA.has(t.estado)).sort((a, b) => a.creada.localeCompare(b.creada));
  const bloqueos = enBarra.filter((t) => t.bloqueado && t.estado === "pendiente");
  const ultimo = bloqueos[bloqueos.length - 1];
  return enBarra.filter((t) => !(t.bloqueado && t.estado === "pendiente") || t === ultimo);
}

/** La tarjeta lleva 24 h o más esperando el OK (decisión 6). Sólo las pendientes. */
export function estaAtrasada(t: Pick<TarjetaAprobacion, "estado" | "creada">, ahora: number = Date.now()): boolean {
  return t.estado === "pendiente" && tarjetaAtrasada(t.creada, ahora);
}

// ── Lo que dijo el cliente ──────────────────────────────────────────────────────────────

export type MensajeCliente = { texto: string; momento: string };

const LARGO_CITA = 220;

/** Lo que se lee de un mensaje del cliente: el texto, la transcripción del audio o qué mandó. */
export function textoDeMensaje(it: Pick<ItemHilo, "texto" | "transcripcion" | "tipo" | "adjunto" | "mail">): string {
  const crudo = it.texto?.trim() || it.transcripcion?.trim() || it.mail?.asunto?.trim() || "";
  if (crudo) return crudo.length > LARGO_CITA ? `${crudo.slice(0, LARGO_CITA - 1).trimEnd()}…` : crudo;
  if (it.adjunto?.tipo === "ubicacion") return "Mandó una ubicación";
  switch (it.tipo) {
    case "image":
      return "Mandó una foto";
    case "audio":
      return "Mandó un audio";
    case "video":
      return "Mandó un video";
    case "sticker":
      return "Mandó un sticker";
    default:
      return it.adjunto ? "Mandó un archivo" : "Escribió";
  }
}

/** Lo que escribió el cliente. Una reacción («Reaccionó con 👍») no es decir nada (turno.ts tampoco la cuenta). */
const entrantes = (items: ItemHilo[]) => items.filter((it) => it.direccion === "entrante" && it.tipo !== "reaction");

/** Lo último que dijo el cliente, con la hora. null si nunca escribió. */
export function ultimoDelCliente(items: ItemHilo[]): MensajeCliente | null {
  const u = entrantes(items).at(-1);
  return u ? { texto: textoDeMensaje(u), momento: u.momento } : null;
}

/**
 * «ok», «gracias», «dale», «Ok, gracias!», «👍🏻»: un acuse no cambia lo que hay que mandar. Puede
 * ser una sola palabra o varias seguidas, con comas, puntos o signos.
 */
const ACUSE = /^(?:(?:ok(?:a|ey|is)?|dale|gracias|muchas|mil|genial|perfecto|bueno|buenisimo|buenísimo|listo|joya|👍|🙏|👌)[\u{1F3FB}-\u{1F3FF}\uFE0F]*[\s.,;!¡]*)+$/iu;

/** Un acuse o un sticker: no cuenta como «escribió después». */
const esAcuse = (it: ItemHilo) => it.tipo === "sticker" || (it.tipo === "text" && ACUSE.test((it.texto ?? "").trim()));

/**
 * Si el cliente escribió DESPUÉS de que Tomás armó la tarjeta (sin contar un «ok» o «gracias»),
 * lo último que dijo: la barra lo muestra en rojo y «Corregir» pasa a ser lo principal, para que
 * no salga una propuesta de 28 m cuando ya pidió 20.
 */
export function escribioDespues(items: ItemHilo[], creada: string): MensajeCliente | null {
  const desde = Date.parse(creada);
  if (!Number.isFinite(desde)) return null;
  const despues = entrantes(items).filter((it) => Date.parse(it.momento) > desde && !esAcuse(it));
  const u = despues.at(-1);
  return u ? { texto: textoDeMensaje(u), momento: u.momento } : null;
}

// ── El renglón de la barra ──────────────────────────────────────────────────────────────

const ml = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });

export type Resumen = {
  /** «Cotización #9072», «Alquiler simple #9081». */
  titulo: string;
  /** «Bandeja peatonal 12 m.l.», «1 torre de 2 módulos · 7 días». */
  detalle: string | null;
  /** El neto que se manda (+ IVA). null si no tiene precio. */
  neto: number | null;
  /** Asignar técnico es una tarea de rutina: va en neutro, no en rojo. */
  rutina: boolean;
};

export function resumenTarjeta(t: TarjetaAprobacion): Resumen {
  if (t.precio) {
    const p = t.precio;
    return { titulo: `Cotización #${t.numero}`, detalle: p.metros !== null ? `Bandeja peatonal ${ml(p.metros)} m.l.` : t.resumen, neto: p.neto, rutina: false };
  }
  if (t.carril === "alquiler") {
    const k = t.alquiler;
    const a = k?.armado;
    const dias = typeof k?.dias === "number" ? `${k.dias} ${k.dias === 1 ? "día" : "días"}` : null;
    const armado = a ? `${a.torres} ${a.torres === 1 ? "torre" : "torres"} de ${a.modulosPorTorre} ${a.modulosPorTorre === 1 ? "módulo" : "módulos"}` : null;
    return { titulo: `Alquiler simple #${t.numero}`, detalle: [armado, dias].filter(Boolean).join(" · ") || t.resumen, neto: k?.neto ?? null, rutina: false };
  }
  if (t.tecnico) return { titulo: `Visita técnica #${t.numero}`, detalle: t.tecnico.propuesta ? [t.tecnico.propuesta.asistente, t.tecnico.propuesta.tecnico].filter(Boolean).join(" con ") : null, neto: null, rutina: true };
  if (t.bloqueado) return { titulo: `Texto bloqueado #${t.numero}`, detalle: t.bloqueado.motivo, neto: null, rutina: false };
  return { titulo: t.simple ? `Pedido de alquiler simple #${t.numero}` : `Espera tu OK #${t.numero}`, detalle: t.resumen, neto: null, rutina: false };
}

/** Lo que impide aprobar: se ve en rojo en la barra y apaga «Aprobar». */
export function bloqueosDe(t: TarjetaAprobacion): string[] {
  if (t.precio) return t.precio.bloqueos;
  if (t.carril === "alquiler") {
    if (!t.alquiler) return [t.error ?? "No se pudo recalcular el alquiler."];
    const k = t.alquiler;
    return [...k.bloqueos, ...(k.neto === null || !k.mensaje ? ["No se puede armar el mensaje."] : [])].filter((x, i, a) => a.indexOf(x) === i);
  }
  return [];
}

const fecha = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");

/**
 * «Lo que tenés que mirar»: SÓLO lo que está en contra (escribió después, tarifa vieja, sin CUIT,
 * plataforma en un peldaño, lo que bloquea…). Los tildes verdes van plegados en «Más datos».
 */
export function loQueTenesQueMirar(t: TarjetaAprobacion, o: { escribio?: MensajeCliente | null } = {}): string[] {
  const m: string[] = [];
  if (o.escribio) m.push(`Escribió después de que Tomás armó la tarjeta: «${o.escribio.texto}»`);
  if (t.precio) {
    const p = t.precio;
    m.push(...p.bloqueos);
    if (p.cambioDesdeSofia && p.montoPropuesto !== null) m.push(`Cambió la tarifa desde que Tomás lo armó: $ ${Math.round(p.montoPropuesto).toLocaleString("es-AR")} → $ ${Math.round(p.neto).toLocaleString("es-AR")} + IVA. Se manda el de hoy.`);
    if (p.tarifaVieja) m.push(`Tarifa vigente desde ${fecha(p.tarifaVigenteDesde)}: tiene más de 45 días, revisá si sigue.`);
    m.push(...p.motivos.filter((x) => !x.ok).map((x) => x.texto));
    m.push(...p.problemas);
    if (p.sinNombre) m.push("No dio su nombre: va a Odoo con el teléfono como nombre provisorio.");
    if (p.sinCuit) m.push("Sin CUIT: se da de alta en Odoo sin CUIT, con el aviso en la nota.");
  } else if (t.carril === "alquiler" && t.alquiler) {
    const k = t.alquiler;
    m.push(...k.bloqueos);
    if (k.cambioDesdeTomas && k.montoPropuesto !== null && k.neto !== null) m.push(`Cambió desde que Tomás lo armó (parámetros, flete o fecha): $ ${Math.round(k.montoPropuesto).toLocaleString("es-AR")} → $ ${Math.round(k.neto).toLocaleString("es-AR")} + IVA. Se manda el de hoy.`);
    if (k.armado && k.armado.peldano !== null) m.push(`Plataforma en un peldaño: ${k.armado.plataforma}.`);
    else if (k.armado?.noLlega) m.push(`No llega cómodo: ${k.armado.plataforma}.`);
    if (k.armado && !k.armado.barandaSeLleva) m.push("No quiere la baranda: no se lleva, pero se cobra igual.");
    if (k.entrega?.aConfirmar) m.push("Fecha a confirmar: el cliente no la sabe, va la primera posible.");
    if (k.entrega?.hora) m.push("Franja de una hora: lleva recargo.");
    m.push(...k.motivos.filter((x) => !x.ok).map((x) => x.texto));
    if (k.alertas.length) m.push(`Alertas en lo que escribió: ${k.alertas.join(" · ")}`);
    m.push(...k.avisos);
    if (k.sinNombre) m.push("No dio su nombre: va a Odoo con el teléfono como nombre provisorio.");
    if (k.sinCuit) m.push("Sin CUIT: se da de alta en Odoo sin CUIT, con el aviso en la nota.");
  } else if (t.simple) {
    m.push(...t.simple.alertas);
  }
  return m.filter((x, i, a) => !!x && a.indexOf(x) === i);
}

/** La ventana, corta para la barra: «22 h», «1 h 40 min», «ventana cerrada». */
export function ventanaCorta(ultimoEntranteAt: string | null, ahora: number = Date.now()): { texto: string; nivel: "ok" | "por_vencer" | "cerrada" } {
  const v = ventana(ultimoEntranteAt, ahora);
  if (v.sinMensajes || !v.abierta) return { texto: "ventana cerrada", nivel: "cerrada" };
  return { texto: `quedan ${duracion(v.restanteMs)}`, nivel: v.porVencer ? "por_vencer" : "ok" };
}

// ── Corregir en el lugar (decisión 8) ───────────────────────────────────────────────────

export const MOTIVOS_RAPIDOS = ["Pasé por la obra", "Cliente frecuente", "Error de Tomás"] as const;
export const MOTIVO_OTRO = "Otro";

/** El motivo que va al servidor (al auditor y a la nota de Odoo). null si falta. */
export function motivoCorreccion(elegido: string | null, otro: string): string | null {
  if (!elegido) return null;
  if ((MOTIVOS_RAPIDOS as readonly string[]).includes(elegido)) return elegido;
  if (elegido === MOTIVO_OTRO) {
    const t = otro.replace(/\s+/g, " ").trim();
    return t.length >= 3 ? `Otro: ${t}`.slice(0, 500) : null;
  }
  return null;
}

/** «12,5» → 12.5; vacío o inválido → null. */
export function leerNumero(texto: string): number | null {
  const t = texto.trim().replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Para «Recalcular» antes de elegir el motivo: el servidor pide uno para la vista previa (no
 * guarda nada). Al aprobar va el de verdad.
 */
export const MOTIVO_VISTA_PREVIA = "Vista previa de la corrección";

/** Los metros corregidos en el lugar → la corrección de la bandeja. null si no cambió o no vale. */
export function correccionDeMetros(metros: number | null, antes: number | null, motivo: string): CorreccionPedida | null {
  if (metros === null || !(metros > 0) || metros > 500) return null;
  if (antes !== null && Math.abs(metros - antes) < 0.005) return null;
  return { tipo: "metros", motivo, metros: Math.round(metros * 100) / 100 };
}

export type CantidadesAlquiler = { modulosPorTorre: number | null; torres: number | null; dias: number | null };

/**
 * Módulos, torres y días corregidos en el lugar → la corrección del alquiler. Si cambian los
 * módulos o las torres es «piezas» (corta la racha del alquiler), con los días si también
 * cambiaron; si cambian sólo los días, «dias» (no cambia la plata). null si no cambió nada.
 */
export function correccionDeCantidades(nuevo: CantidadesAlquiler, antes: CantidadesAlquiler, motivo: string): CorreccionAlquilerPedida | null {
  const cambia = (k: keyof CantidadesAlquiler) => nuevo[k] !== null && Number.isInteger(nuevo[k]) && nuevo[k] !== antes[k];
  const piezas = cambia("modulosPorTorre") || cambia("torres");
  const dias = cambia("dias");
  if (!piezas && !dias) return null;
  if (!piezas) return { tipo: "dias", motivo, dias: nuevo.dias! };
  return {
    tipo: "piezas",
    motivo,
    ...(cambia("modulosPorTorre") ? { modulosPorTorre: nuevo.modulosPorTorre! } : {}),
    ...(cambia("torres") ? { torres: nuevo.torres! } : {}),
    ...(dias ? { dias: nuevo.dias! } : {}),
  };
}

/** Las cantidades que armó Tomás (para comparar al corregir en el lugar). */
export function cantidadesDeAlquiler(t: TarjetaAprobacion): CantidadesAlquiler {
  const k = t.alquiler;
  return { modulosPorTorre: k?.armado?.modulosPorTorre ?? null, torres: k?.armado?.torres ?? null, dias: k?.dias ?? null };
}
