// «Guardar y mandar con Tomás» en un clic (rediseño de Comercial, etapa 2, decisión 15 de JS,
// 10/12): el panel Resumen del cotizador guarda en Odoo y manda la propuesta sin ventanas
// encima. Lo que se va a crear queda siempre a la vista arriba del botón, y el resultado se
// muestra en el mismo lugar, paso por paso:
//
//   listo → guardando → (Sólo guardar) guardado → mandando → enviado
//                     ↘ error (Reintentar)       ↘ no salió (Reintentar)
//
// Este módulo es puro (sin red ni React): los textos del panel y qué hacer al reintentar. Lo usa
// src/components/cotizador/editor.tsx. Datos inventados en los tests.

import { pesos } from "../cotizador/tipos.ts";

/** En qué está el panel. «mandar» dice si el clic fue «Guardar y mandar» o «Sólo guardar». */
export type PasoPanel =
  | { paso: "listo" }
  | { paso: "guardando"; mandar: boolean }
  | { paso: "error"; mandar: boolean; mensaje: string; detalle: string | null }
  | { paso: "guardado"; numero: string | null }
  | { paso: "mandando"; numero: string | null }
  | { paso: "no_salio"; numero: string | null; mensaje: string }
  | { paso: "enviado"; numero: string | null; detalle: string | null; charlaId: string | null };

/** Lo que hace falta del presupuesto para decir qué se va a crear. */
export type DatosParaResumen = {
  odooVentaNombre: string | null;
  odooVentaId: number | null;
  origenVentaId: number | null;
  cliente: { razonSocial: string | null; esNuevo: boolean; partnerId: number | null };
  /** Los renglones que van a la orden (la base). */
  renglones: number;
  /** El neto de la base, sin IVA. */
  neto: number;
};

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * El renglón que va arriba del botón: «Se crea en Odoo · cliente nuevo Marcela Ruiz · 3 renglones ·
 * base $ 1.998.000 + IVA», o «Edita S09230 en Odoo (mismo número) · …».
 */
export function loQueSeCrea(d: DatosParaResumen): string {
  const cola = `${plural(d.renglones, "renglón", "renglones")} · base ${pesos(d.neto)} + IVA`;
  const nombre = d.cliente.razonSocial?.trim() || "sin cliente";
  if (d.odooVentaId && d.odooVentaNombre) return `Edita ${d.odooVentaNombre} en Odoo (mismo número) · ${nombre} · ${cola}`;
  const cliente = d.cliente.esNuevo && !d.cliente.partnerId ? `cliente nuevo ${nombre}` : nombre;
  const reemision = d.origenVentaId && d.origenVentaId !== d.odooVentaId ? " y se cancela la orden vieja (re-emisión)" : "";
  return `Se crea en Odoo${reemision} · ${cliente} · ${cola}`;
}

/** A quién le llega «Mandar con Tomás»: por la charla atada o al celular del cliente. */
export function aQuienSale(p: { charla: { nombre: string } | null; contacto: string | null; celular: string | null }): string {
  if (p.charla) return `Sale por la charla de ${p.charla.nombre}, con la plantilla de Meta y el PDF.`;
  const quien = p.contacto?.trim() ? `${p.contacto.trim()}, ` : "";
  if (p.celular?.trim()) return `Sale por el WhatsApp de clientes a ${quien}${p.celular.trim()}, con la plantilla de Meta y el PDF.`;
  return "Sale por el WhatsApp de clientes al celular que tenga el cliente en Odoo, con la plantilla de Meta y el PDF.";
}

/** El nombre corto para el botón: «Mandar con Tomás a Marcela». */
export function nombreCorto(p: { charla: { nombre: string } | null; contacto: string | null }): string | null {
  const n = (p.charla?.nombre || p.contacto || "").trim().split(/\s+/)[0] ?? "";
  if (!n || /^\+?\d/.test(n) || /^(sr|sra|ing|arq|dr|dra)\.?$/i.test(n)) return null;
  return n;
}

/**
 * El renglón corto de la barra de abajo en el celular («Nueva · 3 renglones · base $ … + IVA»):
 * lo que se va a crear tiene que verse también ahí, sin abrir la hoja del resumen (decisión 15).
 */
export function loQueSeCreaCorto(d: DatosParaResumen): string {
  const cola = `${plural(d.renglones, "renglón", "renglones")} · base ${pesos(d.neto)} + IVA`;
  if (d.odooVentaId && d.odooVentaNombre) return `Edita ${d.odooVentaNombre} · ${cola}`;
  if (d.origenVentaId && d.origenVentaId !== d.odooVentaId) return `Re-emisión · ${cola}`;
  return d.cliente.esNuevo && !d.cliente.partnerId ? `Cliente nuevo · ${cola}` : cola;
}

