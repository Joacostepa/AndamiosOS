// Cuándo se subió la OT y con qué prioridad (Sistemas #11).
//
// El dato ya viajaba con cada OT del tablero (create_date, en `creadaEl`) para la regla de
// guardias, pero no se mostraba en ningún lado: cuando un cliente pide adelantar, quien
// planifica no tenía cómo saber si esa obra entró hace dos días o hace un mes. Va en "¿Se
// puede ir?" junto con la prioridad, que el panel sólo mostraba si era alta.

import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { fechaBADeOdoo } from "./dias-habiles.ts";

/**
 * "mié 21 oct · hace 8 días". `creadaEl` es el create_date de Odoo (UTC, sin zona): se
 * pasa a fecha de Buenos Aires antes de contar, o una OT subida a las 22 contaría un día de
 * más. `hoy` es "AAAA-MM-DD" de Buenos Aires (hoyBA()).
 */
export function textoSubida(creadaEl: string, hoy: string): string {
  const fecha = fechaBADeOdoo(creadaEl);
  const dias = differenceInCalendarDays(parseISO(hoy), parseISO(fecha));
  const cuando = dias <= 0 ? "hoy" : dias === 1 ? "ayer" : `hace ${dias} días`;
  // El año sólo si no es el de hoy: "mié 21 oct" se lee más rápido que con 2026 al lado.
  const formato = fecha.slice(0, 4) === hoy.slice(0, 4) ? "EEE d MMM" : "EEE d MMM yyyy";
  return `${format(parseISO(fecha), formato, { locale: es })} · ${cuando}`;
}

/** "Prioridad media". Vacío o desconocido en Odoo se lee como baja, igual que el tablero. */
export function textoPrioridad(urgencia: string | null | undefined): string {
  const u = urgencia === "alta" || urgencia === "media" ? urgencia : "baja";
  return `Prioridad ${u}`;
}
