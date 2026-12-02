// La búsqueda de la bandeja (JS, 02/12: «una barra de búsqueda para buscar entre todas las
// conversaciones»): por nombre, teléfono, lo de la ficha (a nombre de quién, quién escribe, la
// dirección, el mail, la tarea) y lo que se escribió en la charla, abiertas y cerradas.
//
// Sin acentos ni mayúsculas: «martin» encuentra «Martín». La base no tiene una función para eso
// sin una migración, así que se le pide de más (cada vocal y la n valen cualquier letra:
// «m_rt__») y acá se filtra lo que de verdad coincide.

/** Minúsculas y sin acentos («Martín Peña» → «martin pena»). */
export function normalizar(t: string): string {
  return t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Lo que escribió la persona, sin lo que rompe el filtro de la base (comodines y comillas). */
export function limpiarBusqueda(q: string): string {
  return q.replace(/["\\*%_(),]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

/** Para la base: cada vocal y cada n valen cualquier letra (se filtra después con `coincide`). */
export function patronFlexible(q: string): string {
  return `*${normalizar(limpiarBusqueda(q)).replace(/[aeioun]/g, "_")}*`;
}

/** Los dígitos de la búsqueda, si parece un teléfono (4 o más). */
export function digitosDe(q: string): string | null {
  const d = q.replace(/\D/g, "");
  return d.length >= 4 && /^[\d\s+\-().]+$/.test(q.trim()) ? d : null;
}

export function coincide(texto: string | null | undefined, q: string): boolean {
  const n = normalizar(limpiarBusqueda(q));
  return !!texto && !!n && normalizar(texto).includes(n);
}

/** Un pedazo del texto alrededor de lo que coincide, en un renglón. */
export function recorte(texto: string, q: string, ancho = 80): string {
  const plano = texto.replace(/\s+/g, " ").trim();
  const n = normalizar(limpiarBusqueda(q));
  // normalizar no cambia el largo (saca las marcas, que en NFC no ocupan lugar): se pasa a NFC antes.
  const nfc = plano.normalize("NFC");
  const i = normalizar(nfc).normalize("NFC").indexOf(n);
  if (i < 0 || nfc.length <= ancho) return nfc.length <= ancho ? nfc : `${nfc.slice(0, ancho - 1)}…`;
  const desde = Math.max(0, Math.min(i - Math.floor((ancho - n.length) / 2), nfc.length - ancho));
  const hasta = desde + ancho;
  return `${desde > 0 ? "…" : ""}${nfc.slice(desde, hasta).trim()}${hasta < nfc.length ? "…" : ""}`;
}
