// Postulantes (JS, 17/12/2026): la primera sección del módulo de RRHH. Cuando alguien le escribe
// a Tomás buscando trabajo (montadores, choferes, herreros), Tomás le hace una mini entrevista de
// primer filtro y la guarda en rrhh_postulantes. Reemplaza el formulario de Google «Solicitud de
// Empleo» (que se va a sacar). Lo ve Juan Agustín en RRHH › Postulantes.
//
// Lo que se pregunta (JS, 17/12: «las preguntas me sirven perfecto»): el puesto, la experiencia,
// la tarjeta IERIC, dónde vive, si trabaja ahora y desde cuándo puede, el registro (choferes), la
// soldadura (herreros), las referencias y el CV. NO se piden el DNI, sus fotos, el domicilio
// exacto ni la edad: lo pide la persona de RRHH si lo llama (la edad, nunca en una selección).
//
// Puro (con tests): lo usan la herramienta de Tomás, la API y la pantalla.

export const PUESTOS = {
  ayudante: "Ayudante",
  medio_oficial: "Medio oficial de andamios",
  oficial: "Oficial de andamios",
  capataz: "Capataz",
  chofer: "Chofer",
  herrero: "Herrero / soldador",
  deposito: "Depósito",
  otro: "Otro",
} as const;
export type Puesto = keyof typeof PUESTOS;
export const LISTA_PUESTOS = Object.keys(PUESTOS) as [Puesto, ...Puesto[]];

export const ESTADOS_POSTULANTE = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  entrevistado: "Entrevistado",
  contratado: "Contratado",
  descartado: "Descartado",
} as const;
export type EstadoPostulante = keyof typeof ESTADOS_POSTULANTE;
export const LISTA_ESTADOS = Object.keys(ESTADOS_POSTULANTE) as [EstadoPostulante, ...EstadoPostulante[]];

export type Ieric = "si" | "no" | "vencida";
export const IERIC: Record<Ieric, string> = { si: "Sí, vigente", no: "No tiene", vencida: "Vencida" };
export type EstadoCv = "mando" | "no_tiene";

/** Las preguntas que puede no querer contestar (el puesto no: sin eso no hay postulación). */
export const PREGUNTAS = ["nombre", "experiencia", "ieric", "registro", "soldadura", "localidad", "trabaja_actualmente", "disponibilidad", "referencias", "cv"] as const;
export type Pregunta = (typeof PREGUNTAS)[number];

/** Lo que junta Tomás (en la ficha de la charla y en rrhh_postulantes). */
export type DatosPostulante = {
  nombre: string | null;
  puestos: Puesto[];
  experiencia: string | null;
  ieric: Ieric | null;
  localidad: string | null;
  trabajaActualmente: boolean | null;
  disponibilidad: string | null;
  registro: string | null;
  soldadura: string | null;
  referencias: string | null;
  cv: EstadoCv | null;
  notas: string | null;
  /** Tomás terminó la entrevista (ISO): todo contestado, o no quiso seguir. */
  completoAt: string | null;
  /**
   * Se guardó terminada y se le avisó a RRHH (sólo en la ficha de la charla). Si guardar falló, queda
   * en null y se reintenta en el próximo anotar_postulante (revisión 17/12).
   */
  avisadoAt?: string | null;
  /** Lo que no quiso contestar: no se vuelve a preguntar (sólo en la ficha de la charla). */
  salteadas?: Pregunta[];
};

export function postulanteVacio(): DatosPostulante {
  return {
    nombre: null, puestos: [], experiencia: null, ieric: null, localidad: null, trabajaActualmente: null,
    disponibilidad: null, registro: null, soldadura: null, referencias: null, cv: null, notas: null, completoAt: null, avisadoAt: null, salteadas: [],
  };
}

/** Lo guardado en la ficha (puede faltar o venir de otra versión) → completo. */
export function leerPostulante(g: unknown): DatosPostulante | null {
  if (!g || typeof g !== "object") return null;
  const p = { ...postulanteVacio(), ...(g as Partial<DatosPostulante>) };
  p.puestos = Array.isArray(p.puestos) ? p.puestos.filter((x): x is Puesto => x in PUESTOS) : [];
  p.salteadas = Array.isArray(p.salteadas) ? p.salteadas.filter((x): x is Pregunta => (PREGUNTAS as readonly string[]).includes(x)) : [];
  return p;
}

