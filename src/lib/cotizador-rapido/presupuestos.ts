// La lista única de Presupuestos (rediseño de Comercial, etapa 5; propuesta §2.3).
//
// Antes había dos puertas al mismo presupuesto: el chat del asistente («Seguir con una
// reciente») y el cotizador («Para seguir»), y según por dónde se entraba el mismo presupuesto
// se abría como un chat vacío o como el formulario. Ahora hay una sola lista, con las pestañas
// En curso · Guardados · Enviados, y abrir un presupuesto SIEMPRE lleva al formulario.
//
// Lógica pura (sin base): de qué pestaña es cada fila, de dónde salió, el buscador por S0,
// cliente o dirección y las cuentas de cada pestaña. La lectura está en presupuestos-servidor.ts.

export type EstadoBorrador = "en_curso" | "en_odoo" | "enviado" | "descartado";
export type Pestana = "curso" | "guardados" | "enviados";
/** charla: «Cotizar con estos datos» desde la bandeja · chat: con el asistente · mano: el cotizador solo. */
export type Origen = "charla" | "chat" | "mano";

export const PESTANAS: readonly { id: Pestana; titulo: string }[] = [
  { id: "curso", titulo: "En curso" },
  { id: "guardados", titulo: "Guardados" },
  { id: "enviados", titulo: "Enviados" },
];

export type FilaPresupuesto = {
  /** La conversación del asistente: es lo que abre el formulario (?c=). */
  id: string;
  estado: Exclude<EstadoBorrador, "descartado">;
  /** El S0 de Odoo, si ya se guardó. */
  venta: string | null;
  cliente: string | null;
  obra: string | null;
  /** Neto (sin IVA), lo que calculó el motor. null si todavía no hay base. */
  total: number | null;
  origen: Origen;
  /** La charla de la bandeja de la que salió (sólo con origen «charla»). */
  charlaId: string | null;
  /** Quién lo tiene. null = quien mira. */
  dueno: string | null;
  /** Lo último que pasó: el último cambio del borrador o el último mensaje del chat. */
  actividad: string;
};

export function pestanaDe(estado: FilaPresupuesto["estado"]): Pestana {
  return estado === "enviado" ? "enviados" : estado === "en_odoo" ? "guardados" : "curso";
}

/** De dónde salió: la charla manda sobre el chat (un presupuesto de una charla puede tener chat). */
export function origenDe(p: { charlaId: string | null; conMensajes: boolean }): Origen {
  return p.charlaId ? "charla" : p.conMensajes ? "chat" : "mano";
}

export const ETIQUETA_ORIGEN: Record<Origen, string> = { charla: "charla", chat: "chat", mano: "a mano" };

/**
 * ¿Va en la lista? Un presupuesto sin cliente, sin obra, sin S0 y sin total es una consulta al
 * asistente o un cotizador que se abrió y se dejó: no es un presupuesto todavía.
 */
export function tieneContenido(p: { cliente: string | null; obra: string | null; venta: string | null; total: number | null }): boolean {
  return !!(p.cliente?.trim() || p.obra?.trim() || p.venta || (p.total ?? 0) > 0);
}

/**
 * ¿Este borrador es el que abre la conversación? Una conversación puede tener varios: el chat
 * arranca otro en la misma conversación con nuevo_borrador (re-emitir, «otro trabajo») o al
 * editar un S0 (editar_presupuesto), y el anterior queda guardado. El formulario (?c=) abre
 * siempre el vigente (asistente_conversaciones.borrador_id), así que la lista muestra sólo ése:
 * si no, la misma conversación salía dos veces y las dos abrían el mismo presupuesto.
 */
export function esElVigente(borradorId: string, conv: { borrador_id?: string | null }): boolean {
  return !conv.borrador_id || conv.borrador_id === borradorId;
}

/** Una fila por conversación (la de actividad más nueva), por las dudas: la clave de la fila es la conversación. */
export function unaPorConversacion<T extends Pick<FilaPresupuesto, "id" | "actividad">>(filas: readonly T[]): T[] {
  const porId = new Map<string, T>();
  for (const f of filas) {
    const otra = porId.get(f.id);
    if (!otra || Date.parse(f.actividad) > Date.parse(otra.actividad)) porId.set(f.id, f);
  }
  return [...porId.values()];
}

/** Minúsculas y sin tildes, para buscar «Peña» con «pena». */
function plano(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * ¿La fila coincide con lo buscado? Busca en el S0, el cliente y la dirección. Un número solo
 * («9241», «S9241», «s09241») busca en el número del S0, con o sin los ceros de adelante.
 */
export function coincide(f: Pick<FilaPresupuesto, "venta" | "cliente" | "obra">, q: string): boolean {
  const t = plano(q.trim());
  if (!t) return true;
  const numero = t.match(/^s?0*(\d{2,})$/);
  if (numero && f.venta) {
    const digitos = f.venta.replace(/\D/g, "").replace(/^0+/, "");
    if (digitos.includes(numero[1])) return true;
  }
  const texto = plano([f.venta, f.cliente, f.obra].filter(Boolean).join(" "));
  return t.split(/\s+/).every((palabra) => texto.includes(palabra));
}

export function cuentasPorPestana(filas: readonly Pick<FilaPresupuesto, "estado">[]): Record<Pestana, number> {
  const n: Record<Pestana, number> = { curso: 0, guardados: 0, enviados: 0 };
  for (const f of filas) n[pestanaDe(f.estado)]++;
  return n;
}

/**
 * Lo que se ve: con algo en el buscador, lo que coincide en las tres pestañas (como la maqueta:
 * buscar un S0 no obliga a adivinar si se mandó); sin buscar, la pestaña elegida. Lo más nuevo
 * primero.
 */
export function filtrarPresupuestos<T extends FilaPresupuesto>(filas: readonly T[], o: { pestana: Pestana; q?: string }): T[] {
  const q = o.q?.trim() ?? "";
  return filas
    .filter((f) => (q ? coincide(f, q) : pestanaDe(f.estado) === o.pestana))
    .sort((a, b) => Date.parse(b.actividad) - Date.parse(a.actividad));
}

export function leerPestana(v: string | null | undefined): Pestana {
  return v === "guardados" || v === "enviados" ? v : "curso";
}

/** El renglón de arriba de la fila: «S09241 · Héctor Gómez», o lo que haya. */
export function tituloFila(f: Pick<FilaPresupuesto, "venta" | "cliente" | "obra">): string {
  return [f.venta, f.cliente].filter(Boolean).join(" · ") || f.obra || "Presupuesto sin nombre";
}
