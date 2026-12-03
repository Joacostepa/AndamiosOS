// ¿Es la última jornada pendiente de la OT? Decide si el parte pregunta "¿la OT está
// finalizada?" y pide el as-built: sin esa pregunta la OT no se puede cerrar desde el parte.
//
// Sistemas #20: la duración salía sólo del estimado de Comercial (x_duracion_est). Cuando
// Operaciones la corrige en el tablero (plan_jornadas_ot) —Comercial estimó 4 jornadas y se
// armó en ½—, el parte de la única jornada nunca era "la última" y la OT quedaba abierta
// para siempre. Vale la de Operaciones cuando existe, igual que en la bandeja del tablero.
//
// Sin imports a propósito: la corren los tests con node --experimental-strip-types.

export function esUltimaDeLaOt(p: {
  /** Días distintos con jornada asignada (sin apoyos). */
  asignadas: number;
  /** De ésos, los que ya tienen parte. */
  hechas: number;
  /** x_duracion_est de la OT (o x_jornadas_num, o 1). */
  jornadasEstimadas: number;
  /** La corrección de Operaciones en el tablero. null/undefined = no hay. */
  jornadasPlan?: number | null;
}): boolean {
  const jornadas = p.jornadasPlan != null && p.jornadasPlan > 0 ? p.jornadasPlan : p.jornadasEstimadas;
  // Falta cerrar sólo ésta, y la obra no tiene jornadas sin planificar.
  return p.asignadas - p.hechas === 1 && Math.ceil(jornadas) <= p.asignadas;
}
