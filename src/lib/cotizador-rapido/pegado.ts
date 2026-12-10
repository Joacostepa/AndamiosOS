// «Pegá lo que tengas»: un texto largo se recorta en lugar de fallar (rediseño de Comercial,
// etapa 2). Antes, una charla de WhatsApp de más de 20.000 caracteres rechazaba todo el pegado
// y dejaba un presupuesto vacío tirado.
//
// Se queda con el principio (el formulario de alta o el primer pedido suelen ir arriba) y, sobre
// todo, con el final (lo último que dijo el cliente es lo que vale), y marca el corte para que la
// IA sepa que falta el medio. Puro: lo usan la pantalla y la ruta interpretar.

/** El tope de lo que lee la IA de una vez. */
export const TOPE_PEGADO = 20_000;

/** Lo que acepta la ruta: un texto más largo que esto ni se manda (se recorta en la pantalla). */
export const TOPE_PEGADO_RUTA = 200_000;

const MARCA = "\n\n[… se recortó el medio: el texto era muy largo …]\n\n";

/** Hasta dónde cortar: un fin de renglón cerca, para no partir un mensaje por la mitad. */
function cortarEnRenglon(texto: string, desde: number, hacia: "atras" | "adelante", margen = 400): number {
  if (hacia === "atras") {
    const i = texto.lastIndexOf("\n", desde);
    return i >= 0 && desde - i <= margen ? i : desde;
  }
  const i = texto.indexOf("\n", desde);
  return i >= 0 && i - desde <= margen ? i + 1 : desde;
}

/**
 * El texto recortado a `tope` caracteres como mucho: un cuarto del principio y el resto del
 * final, cortando en un fin de renglón cuando hay uno cerca. Si entra, va igual.
 */
export function recortarPegado(texto: string, tope = TOPE_PEGADO): { texto: string; recortado: boolean; original: number } {
  const original = texto.length;
  if (original <= tope) return { texto, recortado: false, original };
  const lugar = Math.max(0, tope - MARCA.length);
  const cabeza = Math.floor(lugar / 4);
  const cola = lugar - cabeza;
  const fin = cortarEnRenglon(texto, cabeza, "atras");
  const inicioCola = cortarEnRenglon(texto, original - cola, "adelante");
  const recortado = `${texto.slice(0, fin).trimEnd()}${MARCA}${texto.slice(inicioCola).trimStart()}`;
  return { texto: recortado.length <= tope ? recortado : recortado.slice(0, tope), recortado: true, original };
}

/** El aviso para el vendedor: «Era muy largo (54.210 caracteres): leí el principio y el final». */
export function avisoRecorte(original: number): string {
  return `Era muy largo (${original.toLocaleString("es-AR")} caracteres): leí el principio y el final. Si falta algo del medio, pegalo aparte.`;
}
