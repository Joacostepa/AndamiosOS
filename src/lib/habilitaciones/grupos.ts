// Los papeles de la obra, desglosados en Operarios / Empresa / Vehículos (Sistemas #6).
//
// Es como los piden las plataformas de los clientes: una solapa por cada uno. El grupo se
// SUGIERE por el nombre —los paquetes son siempre los mismos ocho papeles— y se guarda en
// hab_requisitos.grupo sólo cuando alguien lo cambia a mano. Lo que no se reconoce queda
// "Sin grupo" en vez de adivinar.
//
// Sin imports a propósito: la corren los tests con node --experimental-strip-types.

export type GrupoRequisito = "operarios" | "empresa" | "vehiculos";

export const GRUPOS: { valor: GrupoRequisito; label: string }[] = [
  { valor: "operarios", label: "Operarios" },
  { valor: "empresa", label: "Empresa" },
  { valor: "vehiculos", label: "Vehículos" },
];

export const GRUPO_LABEL: Record<GrupoRequisito, string> = {
  operarios: "Operarios",
  empresa: "Empresa",
  vehiculos: "Vehículos",
};

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// El orden importa: "documentación choferes" es de operarios aunque los choferes manejen,
// y "seguro automotor" es de vehículos aunque sea un seguro.
const REGLAS: [GrupoRequisito, RegExp][] = [
  ["vehiculos", /vehic|automotor|clark|autoelevador|cedula verde|\bvtv\b|patente|camion/],
  ["operarios", /nomina|\bsvo\b|seguro de vida|\be\.?\s?p\.?\s?p\b|capacita|cpacita|931|chofer|examen|operari|personal|alta temprana/],
  ["empresa", /no repeticion|aviso de obra|319|syh|s y h|higiene|\brc\b|responsabilidad civil|memoria|procedimiento|ficha tecnica|\bart\b|seguro|habilitacion|constancia|afip|arca|estatuto/],
];

/** El grupo que sugiere el nombre del papel. null = no se reconoce. */
export function grupoSugerido(nombre: string): GrupoRequisito | null {
  const n = normalizar(nombre);
  for (const [grupo, re] of REGLAS) if (re.test(n)) return grupo;
  return null;
}

/** El grupo con que se muestra: el elegido a mano o, si no hay, el sugerido. */
export function grupoDe(r: { nombre: string; grupo?: GrupoRequisito | null }): GrupoRequisito | null {
  return r.grupo ?? grupoSugerido(r.nombre);
}

/**
 * Los papeles agrupados, en el orden Operarios → Empresa → Vehículos → Sin grupo, cada
 * grupo en el orden en que venían. Los grupos vacíos no aparecen.
 */
export function agruparRequisitos<T extends { nombre: string; grupo?: GrupoRequisito | null }>(
  requisitos: T[],
): { grupo: GrupoRequisito | null; label: string; requisitos: T[] }[] {
  const orden: (GrupoRequisito | null)[] = [...GRUPOS.map((g) => g.valor), null];
  return orden
    .map((grupo) => ({
      grupo,
      label: grupo ? GRUPO_LABEL[grupo] : "Sin grupo",
      requisitos: requisitos.filter((r) => grupoDe(r) === grupo),
    }))
    .filter((g) => g.requisitos.length > 0);
}

/**
 * Cómo se presenta el contacto de SyH de la obra en la ficha.
 *
 * SIEMPRE QUE HAYA UNO CARGADO (Sistemas #6): antes se escondía al habilitar la obra,
 * porque se pensó sólo como "a quién mandarle los papeles que faltan", y después de
 * habilitada se lo sigue necesitando (renovaciones, cambios de personal, la vendedora en
 * copia). Mientras haya papeles por mandar dice a quién; después, de quién es.
 */
export function etiquetaContacto(f: { triage: "aplica" | "no_aplica" | null; habilitadaEl: string | null }): string {
  return f.triage === "aplica" && !f.habilitadaEl ? "Mandárselos a" : "Contacto de SyH";
}
