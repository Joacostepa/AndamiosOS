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
export function nombreParaPlantilla(candidatos: (string | null | undefined)[], o: { esEmpresa?: boolean; soloPersonas?: boolean } = {}): string {
  for (const c of candidatos) {
    const t = limpiarParametro(c ?? "");
    if (!t || /^cliente whatsapp/i.test(t) || /^\+?\d[\d\s-]*$/.test(t)) continue;
    // Los seguimientos y las consultas por mail saludan a la persona, nunca a la empresa (JS, 09/12:
    // salían «Hola DANMARK SA», «Hola Consorcio …»): una empresa se saltea y sigue con el próximo.
    if (o.soloPersonas && !pareceNombreDePersona(t)) continue;
    if (o.esEmpresa || EMPRESA.test(t)) return t;
    // «PÉREZ, Ana» (como se carga en Odoo): el nombre va después de la coma.
    const persona = t.includes(",") ? t.split(",")[1].trim() || t : t;
    const pila = persona.split(" ")[0];
    return pila.length > 1 ? capital(pila) : persona;
  }
  return SIN_NOMBRE;
}

const EMPRESA = /\b(s\.?a\.?|s\.?r\.?l\.?|s\.?a\.?s\.?|consorcio|edificio|constructora|estudio|cooperativa)\b/i;
const NO_PERSONA = /\b(s\.?a\.?|s\.?r\.?l\.?|s\.?a\.?s\.?|s\.?c\.?|consorcio|edificio|constructora|construcciones|estudio|cooperativa|propietarios|copropietarios|administraci[oó]n|obras?|servicios|pintura|integral|grupo|inmobiliaria|arquitectura|ingenier[ií]a|hnos\.?|hermanos|hijos|cia\.?|empresa|desarrollos|proyectos|soluciones|ltda)\b/i;

/**
 * ¿Sirve para saludar a una persona? No una empresa ni un consorcio, no un apodo con emojis o sin
 * letras, ni una palabra sola en mayúsculas de más de 7 letras (una marca: «GALUBECONS»). Un
 * cliente cargado como «APELLIDO, Nombre» sí (se saluda por el nombre).
 */
export function pareceNombreDePersona(t: string): boolean {
  const s = t.trim();
  if (!/\p{L}{2,}/u.test(s) || /\d/.test(s) || NO_PERSONA.test(s)) return false;
  const palabras = s.split(/\s+/);
  if (palabras.length === 1 && s.length > 7 && s === s.toUpperCase()) return false;
  return palabras.length <= 5;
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
