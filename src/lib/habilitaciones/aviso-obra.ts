// El aviso de obra diario (Sistemas #15, pedido de Agustina del 02/11).
//
// Cada día, por cada obra que se trabaja, Habilitaciones manda el aviso de obra. Dos
// piezas:
//   - el tilde "se mandó" por obra y por día (hab_avisos_obra), en el panel de
//     planificación de Habilitaciones, arriba de todo, con TODAS las obras de hoy;
//   - una notificación a Agustina cuando Planificación suma una obra a HOY (la crea o la
//     mueve desde otro día): es la que se le escaparía, porque los avisos ya salieron.
// Decisiones de JS del 03/12: todas las obras del día; sólo hoy (no mañana); sólo a ella.
//
// Sin imports a propósito: la corren los tests con node --experimental-strip-types.

/** Agustina (user_profiles.id). La única que recibe la notificación de obra sumada a hoy. */
export const DESTINATARIA_AVISO_OBRA = "855594f5-3d2f-41a5-bac1-cdb71e81f576";

/** Una jornada que se creó (fechaAntes null) o se movió, con su fecha de antes y la nueva. */
export type CambioDeFecha = {
  asignacionId: number;
  otId: number;
  fechaAntes: string | null;
  fechaNueva: string;
};

/**
 * Las obras que pasaron a estar en el día de hoy por estos cambios.
 *
 * Una jornada que ya era de hoy y cambió de cuadrilla no suma nada, y una obra que ya
 * tenía OTRA jornada hoy (se le sumó un apoyo, una segunda cuadrilla) tampoco: el aviso
 * de esa obra ya estaba en la lista del día. `yaEstabanHoy` son las obras con alguna
 * jornada de hoy que no es de estos cambios.
 */
export function obrasAgregadasHoy(
  cambios: CambioDeFecha[],
  hoy: string,
  yaEstabanHoy: ReadonlySet<number>,
): number[] {
  const otIds = cambios
    .filter((c) => c.fechaNueva === hoy && c.fechaAntes !== hoy && !yaEstabanHoy.has(c.otId))
    .map((c) => c.otId);
  return [...new Set(otIds)];
}

/** "2 de 5 enviados": cuántas obras de hoy ya tienen el aviso marcado. */
export function resumenAvisos(otIdsDeHoy: number[], enviados: ReadonlySet<number>): { enviados: number; total: number } {
  const obras = [...new Set(otIdsDeHoy)];
  return { enviados: obras.filter((id) => enviados.has(id)).length, total: obras.length };
}
