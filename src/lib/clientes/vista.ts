// La bandeja de clientes, del lado de la pantalla: lo que devuelven las rutas y cómo se
// nombra cada estado. Puro (sin base ni red): lo importan las rutas y la página.

import { enPestanaSeguimientos, type SeguimientoEnBandeja } from "./seguimiento/en-bandeja.ts";

export type EstadoCharla = "bot" | "espera_ok" | "humano" | "derivada" | "cerrada";

/**
 * Para cuándo piensan arrancar la obra (JS, 02/12: «esa información es clave para determinar la
 * urgencia del presupuesto»). `cuando`: como lo dijo el cliente; `plazo`: cómo lo leyó Tomás el
 * día `at` («esta semana» dicho hace un mes ya no es urgente).
 */
export type PlazoInicio = "esta_semana" | "este_mes" | "mas_adelante" | "no_sabe";
/** `fecha`: AAAA-MM-DD aproximada, para la oportunidad de Odoo (JS, 09/12). Las de antes no la tienen. */
export type InicioObra = { cuando: string; plazo: PlazoInicio; at: string; fecha?: string };

export const PLAZOS_INICIO: Record<PlazoInicio, string> = {
  esta_semana: "en los próximos días",
  este_mes: "en las próximas semanas",
  mas_adelante: "en más de un mes",
  no_sabe: "todavía no sabe",
};

/** Lo guardado en la ficha → InicioObra, o null si no está o está roto. */
export function leerInicio(g: unknown): InicioObra | null {
  if (!g || typeof g !== "object") return null;
  const i = g as Partial<InicioObra>;
  if (typeof i.cuando !== "string" || typeof i.at !== "string" || !i.plazo || !(i.plazo in PLAZOS_INICIO)) return null;
  return { cuando: i.cuando, plazo: i.plazo, at: i.at, ...(typeof i.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(i.fecha) ? { fecha: i.fecha } : {}) };
}

