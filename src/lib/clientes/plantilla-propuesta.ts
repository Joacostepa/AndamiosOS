// La plantilla de Meta para mandar la propuesta con la ventana de 24 h cerrada (JS, 08/12).
// Puro, con tests (plantilla-propuesta.test.ts).
//
// Se creó el 08/12 en la WABA del número de clientes como «propuesta_lista» (es_AR, UTILITY,
// id 2654960011623399): encabezado con el PDF, el cuerpo de abajo y el pie «Andamios Buenos
// Aires». El texto lo eligió JS («la corta»). Si se cambia en Meta, cambiar TEXTO acá: es lo que
// se ve en la charla y lo que lee Tomás.
//
// La usan la tarjeta de aprobación (aprobar.ts, con la ventana cerrada) y el botón de Odoo
// (propuesta-odoo.ts).

export const PLANTILLA_PROPUESTA = { nombre: "propuesta_lista", idioma: "es_AR" } as const;

const TEXTO = "Hola {{1}}, te comparto la propuesta {{2}} para tu obra. Cualquier duda o consulta, o si decidís avanzar con los trabajos, quedamos a tu disposición por este medio.";

/** Si no se sabe cómo se llama: «Hola cómo estás, te comparto…». */
const SIN_NOMBRE = "cómo estás";

/**
 * Meta rechaza un parámetro con saltos de línea, tabulaciones o más de 4 espacios seguidos, y
 * uno vacío. Se deja en un renglón y corto.
 */
export function limpiarParametro(t: string, max = 60): string {
  return t.replace(/[\n\r\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max).trim();
}

/**
 * El {{1}}: el nombre de pila de la persona. Para una persona («Martín Ferreyra», «PÉREZ, Ana»)
 * el primer nombre; para una empresa o un consorcio, el nombre entero. Sin nada, «cómo estás».
 */
export function nombreParaPlantilla(candidatos: (string | null | undefined)[], o: { esEmpresa?: boolean } = {}): string {
  for (const c of candidatos) {
    const t = limpiarParametro(c ?? "");
    if (!t || /^cliente whatsapp/i.test(t) || /^\+?\d[\d\s-]*$/.test(t)) continue;
    if (o.esEmpresa || /\b(s\.?a\.?|s\.?r\.?l\.?|s\.?a\.?s\.?|consorcio|edificio|constructora|estudio|cooperativa)\b/i.test(t)) return t;
    // «PÉREZ, Ana» (como se carga en Odoo): el nombre va después de la coma.
    const persona = t.includes(",") ? t.split(",")[1].trim() || t : t;
    const pila = persona.split(" ")[0];
    return pila.length > 1 ? capital(pila) : persona;
  }
  return SIN_NOMBRE;
}

function capital(p: string): string {
  return p === p.toUpperCase() || p === p.toLowerCase() ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : p;
}

/** Los parámetros del cuerpo, en orden: el nombre y el número de la propuesta. */
export function parametrosPropuesta(nombre: string, numero: string): string[] {
  return [limpiarParametro(nombre) || SIN_NOMBRE, limpiarParametro(numero, 20)];
}

/** El mensaje como lo ve el cliente: va al hilo de la charla y es lo que lee Tomás. */
export function textoPropuesta(nombre: string, numero: string): string {
  const [n, s] = parametrosPropuesta(nombre, numero);
  return TEXTO.replace("{{1}}", n).replace("{{2}}", s);
}

/** El nombre del archivo que ve el cliente: «Propuesta S03220.pdf». */
export function archivoPropuesta(numero: string): string {
  return `Propuesta ${limpiarParametro(numero, 20).replace(/[\\/:*?"<>|]/g, "")}.pdf`;
}
