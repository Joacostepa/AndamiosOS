// La propuesta salió por WhatsApp → la oportunidad pasa a «Propuesta Enviada» (JS, 08/12: «tanto
// desde el cotizador como desde Odoo, si se envía por WhatsApp, que automáticamente pase a
// Propuesta Enviada»). Lo llaman la bandeja (aprobar.ts) y el botón de Odoo (propuesta-odoo.ts),
// después de que la propuesta salió. SOLO server-side. Nunca falla: si Odoo no responde, devuelve
// el aviso y la propuesta igual quedó mandada.

import { feriadosDelRango } from "@/lib/feriados/argentina";
import { hoyBA, sumarDias } from "@/lib/tablero/dias-habiles";
import { alMandarLaPropuesta, type AlMandar } from "./odoo";
import { primerSeguimiento } from "./reglas";

export type ResultadoEtapa = AlMandar & { error: string | null; texto: string };

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Una línea para el aviso de la charla o la nota de la orden. */
export function textoEtapa(r: Omit<ResultadoEtapa, "texto">): string {
  if (r.error) return `No se pudo pasar la oportunidad a Propuesta Enviada: ${r.error}. Pasala a mano para que arranque el seguimiento.`;
  const cuando = r.proximo ? `; primer seguimiento de Tomás el ${ddmm(r.proximo)}` : "";
  if (r.hecho === "mover") return `La oportunidad pasó a Propuesta Enviada${cuando}.`;
  if (r.hecho === "arrancar") return `La oportunidad ya estaba en Propuesta Enviada: arrancó el seguimiento${cuando}.`;
  if (r.hecho === "reprogramar") return `La oportunidad ya estaba en seguimiento${cuando}.`;
  return `La oportunidad quedó como estaba (${r.motivo ?? "no corresponde"}).`;
}

export async function marcarPropuestaEnviada(ordenId: number, ordenNombre: string, ahora: Date = new Date()): Promise<ResultadoEtapa> {
  try {
    const hoy = hoyBA(ahora);
    const feriados = new Set((await feriadosDelRango(hoy, sumarDias(hoy, 40)).catch(() => [])).map((f) => f.fecha));
    const r = await alMandarLaPropuesta(ordenId, ordenNombre, primerSeguimiento(hoy, feriados));
    const sinTexto = { ...r, error: null };
    return { ...sinTexto, texto: textoEtapa(sinTexto) };
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 200);
    const r = { leadId: null, hecho: "nada" as const, proximo: null, motivo: null, error };
    return { ...r, texto: textoEtapa(r) };
  }
}
