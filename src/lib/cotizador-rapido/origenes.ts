// Las etiquetas de origen de los campos del cotizador cuando el presupuesto salió de una charla
// (rediseño de Comercial, etapa 1): Charla, Catastro, El cliente dijo, Tarifa, Tomás o Falta.
// Aparte de desde-charla.ts para que la pantalla no cargue la ficha de Tomás entera. Puro.

import type { Formulario } from "./formulario.ts";

const texto = (s: string | null | undefined) => (s ?? "").trim();

/** De dónde salió cada dato (la etiqueta del campo). */
export type OrigenCampo = "charla" | "catastro" | "cliente" | "tarifa" | "tomas" | "falta";

export const ETIQUETA_ORIGEN: Record<OrigenCampo, string> = {
  charla: "Charla",
  catastro: "Catastro",
  cliente: "El cliente dijo",
  tarifa: "Tarifa",
  tomas: "Tomás",
  falta: "Falta",
};

/** Los campos que llevan etiqueta. */
export type ClaveOrigen =
  | "razonSocial" | "contacto" | "celular" | "email" | "cuit" | "direccion"
  | "metros" | "altura" | "precioMl" | "frentes" | "trabajo" | "finalidad" | "fechaNecesidad" | "duracion" | "filas";

/**
 * La etiqueta de un campo y el valor con que se precargó: si el vendedor lo cambia, la etiqueta
 * se va (ya no es lo de la charla).
 */
export type MarcaOrigen = { clave: ClaveOrigen; origen: OrigenCampo; valor: string };

/** El valor de un campo del formulario, como texto, para saber si sigue siendo el de la charla. */
export function valorDe(f: Formulario, clave: ClaveOrigen): string {
  switch (clave) {
    case "razonSocial": return texto(f.cliente.razonSocial);
    case "contacto": return texto(f.cliente.contacto);
    case "celular": return texto(f.cliente.celular);
    case "email": return texto(f.cliente.email);
    case "cuit": return texto(f.cliente.cuit);
    case "direccion": return texto(f.obra.direccion);
    case "metros": return f.bandeja.metros === null ? "" : String(f.bandeja.metros);
    case "altura": return String(f.bandeja.altura);
    case "precioMl": return f.bandeja.precioMl === null ? "" : String(f.bandeja.precioMl);
    case "frentes": return f.fachada.frentes.join("+");
    case "trabajo": return texto(f.desglose.trabajo);
    case "finalidad": return texto(f.finalidad);
    case "fechaNecesidad": return f.oportunidad?.fechaNecesidad ?? "";
    case "duracion": return f.oportunidad?.duracion ?? "";
    case "filas": return f.desglose.filas.map((r) => `${r.concepto}|${r.cantidad}|${r.precio ?? ""}`).join(";");
  }
}

/**
 * El id (o la etiqueta) del campo de la pantalla que lleva cada etiqueta de origen (el que usa
 * <Campo> de src/components/cotizador/campos.tsx).
 */
export const CAMPO_DE_CLAVE: Partial<Record<ClaveOrigen, string>> = {
  razonSocial: "cli-razon",
  contacto: "cli-contacto",
  celular: "cli-cel",
  email: "cli-mail",
  cuit: "cli-cuit",
  direccion: "obra-dir",
  fechaNecesidad: "obra-necesidad",
  duracion: "Duración estimada de la obra",
  metros: "b-metros",
  altura: "Altura",
  precioMl: "b-precio",
  frentes: "Frentes (m.l. de cada cara)",
  trabajo: "d-trabajo",
  finalidad: "tipo-para",
};

/** Las etiquetas que siguen valiendo (el valor no cambió), por campo de la pantalla. */
export function etiquetasVigentes(f: Formulario, origenes: readonly MarcaOrigen[]): Map<string, OrigenCampo> {
  const out = new Map<string, OrigenCampo>();
  for (const o of origenes) {
    const campo = CAMPO_DE_CLAVE[o.clave];
    if (!campo) continue;
    // «Falta» se ve mientras siga vacío; las demás, mientras el valor sea el precargado.
    const ahora = valorDe(f, o.clave);
    if (o.origen === "falta" ? !ahora : ahora === o.valor) out.set(campo, o.origen);
  }
  return out;
}