/** Lo mínimo de la acción de guardar que propone el servidor (AccionVista). */
export type AccionGuardar = { id: string; estado: string; reintentable: boolean; error: string | null; venceAt?: string | null };

/**
 * Qué hacer con «Reintentar» después de un guardado que no terminó bien:
 *   · «reintentar»: la misma acción otra vez (quedó en error o en duda y se puede);
 *   · «confirmar»: la acción sigue propuesta o no sabemos cómo quedó (se cortó la conexión): el
 *     servidor la ejecuta, o devuelve cómo quedó si ya se ejecutó (no se guarda dos veces);
 *   · «de_nuevo»: no hay acción o ya no sirve (vencida, rechazada, cambió el presupuesto):
 *     se propone otra con lo que está en pantalla.
 */
export function comoReintentar(a: AccionGuardar | null, ahora = Date.now()): "reintentar" | "confirmar" | "de_nuevo" {
  if (!a) return "de_nuevo";
  if (a.reintentable) return "reintentar";
  // Una propuesta vencida (30 minutos) el servidor ya no la ejecuta ni la marca: confirmarla otra
  // vez daría el mismo error para siempre. Se propone de nuevo.
  if (a.estado === "propuesta" || a.estado === "presentada") {
    return a.venceAt && new Date(a.venceAt).getTime() <= ahora ? "de_nuevo" : "confirmar";
  }
  if (a.estado === "ejecutando" || a.estado === "ok") return "confirmar";
  return "de_nuevo";
}

/** Un error que es de la conexión o de que Odoo tardó, no de lo cargado. */
export function esDeConexion(mensaje: string): boolean {
  return /no respondi|timeout|timed out|failed to fetch|network|load failed|fetch failed|ECONN|ETIMEDOUT|Error 50[234]|se cortó/i.test(mensaje);
}

/**
 * El texto del error en el panel. Lo de la conexión es «Odoo no respondió. No se perdió nada»;
 * una acción en duda avisa que reintentar no duplica la orden (se busca por la marca del
 * borrador); lo demás (un faltante, un producto sin Odoo) se muestra tal cual.
 */
export function errorDeGuardado(p: { mensaje: string; estadoAccion?: string | null }): { mensaje: string; detalle: string | null } {
  if (p.estadoAccion === "incierto") {
    return { mensaje: "Se cortó mientras guardaba en Odoo. No se perdió nada", detalle: "Puede haber quedado a medias: Reintentar lo completa sin duplicar la orden." };
  }
  if (p.estadoAccion === "ejecutando") {
    return { mensaje: "Todavía se está guardando en Odoo", detalle: "Esperá unos segundos y tocá Reintentar: no se guarda dos veces." };
  }
  if (esDeConexion(p.mensaje)) return { mensaje: "Odoo no respondió. No se perdió nada", detalle: null };
  return { mensaje: "No se guardó en Odoo", detalle: p.mensaje };
}

/**
 * El encabezado y el detalle de «no salió por WhatsApp». Si el servidor no lo volvió a mandar
 * porque ya había salido (el freno de 10 minutos de mandarPropuesta), no es «no salió»; si se
 * cortó la conexión, puede haber salido igual: que mire la charla (reintentar no lo duplica
 * dentro de esos 10 minutos).
 */
export function noSalio(mensaje: string): { titulo: string; detalle: string } {
  if (/^No se volvió a mandar/i.test(mensaje)) return { titulo: "Ya había salido por WhatsApp", detalle: mensaje };
  if (esDeConexion(mensaje)) {
    return { titulo: "No sé si salió por WhatsApp", detalle: "Se cortó la conexión mientras mandaba: puede haber salido igual. Mirá la charla: reintentar dentro de los 10 minutos no lo manda dos veces." };
  }
  return { titulo: "No salió por WhatsApp", detalle: mensaje };
}

/** Los textos de los dos botones del paso «listo». */
export function textosBotones(p: { odooVentaNombre: string | null; faltan: number }): { principal: string; secundario: string } {
  if (p.faltan) return { principal: `Faltan ${p.faltan} para guardar`, secundario: "" };
  return {
    principal: "Guardar y mandar con Tomás",
    secundario: p.odooVentaNombre ? `Sólo guardar los cambios en ${p.odooVentaNombre}` : "Sólo guardar en Odoo",
  };
}

/** Si un cambio en el formulario saca al panel del resultado (lo guardado ya no es lo de pantalla). */
export function vuelveAListo(p: PasoPanel): boolean {
  return p.paso === "guardado" || p.paso === "enviado" || p.paso === "no_salio" || p.paso === "error";
}

/** Mientras guarda o manda, un segundo clic no hace nada (no guarda ni manda dos veces). */
export function ocupado(p: PasoPanel): boolean {
  return p.paso === "guardando" || p.paso === "mandando";
}