const DE_ANDAMIOS: readonly Puesto[] = ["ayudante", "medio_oficial", "oficial", "capataz"];

/**
 * Lo que falta preguntar, en el orden en que conviene preguntarlo. La IERIC es de la
 * construcción: se pregunta salvo que sólo busque de chofer o de depósito. El registro, a los
 * choferes; la soldadura, a los herreros. El CV es opcional: se pregunta una vez y listo.
 */
export function faltantesPostulante(p: DatosPostulante): string[] {
  const f: string[] = [];
  const no = new Set(p.salteadas ?? []);
  const falta = (q: Pregunta, vacio: boolean, texto: string) => { if (vacio && !no.has(q)) f.push(texto); };
  if (!p.puestos.length) f.push("para qué puesto se postula (ayudante, medio oficial u oficial de andamios, capataz, chofer, herrero o soldador, depósito)");
  falta("nombre", !p.nombre, "su nombre y apellido");
  falta("experiencia", !p.experiencia, "su experiencia: en qué empresas trabajó, cuánto tiempo y qué hacía (si armó andamios, de qué tipo)");
  const conIeric = p.puestos.some((x) => DE_ANDAMIOS.includes(x) || x === "herrero" || x === "otro");
  falta("ieric", conIeric && !p.ieric, "si tiene la tarjeta IERIC vigente");
  falta("registro", p.puestos.includes("chofer") && !p.registro, "qué registro tiene y con qué vehículos de carga manejó");
  falta("soldadura", p.puestos.includes("herrero") && !p.soldadura, "qué tipo de soldadura hace");
  falta("localidad", !p.localidad, "en qué localidad o partido vive");
  falta("trabaja_actualmente", p.trabajaActualmente === null, "si está trabajando ahora");
  falta("disponibilidad", !p.disponibilidad, "desde cuándo podría arrancar");
  falta("referencias", !p.referencias, "si tiene referencias de trabajos anteriores");
  falta("cv", !p.cv, "si tiene un CV para mandar (es opcional: en foto o PDF)");
  return f;
}

const siNo = (b: boolean | null) => (b === null ? null : b ? "Sí" : "No");

/** Los renglones del postulante («Puesto: Oficial de andamios»), sin los vacíos. */
export function renglonesPostulante(p: DatosPostulante): string[] {
  const r: [string, string | null][] = [
    ["Nombre", p.nombre],
    ["Puesto", p.puestos.length ? p.puestos.map((x) => PUESTOS[x]).join(", ") : null],
    ["Experiencia", p.experiencia],
    ["IERIC", p.ieric ? IERIC[p.ieric] : null],
    ["Registro", p.registro],
    ["Soldadura", p.soldadura],
    ["Vive en", p.localidad],
    ["Trabaja ahora", siNo(p.trabajaActualmente)],
    ["Puede arrancar", p.disponibilidad],
    ["Referencias", p.referencias],
    ["CV", p.cv === "mando" ? "Lo mandó por WhatsApp" : p.cv === "no_tiene" ? "No tiene" : null],
    ["Notas", p.notas],
  ];
  return r.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
}

/** Lo que se ve en la lista de la bandeja como «tarea» de la charla. */
export function tareaPostulante(p: DatosPostulante): string {
  return p.puestos.length ? `Busca trabajo · ${p.puestos.map((x) => PUESTOS[x]).join(", ")}` : "Busca trabajo";
}

const HORA = 3_600_000;

/**
 * Qué parte de la charla ve RRHH: desde 6 h antes de que Tomás anotara el primer dato (el «busco
 * trabajo» llega antes) hasta 3 días después de terminar la entrevista (si manda el CV más tarde),
 * o hasta ahora si sigue en curso.
 */
export function ventanaDeLaEntrevista(creado: string, completo: string | null, ahora = Date.now()): { desde: string; hasta: string } {
  const desde = new Date(Date.parse(creado) - 6 * HORA).toISOString();
  const hasta = new Date(completo ? Date.parse(completo) + 72 * HORA : ahora + HORA).toISOString();
  return { desde, hasta };
}