/** El plazo de una fecha, contando desde hoy (AAAA-MM-DD): hasta 10 días, hasta 35, o más. */
export function plazoDeFecha(fecha: string, hoy: string): Exclude<PlazoInicio, "no_sabe"> {
  const dias = (Date.parse(`${fecha}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86_400_000;
  return dias <= 10 ? "esta_semana" : dias <= 35 ? "este_mes" : "mas_adelante";
}

/**
 * Lo que anotó Tomás sobre para cuándo arrancan, sobre lo que había (JS, 09/12: con la fecha
 * aproximada para Odoo). Una fecha sola calcula el plazo; otro «cuándo» o plazo sin fecha deja
 * la de antes sin efecto; «no sabe» no tiene fecha.
 */
export function mezclarInicio(
  previo: InicioObra | null | undefined,
  i: { cuando?: string; plazo?: PlazoInicio; fecha?: string },
  ahora: Date,
): InicioObra {
  const hoy = ahora.toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
  const plazo = i.plazo ?? (i.fecha ? plazoDeFecha(i.fecha, hoy) : undefined) ?? previo?.plazo ?? "no_sabe";
  const cambio = i.cuando !== undefined || i.plazo !== undefined;
  const fecha = plazo === "no_sabe" ? null : (i.fecha ?? (cambio ? null : previo?.fecha ?? null));
  return { cuando: i.cuando ?? previo?.cuando ?? PLAZOS_INICIO[plazo], plazo, at: ahora.toISOString(), ...(fecha ? { fecha } : {}) };
}

/** Cuánto dura: el texto y los días van juntos (uno solo nuevo no se mezcla con el otro viejo). */
export function mezclarDuracion(i: { cuando?: string; dias?: number }): { cuando: string; dias: number | null } {
  return { cuando: i.cuando ?? `${i.dias} días`, dias: i.dias ?? null };
}

/**
 * Si arrancan pronto, contando desde que lo dijo: «en los próximos días» vale 14 días y «en las
 * próximas semanas» 35 (después ya pasó o no se sabe). null si no apura.
 */
export function inicioCercano(inicio: InicioObra | null | undefined, ahora = Date.now()): "esta_semana" | "este_mes" | null {
  if (!inicio) return null;
  const dias = (ahora - Date.parse(inicio.at)) / 86_400_000;
  if (inicio.plazo === "esta_semana" && dias <= 14) return "esta_semana";
  if (inicio.plazo === "este_mes" && dias <= 35) return "este_mes";
  return null;
}

/**
 * El título de la charla (JS, 09/12: «si el cliente pasa un nombre, que figure en el título y no
 * quede el de la empresa» del perfil de WhatsApp). `contacto`: quién escribe; `aNombreDe`: a
 * quién va el presupuesto. Si son la misma persona («Juan» y «Juan Manuel Leunda»), el más
 * completo; si no (va a un consorcio o una empresa), quien escribe. Sin ninguno, el perfil.
 */
export function tituloCharla(o: { contacto?: string | null; aNombreDe?: string | null; perfil?: string | null }): string | null {
  const limpio = (t: string | null | undefined) => t?.replace(/\s+/g, " ").trim() || null;
  const contacto = limpio(o.contacto);
  const aNombreDe = limpio(o.aNombreDe);
  const pila = (t: string) => t.split(" ")[0].toLowerCase();
  if (contacto && aNombreDe) return pila(aNombreDe) === pila(contacto) && aNombreDe.length > contacto.length ? aNombreDe : contacto;
  return contacto ?? limpio(o.perfil) ?? aNombreDe;
}

/** «dicho el 02/12». */
export const diaDe = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export type CharlaListada = {
  id: string;
  telefono: string;
  /**
   * Cómo se llama el cliente: el que dio en la charla o en el formulario, y si no, el del perfil
   * de WhatsApp (puede faltar). Ver tituloCharla.
   */
  nombre: string | null;
  /** El nombre del perfil de WhatsApp, si es otro que `nombre` (para mostrarlo al lado). */
  perfil?: string | null;
  estado: EstadoCharla;
  motivo: string | null;
  /** Quién la tiene (estado humano). */
  asistente: { id: string; nombre: string } | null;
  ultimoMensajeAt: string | null;
  ultimoEntranteAt: string | null;
  ultimoResumen: string | null;
  /** Cuándo la archivó una persona (estado «cerrada»). */
  cerradaAt?: string | null;
  sinLeer: number;
  optOut: boolean;
  createdAt: string;
  /** «gama_alta» si escribió una de PALABRAS_GAMA_ALTA (de la ficha; lo marca el código). */
  segmento: "gama_alta" | null;
  /** Qué trabajo va a hacer el cliente, como lo anotó Sofía (de la ficha). */
  tarea: string | null;
  /** La pareja asignada (técnico y vendedora), por nombre de pila. */
  pareja?: { tecnico: string | null; asistente: string | null } | null;
  /** Para cuándo piensan arrancar (de la ficha). */
  inicio?: InicioObra | null;
  /** En la búsqueda: dónde apareció lo buscado, si no es el nombre (un mensaje, la dirección…). */
  coincidencia?: string | null;
  /** Empezó por una consulta por mail o por el formulario de la web (JS, 08/12). */
  canal?: "mail" | "web" | null;
  /** Su último movimiento es un seguimiento de propuesta de Tomás (pestaña «Seguimientos»). */
  seguimiento?: SeguimientoEnBandeja | null;
  /**
   * Desde cuándo espera un OK: la tarjeta pendiente más vieja (rediseño de Comercial, etapa 3).
   * A las 24 h pasa a «Atrasada» (tarjetaAtrasada). null si no tiene ninguna pendiente.
   */
  okDesde?: string | null;
  /**
   * La tarjeta pendiente más vieja, para la fila de «Para aprobar» (rediseño de Comercial, etapa 4):
   * número, tipo, el monto que propuso el motor y cuántas esperan. null si no hay.
   */
  tarjeta?: TarjetaEnLista | null;
  /** Busca trabajo (la entrevista de RRHH › Postulantes) y no pidió un trabajo: no va en «Con Tomás» (JS, 17/12). */
  postulante?: boolean;
  /** El trabajo que anotó Tomás (de la ficha): «alquiler_simple» lleva su pastilla y su filtro (decisión 4). */
  trabajo?: "bandeja" | "alquiler_simple" | "fachada" | "otro" | null;
  /** La última propuesta (S0) que salió por la charla, si se sabe: la etapa «Propuesta enviada» de «Todo». */
  propuesta?: string | null;
  /** Una consulta por mail o por la web con el WhatsApp esperando las 8 (pastilla «WhatsApp a las 8:00»). */
  programado?: boolean;
};

/** La tarjeta que espera un OK, como la muestra la lista. */
export type TarjetaEnLista = {
  numero: number;
  tipo: "precio" | "tecnico" | "traspaso" | "texto_bloqueado";
  /** facil: bandeja fácil · simple: alquiler simple · tecnico: asignación. */
  carril: string | null;
  /** Neto, sin IVA. null si no tiene precio. */
  monto: number | null;
  resumen: string | null;
  /** Cuántas esperan el OK en la charla. */
  cuantas: number;
};

export type AdjuntoVista =
  | {
      tipo: "archivo";
      mime: string | null;
      nombre: string;
      /** /api/comercial/clientes/medios/<id del hilo>: redirige a una URL firmada. null mientras se baja. */
      url: string | null;
      pendiente: boolean;
      error: string | null;
    }
  | { tipo: "ubicacion"; lat: number; lng: number; nombre: string | null; direccion: string | null };

export type ItemHilo = {
  id: string;
  direccion: "entrante" | "saliente" | "evento";
  /** ia: lo que escribió Sofía · sistema: un texto fijo del servidor · persona: alguien del equipo. */
  autor: "cliente" | "persona" | "sistema" | "ia" | "plantilla";
  /** El nombre de quien escribió (persona). */
  autorNombre: string | null;
  tipo: string;
  texto: string | null;
  adjunto: AdjuntoVista | null;
  /** Una consulta que llegó por mail o por la web (tipo «email»). */
  mail?: { canal: "mail" | "web"; asunto: string | null; de: string | null } | null;
  transcripcion: string | null;
  estado: "recibido" | "enviando" | "enviado" | "entregado" | "leido" | "error";
  errorCodigo: number | null;
  errorDetalle: string | null;
  momento: string;
};

export type ListaCharlas = {
  yo: string;
  /** Mi nombre de pila (para «Mías»: las parejas se guardan por nombre). */
  yoNombre?: string;
  /**
   * Con qué selector arranca la bandeja (decisión 1 de JS, 10/12): las vendedoras «Mías» y los
   * socios (y los admin) «Todo el equipo».
   */
  quienInicial?: "mias" | "equipo";
  puedeEditar: boolean;
  /** Sofía prendida (clientes_ia_activa = 1). */
  iaActiva?: boolean;
  /** Ve «Revisar charlas» (el auditor, §7). */
  esAdmin?: boolean;
  /** Si falta WHATSAPP_CLIENTES_PHONE_NUMBER_ID, no se puede mandar nada. */
  numeroConfigurado: boolean;
  charlas: CharlaListada[];
  /** Cuántas cerradas hay en total (en `charlas` vienen sólo las últimas). */
  totalCerradas: number;
  /**
   * Las charlas cuyo último movimiento es un seguimiento de Tomás, con `seguimiento` (etapa 1b).
   * Pueden ser cerradas que no vinieron en `charlas`.
   */
  seguimientos?: CharlaListada[];
};

export type DetalleCharla = {
  yo: string;
  puedeEditar: boolean;
  /** Sofía prendida: se puede «Devolver a Sofía». */
  iaActiva?: boolean;
  numeroConfigurado: boolean;
  /** Admin: puede borrar la charla entera (para pruebas). */
  esAdmin?: boolean;
  charla: CharlaListada;
  items: ItemHilo[];
};

export type Tono = "gris" | "ambar" | "coral" | "rojo";

/**
 * La pastilla de cada estado (crm-propuesta.md §7; rediseño de Comercial §2.1: un nombre por cosa).
 * «bot» es «Con Tomás»; «derivada» es lo que Tomás pasó a una persona y nadie tomó («Para una
 * persona · sin tomar», en ámbar, o «Sin tomar · motivo»); «cerrada» es «Archivada».
 */
export function pastilla(c: Pick<CharlaListada, "estado" | "motivo" | "asistente">, yo: string): { texto: string; tono: Tono } {
  switch (c.estado) {
    case "bot":
      return { texto: "Con Tomás", tono: "gris" };
    case "espera_ok":
      return { texto: c.motivo ? `Espera tu OK · ${c.motivo}` : "Espera tu OK", tono: "ambar" };
    case "humano":
      if (!c.asistente) return { texto: "Tomada", tono: "coral" };
      return { texto: c.asistente.id === yo ? "La tenés vos" : `La tiene ${c.asistente.nombre}`, tono: "coral" };
    case "derivada":
      return { texto: c.motivo ? `Sin tomar · ${c.motivo}` : "Para una persona · sin tomar", tono: "ambar" };
    case "cerrada":
      return { texto: "Archivada", tono: "gris" };
  }
}

/**
 * «ok», «gracias», «dale», «Ok, gracias!», «👍🏻»: un acuse. No cambia lo que hay que mandar (la
 * barra de decisión) ni cuenta como «le debemos respuesta» (la bandeja). Puede ser una sola
 * palabra o varias seguidas, con comas, puntos o signos.
 */
const ACUSE = /^(?:(?:a+h*|ah+|ok(?:a|ey|is)?|dale|gracias|muchas|mil|genial|perfecto|bueno|buenisimo|buenísimo|listo|joya|👍|🙏|👌)[\u{1F3FB}-\u{1F3FF}\uFE0F]*[\s.,;!¡]*)+$/iu;

export function esAcuse(texto: string | null | undefined): boolean {
  return ACUSE.test((texto ?? "").trim());
}

/**
 * Los filtros de la lista de antes («Para vos», «Todas», «Seguimientos», «Cerradas»). Desde la
 * etapa 4 del rediseño la pantalla usa las cuatro vistas de vistas-bandeja.ts; `filtrar` queda
 * por quien la use desde afuera y por sus tests.
 */
export type Filtro = "vos" | "todas" | "seguimientos" | "cerradas";

/** Gama alta y esperando a una persona (sin tomar o esperando un OK): va arriba de la lista. */
export function gamaAltaEsperando(c: Pick<CharlaListada, "estado" | "segmento">): boolean {
  return c.segmento === "gama_alta" && (c.estado === "derivada" || c.estado === "espera_ok");
}

/**
 * Una tarjeta pasa a «Atrasada» a las 24 h sin OK (decisión 6 de JS, 10/12): cambia de color y
 * sube en la lista. No se vence sola: sólo al cerrar la charla, con confirmación.
 */
export const ATRASADA_MS = 24 * 3_600_000;

/** La tarjeta que espera desde `desde` ya está atrasada. */
export function tarjetaAtrasada(desde: string | null | undefined, ahora: number = Date.now()): boolean {
  if (!desde) return false;
  const t = Date.parse(desde);
  return Number.isFinite(t) && ahora - t >= ATRASADA_MS;
}

/** La charla tiene una tarjeta atrasada (y no está cerrada). */
export function conTarjetaAtrasada(c: Pick<CharlaListada, "estado" | "okDesde">, ahora: number = Date.now()): boolean {
  return c.estado !== "cerrada" && tarjetaAtrasada(c.okDesde, ahora);
}

/** Los motivos de derivación que van arriba (MOTIVOS_DERIVACION: «Urgente · …», «Quiere avanzar», «Otra oferta para comparar»). */
const MOTIVOS_PRIORITARIOS = /Urgente|Quiere avanzar|Otra oferta/;

/**
 * Espera a una persona y no puede esperar: gama alta, un desprendimiento o un cliente que quiere
 * avanzar (análisis de chats, D3: la demora es la causa de pérdida que más se podría evitar).
 */
export function esPrioritaria(c: Pick<CharlaListada, "estado" | "segmento" | "motivo" | "inicio" | "okDesde">, ahora: number = Date.now()): boolean {
  if (conTarjetaAtrasada(c, ahora)) return true;
  if (gamaAltaEsperando(c)) return true;
  // Arrancan esta semana y esperan a una persona (JS, 02/12: la urgencia del presupuesto).
  if ((c.estado === "derivada" || c.estado === "espera_ok") && inicioCercano(c.inicio) === "esta_semana") return true;
  return (c.estado === "derivada" || c.estado === "espera_ok") && MOTIVOS_PRIORITARIOS.test(c.motivo ?? "");
}

/** Las que esperan a una persona: sin tomar, esperando un OK o tomadas. */
const CON_PERSONA = new Set<EstadoCharla>(["derivada", "espera_ok", "humano"]);

/**
 * Con qué fecha se ordena una charla (rediseño de Comercial, etapa 1b). Lo que espera a una
 * persona va por el último mensaje del cliente: lo que escribe Tomás o una plantilla (el
 * seguimiento, la consulta por mail) no la hace saltar arriba de la lista. Lo demás, por el
 * último mensaje.
 */
export function momentoDeOrden(c: Pick<CharlaListada, "estado" | "ultimoEntranteAt" | "ultimoMensajeAt" | "createdAt">): string {
  if (CON_PERSONA.has(c.estado)) return c.ultimoEntranteAt ?? c.ultimoMensajeAt ?? c.createdAt;
  return c.ultimoMensajeAt ?? c.createdAt;
}

const ordenDe = (c: CharlaListada) => Date.parse(momentoDeOrden(c)) || 0;

/**
 * «Para vos»: las mías y las que nadie tomó. Todos ven todas (es una familia: sólo filtros).
 * En «Para vos» y «Todas», las de una tarjeta atrasada y las prioritarias que esperan a una
 * persona van primero; el resto, lo
 * más nuevo arriba según momentoDeOrden. `enSeguimiento`: las de la pestaña «Seguimientos», que
 * no se mezclan en «Todas» ni en «Cerradas». «seguimientos» se arma aparte (gruposSeguimiento).
 */
export function filtrar(charlas: CharlaListada[], filtro: Filtro, yo: string, enSeguimiento: ReadonlySet<string> = new Set()): CharlaListada[] {
  if (filtro === "seguimientos") return charlas.filter((c) => enPestanaSeguimientos(c.seguimiento));
  if (filtro === "cerradas") return charlas.filter((c) => c.estado === "cerrada" && !enSeguimiento.has(c.id));
  const abiertas = charlas.filter((c) => c.estado !== "cerrada");
  const elegidas = (filtro === "todas"
    ? abiertas.filter((c) => !enSeguimiento.has(c.id))
    : abiertas.filter((c) => c.estado === "derivada" || c.estado === "espera_ok" || (c.estado === "humano" && c.asistente?.id === yo))
  ).sort((a, b) => ordenDe(b) - ordenDe(a));
  // Las de una tarjeta atrasada van primero de todo (decisión 6); después, las demás prioritarias.
  const ahora = Date.now();
  const atrasada = (c: CharlaListada) => conTarjetaAtrasada(c, ahora);
  const prioritaria = (c: CharlaListada) => !atrasada(c) && esPrioritaria(c, ahora);
  return [...elegidas.filter(atrasada), ...elegidas.filter(prioritaria), ...elegidas.filter((c) => !atrasada(c) && !prioritaria(c))];
}

/** El teléfono como se lee en Argentina: +54 9 11 5555-1234. Lo demás, con un + adelante. */
export function telefonoLegible(tel: string): string {
  const d = tel.replace(/\D/g, "");
  const m = /^549(11|\d{3,4})(\d{3,4})(\d{4})$/.exec(d);
  if (m && (m[1].length + m[2].length + m[3].length === 10)) return `+54 9 ${m[1]} ${m[2]}-${m[3]}`;
  return d ? `+${d}` : tel;
}
