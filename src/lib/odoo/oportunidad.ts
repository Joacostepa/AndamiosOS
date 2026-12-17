// Los datos de la obra en la oportunidad del CRM (JS, 09/12: «no termina de completar todos los
// datos: dirección de la obra, duración estimada, fecha de necesidad y el alcance»). La orden ya
// los tenía; la oportunidad quedaba vacía. Puro (con tests): presupuestos.ts los escribe.
//
// Los campos son de Studio, en crm.lead. «Duración estimada» es una selección con estos valores
// exactos (verificado contra Odoo el 09/12, sin tilde en «Dias» las dos primeras).

export const DURACIONES = [
  { valor: "0-10 Dias", etiqueta: "0-10 días", hasta: 10 },
  { valor: "10-20 Dias", etiqueta: "10-20 días", hasta: 20 },
  { valor: "30 Días", etiqueta: "30 días", hasta: 45 },
  { valor: "60 Días", etiqueta: "60 días", hasta: 75 },
  { valor: "90 Días", etiqueta: "90 días", hasta: 105 },
  { valor: "120 Días", etiqueta: "120 días", hasta: 150 },
  { valor: "+120 Días", etiqueta: "+120 días", hasta: Infinity },
] as const;

export type DuracionObra = (typeof DURACIONES)[number]["valor"];

export function esDuracion(v: unknown): v is DuracionObra {
  return DURACIONES.some((d) => d.valor === v);
}

/** Los días que dijo el cliente → la opción de Odoo («unos dos meses» = 60 → «60 Días»). */
export function duracionDeDias(dias: number | null | undefined): DuracionObra | null {
  if (typeof dias !== "number" || !Number.isFinite(dias) || dias <= 0) return null;
  return DURACIONES.find((d) => dias <= d.hasta)!.valor;
}

export const etiquetaDuracion = (v: DuracionObra) => DURACIONES.find((d) => d.valor === v)!.etiqueta;

/** AAAA-MM-DD que existe en el calendario. */
export function esFecha(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export type DatosOportunidad = {
  direccionObra?: string | null;
  /** El alcance técnico de la orden («qué hay que armar»): va a «Descripción del trabajo». */
  descripcion?: string | null;
  fechaNecesidad?: string | null;
  duracion?: string | null;
};

export const CAMPOS_OPORTUNIDAD = {
  direccionObra: "x_studio_direccion_de_la_obra",
  descripcion: "x_studio_descripcion_del_trabajo",
  fechaNecesidad: "x_studio_fecha_de_necesidad_en_obra",
  duracion: "x_studio_duracion_estimada",
} as const;

/**
 * Lo que se escribe en la oportunidad. Con `actual` (lo que ya tiene), sólo los campos vacíos:
 * lo que cargó una persona a mano no se pisa.
 */
export function camposOportunidad(d: DatosOportunidad, actual?: Record<string, unknown> | null): Record<string, string> {
  const valores: Record<keyof DatosOportunidad, string | null> = {
    direccionObra: d.direccionObra?.trim() || null,
    descripcion: d.descripcion?.trim() || null,
    fechaNecesidad: esFecha(d.fechaNecesidad) ? d.fechaNecesidad : null,
    duracion: esDuracion(d.duracion) ? d.duracion : null,
  };
  const out: Record<string, string> = {};
  for (const [k, campo] of Object.entries(CAMPOS_OPORTUNIDAD) as [keyof DatosOportunidad, string][]) {
    const v = valores[k];
    if (!v) continue;
    const ya = actual?.[campo];
    if (actual && ya !== false && ya !== null && ya !== undefined && String(ya).trim() !== "") continue;
    out[campo] = v;
  }
  return out;
}

/**
 * El título de la oportunidad: «Propuesta S0… — cliente — dirección — referencia». Odoo le pone
 * la etiqueta SIMPLE a toda oportunidad con «simple» en el título (automatización 37, «Etiquetar
 * SIMPLE por titulo») y con esa etiqueta no arranca el seguimiento (automatización 24) ni lo
 * hace Tomás (seguimiento/odoo.ts). S03309 (16/12) era una obra cuya referencia decía «una
 * estructura tubular simple…» y quedó sin seguimiento: si la orden no es un alquiler simple, la
 * palabra se saca del título.
 */
export function tituloOportunidad(p: {
  ordenNombre: string;
  cliente: string | null;
  direccionObra: string | null;
  referencia: string | null;
  simple: boolean;
}): string {
  const titulo = [`Propuesta ${p.ordenNombre}`, p.cliente, p.direccionObra, p.referencia].filter(Boolean).join(" — ");
  if (p.simple) return titulo;
  return titulo.replace(/ *\bsimples?\b */gi, " ").replace(/ +([,.;:…])/g, "$1").replace(/ {2,}/g, " ").trim();
}
