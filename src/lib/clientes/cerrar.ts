// «Cerrar» una charla (rediseño de Comercial, «arreglos chicos» de §4): lo que se pregunta antes
// y qué tarjetas se vencen. Puro, con tests (cerrar.test.ts); lo que toca la base está en
// bandeja.ts (cambiarEstado).
//
// · Si el cliente preguntó algo y nadie le contestó, se avisa antes de cerrar («Preguntó “y para
//   el sábado?” y nadie le contestó»). Un «gracias» o un 👍 no cuentan (esAcuse, como el
//   seguimiento).
// · Cerrar vence las tarjetas «pendiente» y las «error» que no salieron (la tarjeta colgada del
//   handoff del 10/12). Las «falta_plantilla» (aprobadas y en Odoo, esperando que el cliente
//   vuelva a escribir) quedan vivas, y las «ejecutando» tienen el candado puesto: no se tocan.

import type { EstadoAprobacion } from "./aprobacion.ts";
import { esAcuse, ultimoDelCliente, type ItemSeguimiento } from "./seguimiento/reglas.ts";

/** Las tarjetas que se vencen al cerrar la charla. */
export const ESTADOS_QUE_VENCEN_AL_CERRAR: EstadoAprobacion[] = ["pendiente", "error"];

export type TarjetaAlCerrar = { numero: number; estado: string; pasos?: Record<string, unknown> | null };

/**
 * Una «error» que salió a medias (el texto o una parte del precio le llegó y falló el PDF o la
 * segunda parte): no se vence, porque «Reintentar» manda sólo lo que falta.
 */
function salioAMedias(t: TarjetaAlCerrar): boolean {
  const p = t.pasos ?? {};
  return !!p.textoEnviado || !!p.pdfEnviado || !!p.plantillaEnviada || (typeof p.partesEnviadas === "number" && p.partesEnviadas > 0);
}

/** Las que se vencen al cerrar: las «pendiente» y las «error» que no salieron. */
export function tarjetasQueVencen<T extends TarjetaAlCerrar>(tarjetas: T[]): T[] {
  return tarjetas.filter((t) => t.estado === "pendiente" || (t.estado === "error" && !salioAMedias(t)));
}

/** El AVISO del WhatsApp programado a las 8 (bandeja.ts, AVISO_PROGRAMADO). */
export const AVISO_PROGRAMADO = "Esta charla tiene un WhatsApp programado para las 8 (la consulta que llegó por mail): si la cerrás, no sale.";

const recortar = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/** «Preguntó “y para el sábado?” y nadie le contestó.», o null si no debemos nada. */
export function avisoSinContestar(hilo: ItemSeguimiento[]): string | null {
  const delCliente = ultimoDelCliente(hilo);
  const pide = delCliente.filter((t) => !esAcuse(t)).at(-1);
  if (!pide) return null;
  const archivo = /^\[(foto|archivo|audio)\]\s*(.*)$/.exec(pide);
  if (archivo && !archivo[2].trim()) return `Mandó ${archivo[1] === "foto" ? "una foto" : archivo[1] === "audio" ? "un audio" : "un archivo"} y nadie le contestó.`;
  return `Preguntó “${recortar((archivo ? archivo[2] : pide).replace(/\s+/g, " ").trim(), 80)}” y nadie le contestó.`;
}

const numeros = (ts: TarjetaAlCerrar[]) => {
  const n = ts.map((t) => `#${t.numero}`);
  return n.length > 1 ? `${n.slice(0, -1).join(", ")} y ${n.at(-1)}` : n[0];
};

/** Lo que hay que confirmar antes de cerrar. Vacío: se cierra sin preguntar. */
export function avisosAlCerrar(o: { hilo: ItemSeguimiento[]; tarjetas: TarjetaAlCerrar[]; mailProgramado: boolean }): string[] {
  const avisos: string[] = [];
  if (o.mailProgramado) avisos.push(AVISO_PROGRAMADO);
  const sinContestar = avisoSinContestar(o.hilo);
  if (sinContestar) avisos.push(sinContestar);
  const vencen = tarjetasQueVencen(o.tarjetas);
  const pendientes = vencen.filter((t) => t.estado === "pendiente");
  const conError = vencen.filter((t) => t.estado === "error");
  if (pendientes.length) avisos.push(`${pendientes.length > 1 ? "Tiene las" : "Tiene la"} ${numeros(pendientes)} esperando el OK: si la cerrás, ${pendientes.length > 1 ? "se vencen" : "se vence"}.`);
  if (conError.length) avisos.push(`${conError.length > 1 ? "Las" : "La"} ${numeros(conError)} no ${conError.length > 1 ? "salieron" : "salió"} (falló al mandar): si la cerrás, ${conError.length > 1 ? "se vencen" : "se vence"}.`);
  return avisos;
}

/** El aviso del hilo al cerrar: «Joaquín cerró la charla. Se venció la #9072.» */
export function eventoAlCerrar(quien: string, vencidas: number[]): string {
  if (!vencidas.length) return `${quien} cerró la charla.`;
  const n = numeros(vencidas.map((numero) => ({ numero, estado: "" })));
  return `${quien} cerró la charla. ${vencidas.length > 1 ? `Se vencieron las ${n}` : `Se venció la ${n}`}.`;
}
