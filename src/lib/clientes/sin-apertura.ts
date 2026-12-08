/**
 * En Argentina no se abre la pregunta (JS, 25/11) ni la exclamación (JS, 08/12): lo que manda ABA
 * (Tomás y los textos fijos) sale sin «¿» ni «¡». Lo que escribe una persona del equipo sale como
 * lo escribió.
 */
export function sinApertura(texto: string, autor: { autor: "persona" | "sistema" | "ia" }): string {
  return autor.autor === "persona" ? texto : texto.replace(/[¿¡]\s*/g, "");
}
