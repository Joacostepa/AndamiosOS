// ¿El texto recortado a N renglones (line-clamp) tiene más de lo que se ve?
//
// Sistemas #5: el "ver más" de las observaciones de Comercial se decidía contando
// caracteres (más de 180), pero cuántos entran en tres renglones depende del ancho de la
// caja: en el panel del tablero entran ~160. Una observación de 161 a 180 caracteres
// quedaba cortada con "…" y sin botón para leerla entera. Ahora se mide lo que se dibuja.

/**
 * `scrollHeight` es el alto de todo el texto y `clientHeight` el de lo que se ve. Un
 * píxel de tolerancia: con zoom o tipografías con alturas fraccionarias los dos pueden
 * diferir por redondeo sin que falte ningún renglón.
 */
export function desborda(scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight - clientHeight > 1;
}
