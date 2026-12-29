// Otro pedido en la misma charla (JS, 29/12: un cliente al que ya le mandamos la propuesta de una
// obra pidió precio para otra, y desde la charla no se podía cotizar de nuevo). PURO, con tests.
//
// Lo del pedido (qué trabajo, dónde, medidas, para cuándo, a nombre de quién) se guarda en
// `anteriores` y se vacía; lo de la persona que escribe (cómo se llama, el trato, el mail, el DNI,
// cómo nos conoció) queda. Lo usan Tomás (empezar_otro_pedido) y la «Nueva cotización» de la
// franja, que arranca con la persona que escribe como cliente.

import type { FichaSofia } from "./herramientas.ts";

/** Un pedido anterior de la charla, en pocas palabras (para el aviso de Tomás y el equipo). */
export type PedidoAnterior = {
  /** Cuándo empezó el pedido siguiente. */
  at: string;
  tarea: string | null;
  trabajo: FichaSofia["trabajo"];
  direccion: string | null;
  /** A nombre de quién iba. */
  nombre: string | null;
};

/** Cuántos pedidos anteriores se guardan en la ficha (los más nuevos). */
export const MAX_ANTERIORES = 5;

/** Si la ficha tiene un pedido que archivar: un trabajo, una tarea, una dirección o un alquiler. */
export function hayPedido(f: FichaSofia): boolean {
  return !!(f.trabajo || (f.tarea && !(f.postulante && f.tarea.startsWith("Busca trabajo"))) || f.direccion || f.alquiler);
}

/**
 * Guarda el pedido de la ficha en `anteriores` y vacía lo del pedido, EN EL LUGAR (la ficha la
 * guarda el turno después de la herramienta). Devuelve el archivado, o null si no había pedido.
 * `pedidoDesde` queda en `at` igual: desde ahí, lo que dice el cliente es del pedido nuevo (una
 * charla que empezó con la propuesta de Odoo tiene la ficha vacía, y el pedido nuevo es otro).
 */
export function archivarPedido(f: FichaSofia, at: string): PedidoAnterior | null {
  const anterior: PedidoAnterior | null = hayPedido(f) ? { at, tarea: f.tarea, trabajo: f.trabajo, direccion: f.direccion, nombre: f.nombre } : null;
  if (anterior) f.anteriores = [...(f.anteriores ?? []), anterior].slice(-MAX_ANTERIORES);
  f.pedidoDesde = at;
  // El pedido.
  f.trabajo = null;
  f.tarea = null;
  f.alturaBandeja = null;
  f.necesitaAndamio = null;
  f.direccion = null;
  f.enCaba = null;
  f.lote = null;
  f.cubreTodoElFrente = null;
  f.metrosCliente = null;
  f.fachada = null;
  f.obra = null;
  f.visita = null;
  f.alquiler = null;
  f.inicio = null;
  f.duracion = null;
  // Las alertas y las palabras eran de lo que contó para el pedido anterior.
  f.banderas = [];
  f.segmento = null;
  f.mensajesCliente = [];
  // A nombre de quién: puede ser otro (el primero, para un consorcio; éste, para él).
  f.nombre = null;
  f.tipoCliente = null;
  f.cuit = null;
  f.partnerId = null;
  // Lo que se le volvió a pedir: el mail es de la persona; la altura y la fecha, del pedido.
  f.reclamados = (f.reclamados ?? []).filter((r) => r === "mail");
  return anterior;
}

const TRABAJOS: Record<NonNullable<FichaSofia["trabajo"]>, string> = {
  bandeja: "bandeja de protección",
  alquiler_simple: "alquiler de material",
  fachada: "andamio de fachada",
  otro: "otro trabajo",
};

/** «bandeja de protección en Av. Santa Fe 5235, a nombre de Consorcio Santa Fe 5235». */
export function describirAnterior(a: PedidoAnterior): string {
  const que = a.tarea || (a.trabajo ? TRABAJOS[a.trabajo] : "un pedido");
  return `${que}${a.direccion ? ` en ${a.direccion}` : ""}${a.nombre ? `, a nombre de ${a.nombre}` : ""}`;
}

/**
 * Si el pedido de ahora va a nombre del mismo cliente que el anterior (o no hubo otro pedido): ahí
 * sirve el cliente de Odoo de la charla. Sin nombre en alguno de los dos, no se sabe: no.
 */
export function mismoClienteQueAntes(f: FichaSofia): boolean {
  if (!f.pedidoDesde) return true;
  const norm = (x: string | null | undefined) => (x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const ahora = norm(f.nombre);
  const antes = norm(f.anteriores?.at(-1)?.nombre);
  return !!ahora && ahora === antes;
}

/** Lo guardado (puede faltar o venir de una versión vieja) → la lista, sin lo que no sirve. */
export function leerAnteriores(g: unknown): PedidoAnterior[] {
  if (!Array.isArray(g)) return [];
  const txt = (x: unknown) => (typeof x === "string" && x.trim() ? x : null);
  return g
    .filter((a): a is Record<string, unknown> => !!a && typeof a === "object" && typeof (a as { at?: unknown }).at === "string")
    .map((a) => ({
      at: a.at as string,
      tarea: txt(a.tarea),
      trabajo: (["bandeja", "alquiler_simple", "fachada", "otro"].includes(a.trabajo as string) ? a.trabajo : null) as FichaSofia["trabajo"],
      direccion: txt(a.direccion),
      nombre: txt(a.nombre),
    }))
    .slice(-MAX_ANTERIORES);
}

/**
 * La ficha para la «Nueva cotización» de la franja (JS, 29/12: «que arranque con la persona que
 * escribe»). Si Tomás ya empezó el pedido nuevo después de la última propuesta (`pedidoDesde`
 * más nuevo), es ésa; si no, una copia sin el pedido anterior. Sin «a nombre de», el cliente es
 * la persona que escribe: lo que dijo que se llama o, si no, el nombre del perfil de WhatsApp.
 * `desde`: desde cuándo leer la charla para el pedido nuevo.
 */
export function fichaParaOtraCotizacion(
  ficha: FichaSofia,
  o: { ultimaPropuestaAt: string | null; perfil: string | null; ahora: string },
): { ficha: FichaSofia; desde: string | null; yaEmpezado: boolean } {
  const copia = structuredClone(ficha);
  const yaEmpezado = !!copia.pedidoDesde && (!o.ultimaPropuestaAt || copia.pedidoDesde > o.ultimaPropuestaAt);
  if (!yaEmpezado) archivarPedido(copia, o.ahora);
  if (!copia.contacto && o.perfil?.trim()) copia.contacto = o.perfil.trim();
  return { ficha: copia, desde: yaEmpezado ? copia.pedidoDesde! : o.ultimaPropuestaAt, yaEmpezado };
}
