// Las herramientas de Tomás (crm-propuesta.md §13, más las 4 del alquiler simple del 12/11:
// docs/sofia/alquiler-simple-propuesta.md §10). Lista CERRADA. Con tests (herramientas.test.ts).
//
// REGLAS DE TODAS:
//   · NINGUNA RECIBE EL ID DE OTRO CLIENTE: trabajan sobre la ficha de ESTA charla, que les pasa
//     el turno. Los esquemas son estrictos: una clave de más («cliente_id», «telefono»,
//     «partner_id») es un error, no se ignora.
//   · NINGUNA DEVUELVE PLATA NI DATOS DE OTROS: ni montos, ni saldos, ni deuda, ni tarifas, ni
//     nombres de quién lo va a atender. La cotización vuelve como «cotización #N pendiente»; si el
//     cliente tiene historial o deuda, el modelo recibe EXACTAMENTE lo mismo que si no (el motivo
//     queda para la tarjeta del equipo). En el alquiler simple tampoco el flete, el mínimo ni el
//     porcentaje del recargo: el precio lo manda el servidor cuando una persona aprueba.
//   · Lo verificable lo escribe el servidor (CABA, el lote del catastro, el CUIT válido, el flete
//     del barrio, lo que dicen los documentos), nunca el modelo: anotar_ficha no tiene esos campos.
//   · Lo que necesita el botón de una persona (precio, técnico, traspaso) queda PENDIENTE en
//     cli_aprobaciones para la tarjeta del paso 6. La charla pasa a «Espera tu OK».
//
// Lo que tocan afuera (catastro, Odoo, USIG, la base) llega en `ServiciosSofia`: así se prueban
// con servicios simulados, y en producción los arma agente.ts.

import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { validarCuit } from "../cotizador/cuit.ts";
import type { ConsultaLote } from "../catastro/caba.ts";
import type { Tarifas } from "../cotizador/tipos.ts";
import { frenteDelLote } from "../asistente/borrador.ts";
import { fechaParaAgendar, MOTIVOS_PERDIDA, type MotivoPerdida } from "./seguimiento/reglas.ts";
import { leerInicio, mezclarDuracion, mezclarInicio } from "./vista.ts";
import { armarBorradorFacil, esFacil, fichaVacia, palabraGamaAlta, type BanderaIA, type ContextoFacil, type FichaCliente, type ParametrosFacil, escanearPalabras } from "./facil.ts";
import type { Asignacion } from "./asignacion.ts";
import { epigrafeReferencia, TIPOS_REFERENCIA, type ResultadoReferencia, type TipoReferencia } from "./referencias.ts";
import type { ResultadoFotoFachada } from "./foto-fachada-envio.ts";
import type { PlantaBaja } from "./planta-baja.ts";
import {
  con24h, condicionesAlquilerSimple, cotizarAlquilerSimple, DEPOSITO, esFranjaDeposito, franjaSegunModalidad, MENSAJE_PROVINCIA, pedidoVacio, resumenParaTomas, textoFecha, textoFranja,
  validarEntrega,
  type CodigoEntrega, type FleteAlquiler, type Franja, type ParametrosAlquiler, type PedidoAlquiler, type ResultadoAlquiler,
} from "./alquiler-simple.ts";
import type { Flete } from "../odoo/alquiler-simple.ts";
import { documentosVacios, estadoDocumentos, leerDocumentos, textoDocumentosParaTomas, type DocumentosAlquiler } from "./documentos.ts";
import { archivarPedido, describirAnterior, leerAnteriores, type PedidoAnterior } from "./otro-pedido.ts";
import { faltantesPostulante, leerPostulante, LISTA_PUESTOS, postulanteVacio, PREGUNTAS, tareaPostulante, type DatosPostulante } from "../rrhh/postulantes.ts";

// ── La ficha de la charla ───────────────────────────────────────────────────────────────

export type PiezaPedida = { descripcion: string; cantidad: number };

/** La ficha de Sofía: la del paso 4 (FichaCliente) más lo de los otros trabajos. */
/**
 * Cómo llegó el cliente a ABA (JS, 16/11): se pregunta una vez, al final, y no frena nada.
 * ya_cliente: ya trabajó con ABA.
 */
export const ORIGENES = {
  google: "Google o la web",
  redes: "Redes sociales",
  recomendacion: "Recomendación",
  via_publica: "Vio un andamio o un cartel de ABA en la calle",
  ya_cliente: "Ya trabajó con ABA",
  otro: "Otro",
} as const;
export type Origen = keyof typeof ORIGENES;

/**
 * La foto de la fachada que se le mandó (mostrar_fachada, JS 08/12): de qué parcela, de cuándo es la
 * foto de Google, cómo se ve la planta baja y si el cliente confirmó que es ese edificio.
 * `alturaDeLaFoto`: la altura de la bandeja la puso la foto (si cambia la dirección, se borra).
 */
export type FachadaFicha = {
  smp: string;
  fecha: string | null;
  plantaBaja: PlantaBaja;
  detalle: string;
  at: string;
  alturaDeLaFoto: boolean;
  coincide: boolean | null;
  /**
   * Si dijo que no es ese edificio, Tomás le pregunta si la dirección está bien (JS, 08/12):
   * true si la revisó y confirma que es esa (lo verifica el equipo).
   */
  direccionOk?: boolean | null;
};

export type FichaSofia = FichaCliente & {
  /** La foto de la fachada (mostrar_fachada). */
  fachada?: FachadaFicha | null;
  /** El trabajo que va a hacer el cliente, en pocas palabras («pintar la fachada», «cambiar las luces del galpón»). */
  tarea: string | null;
  mail: string | null;
  /** El DNI de una persona física, sólo los dígitos (JS, 16/11: para dejar los datos cargados si avanza). Opcional: si no lo quiere dar, no se insiste. */
  dni?: string | null;
  /** Cómo nos conoció (JS, 16/11). `detalle`: quién lo recomendó, qué red, dónde vio el andamio. */
  origen?: { via: Origen; detalle: string | null } | null;
  /** Cómo se llama quien escribe (JS, 19/11: si el perfil no tiene un nombre, se le pregunta primero). */
  contacto?: string | null;
  /** «usted» si el cliente escribe de usted. */
  trato: "vos" | "usted" | null;
  obra: { pisos: number | null; tienePlanos: boolean | null; descripcion: string | null } | null;
  /** Días y franjas para una visita, como los dijo el cliente. */
  visita: string | null;
  alquiler: AlquilerFicha | null;
  /** Cuánto calculan que dura la obra (JS, 09/12, para la oportunidad de Odoo): como lo dijo y en días. */
  duracion?: { cuando: string; dias: number | null } | null;
  /**
   * Lo que el servidor ya le hizo volver a pedir antes de dejar el presupuesto pendiente (JS,
   * 02/12: el mail y la altura exacta de la obra), o que el cliente dijo que no tiene o no sabe.
   * Lo que está acá no se vuelve a pedir.
   */
  reclamados?: DatoReclamado[];
  /**
   * Busca trabajo (JS, 17/12): la mini entrevista de primer filtro (anotar_postulante). Se guarda
   * también en rrhh_postulantes, para RRHH › Postulantes.
   */
  postulante?: DatosPostulante | null;
  /**
   * Los pedidos anteriores de la charla (JS, 29/12: pidió presupuesto para otra obra después de la
   * propuesta de la primera). Los archiva empezar_otro_pedido (otro-pedido.ts).
   */
  anteriores?: PedidoAnterior[];
  /** Desde cuándo lo que dice el cliente es del pedido de ahora (empezar_otro_pedido). */
  pedidoDesde?: string | null;
};

export type DatoReclamado = "mail" | "altura" | "inicio";

/**
 * Dónde se entrega el alquiler simple, como lo resolvió el servidor (USIG): el barrio en CABA, la
 * localidad afuera, y el método de envío de Odoo. SIN EL PRECIO del flete: ese no se guarda en la
 * ficha (se vuelve a leer de Odoo al cotizar).
 */
export type UbicacionAlquiler = {
  direccion: string;
  enCaba: boolean;
  lugar: string | null;
  partido: string | null;
  normalizada: string;
  fleteId: number | null;
  fleteNombre: string | null;
};

/**
 * El alquiler de la charla. Las seis primeras son las de preparar_pedido_simple (lo cotiza una
 * persona, desde el 17/10); las otras, del alquiler simple que cotiza el servidor (12/11). Las
 * charlas viejas guardaron sólo las seis primeras: leerFicha completa lo que falta.
 */
export type AlquilerFicha = {
  /** Ya se le preguntó a nombre de quién va: no frena más el presupuesto (19/11). */
  nombrePreguntado?: boolean;
  sabePiezas: boolean;
  piezas: PiezaPedida[];
  dias: number | null;
  entrega: "retira" | "envio" | null;
  barrio: string | null;
  notas: string | null;
  /** Lo que juntó Tomás para cotizar_alquiler_simple (§3): se suma en cada llamada. */
  pedido: PedidoAlquiler | null;
  ubicacion: UbicacionAlquiler | null;
  /** Por qué no salió solo la última vez (grupo «trabajo», para la tarjeta de preparar_pedido_simple). */
  porQueNo: string[];
  /** El último presupuesto que quedó pendiente para la tarjeta. */
  /** `aConfirmar`: salió sin fecha (el cliente no la sabe); la de acá es la provisoria. */
  cotizacion: { numero: number; at: string; fecha: string; franja: Franja; aConfirmar?: boolean } | null;
  /** El cliente aceptó el presupuesto (§6: recién ahí se piden los documentos). */
  aceptado: { at: string; presupuesto: number; fecha: string; franja: Franja } | null;
  /** Los documentos (documentos.ts): los clasifica el servidor, Tomás ve sólo qué falta. */
  documentos: DocumentosAlquiler | null;
  /** El aviso de retiro (§6: con 24 h, a este mismo WhatsApp). */
  retiro: { avisadoAt: string; fecha: string; franja: Franja; direccion: string | null } | null;
};

export function alquilerVacio(): AlquilerFicha {
  return {
    sabePiezas: false, piezas: [], dias: null, entrega: null, barrio: null, notas: null,
    pedido: null, ubicacion: null, porQueNo: [], cotizacion: null, aceptado: null, documentos: null, retiro: null,
  };
}

export function fichaSofiaVacia(): FichaSofia {
  return { ...fichaVacia(), tarea: null, mail: null, dni: null, origen: null, contacto: null, trato: null, obra: null, visita: null, alquiler: null };
}

/** El alquiler guardado (del formato del 17/10 o del 12/11) → completo. */
function leerAlquiler(g: unknown): AlquilerFicha | null {
  if (!g || typeof g !== "object") return null;
  const a = g as Partial<AlquilerFicha>;
  // Los pedidos de antes del 12/11 a la tarde guardaban `aceptaPeldano` (hoy aceptaPlataforma).
  const viejo = a.pedido as (PedidoAlquiler & { aceptaPeldano?: boolean | null }) | null | undefined;
  const pedido = viejo && typeof viejo === "object"
    ? {
        ...pedidoVacio(),
        ...viejo,
        piezasFueraDeCatalogo: Array.isArray(viejo.piezasFueraDeCatalogo) ? viejo.piezasFueraDeCatalogo : [],
        aceptaPlataforma: typeof viejo.aceptaPlataforma === "boolean" ? viejo.aceptaPlataforma : typeof viejo.aceptaPeldano === "boolean" ? viejo.aceptaPeldano : null,
      }
    : null;
  if (pedido) delete (pedido as { aceptaPeldano?: unknown }).aceptaPeldano;
  return {
    ...alquilerVacio(),
    ...a,
    piezas: Array.isArray(a.piezas) ? a.piezas : [],
    porQueNo: Array.isArray(a.porQueNo) ? a.porQueNo : [],
    pedido,
    documentos: leerDocumentos(a.documentos),
  };
}

/** Lo guardado en cli_conversaciones.ficha (puede ser {} o de una versión vieja) → completa. */
export function leerFicha(guardada: unknown, telefono: string | null): FichaSofia {
  const g = guardada && typeof guardada === "object" ? (guardada as Partial<FichaSofia>) : {};
  const f = { ...fichaSofiaVacia(), ...g };
  f.mensajesCliente = Array.isArray(f.mensajesCliente) ? f.mensajesCliente : [];
  f.banderas = Array.isArray(f.banderas) ? f.banderas : [];
  if (!f.telefono && telefono) f.telefono = telefono;
  if (f.segmento !== "gama_alta") f.segmento = null;
  f.alquiler = leerAlquiler(f.alquiler);
  f.reclamados = Array.isArray(f.reclamados) ? f.reclamados : [];
  f.inicio = leerInicio(f.inicio);
  const dur = f.duracion as { cuando?: unknown; dias?: unknown } | null | undefined;
  f.duracion = dur && typeof dur.cuando === "string" ? { cuando: dur.cuando, dias: typeof dur.dias === "number" ? dur.dias : null } : null;
  f.postulante = leerPostulante(f.postulante);
  f.anteriores = leerAnteriores(f.anteriores);
  f.pedidoDesde = typeof f.pedidoDesde === "string" ? f.pedidoDesde : null;
  return f;
}

// ── El mail y la altura (JS, 02/12) ────────────────────────────────────────────────────

/**
 * Si la dirección tiene la altura (el número de la calle). Muchas veces pasan el barrio, una
 * esquina o la calle sola, y el equipo no encuentra la obra para medirla. «9 de Julio» o
 * «25 de Mayo» no son una altura.
 */
export function tieneAltura(direccion: string | null | undefined): boolean {
  if (!direccion) return false;
  const sinFechas = direccion.replace(/\b\d{1,2}\s+de\s+[a-záéíóúñ]+/gi, " ");
  return /\d/.test(sinFechas);
}

const PEDIR_ALTURA =
  "la dirección exacta de la obra: calle y altura (el número), y el barrio o la localidad. Pedísela con amabilidad y explicale para qué: así el equipo ubica la obra en el mapa y la puede medir (en el alquiler, también para el flete). Si es una esquina, la altura de una de las dos calles; si es un barrio cerrado, un club o un predio, la dirección de la entrada (y el lote, si tiene). Si dice que todavía no la sabe o no la quiere dar, anotar_ficha con no_sabe_altura y seguí.";

const PEDIR_INICIO =
  "para cuándo tienen pensado arrancar la obra (o el trabajo, o la fecha del evento) y más o menos cuánto tiempo calculan que va a durar. Preguntalo con naturalidad, en una línea («Para cuándo tienen pensado arrancar, y más o menos cuánto tiempo calculan que dura la obra?»): con eso el equipo sabe qué tan urgente es el presupuesto. Anotalo con anotar_ficha (cuando_arranca, plazo_inicio y fecha_inicio; duracion_obra y duracion_dias); si todavía no sabe, plazo_inicio no_sabe y seguí. Si contesta una sola de las dos, no repreguntes la otra.";

const PEDIR_MAIL =
  "el mail, para el presupuesto formal. Pedíselo con amabilidad y explicale por qué: el presupuesto lo formalizamos por mail, y además se lo pasás por acá («Para formalizar el presupuesto te lo mandamos por mail: me pasás uno? Igual te lo paso también por acá»). Si ya se lo habías pedido, decilo con otras palabras. Si dice que no tiene o no lo quiere dar, anotar_ficha con sin_mail y seguí.";

/**
 * Antes de dejar un presupuesto pendiente: si falta el mail o la altura de la obra, se le pide
 * UNA vez más (JS, 02/12) y queda marcado para no volver a frenar. Nunca traba el pedido: la
 * segunda vez que se llama, sigue aunque no los haya dado.
 */
export function reclamarDatos(ficha: FichaSofia, { conDireccion, conInicio = false }: { conDireccion: boolean; conInicio?: boolean }): string[] {
  const reclamados = (ficha.reclamados ??= []);
  const pedir: string[] = [];
  // Para cuándo (JS, 02/12): en lo que cotiza el equipo; el alquiler simple ya pregunta la fecha.
  if (conInicio && !ficha.inicio && !reclamados.includes("inicio")) {
    pedir.push(PEDIR_INICIO);
    reclamados.push("inicio");
  }
  if (conDireccion && !tieneAltura(ficha.direccion) && !reclamados.includes("altura")) {
    pedir.push(PEDIR_ALTURA);
    reclamados.push("altura");
  }
  // Si ya es cliente, el mail lo tiene el equipo («Si dice que ya es cliente, no le pidas el alta»).
  if (!ficha.mail && ficha.origen?.via !== "ya_cliente" && !reclamados.includes("mail")) {
    pedir.push(PEDIR_MAIL);
    reclamados.push("mail");
  }
  return pedir;
}

// ── Lo de afuera ───────────────────────────────────────────────────────────────────────

export type TipoPendiente = "precio" | "tecnico";
/** alquiler: el alquiler simple que cotiza el servidor (12/11); simple: el que arma una persona. */
export type CarrilPendiente = "facil" | "simple" | "alquiler" | "tecnico";

/** De la dirección al flete (src/lib/odoo/alquiler-simple.ts: barrioDeDireccion + fleteParaUbicacion). */
export type ResultadoFleteAlquiler =
  | { estado: "ok"; enCaba: boolean; lugar: string | null; partido: string | null; normalizada: string; flete: Flete | null }
  | { estado: "ambigua"; opciones: string[] }
  | { estado: "no_encontrada"; motivo: string }
  | { estado: "sin_respuesta"; motivo: string };

/** El último presupuesto de alquiler simple de la charla (cli_aprobaciones, carril «alquiler»). */
export type PresupuestoAlquiler = {
  numero: number;
  /** El estado de cli_aprobaciones: pendiente, aprobada, corregida, falta_plantilla… */
  estado: string;
  /** La entrega con que se cotizó (payload.alquiler.entrega). */
  entrega: { fecha: string; franja: Franja; aConfirmar?: boolean } | null;
  /** La orden de Odoo que creó la aprobación (pasos.ordenAlquiler). */
  ordenAlquiler: { id: number; nombre: string } | null;
};

export type ServiciosSofia = {
  /** USIG + catastro de CABA (consultarLote). Puede tirar si el catastro no responde. */
  verificarDireccion(direccion: string): Promise<ConsultaLote>;
  /** Lo que el servidor sabe y el modelo no (F5–F7 de §4) y los parámetros de lo fácil. */
  contextoFacil(ficha: FichaSofia): Promise<ContextoFacil>;
  tarifas(): Promise<Tarifas>;
  /** La regla de §5 con lo que el servidor sabe del cliente. La propuesta no sale al modelo. */
  asignar(ficha: FichaSofia): Promise<Asignacion>;
  /**
   * Deja algo pendiente para la tarjeta del equipo (cli_aprobaciones). Si ya hay uno pendiente
   * del mismo tipo y carril en esta charla, lo actualiza y devuelve el mismo número.
   */
  registrarPendiente(p: {
    tipo: TipoPendiente;
    carril: CarrilPendiente;
    resumen: string;
    montoPropuesto: number | null;
    payload: Record<string, unknown>;
  }): Promise<{ numero: number; yaEstaba: boolean }>;
  /** El barrio o la localidad de la dirección y su flete de la lista de Odoo (§5). Puede tirar. */
  fleteAlquiler(direccion: string): Promise<ResultadoFleteAlquiler>;
  /** Los precios del alquiler simple (Parámetros) y lo del cliente que el modelo no ve (F7, socios). */
  contextoAlquiler(ficha: FichaSofia): Promise<{ parametros: ParametrosAlquiler; deudaVencida: boolean | null; cuentaSocio?: boolean }>;
  /** Los feriados de los próximos días (YYYY-MM-DD): ni se entrega ni se retira (§6). */
  feriados(): Promise<readonly string[]>;
  presupuestoAlquiler(): Promise<PresupuestoAlquiler | null>;
  /**
   * Un evento en la bandeja y la campanita de Comercial: el cliente aceptó, pide el retiro.
   * `logistica`: también a Operaciones (el retiro mueve una camioneta).
   */
  avisarEquipo(texto: string, titulo: string, o?: { logistica?: boolean }): Promise<void>;
  /** La imagen de referencia de ese tipo (referencias.ts), una vez por charla. Puede tirar. */
  mandarReferencia(tipo: TipoReferencia, trato: "vos" | "usted" | null): Promise<ResultadoReferencia>;
  /** La foto de la fachada con el frente marcado y la lectura de la planta baja (JS, 08/12). Puede tirar. */
  mandarFotoFachada?(lote: { smp: string; pisos: number | null }, trato: "vos" | "usted" | null): Promise<ResultadoFotoFachada>;
  /**
   * El cliente contestó el seguimiento de una propuesta (JS, 08/12): lo registra en la oportunidad
   * de Odoo con el próximo seguimiento (`fecha`), o la marca perdida si eligió a otro o no sigue
   * (JS, 10/12), con el competidor y el motivo si los dijo. Si ya estaba perdida y ahora cuenta con
   * quién o por qué, sólo suma eso (`actualizada`). Sin seguimiento en la charla, ok: false.
   */
  agendarSeguimiento?(p: { resultado: ResultadoRespuestaSeguimiento; fecha: string | null; loQueDijo: string; competidor?: string | null; motivo?: MotivoPerdida | null }): Promise<{ ok: true; propuestas: string[]; actualizada?: boolean } | { ok: false; motivo: string }>;
  /**
   * Busca trabajo (JS, 17/12): guarda lo que juntó Tomás en rrhh_postulantes y, si `recienTermino`,
   * le avisa a RRHH (la campanita de quien tiene Postulantes). Puede tirar. Sin esto (los tests de
   * antes), queda sólo en la ficha.
   */
  guardarPostulante?(datos: DatosPostulante, recienTermino: boolean): Promise<void>;
  /**
   * Lo que escribió el cliente en esta tanda (lo pone el turno): empezar_otro_pedido lo deja en la
   * ficha del pedido nuevo y lo lee desde ahí (revisión 29/12: el mensaje que pedía el pedido nuevo
   * se perdía). `desde`: el momento del primero.
   */
  tanda?: { desde: string; textos: string[] };
  /** YYYY-MM-DD, hora de Buenos Aires. */
  hoy: string;
  /** El momento (para las 24 h del retiro). Sin esto, la hora del servidor. */
  ahora?: () => Date;
  /**
   * El alquiler simple sale solo, sin la tarjeta (clientes_alquiler_sale_solo, JS 14/12). Sin
   * esto (los tests de antes), queda esperando el OK como siempre.
   */
  alquilerSaleSolo?: boolean;
};

export const RESULTADOS_RESPUESTA_SEGUIMIENTO = ["lo_esta_viendo", "pidio_tiempo", "eligio_a_otro", "no_sigue"] as const;
export type ResultadoRespuestaSeguimiento = (typeof RESULTADOS_RESPUESTA_SEGUIMIENTO)[number];

/**
 * Lo que una herramienta le pide al turno, además de su resultado. `saleSolo`: el número del
 * presupuesto de alquiler que el turno manda solo, antes de la respuesta de Tomás (JS, 14/12 y 15/12).
 */
export type Efecto =
  | { estado: "espera_ok"; motivo: string; saleSolo?: number }
  | { estado: "derivada"; motivo: string; resumen: string; urgente: boolean; textoFijo: "seguridad" | null; silenciar: boolean };

export type ResultadoHerramienta = { contenido: string; esError?: boolean; efecto?: Efecto };

export type ContextoHerramienta = { ficha: FichaSofia; servicios: ServiciosSofia };

// ── Esquemas ───────────────────────────────────────────────────────────────────────────

const BANDERAS = ["descuento", "fecha", "nocturno", "condiciones", "enojo", "seguridad", "persona", "tramo", "otro_trabajo"] as const satisfies readonly BanderaIA[];

const texto = (max: number) => z.string().trim().min(1).max(max);

const esquemaFicha = z.object({
  nombre: texto(80).optional().describe("A nombre de quién va el presupuesto (persona, consorcio o empresa), como lo dijo el cliente."),
  tipo_cliente: z.enum(["particular", "consorcio", "empresa"]).optional().describe("Para quién es: él mismo, un consorcio, o una empresa/constructora/organismo."),
  tarea: texto(120).optional().describe("Qué trabajo va a hacer el cliente, en pocas palabras: «pintar la fachada», «demolición», «arreglar balcones», «cambiar luces del galpón»."),
  trabajo: z.enum(["bandeja", "alquiler_simple", "fachada", "otro"]).optional().describe("bandeja de protección; alquiler de material sin montaje; andamio de fachada; otro trabajo."),
  altura_bandeja: z.number().min(1).max(12).optional().describe("Altura de la bandeja en metros: 3 si la planta baja es de altura normal (la estándar), 6 si es de doble altura."),
  fachada_coincide: z.boolean().optional().describe("Después de la foto de la fachada: true si el cliente confirmó que es ese edificio, false si dijo que no es."),
  fachada_direccion_ok: z.boolean().optional().describe("Después de que dijo que el edificio de la foto no es el suyo y le preguntaste si la dirección está bien: true si la revisó y confirma que es esa. Si te pasa otra dirección, anotá la dirección (no esto)."),
  necesita_andamio: z.boolean().optional().describe("Si además de la bandeja necesita andamio para trabajar en el frente."),
  direccion: texto(160).optional().describe("La dirección de la obra como la dio el cliente (calle, altura y localidad). Después verificala con verificar_direccion."),
  cubre_todo_el_frente: z.boolean().optional().describe("Si la bandeja va por todo el frente (true) o sólo por una parte (false)."),
  metros_cliente: z.number().positive().max(500).optional().describe("Si el cliente dijo una medida en metros lineales."),
  acepta_medida_catastro: z.literal(true).optional().describe("true si el cliente aceptó la medida del frente que dice el catastro en lugar de la que había dicho (por ejemplo «me dijeron 10 m, pero está bien»)."),
  contacto: texto(80).optional().describe("Cómo se llama la persona que te escribe, como lo dijo («Francisco Gutiérrez»). No es lo mismo que a nombre de quién va el presupuesto."),
  mail: z.string().trim().email().max(120).optional().describe("El mail que dio el cliente (para mandarle el presupuesto formal)."),
  sin_mail: z.literal(true).optional().describe("true si el cliente dijo que no tiene mail o que no lo quiere dar: no se lo vuelvas a pedir."),
  cuando_arranca: texto(120).optional().describe("Para cuándo piensan arrancar la obra o el trabajo (o la fecha del evento), como lo dijo el cliente: «la semana que viene», «en marzo», «cuando apruebe el consorcio». Va con plazo_inicio."),
  plazo_inicio: z.enum(["esta_semana", "este_mes", "mas_adelante", "no_sabe"]).optional()
    .describe("Contando desde hoy: esta_semana (ya, esta semana o la que viene: en los próximos 10 días) · este_mes (en 2 a 5 semanas) · mas_adelante (en más de un mes) · no_sabe (todavía no sabe: depende de un permiso, del consorcio…)."),
  fecha_inicio: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "tiene que ser AAAA-MM-DD").optional()
    .describe("La fecha en que arrancan, AAAA-MM-DD, aproximada si hace falta, contando desde hoy (el día está en el aviso): «la semana que viene» → el lunes que viene; «en marzo» → el 1 de marzo; «a fin de mes» → el último día del mes; «en 15 días» → hoy + 15. No la pongas si no sabe."),
  duracion_obra: texto(120).optional().describe("Cuánto tiempo calculan que dura la obra o el trabajo (o cuánto tiempo necesitan el andamio), como lo dijo: «unos dos meses», «15 días», «hasta fin de año». Va con duracion_dias."),
  duracion_dias: z.number().int().min(1).max(1500).optional().describe("Esa duración en días, aproximada: «una semana» → 7, «unos dos meses» → 60, «medio año» → 180."),
  no_sabe_altura: z.literal(true).optional().describe("true si el cliente dijo que todavía no sabe la dirección exacta (la altura) o que no la quiere dar: no se la vuelvas a pedir."),
  dni: z.string().trim().regex(/^\d{1,2}\.?\d{3}\.?\d{3}$/, "Un DNI tiene 7 u 8 dígitos.").optional()
    .describe("El DNI de una persona física (7 u 8 dígitos, con o sin puntos). Una empresa da el CUIT: eso va por validar_cuit."),
  como_nos_conocio: z.enum(Object.keys(ORIGENES) as [Origen, ...Origen[]]).optional()
    .describe("Cómo llegó a ABA: google (Google o la web), redes, recomendacion, via_publica (vio un andamio o un cartel de ABA en la calle), ya_cliente (ya trabajó con ABA), otro."),
  como_nos_conocio_detalle: texto(120).optional().describe("Quién lo recomendó, qué red, dónde vio el andamio, como lo dijo."),
  trato: z.enum(["vos", "usted"]).optional().describe("usted si el cliente escribe de usted."),
  pisos: z.number().int().min(0).max(80).optional(),
  tiene_planos: z.boolean().optional(),
  descripcion_obra: texto(400).optional().describe("Qué trabajo es, en pocas palabras (para fachadas y otros trabajos)."),
  disponibilidad_visita: texto(200).optional().describe("Días y franjas en que puede recibir una visita, como los dijo."),
  banderas: z.array(z.enum(BANDERAS)).max(9).optional()
    .describe("Marcá lo que veas: pide descuento, que lo armemos un día puntual o hay apuro (no la marques sólo porque dijo para cuándo arranca: eso va en cuando_arranca), trabajo de noche, condiciones especiales, enojo, seguridad en obra, pide una persona, sólo un tramo, otro trabajo además de la bandeja. Sólo se agregan, no se sacan."),
}).strict();

const esquemaCuit = z.object({ cuit: z.string().trim().min(8).max(20).describe("El CUIT o CUIL que dio el cliente.") }).strict();

const esquemaDireccion = z.object({
  direccion: texto(160).describe("Calle y altura, con la localidad si no es Capital («Los Aromos 1234, CABA»)."),
  sobre_la_vereda: z.boolean().optional().describe("true si lo que se arma va sobre la vereda o el frente aunque no sea bandeja ni fachada (vallas en la vereda, una estructura en la calle)."),
}).strict();

/**
 * El catastro sólo importa cuando lo que se arma va sobre la vereda o el frente (JS, 17/11: en
 * eventos e interiores Tomás insistía con «no figura como puerta oficial»).
 */
export const verificaEnCatastro = (f: Pick<FichaSofia, "trabajo">, sobreLaVereda = false) => sobreLaVereda || f.trabajo === "bandeja" || f.trabajo === "fachada";

const esquemaNada = z.object({}).strict();

const esquemaSimple = z.object({
  sabe_piezas: z.boolean().describe("false si el cliente no sabe qué piezas necesita (lo calcula el equipo)."),
  piezas: z.array(z.object({ descripcion: texto(80), cantidad: z.number().int().min(1).max(500) }).strict()).max(20).optional()
    .describe("Las piezas como las pidió: «cuerpo de andamio» 3, «tablón» 4, «juego de ruedas» 1."),
  dias: z.number().int().min(1).max(730).optional(),
  entrega: z.enum(["retira", "envio"]).optional(),
  barrio: texto(80).optional().describe("Barrio o localidad de entrega."),
  notas: texto(400).optional().describe("Lo que contó el cliente que sirva (para qué es, altura, si va en la vereda)."),
}).strict();

const esquemaTecnico = z.object({
  motivo: z.enum(["trabajo_no_facil", "visita", "otro"]),
  resumen: texto(600).describe("Qué pide y qué datos juntaste, para la persona que lo toma."),
  disponibilidad: texto(200).optional().describe("Si el cliente pidió una visita: los días y franjas que le quedan bien."),
}).strict();

/**
 * Los motivos que puede elegir Sofía. Los de abajo de gama_alta que no estaban salen del análisis
 * de los chats (docs/sofia/analisis-chats-propuesta.md, D3), aprobado por JS el 16/10.
 * «Urgente» y «Quiere avanzar» van arriba en la bandeja (vista.ts, esPrioritaria).
 */
export const MOTIVOS_DERIVACION = {
  seguridad_obra: "Seguridad en obra · urgente",
  desprendimiento: "Urgente · se desprende algo del edificio",
  quiere_avanzar: "Quiere avanzar",
  pide_persona: "Pide hablar con una persona",
  gama_alta: "Gama alta",
  obra_en_curso: "Obra en curso (retiro, desarme, renovación)",
  administracion: "Facturas, pagos o cobranzas",
  estafa_pago: "Víctima de una estafa que ya pagó",
  enojo_reclamo: "Enojo o reclamo",
  trabajo_no_facil: "Trabajo no fácil",
  regateo_o_pago: "Regateo, descuento o condiciones de pago",
  oferta_competencia: "Otra oferta para comparar · dirección comercial",
  pregunta_presupuesto: "Pregunta por el presupuesto",
  no_entiende: "No se entienden",
  adjunto_ilegible: "Audio o adjunto que no se pudo leer",
  fuera_de_tema: "No es un pedido",
} as const;
export type MotivoDerivacion = keyof typeof MOTIVOS_DERIVACION;

const esquemaDerivar = z.object({
  motivo: z.enum(Object.keys(MOTIVOS_DERIVACION) as [MotivoDerivacion, ...MotivoDerivacion[]]),
  resumen: texto(600).describe("Qué pidió y qué datos juntaste, en una o dos líneas, para la persona que lo toma."),
}).strict();

type Def = {
  nombre: string;
  descripcion: string;
  esquema: z.ZodType;
  ejecutar: (input: never, ctx: ContextoHerramienta) => Promise<ResultadoHerramienta>;
};

const json = (o: unknown) => JSON.stringify(o);

// ── anotar_ficha ───────────────────────────────────────────────────────────────────────

async function anotarFicha(i: z.infer<typeof esquemaFicha>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const anotado: string[] = [];
  const poner = <K extends keyof FichaSofia>(k: K, v: FichaSofia[K] | undefined, nombre: string) => {
    if (v === undefined) return;
    ficha[k] = v as FichaSofia[K];
    anotado.push(nombre);
  };
  poner("nombre", i.nombre, "nombre");
  poner("tarea", i.tarea, "tarea");
  poner("tipoCliente", i.tipo_cliente, "tipo de cliente");
  poner("trabajo", i.trabajo, "trabajo");
  poner("alturaBandeja", i.altura_bandeja, "altura");
  if (i.altura_bandeja !== undefined && ficha.fachada && i.altura_bandeja !== alturaDeLectura(ficha.fachada.plantaBaja)) ficha.fachada.alturaDeLaFoto = false;
  poner("necesitaAndamio", i.necesita_andamio, "andamio");
  if (i.fachada_coincide !== undefined && ficha.fachada) {
    ficha.fachada.coincide = i.fachada_coincide;
    // Si no es ese edificio, la altura que salió de la foto tampoco vale.
    if (!i.fachada_coincide && ficha.fachada.alturaDeLaFoto && i.altura_bandeja === undefined) {
      ficha.alturaBandeja = null;
      ficha.fachada.alturaDeLaFoto = false;
    }
    anotado.push(i.fachada_coincide ? "el edificio de la foto es el de la obra" : "el edificio de la foto NO es el de la obra");
  }
  if (i.fachada_direccion_ok !== undefined && ficha.fachada) {
    ficha.fachada.direccionOk = i.fachada_direccion_ok;
    anotado.push(i.fachada_direccion_ok ? "confirma que la dirección está bien" : "la dirección no está bien");
  }
  if (i.direccion !== undefined && i.direccion !== ficha.direccion) {
    // Otra dirección: lo verificado era de la anterior (esFacil también lo mira). La foto de la
    // fachada se decide por la parcela al verificar (limpiarFotoAjena), no por el texto.
    ficha.direccion = i.direccion;
    ficha.enCaba = null;
    ficha.lote = null;
    anotado.push("dirección (falta verificarla)");
  }
  const reclamados = (ficha.reclamados ??= []);
  if (i.sin_mail && !reclamados.includes("mail")) reclamados.push("mail");
  if (i.no_sabe_altura && !reclamados.includes("altura")) reclamados.push("altura");
  if (i.sin_mail) anotado.push("no da el mail");
  if (i.cuando_arranca !== undefined || i.plazo_inicio !== undefined || i.fecha_inicio !== undefined) {
    ficha.inicio = mezclarInicio(ficha.inicio, { cuando: i.cuando_arranca, plazo: i.plazo_inicio, fecha: i.fecha_inicio }, servicios.ahora?.() ?? new Date());
    anotado.push("para cuándo arranca");
  }
  if (i.duracion_obra !== undefined || i.duracion_dias !== undefined) {
    ficha.duracion = mezclarDuracion({ cuando: i.duracion_obra, dias: i.duracion_dias });
    anotado.push("cuánto dura");
  }
  if (i.no_sabe_altura) anotado.push("no sabe la altura");
  poner("cubreTodoElFrente", i.cubre_todo_el_frente, "todo el frente");
  poner("metrosCliente", i.metros_cliente, "metros");
  // Lo que había dicho deja de contar: manda el catastro (Francesco, 18/11: «me dijeron 10 m»).
  if (i.acepta_medida_catastro) poner("metrosCliente", null, "acepta la medida del catastro");
  poner("contacto", i.contacto, "contacto");
  poner("mail", i.mail, "mail");
  if (i.dni !== undefined) poner("dni", i.dni.replace(/\D/g, ""), "DNI");
  if (i.como_nos_conocio !== undefined || i.como_nos_conocio_detalle !== undefined) {
    const via = i.como_nos_conocio ?? ficha.origen?.via ?? "otro";
    ficha.origen = { via, detalle: i.como_nos_conocio_detalle ?? ficha.origen?.detalle ?? null };
    anotado.push("cómo nos conoció");
  }
  poner("trato", i.trato, "trato");
  poner("visita", i.disponibilidad_visita, "visita");
  if (i.pisos !== undefined || i.tiene_planos !== undefined || i.descripcion_obra !== undefined) {
    const o = ficha.obra ?? { pisos: null, tienePlanos: null, descripcion: null };
    ficha.obra = {
      pisos: i.pisos ?? o.pisos,
      tienePlanos: i.tiene_planos ?? o.tienePlanos,
      descripcion: i.descripcion_obra ?? o.descripcion,
    };
    anotado.push("obra");
  }
  if (i.banderas?.length) {
    ficha.banderas = [...new Set([...ficha.banderas, ...i.banderas])];
    anotado.push(`marcas (${i.banderas.join(", ")})`);
  }
  // La dirección sin la altura (JS, 02/12): el equipo no encuentra la obra para medirla.
  const sinAltura = i.direccion !== undefined && !tieneAltura(ficha.direccion) && !reclamados.includes("altura")
    ? ` Ojo: a la dirección le falta la altura (el número de la calle). En tu próximo mensaje pedile la dirección exacta, con calle y altura, y explicale para qué: así el equipo ubica la obra en el mapa y la puede medir. Si es una esquina, la altura de una de las calles; si es un barrio cerrado, un club o un predio, la dirección de la entrada.`
    : "";
  // No es ese edificio (JS, 08/12): primero que revise la dirección; si está bien, lo verifica el equipo.
  const fachada = i.fachada_coincide === false && ficha.fachada?.direccionOk !== true
    ? ` ${QUE_HACER_NO_ES_EL_EDIFICIO}`
    : i.fachada_direccion_ok === true ? ` ${QUE_HACER_DIRECCION_OK}`
    : i.fachada_direccion_ok === false && i.direccion === undefined ? ` ${QUE_HACER_DIRECCION_MAL}` : "";
  return { contenido: anotado.length ? `Guardado en la ficha: ${anotado.join(", ")}. (No se lo digas al cliente: seguí con lo que falta.)${sinAltura}${fachada}` : "No había nada nuevo para guardar." };
}

// ── validar_cuit ───────────────────────────────────────────────────────────────────────

async function validarCuitHerr(i: z.infer<typeof esquemaCuit>, { ficha }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const r = validarCuit(i.cuit);
  if (!r.valido) {
    // El motivo de cuit.ts habla del verificador; no dice nada del cliente.
    return { contenido: json({ valido: false, motivo: r.motivo, que_hacer: "Pedile que lo revise (puede ser un número mal tipeado)." }) };
  }
  ficha.cuit = r.normalizado;
  // Sólo el dígito: no dice si ya es cliente ni de quién es (§13). El nuevo chequeo de historial
  // y deuda con el CUIT lo hace el servidor al aprobar (paso 6).
  return { contenido: json({ valido: true, cuit: r.normalizado, tipo: r.tipo === "persona_juridica" ? "sociedad" : "persona" }) };
}

// ── verificar_direccion ────────────────────────────────────────────────────────────────

const ml = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });

/** La altura que implica una lectura de la planta baja (null si no se ve). */
function alturaDeLectura(p: PlantaBaja): number | null {
  return p === "doble" ? 6 : p === "normal" ? 3 : null;
}

/** La foto de la fachada vale para la parcela verificada. */
export function fotoVigente(f: FichaSofia): FachadaFicha | null {
  return f.fachada && f.lote?.smp && f.fachada.smp === f.lote.smp ? f.fachada : null;
}

/**
 * Si la parcela verificada ya no es la de la foto, la foto (y la altura que puso) no valen más
 * (revisión 08/12: verificar otra dirección dejaba la foto y la doble altura del edificio anterior).
 */
function limpiarFotoAjena(ficha: FichaSofia): void {
  if (!ficha.fachada || fotoVigente(ficha)) return;
  if (ficha.fachada.alturaDeLaFoto && ficha.alturaBandeja === alturaDeLectura(ficha.fachada.plantaBaja)) ficha.alturaBandeja = null;
  ficha.fachada = null;
}

async function verificarDireccion(i: z.infer<typeof esquemaDireccion>, ctx: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const r = await verificarDireccionLote(i, ctx);
  limpiarFotoAjena(ctx.ficha);
  return r;
}

async function verificarDireccionLote(i: z.infer<typeof esquemaDireccion>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  ficha.direccion = i.direccion;
  ficha.enCaba = null;
  ficha.lote = null;
  if (!verificaEnCatastro(ficha, i.sobre_la_vereda)) {
    return {
      contenido: json({
        resultado: "anotada",
        que_hacer: "Para este pedido no hace falta verificarla: no le hables del catastro, del número de puerta ni de la parcela, y no le pidas que confirme la altura. El equipo la ve. Seguí con lo que falta.",
      }),
    };
  }
  let r: ConsultaLote;
  try {
    r = await servicios.verificarDireccion(i.direccion);
  } catch {
    return { contenido: json({ resultado: "sin_respuesta", que_hacer: "El catastro no responde ahora. Seguí juntando los datos: el equipo la verifica." }) };
  }
  switch (r.estado) {
    case "encontrado": {
      ficha.enCaba = true;
      ficha.lote = r.lote;
      const frente = frenteDelLote(r.lote);
      return {
        contenido: json({
          resultado: "verificada",
          en_caba: true,
          direccion_oficial: r.lote.direccionOficial,
          frente_m: frente ? ml(frente) : null,
          esquina: r.lote.esquina,
          ...(r.lote.esquina && r.lote.calles.length ? { calles: r.lote.calles } : {}),
          ...(frente ? {} : { nota: "El catastro no tiene la medida del frente." }),
        }),
      };
    }
    case "puerta_no_oficial":
      ficha.enCaba = true;
      return {
        contenido: json({
          resultado: "altura_no_oficial",
          que_hacer: "Esa altura no es una puerta oficial. Preguntale UNA sola vez cuál de estas es la obra (o el número de la puerta), sin hablarle del catastro. Si no sabe o no contesta, seguí: el equipo la ve.",
          opciones: r.vecinas.map((v) => v.direccion).filter(Boolean),
        }),
      };
    case "fuera_de_caba":
      ficha.enCaba = false;
      return { contenido: json({ resultado: "fuera_de_caba", direccion_normalizada: r.direccion, nota: "Fuera de CABA el frente lo mide el equipo." }) };
    case "no_encontrado":
      return { contenido: json({ resultado: "no_encontrada", motivo: r.motivo, que_hacer: "Pedile calle y altura (y la localidad si no es Capital)." }) };
  }
}

// ── preparar_cotizacion_facil ──────────────────────────────────────────────────────────

/** Lo que falta preguntar antes de poder decidir si es fácil (no son motivos para derivar). */
export function faltantesBandeja(f: FichaSofia): string[] {
  const falta: string[] = [];
  if (!f.trabajo) falta.push("qué trabajo necesita");
  else if (f.trabajo !== "bandeja") return falta;
  if (f.alturaBandeja === null) {
    falta.push(fotoVigente(f)
      ? "la altura de la bandeja: preguntale si la planta baja es de altura normal (anotá 3) o de doble altura (anotá 6)"
      : "la altura de la bandeja: mandale la foto de la fachada (mostrar_fachada) y, si no se ve o no hay foto, preguntale si la planta baja es de altura normal (anotá 3) o de doble altura (anotá 6)");
  }
  if (f.necesitaAndamio === null) falta.push("si necesita también andamio para trabajar en el frente o sólo la bandeja");
  if (!f.direccion) falta.push("la dirección de la obra");
  else if (f.enCaba === null || (f.enCaba && (!f.lote || f.lote.direccionConsultada.trim() !== f.direccion.trim()))) {
    falta.push("verificar la dirección con verificar_direccion");
  }
  if (f.cubreTodoElFrente === null) falta.push("si la bandeja va por todo el frente");
  if (!f.nombre) falta.push("a nombre de quién va el presupuesto");
  return falta;
}

/** Por qué no es fácil, en palabras para el modelo: SÓLO lo del trabajo (lo del cliente nunca). */
const POR_QUE_NO: Record<string, string> = {
  trabajo: "no es sólo una bandeja (de 3 m o de doble altura)",
  palabras: "el pedido tiene algo que tiene que ver una persona",
  bandera: "marcaste algo que tiene que ver una persona",
  caba: "es fuera de CABA",
  frente: "no se pudo verificar la medida del frente",
  esquina: "es una esquina",
  cubre_frente: "es sólo una parte del frente",
  tope_ml: "el frente es más largo que lo que se cotiza directo",
  metros_cliente: "los metros que dijo no coinciden con el catastro",
  gama_alta: "es un cliente de gama alta",
};

const QUE_HACER_GAMA_ALTA =
  "Es un cliente de gama alta: no se cotiza directo. Juntá lo básico (superficie o metros, altura, para qué es, plazo, si arma ABA, planos o memoria de cálculo) y usá derivar_a_persona con el motivo gama_alta.";

const QUE_HACER_RECLAMO =
  "Pedíselo en un solo mensaje, con naturalidad, y volvé a llamar a esta herramienta: si no lo da, el pedido sigue igual (no se lo pidas otra vez).";

const QUE_DECIR_PENDIENTE =
  "Decile que ya tenés todo, que el presupuesto lo prepara el equipo y que le llega por este mismo chat (fuera de horario, cuándo le escribe una persona). Sin montos, sin plazos («en un rato» también es un plazo) y sin nombres.";

/** El cliente dice que el edificio de la foto no es el suyo (JS, 08/12): que revise la dirección. */
export const QUE_HACER_NO_ES_EL_EDIFICIO =
  "Como dijo que el edificio de la foto no es el suyo, en tu próximo mensaje preguntale si está seguro de que la dirección que te pasó es la de la obra y pedile que la revise por las dudas (calle y altura), sin dar a entender que se equivocó (por ejemplo: «Estás seguro de que la dirección es <la que te pasó>? Revisala por las dudas, así te cotizamos el edificio correcto»). Una sola vez. Si te pasa otra dirección, anotala y verificala de nuevo (sale otra foto). Si te confirma que la dirección está bien, anotá fachada_direccion_ok en true; si dice que estaba mal pero no te pasa la buena, anotá fachada_direccion_ok en false y pedile la correcta, con calle y altura.";

/** Dijo que la dirección estaba mal y todavía no pasó la buena. */
const QUE_HACER_DIRECCION_MAL = "Dijo que la dirección que te pasó no era la de la obra: pedile la correcta, con calle y altura, y cuando la pase anotala y verificala de nuevo (sale otra foto).";

/** Revisó la dirección y está bien, pero la foto no es su edificio: lo verifica el equipo. */
export const QUE_HACER_DIRECCION_OK =
  "Decile en una frase que el equipo lo verifica (por ejemplo: «Perfecto, entonces lo verifica el equipo, así el presupuesto sale con la fachada correcta»), sin pedirle más fotos ni otra dirección, y seguí con lo que falta. No uses las medidas ni los pisos del catastro (pueden ser de otro edificio): si no te dijo cuánto mide el frente, preguntáselo. Esta bandeja no es fácil: al final, el resumen y pedir_tecnico (en el resumen, que el edificio de la foto no es el suyo y que confirmó la dirección).";

async function prepararCotizacionFacil(_i: z.infer<typeof esquemaNada>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  if (ficha.trabajo && ficha.trabajo !== "bandeja") {
    return { contenido: json({ estado: "no_corresponde", que_hacer: "Esto es para bandejas. Para otros trabajos usá preparar_pedido_simple o pedir_tecnico." }) };
  }
  // Gama alta: nunca una cotización fácil, aunque falten datos.
  if (ficha.segmento === "gama_alta") return { contenido: json({ estado: "no_es_facil", motivos: [POR_QUE_NO.gama_alta], que_hacer: QUE_HACER_GAMA_ALTA }) };
  const falta = faltantesBandeja(ficha);
  if (falta.length) return { contenido: json({ estado: "faltan_datos", preguntar: falta }) };
  const reclamo = reclamarDatos(ficha, { conDireccion: true, conInicio: true });
  if (reclamo.length) return { contenido: json({ estado: "faltan_datos", preguntar: reclamo, que_hacer: QUE_HACER_RECLAMO }) };

  const foto = fotoVigente(ficha);
  if (foto?.coincide === false && foto.direccionOk !== true) {
    const que_hacer = foto.direccionOk === false ? QUE_HACER_DIRECCION_MAL : QUE_HACER_NO_ES_EL_EDIFICIO;
    return { contenido: json({ estado: "faltan_datos", motivos: ["el cliente dijo que el edificio de la foto no es el de la obra"], que_hacer }) };
  }
  if (foto?.coincide === false) {
    return {
      contenido: json({
        estado: "no_es_facil",
        motivos: ["el cliente dijo que el edificio de la foto no es el de la obra y confirmó la dirección"],
        que_hacer: `Este presupuesto lo arma el equipo. ${QUE_HACER_DIRECCION_OK}`,
      }),
    };
  }
  const contexto = await servicios.contextoFacil(ficha);
  const r = esFacil(ficha, contexto);
  if (!r.trabajoFacil) {
    const motivos = [...new Set(r.enContra.filter((x) => x.grupo === "trabajo").map((x) => POR_QUE_NO[x.codigo] ?? "lo tiene que ver una persona"))];
    return {
      contenido: json({
        estado: "no_es_facil",
        motivos,
        que_hacer: "Este presupuesto lo arma el equipo. Usá pedir_tecnico con un resumen y decile que se lo pasás al equipo para que quede bien.",
      }),
    };
  }
  // El trabajo es fácil. Si el cliente no (historial, deuda, dirección cotizada, cuenta de los
  // socios, empresa), igual se arma el borrador y queda para su pareja (§4): el modelo recibe
  // lo mismo en los dos casos, para no filtrar el motivo.
  const tarifas = await servicios.tarifas();
  const b = armarBorradorFacil(ficha, tarifas, {
    parametros: contexto.parametros as ParametrosFacil,
    hoy: servicios.hoy,
    conflictoCanal: contexto.direccionCotizada === null ? undefined : contexto.direccionCotizada ? "La dirección se cotizó en los últimos 12 meses" : null,
    tipoCliente: ficha.tipoCliente,
  });
  const asignacion = await servicios.asignar(ficha).catch(() => null);
  const frente = b.metros;
  const { numero } = await servicios.registrarPendiente({
    tipo: "precio",
    carril: "facil",
    resumen: `${ficha.alturaBandeja === 6 ? "Bandeja de doble altura" : "Bandeja de 3 m"} · ${frente ? `${ml(frente)} m.l.` : "s/medida"} · ${ficha.direccion ?? ""}`.trim(),
    montoPropuesto: b.resultado.totales?.subtotal ?? null,
    payload: {
      facil: r.facil,
      motivos: r.motivos,
      enContra: r.enContra,
      problemas: b.problemas,
      metros: b.metros,
      datos: b.datos,
      resultado: b.resultado,
      asignacion,
    },
  });
  return {
    contenido: json({ estado: "pendiente", cotizacion: `#${numero}`, que_decir: QUE_DECIR_PENDIENTE }),
    efecto: { estado: "espera_ok", motivo: `cotización #${numero}` },
  };
}

// ── preparar_pedido_simple ─────────────────────────────────────────────────────────────

async function prepararPedidoSimple(i: z.infer<typeof esquemaSimple>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const piezas = i.piezas ?? [];
  if (i.sabe_piezas && !piezas.length) return { contenido: json({ estado: "faltan_datos", preguntar: ["qué piezas y cuántas"] }), esError: true };
  ficha.trabajo = "alquiler_simple";
  const previo = ficha.alquiler ?? alquilerVacio();
  // Si antes pasó por cotizar_alquiler_simple y no salió solo, lo que juntó vale: el servicio es
  // siempre de 30 días (§5) y se entrega en la dirección que ya se ubicó.
  const cotizado = previo.pedido !== null;
  ficha.alquiler = {
    ...previo,
    sabePiezas: i.sabe_piezas,
    piezas,
    dias: i.dias ?? previo.dias ?? (cotizado ? 30 : null),
    entrega: i.entrega ?? previo.entrega ?? (cotizado ? "envio" : null),
    barrio: i.barrio ?? previo.barrio ?? previo.ubicacion?.lugar ?? (cotizado ? ficha.direccion : null),
    notas: i.notas ?? previo.notas ?? null,
  };
  const a = ficha.alquiler;
  const falta: string[] = [];
  if (a.dias === null) falta.push("por cuántos días");
  if (a.entrega === null) falta.push("si lo retira o se lo llevamos");
  if (a.entrega === "envio" && !a.barrio) falta.push("a qué barrio o localidad");
  if (falta.length) return { contenido: json({ estado: "faltan_datos", preguntar: falta }) };

  const asignacion = await servicios.asignar(ficha).catch(() => null);
  const alertas = ficha.mensajesCliente.flatMap(escanearPalabras);
  const { numero } = await servicios.registrarPendiente({
    tipo: "precio",
    carril: "simple",
    resumen: a.sabePiezas
      ? `Alquiler simple · ${a.piezas.map((p) => `${p.cantidad} ${p.descripcion}`).join(", ")} · ${a.dias} días · ${a.entrega === "retira" ? "retira" : `envío a ${a.barrio}`}`
      : `Alquiler simple · no sabe qué piezas (calcula el equipo) · ${a.dias} días`,
    // El precio lo pone la persona (§4: Tamara escribe o corrige el total). Acá no hay monto.
    montoPropuesto: null,
    // `alquiler` trae también lo que juntó cotizar_alquiler_simple (pedido, ubicación y por qué no
    // salió solo): la persona que lo cotiza no tiene que volver a preguntar.
    payload: { alquiler: a, alertas, asignacion, direccion: ficha.direccion },
  });
  return {
    contenido: json({
      estado: "pendiente",
      pedido: `#${numero}`,
      que_decir: a.sabePiezas
        ? QUE_DECIR_PENDIENTE
        : "Decile que eso lo calcula el equipo para que quede seguro, que ya le pasás lo que te contó y que le escriben por acá. Sin montos, sin plazos y sin nombres.",
    }),
    efecto: { estado: "espera_ok", motivo: `pedido de alquiler #${numero}` },
  };
}

// ── El alquiler simple (docs/sofia/alquiler-simple-propuesta.md, cerrada con JS el 12/11) ─

const FECHA = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "tiene que ser AAAA-MM-DD");
const FRANJA = z.enum(["manana", "tarde", "hora_particular"])
  .describe("manana: de 8 a 12 (en el depósito, de 10 a 12) · tarde: de 13 a 16 (no los sábados) · hora_particular: una franja de una hora pactada, con recargo por costos operativos (va con hora_desde; no existe en el depósito).");
const HORA = z.string().trim().regex(/^([01]?\d|2[0-3])(:[0-5]\d)?$/, "«10» o «9:30»")
  .describe("Sólo con hora_particular: a qué hora empieza la franja de una hora («10», «9:30»).");
const METROS = z.number().positive().max(30);

const esquemaAlquiler = z.object({
  lugar: z.enum(["adentro", "afuera"]).optional(),
  altura_trabajo_m: METROS.optional().describe("Hasta qué altura tiene que llegar a trabajar, en metros (lo más alto que tiene que tocar)."),
  trabajo_en_techo: z.boolean().optional().describe("true si el trabajo es el cielorraso o el techo (pintar el techo, cambiar una luz del techo)."),
  altura_techo_m: METROS.optional().describe("La altura del techo, en metros (adentro, o un alero afuera)."),
  espacio_de_sobra: z.boolean().optional().describe("true si dijo que hay espacio de sobra en el piso (no hace falta medir el ancho ni el largo)."),
  ancho_libre_m: METROS.optional().describe("El ancho libre en el piso, en metros."),
  largo_libre_m: METROS.optional().describe("El largo libre en el piso, en metros."),
  largo_a_cubrir_m: z.number().positive().max(60).optional().describe("Si tiene que cubrir un largo de pared con torres en fila, cuántos metros."),
  torres: z.number().int().min(1).max(20).optional().describe("Cuántas torres quiere, si lo dijo."),
  piso: z.enum(["liso", "desparejo"]).optional().describe("desparejo: vereda rota, tierra, un escalón."),
  piezas: z.object({
    modulos_por_torre: z.number().int().min(1).max(10),
    torres: z.number().int().min(1).max(20).optional(),
    ancho: z.enum(["estandar", "angosto"]).optional().describe("estandar: 1,30 · angosto: 0,90"),
    largo: z.enum(["largo", "junior"]).optional().describe("largo: 2,50 · junior: 1,50"),
    apoyo: z.enum(["ruedas", "tornillones"]).optional(),
    con_baranda: z.boolean().optional().describe("false si dijo que no quiere la baranda."),
    tablones_por_torre: z.number().int().min(0).max(10).optional(),
  }).strict().optional().describe("Sólo si el cliente ya dijo qué quiere («2 módulos con ruedas»): el servidor revisa que le sirva y lo completa."),
  piezas_fuera_de_catalogo: z.array(texto(60)).max(10).optional()
    .describe("Lo que pide y no es del alquiler simple: puntales, caños, nudos, paso peatonal, escalera, ménsulas."),
  montaje: z.boolean().optional().describe("true si pide que se lo armemos."),
  anclar: z.boolean().optional().describe("true sólo si pide que se lo anclemos NOSOTROS (eso es montaje). Si lo ancla él, es acepta_anclaje."),
  acepta_anclaje: z.boolean().optional().describe("Lo que contestó cuando le dijiste que con más de 3 módulos de alto la torre va anclada a una pared o estructura firme y que el anclaje lo hace él: true si puede, false si no."),
  suma_a_su_andamio: z.boolean().optional().describe("true si tiene andamio propio y quiere sumarle módulos nuestros (en piezas, los nuestros; en modulos_propios, los suyos)."),
  modulos_propios: z.number().int().min(0).max(20).optional().describe("Si suma a su andamio: cuántos módulos de alto tiene él armados en esa torre."),
  para_hoy: z.boolean().optional().describe("true si lo necesita sí o sí en el día."),
  direccion: texto(160).optional().describe("Dónde se entrega: calle, altura y localidad si no es Capital. De ahí sale el flete (sólo se entrega en Capital)."),
  retira_en_deposito: z.boolean().optional()
    .describe(`true si lo retira y lo devuelve él en nuestro depósito (${DEPOSITO.texto}), sin flete; false si dijo que no puede retirarlo. Fuera de Capital es la única opción.`),
  fecha: FECHA.optional().describe("La fecha de entrega que pidió, AAAA-MM-DD (el día de hoy está en el aviso)."),
  fecha_a_confirmar: z.boolean().optional().describe("true si todavía no sabe la fecha, si la da como tentativa («a partir del lunes, te confirmo mañana») o si sólo quiere saber el precio: se cotiza igual, sin franja, y la fecha la confirma cuando acepte. Preguntá la fecha una sola vez; si no la sabe, esto, y no insistas."),
  franja: FRANJA.optional(),
  hora_desde: HORA.optional(),
  dias: z.number().int().min(1).max(365).optional().describe("Por cuántos días lo necesita, como lo dijo el cliente («una semana» = 7). El presupuesto sale por esos días."),
  acepta_plataforma: z.boolean().optional().describe("Lo que contestó cuando le aclaraste la plataforma que te pidió confirmar (un tablón en un peldaño, o que no llega cómodo al techo)."),
  insiste_en_lo_que_pidio: z.boolean().optional().describe("true si, después de que le dijiste que lo que pidió no le llega cómodo, insiste en esas piezas: se cotiza lo que pidió."),
  notas: texto(400).optional().describe("Lo que contó y sirva para el equipo (para qué es, si va en la vereda, el acceso)."),
}).strict();

const esquemaAceptar = z.object({
  fecha: FECHA.describe("El día de entrega (o en que pasa a retirarlo por el depósito) que confirmó, AAAA-MM-DD."),
  franja: FRANJA,
  hora_desde: HORA.optional(),
}).strict();

const esquemaDocumentos = z.object({
  solo_tiene_un_servicio: z.boolean().optional().describe("true si el cliente dijo que tiene un solo servicio a su nombre (alcanza con uno)."),
}).strict();

const esquemaRetiro = z.object({
  fecha: FECHA.describe("El día en que quiere el retiro (o en que lo devuelve en el depósito), AAAA-MM-DD."),
  franja: FRANJA,
  hora_desde: HORA.optional(),
  direccion: texto(160).optional().describe("Dónde está el andamio, si no es la de la ficha (o si es un alquiler de antes)."),
}).strict();

/** «10» → 10; «9:30» → 9,5. */
function horaANumero(h: string): number {
  const [hh, mm = "0"] = h.split(":");
  return Number(hh) + Number(mm) / 60;
}

/** La franja del esquema → la del motor. Con hora_particular hace falta la hora. */
function franjaDe(f: z.infer<typeof FRANJA>, hora: string | undefined): Franja | null {
  if (f === "manana") return { tipo: "manana" };
  if (f === "tarde") return { tipo: "tarde" };
  return hora ? { tipo: "hora", desde: horaANumero(hora) } : null;
}

const FALTA_HORA = { contenido: json({ estado: "faltan_datos", preguntar: ["a qué hora quiere la franja de una hora (por ejemplo «de 10 a 11»)"] }) };

/**
 * Lo que dijo el cliente se suma a lo que ya estaba (cada llamada trae sólo lo nuevo). Si cambia
 * algo de la altura (el lugar, la altura, el techo o lo que pidió), la plataforma que había
 * aceptado ya no es la misma: se borra la respuesta, salvo que venga en la misma llamada.
 */
function anotarPedido(p: PedidoAlquiler, i: z.infer<typeof esquemaAlquiler>, franja: Franja | null): void {
  const alturaAntes = JSON.stringify([p.lugar, p.alturaTrabajo, p.trabajoEnTecho, p.alturaTecho, p.piezas?.modulosPorTorre ?? null, p.modulosPropios ?? null]);
  if (i.lugar !== undefined) p.lugar = i.lugar;
  if (i.altura_trabajo_m !== undefined) p.alturaTrabajo = i.altura_trabajo_m;
  if (i.trabajo_en_techo !== undefined) p.trabajoEnTecho = i.trabajo_en_techo;
  if (i.altura_techo_m !== undefined) p.alturaTecho = i.altura_techo_m;
  if (i.espacio_de_sobra !== undefined) p.espacioDeSobra = i.espacio_de_sobra;
  if (i.ancho_libre_m !== undefined) p.anchoLibre = i.ancho_libre_m;
  if (i.largo_libre_m !== undefined) p.largoLibre = i.largo_libre_m;
  if (i.largo_a_cubrir_m !== undefined) p.largoACubrir = i.largo_a_cubrir_m;
  if (i.torres !== undefined) p.torres = i.torres;
  if (i.piso !== undefined) p.piso = i.piso;
  if (i.piezas) {
    p.piezas = {
      modulosPorTorre: i.piezas.modulos_por_torre,
      torres: i.piezas.torres ?? null,
      ancho: i.piezas.ancho ?? null,
      largo: i.piezas.largo ?? null,
      apoyo: i.piezas.apoyo ?? null,
      conBaranda: i.piezas.con_baranda ?? null,
      tablonesPorTorre: i.piezas.tablones_por_torre ?? null,
    };
  }
  if (i.piezas_fuera_de_catalogo?.length) p.piezasFueraDeCatalogo = [...new Set([...p.piezasFueraDeCatalogo, ...i.piezas_fuera_de_catalogo])];
  if (i.montaje !== undefined) p.montaje = i.montaje;
  if (i.anclar !== undefined) p.anclar = i.anclar;
  if (i.suma_a_su_andamio !== undefined) p.sumaASuAndamio = i.suma_a_su_andamio;
  if (i.modulos_propios !== undefined) p.modulosPropios = i.modulos_propios;
  if (i.para_hoy !== undefined) p.paraHoy = i.para_hoy;
  if (i.fecha !== undefined) p.fecha = i.fecha;
  if (i.fecha_a_confirmar !== undefined) p.fechaAConfirmar = i.fecha_a_confirmar;
  if (i.fecha) p.fechaAConfirmar = false;
  if (franja) p.franja = franja;
  if (i.dias !== undefined) p.dias = i.dias;
  if (i.retira_en_deposito !== undefined) p.retiraEnDeposito = i.retira_en_deposito;
  const alturaDespues = JSON.stringify([p.lugar, p.alturaTrabajo, p.trabajoEnTecho, p.alturaTecho, p.piezas?.modulosPorTorre ?? null, p.modulosPropios ?? null]);
  // Otra altura u otras piezas: ni la plataforma aceptada, ni el anclaje, ni la insistencia valen para lo nuevo.
  if (alturaAntes !== alturaDespues) {
    p.aceptaPlataforma = null;
    p.aceptaAnclaje = null;
    p.insiste = false;
  }
  if (i.acepta_plataforma !== undefined) p.aceptaPlataforma = i.acepta_plataforma;
  if (i.acepta_anclaje !== undefined) p.aceptaAnclaje = i.acepta_anclaje;
  if (i.insiste_en_lo_que_pidio !== undefined) p.insiste = i.insiste_en_lo_que_pidio;
  // La franja de la modalidad: en el depósito, la mañana es de 10 a 12 (franjaSegunModalidad).
  p.franja = franjaSegunModalidad(p.franja, p.retiraEnDeposito === true);
}

/** El buscador de direcciones no contesta: no es la dirección del cliente (charla de Oscar, 13/11). */
const NO_RESPONDE_DIRECCION =
  "El buscador de direcciones no responde ahora (la dirección del cliente puede estar bien): no se la vuelvas a pedir ni le digas que no la encontrás. Seguí con lo demás; la próxima vez que uses cotizar_alquiler_simple se busca de nuevo sola.";

const QUE_DECIR_ALQUILER =
  "Contale en una o dos líneas lo que le armaste y por qué le sirve (con las mismas alturas de arriba) y decile que el presupuesto lo revisa el equipo y le llega por este mismo chat. No prometas minutos. Las condiciones (abajo) van completas en el presupuesto: no se las expliques ahora, salvo que pregunte algo puntual. Fuera de horario, aclarale cuándo le escribe una persona (está en el aviso). Sin montos ni porcentajes.";

/**
 * Salió solo (JS, 14/12): el turno lo mandó recién, antes de esta respuesta, en dos mensajes (el
 * precio y las condiciones). Tomás lo comenta; no lo revisó nadie.
 */
const QUE_DECIR_ALQUILER_ENVIADO =
  "El presupuesto ya le llegó: recién, en este chat, en dos mensajes del sistema (el precio y las condiciones), justo antes de tu respuesta. Contale en una o dos líneas lo que le armaste y por qué le sirve (con las mismas alturas de arriba) y decile que ahí arriba lo tiene, y que cualquier duda te pregunte. No digas que lo revisa el equipo. No repitas montos ni porcentajes, y no expliques las condiciones: ya las tiene.";

/**
 * El resultado de cotizar_alquiler_simple cuando el turno ya mandó solo el presupuesto (turno.ts):
 * el mismo, con «enviado» y qué decir. La herramienta nunca dice que salió: lo dice el turno
 * después de mandarlo, así Tomás no anuncia algo que al final quedó en la tarjeta.
 */
export function resultadoAlquilerEnviado(contenido: string): string {
  return json({ ...(JSON.parse(contenido) as Record<string, unknown>), estado: "enviado", que_decir: QUE_DECIR_ALQUILER_ENVIADO });
}

/** Provincia y no puede retirar en el depósito (fila 23): un no amable, sin derivar. */
const QUE_HACER_FUERA_DE_CABA = MENSAJE_PROVINCIA;

/** Qué hacer cuando el alquiler no sale solo (§8), según por qué. Sin montos. */
function queHacerNoFacil(r: ResultadoAlquiler): string {
  const c = new Set(r.enContra.filter((m) => m.grupo === "trabajo").map((m) => m.codigo));
  if (c.has("gama_alta")) return QUE_HACER_GAMA_ALTA;
  if (c.has("fuera_de_caba") && c.size === 1) return QUE_HACER_FUERA_DE_CABA;
  if (c.has("montaje") || c.has("anclar") || c.has("muy_alto")) {
    return "No es un alquiler simple: lleva montaje o anclaje. Juntá lo que falte (dirección, altura, para cuándo), mandale el resumen para que lo confirme y usá pedir_tecnico con el motivo trabajo_no_facil.";
  }
  if ([...c].every((x) => x === "palabras" || x === "bandera")) {
    return "Algo del pedido lo tiene que ver una persona: usá derivar_a_persona con el motivo que corresponda (pide_persona, regateo_o_pago, enojo_reclamo) y un resumen.";
  }
  return "Lo cotiza un vendedor: usá preparar_pedido_simple (sabe_piezas en false, o las piezas si las pidió, y en notas lo que juntaste) y decile que lo ve un vendedor para que quede bien. No ofrezcas escaleras.";
}

/**
 * El resumen de la tarjeta: «Alquiler simple · 1 torre de 2 módulos · Palermo · lunes 16 de
 * noviembre, de 8 a 12». `flete` null: retira en el depósito.
 */
function resumenAlquiler(r: ResultadoAlquiler, flete: Flete | null, fecha: string, franja: Franja, aConfirmar = false): string {
  const a = r.armado!;
  const torres = a.torres === 1 ? "1 torre" : `${a.torres} torres`;
  const ancho = a.ancho === "estandar" ? "1,30" : "0,90";
  const largo = a.largo === "largo" ? "2,50" : "1,50";
  return `Alquiler simple · ${torres} de ${a.modulosPorTorre} ${a.modulosPorTorre === 1 ? "módulo" : "módulos"} ${ancho} × ${largo}${a.peldano !== null ? " (plataforma en peldaño)" : ""} · ${flete ? flete.nombre : "retira en el depósito"} · ${aConfirmar ? `fecha a confirmar (provisoria: ${textoFecha(fecha)})` : `${textoFecha(fecha)}, ${textoFranja(franja)}`}`;
}

async function cotizarAlquiler(i: z.infer<typeof esquemaAlquiler>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  let franja: Franja | null = null;
  if (i.franja) {
    franja = franjaDe(i.franja, i.hora_desde);
    if (!franja) return FALTA_HORA;
  }
  ficha.trabajo = "alquiler_simple";
  const a = (ficha.alquiler ??= alquilerVacio());
  const p = (a.pedido ??= pedidoVacio());
  anotarPedido(p, i, franja);
  if (i.notas) a.notas = i.notas;
  if (i.direccion !== undefined && i.direccion !== ficha.direccion) {
    ficha.direccion = i.direccion;
    ficha.enCaba = null;
    ficha.lote = null;
  }
  // Gama alta: nunca sale solo, aunque falten datos (como la bandeja).
  if (ficha.segmento === "gama_alta") return { contenido: json({ estado: "no_es_facil", motivos: ["es un cliente de gama alta"], que_hacer: QUE_HACER_GAMA_ALTA }) };

  // ── El flete, por la dirección (USIG → barrio o localidad → lista de Odoo) ──
  let flete: FleteAlquiler | null = null;
  let fleteOdoo: Flete | null = null;
  let preguntaDireccion: string | null = null;
  const dir = ficha.direccion?.trim() || null;
  const deposito = p.retiraEnDeposito === true;
  // En el depósito no hace falta el flete (el motor no lo mira), pero la dirección se ubica igual
  // para la ficha: la provincia de la obra va a la orden.
  if (dir) {
    try {
      const u = await servicios.fleteAlquiler(dir);
      if (u.estado === "ok") {
        // Fuera de CABA no hay flete (fila 16): el motor le ofrece retirarlo en el depósito.
        fleteOdoo = u.enCaba ? u.flete : null;
        ficha.enCaba = u.enCaba;
        a.ubicacion = { direccion: dir, enCaba: u.enCaba, lugar: u.lugar, partido: u.partido, normalizada: u.normalizada, fleteId: fleteOdoo?.carrierId ?? null, fleteNombre: fleteOdoo?.nombre ?? null };
        flete = !u.enCaba ? { tipo: "provincia", lugar: u.lugar }
          : fleteOdoo ? { tipo: "lista", barrio: fleteOdoo.nombre, monto: fleteOdoo.precio, metodoEnvioId: fleteOdoo.carrierId }
          : { tipo: "fuera_de_lista", barrio: u.lugar };
      } else {
        a.ubicacion = null;
        preguntaDireccion = u.estado === "ambigua"
          ? `Esa dirección existe en varios lugares: preguntale cuál es (${u.opciones.join(" · ")}).`
          : u.estado === "sin_respuesta" ? NO_RESPONDE_DIRECCION
          // Charla de Oscar (13/11): se la pidió tres veces. Una sola vez, y si ya la confirmó, sigue.
          : "No encontré la dirección en el mapa. Si el cliente todavía no la confirmó, pedile una sola vez que te la confirme (calle y altura, y la localidad si no es Capital); si ya te la confirmó, no se la vuelvas a pedir: seguí con lo demás y el equipo la revisa.";
      }
    } catch {
      preguntaDireccion = NO_RESPONDE_DIRECCION;
    }
  }
  // Si retira en el depósito, ni la dirección ni el flete hacen falta para cotizar.
  if (deposito) preguntaDireccion = null;

  // ── El motor ──
  const [contexto, feriados] = await Promise.all([servicios.contextoAlquiler(ficha), servicios.feriados()]);
  const r = cotizarAlquilerSimple(p, {
    parametros: contexto.parametros,
    flete,
    hoy: servicios.hoy,
    feriados,
    cliente: { mensajesCliente: ficha.mensajesCliente, banderas: ficha.banderas, segmento: ficha.segmento, deudaVencida: contexto.deudaVencida, cuentaSocio: contexto.cuentaSocio },
    // El retiro en el depósito se coordina con 24 h hasta la franja (fila 17).
    ahora: servicios.ahora?.() ?? new Date(),
  });
  const enContraTrabajo = r.enContra.filter((m) => m.grupo === "trabajo");
  a.porQueNo = enContraTrabajo.map((m) => m.texto);
  // Lo que ve Tomás no cambia con lo del cliente (deuda, socios): «listo» se mide sólo con el trabajo.
  const trabajoListo = r.trabajoFacil && !r.faltan.length && !r.aConfirmar.length && r.precio !== null;
  const paraTomas = resumenParaTomas({ ...r, listo: trabajoListo });

  // §6 y §8: para el mismo día pasa sola a un vendedor.
  if (enContraTrabajo.some((m) => m.codigo === "para_hoy")) {
    return {
      contenido: json({
        estado: "derivada",
        que_decir: "La entrega (o el retiro en el depósito) es siempre desde el día siguiente: para el mismo día lo ve un vendedor. Decile en una línea que se lo pasás al equipo para ver qué se puede hacer y que le escriben por acá (fuera de horario, cuándo). Sin nombres ni plazos.",
      }),
      efecto: {
        estado: "derivada",
        motivo: "Alquiler simple para el mismo día",
        resumen: `Pide un alquiler simple para hoy.${a.ubicacion?.lugar ? ` En ${a.ubicacion.lugar}.` : ""} ${paraTomas.split("\n").slice(0, 2).join(" ")}`.slice(0, 600),
        urgente: false,
        textoFijo: null,
        silenciar: false,
      },
    };
  }
  if (!r.trabajoFacil) return { contenido: json({ estado: "no_es_facil", detalle: paraTomas, que_hacer: queHacerNoFacil(r) }) };

  const preguntar = r.faltan.map((f) => (f.codigo === "direccion" && preguntaDireccion ? preguntaDireccion : f.pregunta));
  if (preguntaDireccion && !preguntar.includes(preguntaDireccion)) preguntar.push(preguntaDireccion);
  // A nombre de quién: se le pregunta una vez; si no lo da, no frena el presupuesto (revisión del
  // 19/11: «no lo vuelvas a preguntar» lo dejaba trabado). Sale con el contacto o el perfil.
  if (!ficha.nombre && !ficha.contacto && !a.nombrePreguntado && !preguntar.length && !r.aConfirmar.length) {
    preguntar.push("¿A nombre de quién va el presupuesto?");
    a.nombrePreguntado = true;
  }
  // El mail y la altura (JS, 02/12): una vez más, cuando ya está todo lo demás. Si lo retira en
  // el depósito, la dirección no hace falta.
  if (!preguntar.length && !r.aConfirmar.length && r.precio) preguntar.push(...reclamarDatos(ficha, { conDireccion: !deposito }));
  // Sin fecha «a confirmar» (JS, 24/11): sale con la primera posible, provisoria.
  const entrega: { fecha: string; franja: Franja; aConfirmar?: boolean } | null = p.fecha && r.franja ? { fecha: p.fecha, franja: r.franja }
    : p.fechaAConfirmar && r.entregaProvisoria ? { ...r.entregaProvisoria, aConfirmar: true }
    : null;
  if (preguntar.length || r.aConfirmar.length || !r.precio || (!deposito && !fleteOdoo) || !entrega) {
    return {
      contenido: json({
        estado: r.aConfirmar.length && !preguntar.length ? "confirmar" : "faltan_datos",
        ...(preguntar.length ? { preguntar } : {}),
        ...(r.aConfirmar.length ? { confirmar: r.aConfirmar.map((c) => c.texto) } : {}),
        detalle: paraTomas,
        que_hacer: "Preguntá de a una o dos cosas, con naturalidad, y volvé a llamar a esta herramienta con lo nuevo. Aconsejale lo que le sirve (sin montos).",
      }),
    };
  }

  // ── Sale solo: queda pendiente para la tarjeta (el precio lo manda el servidor al aprobar) ──
  // Si el cliente no es fácil (deuda, socios), igual se arma y lo decide la persona: el modelo
  // recibe lo mismo en los dos casos, para no filtrar el motivo (como la bandeja fácil).
  const asignacion = await servicios.asignar(ficha).catch(() => null);
  const alertas = ficha.mensajesCliente.flatMap(escanearPalabras);
  const fleteGuardado = deposito || !fleteOdoo ? null : fleteOdoo;
  const { numero } = await servicios.registrarPendiente({
    tipo: "precio",
    carril: "alquiler",
    resumen: resumenAlquiler(r, fleteGuardado, entrega.fecha, entrega.franja, entrega.aConfirmar === true),
    montoPropuesto: r.precio.total,
    payload: {
      alquiler: { pedido: p, resultado: r, flete: fleteGuardado ? { id: fleteGuardado.carrierId, nombre: fleteGuardado.nombre, precio: fleteGuardado.precio } : null, entrega },
      alertas,
      asignacion,
      direccion: ficha.direccion,
    },
  });
  a.cotizacion = { numero, at: (servicios.ahora?.() ?? new Date()).toISOString(), ...entrega };
  // Sale solo (JS, 14/12) si el cliente también es fácil: sin deuda vencida (revisada), sin la
  // cuenta de los socios y sin nada que tenga que ver una persona. Si no, la tarjeta, como siempre.
  // Lo manda el turno enseguida, antes de que Tomás conteste; si sale, le cambia este resultado
  // por «enviado» (resultadoAlquilerEnviado). Hasta entonces, para Tomás es «pendiente».
  const saleSolo = servicios.alquilerSaleSolo === true && r.facil;
  return {
    contenido: json({
      estado: "pendiente", presupuesto: `#${numero}`, detalle: paraTomas,
      que_decir: QUE_DECIR_ALQUILER, condiciones: condicionesAlquilerSimple(r.modalidad),
    }),
    efecto: { estado: "espera_ok", motivo: `presupuesto de alquiler #${numero}`, ...(saleSolo ? { saleSolo: numero } : {}) },
  };
}

/**
 * Los estados de cli_aprobaciones en que el presupuesto ya le llegó. «falta_plantilla» NO: está
 * aprobado y en Odoo, pero la ventana estaba cerrada y no salió; nada lo manda solo hasta que una
 * persona toca «Mandar» en la tarjeta. Pedir los documentos ahí sería pedir requisitos sin que
 * haya visto el precio (§6, fila 11: primero el precio, después los requisitos).
 */
const PRESUPUESTO_ENVIADO = new Set(["aprobada", "corregida"]);
const PRESUPUESTO_EN_CAMINO = new Set(["pendiente", "ejecutando", "error", "falta_plantilla"]);

const FRANJA_DEPOSITO_NO_HORA = {
  contenido: json({ estado: "faltan_datos", preguntar: ["si pasa de 10 a 12 o de 13 a 16 (en el depósito no hay franja de una hora)"] }),
};

async function clienteAceptaAlquiler(i: z.infer<typeof esquemaAceptar>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const pedida = franjaDe(i.franja, i.hora_desde);
  if (!pedida) return FALTA_HORA;
  const p = await servicios.presupuestoAlquiler();
  if (!p) {
    return { contenido: json({ estado: "sin_presupuesto", que_hacer: "En esta charla no hay un presupuesto de alquiler simple. Si quiere avanzar con otro presupuesto, usá derivar_a_persona con quiere_avanzar." }) };
  }
  if (PRESUPUESTO_EN_CAMINO.has(p.estado)) {
    if (p.estado === "falta_plantilla") {
      // El cliente escribió: la ventana está abierta y el equipo lo puede mandar ya.
      await servicios.avisarEquipo(
        `El cliente quiere avanzar con el alquiler simple #${p.numero}${p.ordenAlquiler ? ` (${p.ordenAlquiler.nombre})` : ""}, pero el presupuesto no le llegó (faltaba la plantilla). La ventana de 24 h ya está abierta: mandalo desde la tarjeta.`,
        "WhatsApp de clientes · presupuesto sin mandar",
      );
    }
    return { contenido: json({ estado: "presupuesto_en_camino", que_decir: "El presupuesto todavía no le salió: decile que le llega por este mismo chat y que ahí lo confirman. Primero el precio, después los requisitos: no le pidas documentos todavía." }) };
  }
  if (!PRESUPUESTO_ENVIADO.has(p.estado)) {
    return { contenido: json({ estado: "presupuesto_no_salio", que_hacer: "Ese presupuesto no se le mandó (lo decidió el equipo). Usá derivar_a_persona con quiere_avanzar y un resumen." }) };
  }
  // Si el presupuesto es para retirar en el depósito, la franja es la del depósito (fila 17).
  const deposito = esFranjaDeposito(p.entrega?.franja) || (!p.entrega && ficha.alquiler?.pedido?.retiraEnDeposito === true);
  const franja = franjaSegunModalidad(pedida, deposito);
  if (!franja) return FRANJA_DEPOSITO_NO_HORA;
  // En el depósito, 24 h de anticipación hasta el comienzo de la franja (fila 17), como la devolución.
  const v = validarEntrega(i.fecha, franja, servicios.hoy, await servicios.feriados(), { deposito, ahora: servicios.ahora?.() ?? new Date() });
  if (!v.ok) {
    return {
      contenido: json({
        estado: "fecha_no_va",
        motivo: v.texto,
        ...(v.proxima ? { proxima: `${textoFecha(v.proxima.fecha)}${v.proxima.franja ? `, ${textoFranja(v.proxima.franja)}` : ""}` } : {}),
        que_decir: deposito
          ? "Explicale por qué ese día o ese horario no van (el retiro en el depósito se coordina con 24 h de anticipación, de lunes a viernes de 10 a 12 o de 13 a 16) y ofrecele la próxima posible. Con lo que elija, volvé a llamar a esta herramienta."
          : "Explicale por qué ese día o esa franja no van y ofrecele la próxima posible. Con lo que elija, volvé a llamar a esta herramienta.",
      }),
    };
  }
  // La franja de una hora cambia el precio (el recargo, fila 15): si no coincide con la cotizada,
  // el presupuesto se rehace. El día no cambia el precio.
  const cotizada = p.entrega?.franja ?? null;
  if (cotizada && (cotizada.tipo === "hora") !== (franja.tipo === "hora")) {
    return {
      contenido: json({
        estado: "cambia_el_presupuesto",
        que_hacer: franja.tipo === "hora"
          ? "La franja de una hora lleva un recargo por costos operativos que el presupuesto no tenía: decíselo (sin decir cuánto) y volvé a usar cotizar_alquiler_simple con la fecha y la franja nuevas, así el equipo le manda el presupuesto corregido."
          : "El presupuesto tenía la franja de una hora, con recargo; con una franja común cambia: volvé a usar cotizar_alquiler_simple con la fecha y la franja nuevas, así el equipo le manda el presupuesto corregido.",
      }),
    };
  }

  ficha.trabajo = "alquiler_simple";
  const a = (ficha.alquiler ??= alquilerVacio());
  const ahora = (servicios.ahora?.() ?? new Date()).toISOString();
  const igual = a.aceptado?.presupuesto === p.numero && a.aceptado.fecha === i.fecha && textoFranja(a.aceptado.franja) === textoFranja(franja);
  a.aceptado = { at: ahora, presupuesto: p.numero, fecha: i.fecha, franja };
  a.documentos ??= documentosVacios(ahora);
  if (!igual) {
    const otra = p.entrega?.aConfirmar
      ? ` El presupuesto salió con la fecha a confirmar (la orden quedó con el ${textoFecha(p.entrega.fecha)}, provisoria): poné esta en la orden${p.ordenAlquiler ? ` ${p.ordenAlquiler.nombre}` : ""}.`
      : p.entrega && (p.entrega.fecha !== i.fecha || textoFranja(p.entrega.franja) !== textoFranja(franja))
      ? ` El presupuesto decía el ${textoFecha(p.entrega.fecha)}, ${textoFranja(p.entrega.franja)}: cambiala en la orden${p.ordenAlquiler ? ` ${p.ordenAlquiler.nombre}` : ""}.`
      : "";
    await servicios.avisarEquipo(
      `El cliente aceptó el alquiler simple #${p.numero}${p.ordenAlquiler ? ` (${p.ordenAlquiler.nombre})` : ""}: ${deposito ? `retira en el depósito (${DEPOSITO.texto})` : "entrega"} el ${textoFecha(i.fecha)}, ${textoFranja(franja)}.${otra} Tomás le pide los documentos (DNI y servicios); sin documentos no se entrega.`,
      "WhatsApp de clientes · aceptó un alquiler",
    );
  }
  const e = estadoDocumentos(a.documentos);
  return {
    contenido: json({
      estado: "aceptado",
      entrega: `${deposito ? "retira en el depósito el " : ""}${textoFecha(i.fecha)}, ${textoFranja(franja)}`,
      documentos: textoDocumentosParaTomas(e),
      que_decir: `${deposito
        ? `Confirmale el día y el horario en que pasa a retirarlo por el depósito (${DEPOSITO.texto}), y que venga con su vehículo y gente para cargarlo.`
        : "Confirmale el día y la franja (la hora exacta depende del recorrido de la camioneta)."}${e.completos
        ? " Los documentos ya están."
        : ` Pedile los documentos: la foto del DNI de frente y de dorso, y dos servicios a su nombre (luz, gas, agua, internet), o uno si no tiene dos. Se los pedimos a todos y sin los documentos no se ${deposito ? "entrega el material" : "entrega"}. Que los mande por acá.`}`,
    }),
  };
}

async function revisarDocumentos(i: z.infer<typeof esquemaDocumentos>, { ficha }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const d = ficha.alquiler?.aceptado ? ficha.alquiler.documentos : null;
  if (!d) {
    return { contenido: json({ estado: "no_corresponde", que_hacer: "Los documentos se piden cuando el cliente acepta el presupuesto de alquiler simple (cliente_acepta_alquiler). Primero el precio, después los requisitos." }) };
  }
  if (i.solo_tiene_un_servicio !== undefined) d.unSoloServicio = i.solo_tiene_un_servicio;
  const e = estadoDocumentos(d);
  return {
    contenido: json({
      estado: e.completos ? "completos" : "faltan",
      ya_estan: e.yaEstan,
      faltan: e.faltan,
      detalle: textoDocumentosParaTomas(e),
      que_decir: e.completos
        ? "Agradecele y confirmale que ya está todo para la entrega. No repitas ningún dato de los documentos."
        : "Pedile lo que falta, amable y en una línea. No repitas ningún dato de lo que mandó.",
    }),
  };
}

export type ResultadoRetiro = { ok: boolean; motivo: CodigoEntrega | "anticipacion" | null; texto: string; proxima: { fecha: string; franja: Franja } | null };

const HORA_MS = 3_600_000;
/** La otra franja común del mismo día (para ofrecer la próxima). */
const OTRA_FRANJA: Partial<Record<Franja["tipo"], Franja>> = {
  manana: { tipo: "tarde" }, tarde: { tipo: "manana" }, deposito_manana: { tipo: "deposito_tarde" }, deposito_tarde: { tipo: "deposito_manana" },
};
const diaSiguiente = (f: string) => new Date(Date.parse(`${f}T12:00:00Z`) + 24 * HORA_MS).toISOString().slice(0, 10);

/**
 * ¿Se puede retirar ese día en esa franja? (§6 y fila 13): las reglas de la entrega (nunca el
 * mismo día, ni domingos ni feriados, sábados de 8 a 12) y además 24 h de anticipación como
 * mínimo, medidas hasta el comienzo de la franja. Si no, la próxima posible: el primer día con la
 * misma franja (o, si es una de las comunes, la otra) que cumple todo. PURA.
 *
 * Con una franja del depósito es la devolución en el depósito (fila 17): las mismas 24 h, de
 * lunes a viernes, de 10 a 12 o de 13 a 16.
 */
export function validarRetiro(fecha: string, franja: Franja, ahora: Date, hoy: string, feriados: readonly string[]): ResultadoRetiro {
  const deposito = esFranjaDeposito(franja);
  const que = deposito ? "La devolución en el depósito" : "El retiro";
  const conTiempo = (f: string, fr: Franja) => con24h(f, fr, ahora);
  const otra = OTRA_FRANJA[franja.tipo];
  const opciones: Franja[] = otra ? [franja, otra] : [franja];
  const proxima = () => {
    let f = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha > hoy ? fecha : diaSiguiente(hoy);
    for (let i = 0; i < 30; i++, f = diaSiguiente(f)) {
      for (const fr of opciones) if (validarEntrega(f, fr, hoy, feriados).ok && conTiempo(f, fr)) return { fecha: f, franja: fr };
    }
    return null;
  };
  const v = validarEntrega(fecha, franja, hoy, feriados);
  if (!v.ok) return { ok: false, motivo: v.motivo, texto: v.motivo === "hoy" ? `${que} no es en el mismo día en que avisan` : v.texto, proxima: proxima() };
  if (!conTiempo(fecha, franja)) {
    return { ok: false, motivo: "anticipacion", texto: `${que} se coordina con 24 h de anticipación como mínimo: para el ${textoFecha(fecha)}, ${textoFranja(franja)} no llega`, proxima: proxima() };
  }
  return { ok: true, motivo: null, texto: `${deposito ? "Devolución en el depósito" : "Retiro"} el ${textoFecha(fecha)}, ${textoFranja(franja)}`, proxima: { fecha, franja } };
}

/**
 * El fin del alquiler: el retiro (si se lo llevamos) o la devolución en el depósito (si lo retiró
 * él, fila 17). Cuál es lo dice el alquiler de la charla: el presupuesto aceptado o el pedido.
 */
async function pedirRetiro(i: z.infer<typeof esquemaRetiro>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const pedida = franjaDe(i.franja, i.hora_desde);
  if (!pedida) return FALTA_HORA;
  const al = ficha.alquiler;
  const deposito = al?.aceptado ? esFranjaDeposito(al.aceptado.franja) : al?.pedido?.retiraEnDeposito === true;
  const franja = franjaSegunModalidad(pedida, deposito);
  if (!franja) return FRANJA_DEPOSITO_NO_HORA;
  const ahora = servicios.ahora?.() ?? new Date();
  const v = validarRetiro(i.fecha, franja, ahora, servicios.hoy, await servicios.feriados());
  if (!v.ok) {
    return {
      contenido: json({
        estado: "fecha_no_va",
        motivo: v.texto,
        ...(v.proxima ? { proxima: `${textoFecha(v.proxima.fecha)}, ${textoFranja(v.proxima.franja)}` } : {}),
        que_decir: deposito
          ? "Explicale por qué no va (la devolución en el depósito se avisa con 24 h, nunca el mismo día; de lunes a viernes de 10 a 12 o de 13 a 16, sin feriados) y ofrecele la próxima posible. Con lo que elija, volvé a llamar a esta herramienta."
          : "Explicale por qué no va (el retiro se avisa con 24 h, nunca el mismo día; ni domingos ni feriados; los sábados de 8 a 12) y ofrecele la próxima posible. Con lo que elija, volvé a llamar a esta herramienta.",
      }),
    };
  }
  // En el depósito no hace falta la dirección: lo trae él.
  const direccion = deposito ? DEPOSITO.texto : i.direccion ?? al?.ubicacion?.normalizada ?? ficha.direccion ?? null;
  if (!direccion) return { contenido: json({ estado: "faltan_datos", preguntar: ["la dirección donde está el andamio"] }) };
  ficha.trabajo ??= "alquiler_simple";
  const a = (ficha.alquiler ??= alquilerVacio());
  a.retiro = { avisadoAt: ahora.toISOString(), fecha: i.fecha, franja, direccion };
  const num = a.aceptado ? ` simple #${a.aceptado.presupuesto}` : "";
  await servicios.avisarEquipo(
    deposito
      ? `El cliente avisa que devuelve el andamio del alquiler${num} en el depósito (${DEPOSITO.texto}): el ${textoFecha(i.fecha)}, ${textoFranja(franja)}. Coordinalo y confirmáselo por la charla.`
      : `El cliente pide el retiro del alquiler${num}: el ${textoFecha(i.fecha)}, ${textoFranja(franja)}${franja.tipo === "hora" ? " (franja de una hora: lleva el recargo)" : ""}, en ${direccion}. Coordinalo y confirmáselo por la charla.`,
    deposito ? "WhatsApp de clientes · devuelve en el depósito" : "WhatsApp de clientes · pide un retiro",
    { logistica: true },
  );
  return {
    contenido: json({
      estado: "anotado",
      [deposito ? "devolucion" : "retiro"]: `${textoFecha(i.fecha)}, ${textoFranja(franja)}`,
      que_decir: deposito
        ? `Confirmale que lo anotaste y que el equipo se lo confirma por acá. Recordale que lo traiga desarmado al depósito (${DEPOSITO.texto}), con su vehículo y gente para descargarlo, y que hasta que lo devuelva el alquiler sigue corriendo.`
        : `Confirmale que lo anotaste y que el equipo se lo confirma por acá. Recordale que el andamio tiene que estar desarmado y que tiene que haber gente para subirlo al camión (por el seguro, los choferes no pueden entrar), y que hasta que se retire el alquiler sigue corriendo.${franja.tipo === "hora" ? " La franja de una hora tiene un recargo por costos operativos (no digas cuánto)." : ""}`,
    }),
  };
}

// ── pedir_tecnico ──────────────────────────────────────────────────────────────────────

async function pedirTecnico(i: z.infer<typeof esquemaTecnico>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  if (i.disponibilidad) ficha.visita = i.disponibilidad;
  const reclamo = reclamarDatos(ficha, { conDireccion: true, conInicio: true });
  if (reclamo.length) return { contenido: json({ estado: "faltan_datos", preguntar: reclamo, que_hacer: QUE_HACER_RECLAMO }) };
  const asignacion = await servicios.asignar(ficha);
  // Para la tarjeta del equipo (nunca para el modelo): por qué una bandeja con los datos
  // completos no salió como fácil (JS, 16/10: «a nombre de Joaquín» la marcaba sin que se viera).
  let porQueNoFacil: string[] | null = null;
  if (ficha.trabajo === "bandeja" && !faltantesBandeja(ficha).length) {
    try {
      porQueNoFacil = esFacil(ficha, await servicios.contextoFacil(ficha)).enContra.map((m) => m.texto);
    } catch {
      porQueNoFacil = null;
    }
  }
  const { numero } = await servicios.registrarPendiente({
    tipo: "tecnico",
    carril: "tecnico",
    resumen: i.resumen,
    montoPropuesto: null,
    payload: { motivo: i.motivo, resumen: i.resumen, disponibilidad: i.disponibilidad ?? null, asignacion, porQueNoFacil, ficha: { ...ficha, mensajesCliente: undefined } },
  });
  // Al modelo, sólo «pendiente»: el nombre lo manda el servidor cuando alguien confirma (§5).
  return {
    contenido: json({
      estado: "pendiente",
      que_decir: "Decile que ya se lo pasás al equipo y que le escriben por este mismo chat (fuera de horario, cuándo). Sin nombres, sin fechas.",
    }),
    efecto: { estado: "espera_ok", motivo: `asignación pendiente #${numero}` },
  };
}

// ── derivar_a_persona ──────────────────────────────────────────────────────────────────

async function derivarAPersona(i: z.infer<typeof esquemaDerivar>, { ficha }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const seguridad = i.motivo === "seguridad_obra";
  // Desprendimiento: urgente para el equipo, pero sin el texto de guardia (es un pedido, no una
  // obra de ABA con riesgo) y Sofía sigue hablando.
  const urgente = seguridad || i.motivo === "desprendimiento";
  // Una charla de gama alta lo dice en el motivo, elija el modelo el que elija (salvo los urgentes).
  const gamaAlta = ficha.segmento === "gama_alta" && !urgente && i.motivo !== "gama_alta";
  const motivo = gamaAlta ? `Gama alta · ${MOTIVOS_DERIVACION[i.motivo]}` : MOTIVOS_DERIVACION[i.motivo];
  return {
    contenido: seguridad
      ? json({ estado: "derivada", urgente: true, que_decir: "El sistema ya le mandó al cliente el texto de seguridad. No escribas nada más: respondé [nada]." })
      : i.motivo === "oferta_competencia"
        ? json({ estado: "derivada", que_decir: "Decile en una línea que se la pasás a la dirección comercial para que la compare y que le escriben por acá. Sin nombres ni plazos." })
        : json({ estado: "derivada", que_decir: "Decile en una línea que se lo pasás al equipo y que le escriben por acá (fuera de horario, cuándo). Sin nombres ni plazos." }),
    efecto: {
      estado: "derivada",
      motivo,
      resumen: i.resumen,
      urgente,
      textoFijo: seguridad ? "seguridad" : null,
      silenciar: seguridad,
    },
  };
}

// ── mostrar_referencia ─────────────────────────────────────────────────────────────────

const esquemaReferencia = z.object({
  tipo: z.enum(TIPOS_REFERENCIA).describe("bandeja: bandeja de protección peatonal; fachada: andamio de fachada con media sombra (ya muestra la bandeja abajo); torre: torre de andamio que armamos nosotros."),
}).strict();

/** El mismo NADA de prompt.ts (que importa este archivo): con eso no sale ningún texto. */
export const NADA_REFERENCIA = "[nada]";

async function mostrarReferencia(i: z.infer<typeof esquemaReferencia>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  // JS: nunca en el alquiler simple (el andamio que arma el cliente es otro, aunque pida «una torre»).
  if (ficha.trabajo === "alquiler_simple" || ficha.alquiler) {
    return { contenido: json({ estado: "no_corresponde", que_decir: "En el alquiler simple no se manda imagen de referencia: seguí sin mencionarla." }) };
  }
  let r: ResultadoReferencia;
  try {
    r = await servicios.mandarReferencia(i.tipo, ficha.trato ?? null);
  } catch (e) {
    console.error("[sofia] imagen de referencia", e);
    return { contenido: json({ estado: "no_se_pudo", que_decir: "No salió la imagen: seguí con la charla sin mencionarla." }) };
  }
  if (r === "ya_enviada") return { contenido: json({ estado: "ya_enviada", que_decir: "Ya se la mandaste en esta charla: no la vuelvas a mencionar." }) };
  if (r === "sin_imagen") return { contenido: json({ estado: "sin_imagen", que_decir: "No hay imagen de ese tipo: seguí sin mencionarla." }) };
  if (r === "charla_tomada") return { contenido: json({ estado: "charla_tomada", que_decir: "No salió: la charla ya la tiene una persona." }) };
  return {
    contenido: json({
      estado: "enviada",
      epigrafe: epigrafeReferencia(i.tipo, ficha.trato ?? null),
      que_decir: `El cliente ya recibió la imagen con ese epígrafe, que le pregunta si es algo así lo que necesita. No repitas la pregunta ni describas la imagen: esperá su respuesta. Si no tenés nada más que decirle, escribí exactamente ${NADA_REFERENCIA}; si tenés que contestarle algo que preguntó, hacelo breve. Si después dice que no es eso, preguntá qué necesita y corregí el trabajo con anotar_ficha.`,
    }),
  };
}

// ── mostrar_fachada (JS, 08/12) ─────────────────────────────────────────────────────────

const esquemaFachada = z.object({}).strict();

/** Lo que Tomás hace con la planta baja que se ve en la foto. */
function queHacerConLaPlantaBaja(p: PlantaBaja, trabajo: FichaSofia["trabajo"], alturaPuesta: boolean): string {
  if (trabajo !== "bandeja") {
    return "Usala para confirmar el edificio y, si hace falta, la altura (cuántos pisos tiene). En el resumen para el equipo poné lo que se ve.";
  }
  if (p === "normal") {
    return alturaPuesta
      ? "Por la foto, la planta baja es de altura normal: la bandeja va a la altura estándar (quedó anotada). No le preguntes la altura."
      : "Por la foto, la planta baja es de altura normal. No le preguntes la altura.";
  }
  if (p === "doble") {
    return `Por la foto, la planta baja es de doble altura: la bandeja va más alta${alturaPuesta ? " (quedó anotada como de doble altura)" : ""}. En tu próximo mensaje decíselo en una frase, sin tecnicismos, para que lo confirme («Por la foto, la planta baja es alta, de doble altura, así que la bandeja va más arriba de lo común»). Si dice que no, anotá altura_bandeja 3.`;
  }
  return "En la foto no se distingue la planta baja. Preguntale una vez, en una frase, si la planta baja es de altura normal o es alta, de doble altura (si el primer balcón está bastante más arriba de lo común), y anotá altura_bandeja 3 o 6. Si no sabe, la estándar (3).";
}

async function mostrarFachada(_i: z.infer<typeof esquemaFachada>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  if (ficha.trabajo !== "bandeja" && ficha.trabajo !== "fachada") {
    return { contenido: json({ estado: "no_corresponde", que_hacer: "La foto de la fachada es para la bandeja de protección y el andamio de fachada: seguí sin mencionarla." }) };
  }
  const l = ficha.lote;
  if (!ficha.direccion || !l || l.fuente !== "catastro" || !l.smp || l.direccionConsultada.trim() !== ficha.direccion.trim()) {
    return { contenido: json({ estado: "falta_verificar", que_hacer: "Primero verificá la dirección con verificar_direccion. Fuera de Capital no hay foto: si hace falta confirmar el frente o la altura, pedile al cliente una foto del frente." }) };
  }
  // Ya hay una lectura de esta parcela: no se vuelve a mandar ni a leer.
  const previa = fotoVigente(ficha);
  if (previa) {
    const altura = ficha.trabajo === "bandeja" && ficha.alturaBandeja === null ? ` ${queHacerConLaPlantaBaja(previa.plantaBaja, ficha.trabajo, false)}` : "";
    return { contenido: json({ estado: "ya_enviada", planta_baja: previa.plantaBaja, lo_que_se_ve: previa.detalle, que_hacer: `Ya se la mandaste en esta charla: no la vuelvas a mencionar.${altura}` }) };
  }
  if (!servicios.mandarFotoFachada) return { contenido: json({ estado: "no_se_pudo", que_hacer: "Seguí sin mencionarla." }) };
  let r: ResultadoFotoFachada;
  try {
    r = await servicios.mandarFotoFachada({ smp: l.smp, pisos: l.pisos }, ficha.trato ?? null);
  } catch (e) {
    console.error("[sofia] foto de la fachada", e);
    return { contenido: json({ estado: "no_se_pudo", que_hacer: "No salió la foto: seguí sin mencionarla. Si la altura de la bandeja no está clara, preguntale si la planta baja es de altura normal o de doble altura." }) };
  }
  if (r.estado === "ya_enviada") {
    const altura = ficha.trabajo === "bandeja" && ficha.alturaBandeja === null ? " Preguntale una vez si la planta baja es de altura normal o alta, de doble altura, y anotá altura_bandeja 3 o 6." : "";
    return { contenido: json({ estado: "ya_enviada", que_hacer: `Ya se la mandaste en esta charla: no la vuelvas a mencionar.${altura}` }) };
  }
  if (r.estado === "charla_tomada") return { contenido: json({ estado: "charla_tomada", que_hacer: "No salió: la charla ya la tiene una persona." }) };
  if (r.estado === "sin_foto") {
    return { contenido: json({ estado: "sin_foto", que_hacer: "No hay foto de esa cuadra: seguí sin mencionarla. Si la altura de la bandeja no está clara, preguntale si la planta baja es de altura normal o de doble altura." }) };
  }

  // La altura de la bandeja sale de la foto si todavía no la dijo nadie; con doble altura, también
  // si estaba en 3 (era la estándar por defecto: revisión 08/12). El cliente la puede corregir.
  const deLaFoto = alturaDeLectura(r.plantaBaja);
  const alturaPuesta = ficha.trabajo === "bandeja" && deLaFoto !== null && (ficha.alturaBandeja === null || (deLaFoto === 6 && ficha.alturaBandeja === 3));
  if (alturaPuesta) ficha.alturaBandeja = deLaFoto;
  ficha.fachada = { smp: l.smp, fecha: r.fecha, plantaBaja: r.plantaBaja, detalle: r.detalle, at: new Date().toISOString(), alturaDeLaFoto: alturaPuesta, coincide: null };
  return {
    contenido: json({
      estado: "enviada",
      que_vio_el_cliente: r.marcada
        ? "Una foto de Google del edificio con el frente marcado en naranja, con el epígrafe «Es este el edificio? Te lo marqué en naranja»."
        : "Una foto de Google de la cuadra (sin marcar), con el epígrafe «Es este el edificio?».",
      planta_baja: r.plantaBaja,
      lo_que_se_ve: r.detalle,
      que_hacer: `${queHacerConLaPlantaBaja(r.plantaBaja, ficha.trabajo, alturaPuesta)} No repitas la pregunta del epígrafe ni describas la foto. Si en el mismo mensaje tenés que preguntar otra cosa (si la bandeja va por todo el frente), hacelo breve. Cuando conteste si es ese edificio, anotá fachada_coincide. Si no tenés nada que decir, escribí exactamente ${NADA_REFERENCIA}.`,
    }),
  };
}

// ── La lista ───────────────────────────────────────────────────────────────────────────

// ── anotar_postulante (JS, 17/12) ───────────────────────────────────────────────────────

const textoCorto = (max: number) => z.string().trim().min(1).max(max);

const esquemaPostulante = z.object({
  nombre: textoCorto(120).optional().describe("Nombre y apellido, como lo dijo."),
  puestos: z.array(z.enum(LISTA_PUESTOS)).min(1).max(4).optional().describe(
    "Todos los puestos para los que se postula (reemplaza lo anterior: si corrige, pasá la lista nueva entera). ayudante: carga, descarga y tareas básicas; medio_oficial y oficial: de andamios; capataz; chofer: de vehículos de carga; herrero: herrero o soldador; deposito; otro: otro oficio (decilo en notas).",
  ),
  experiencia: textoCorto(1200).optional().describe("En qué empresas trabajó, cuánto tiempo y qué hacía (si armó andamios, de qué tipo: tubular, multidireccional, fachadas, bandejas, en altura). Si ya había contado algo, pasá todo junto."),
  ieric: z.enum(["si", "no", "vencida"]).optional().describe("La tarjeta IERIC: si (vigente), no (no tiene) o vencida."),
  localidad: textoCorto(120).optional().describe("En qué localidad o partido vive (no la dirección)."),
  trabaja_actualmente: z.boolean().optional(),
  disponibilidad: textoCorto(160).optional().describe("Desde cuándo podría arrancar, como lo dijo («ya», «en 15 días», «a partir de enero»)."),
  registro: textoCorto(200).optional().describe("Choferes: qué registro tiene y con qué vehículos de carga manejó."),
  soldadura: textoCorto(200).optional().describe("Herreros y soldadores: qué tipo de soldadura hace."),
  referencias: textoCorto(300).optional().describe("Si tiene referencias de trabajos anteriores y cuántas («sí, dos», «no»)."),
  cv: z.enum(["mando", "no_tiene"]).optional().describe("mando: ya mandó el CV (foto o PDF); no_tiene: no tiene o no lo quiere mandar."),
  notas: textoCorto(300).optional().describe("Algo más que sirva a RRHH (lo recomendó alguien, otro oficio, si sólo puede ciertos días). Se suma a lo anterior."),
  no_quiso_contestar: z.array(z.enum(PREGUNTAS)).max(10).optional().describe("Lo que no quiso o no supo contestar: no se lo vuelvas a preguntar."),
  termino: z.boolean().optional().describe("true si no quiere contestar más o la charla no da para seguir preguntando: se guarda lo que haya."),
}).strict();

async function anotarPostulante(i: z.infer<typeof esquemaPostulante>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const p = ficha.postulante ?? postulanteVacio();
  if (i.nombre !== undefined) p.nombre = i.nombre;
  // El nombre que ya dio (el sistema le pide el nombre a quien no tiene uno en el perfil).
  if (!p.nombre && ficha.contacto) p.nombre = ficha.contacto;
  if (i.puestos?.length) p.puestos = [...new Set(i.puestos)];
  if (i.experiencia !== undefined) p.experiencia = i.experiencia;
  if (i.ieric !== undefined) p.ieric = i.ieric;
  if (i.localidad !== undefined) p.localidad = i.localidad;
  if (i.trabaja_actualmente !== undefined) p.trabajaActualmente = i.trabaja_actualmente;
  if (i.disponibilidad !== undefined) p.disponibilidad = i.disponibilidad;
  if (i.registro !== undefined) p.registro = i.registro;
  if (i.soldadura !== undefined) p.soldadura = i.soldadura;
  if (i.referencias !== undefined) p.referencias = i.referencias;
  if (i.cv !== undefined) p.cv = i.cv;
  if (i.no_quiso_contestar?.length) p.salteadas = [...new Set([...(p.salteadas ?? []), ...i.no_quiso_contestar])];
  if (i.notas !== undefined && !p.notas?.includes(i.notas)) p.notas = p.notas ? `${p.notas} · ${i.notas}` : i.notas;
  ficha.postulante = p;
  // En la bandeja se ve como «Busca trabajo · Oficial de andamios», no como un pedido. Si la charla
  // ya tenía un pedido, no se pisa (revisión 17/12).
  if (!ficha.tarea || ficha.tarea.startsWith("Busca trabajo")) {
    ficha.tarea = tareaPostulante(p);
    // «Layher» o «multidireccional» en lo que contó no lo hacen un cliente de gama alta (17/12).
    if (!ficha.trabajo) ficha.segmento = null;
  }
  if (!ficha.nombre && p.nombre) ficha.nombre = p.nombre;

  const faltan = faltantesPostulante(p);
  const ahora = (servicios.ahora?.() ?? new Date()).toISOString();
  if (!p.completoAt && (faltan.length === 0 || i.termino === true)) p.completoAt = ahora;
  // El aviso a RRHH sale una vez, cuando la fila terminada quedó guardada. Si guardar falla, queda
  // en la ficha y se reintenta (todo, aviso incluido) en el próximo anotar_postulante.
  const avisar = !!p.completoAt && !p.avisadoAt;
  if (servicios.guardarPostulante) {
    try {
      await servicios.guardarPostulante(p, avisar);
      if (avisar) p.avisadoAt = ahora;
    } catch (e) {
      console.error("[tomas] guardar postulante", e);
    }
  }

  // Sólo datos, sin instrucciones que el modelo pueda repetir (17/12: le mandó al postulante «Ya lo
  // guardé así en su ficha… Ahora le pregunto, una sola vez…»). El cómo está en el prompt.
  if (p.completoAt) {
    return {
      contenido: json({
        estado: "listo",
        cierre: "agradecerle; ahora no hay búsquedas abiertas, pero sus datos quedan para el responsable de personal; si se abre algo para su puesto, lo contactan por acá",
      }),
    };
  }
  return { contenido: json({ estado: "faltan_datos", preguntar_ahora: faltan.slice(0, 2), despues: faltan.slice(2) }) };
}

// ── empezar_otro_pedido (JS, 29/12) ─────────────────────────────────────────────────────

const PREGUNTAR_DE_NUEVO = "todo lo del pedido nuevo, como en una charla nueva: qué necesita y para qué, dónde, medidas o altura, para cuándo y cuánto tiempo, y a nombre de quién va (puede ser otro que el anterior)";
const NO_PREGUNTAR = "cómo se llama quien escribe, el trato, el DNI ni cómo nos conoció; el mail, sólo confirmalo";

const esquemaOtroPedido = z.object({
  que_pide: texto(200).describe("El pedido nuevo en pocas palabras, como lo contó el cliente («3 cuerpos de andamio con ruedas para pintar un techo de 6 m»)."),
}).strict();

async function empezarOtroPedido(i: z.infer<typeof esquemaOtroPedido>, { ficha, servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  // Un alquiler aceptado sigue abierto (los documentos, la entrega, el retiro): no se pisa.
  if (ficha.alquiler?.aceptado) {
    return {
      contenido: json({
        estado: "alquiler_en_curso",
        que_hacer: "Tiene un alquiler en curso en esta charla: el pedido nuevo lo arma el equipo. Derivá con pregunta_presupuesto y poné el pedido nuevo en el resumen.",
      }),
    };
  }
  // El pedido nuevo empieza con el primer mensaje de esta tanda (un milisegundo antes: lo de
  // después se lee con «>»), y lo que escribió queda en su ficha.
  const t = servicios.tanda;
  const desde = t ? new Date(Date.parse(t.desde) - 1).toISOString() : (servicios.ahora?.() ?? new Date()).toISOString();
  const anterior = archivarPedido(ficha, desde);
  ficha.tarea = i.que_pide;
  for (const x of t?.textos ?? []) {
    ficha.mensajesCliente.push(x);
    if (palabraGamaAlta(x)) ficha.segmento = "gama_alta";
  }
  if (!anterior) {
    return { contenido: json({ estado: "listo", pedido_anterior: "lo cotizó el equipo (lo ves en la charla)", preguntar_de_nuevo: PREGUNTAR_DE_NUEVO, no_preguntar: NO_PREGUNTAR }) };
  }
  // Sólo datos: el cómo está en el prompt («Si pide presupuesto para otra obra»).
  return {
    contenido: json({
      estado: "listo",
      pedido_anterior: describirAnterior(anterior),
      preguntar_de_nuevo: PREGUNTAR_DE_NUEVO,
      no_preguntar: NO_PREGUNTAR,
    }),
  };
}

// ── agendar_seguimiento (JS, 08/12) ─────────────────────────────────────────────────────

const esquemaAgendar = z.object({
  resultado: z.enum(RESULTADOS_RESPUESTA_SEGUIMIENTO).describe(
    "lo_esta_viendo: la está viendo, la tiene que consultar o junta otros presupuestos. pidio_tiempo: dio una fecha o un momento («a fin de mes», «arrancamos en marzo», «después de las fiestas»). eligio_a_otro: contrató a otro o se lo adjudicaron a otro (si sólo dijo que consiguió más barato o que va con otro, primero preguntale si estamos a tiempo: ver «Seguimiento de propuestas»). no_sigue: la obra no se hace o no tiene presupuesto.",
  ),
  cuando: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().describe("YYYY-MM-DD del próximo seguimiento, según lo que dijo (ver «Seguimiento de propuestas»). null si eligió a otro o no sigue."),
  lo_que_dijo: texto(300).describe("Lo que dijo el cliente, en una frase, con sus palabras si se puede: va a la nota de Odoo."),
  competidor: z.string().max(120).nullable().optional().describe("Sólo con eligio_a_otro: la empresa que eligió, como la dijo el cliente. null si no la dijo."),
  motivo: z.enum(MOTIVOS_PERDIDA).nullable().optional().describe("Con eligio_a_otro, qué pesó: precio (le salió más barato o no le cerró el precio), tiempos (el otro podía antes o llegamos tarde), otro (otra razón que dijo; ponela en lo_que_dijo) o no_dijo. Con no_sigue, sólo sin_andamios: lo resolvió de otra forma, sin nuestros andamios o con algo más chico (escaleras, andamios comunes, en un día); si la obra no se hace o se posterga, null."),
}).strict();

async function agendarSeguimiento(i: z.infer<typeof esquemaAgendar>, { servicios }: ContextoHerramienta): Promise<ResultadoHerramienta> {
  if (!servicios.agendarSeguimiento) return { contenido: "No se puede agendar desde acá.", esError: true };
  const cierra = i.resultado === "eligio_a_otro" || i.resultado === "no_sigue";
  let fecha: string | null = null;
  if (!cierra) {
    fecha = fechaParaAgendar(i.cuando, servicios.hoy, new Set(await servicios.feriados()));
    if (!fecha) return { contenido: `La fecha tiene que ser entre pasado mañana y dentro de seis meses (hoy es ${servicios.hoy}). Elegí otra según lo que dijo el cliente.`, esError: true };
  }
  const competidor = i.resultado === "eligio_a_otro" ? i.competidor?.trim() || null : null;
  const motivo = i.resultado === "eligio_a_otro" ? (i.motivo === "sin_andamios" ? "otro" : i.motivo ?? null) : i.resultado === "no_sigue" && i.motivo === "sin_andamios" ? "sin_andamios" : null;
  const r = await servicios.agendarSeguimiento({ resultado: i.resultado, fecha, loQueDijo: i.lo_que_dijo, competidor, motivo });
  if (!r.ok) return { contenido: r.motivo };
  const cuales = r.propuestas.length ? ` (${r.propuestas.join(", ")})` : "";
  if (r.actualizada) {
    return { contenido: `Listo${cuales}: quedó anotado con quién lo hicieron y por qué. Agradecele en una línea y no preguntes nada más.` };
  }
  if (i.resultado === "no_sigue") {
    return { contenido: `Listo${cuales}: quedó como perdida en Odoo (${motivo === "sin_andamios" ? "lo resolvió sin nuestros andamios" : "la obra no se hace"}). Agradecele con calidez y dejale la puerta abierta. No preguntes por qué ni insistas.` };
  }
  if (cierra && competidor && motivo && motivo !== "no_dijo") {
    return { contenido: `Listo${cuales}: quedó como perdida en Odoo, con la empresa y el motivo. Agradecele con calidez, dejale la puerta abierta y no preguntes nada más.` };
  }
  if (cierra) {
    return { contenido: `Listo${cuales}: quedó como perdida en Odoo. En el mismo mensaje en que le agradecés y le dejás la puerta abierta, preguntale UNA sola vez, sin presionar, ${competidor ? "qué fue lo que más pesó (precio, tiempos, otra cosa)" : "con qué empresa lo hicieron y qué fue lo que más pesó (precio, tiempos, otra cosa)"}, aclarando que nos sirve para mejorar. Si contesta, volvé a usar agendar_seguimiento con eligio_a_otro, competidor y motivo. Si no contesta o lo esquiva, no insistas.` };
  }
  return { contenido: `Listo${cuales}: el próximo seguimiento quedó para el ${diaDeLaSemana(fecha!)} ${fecha!.slice(8, 10)}/${fecha!.slice(5, 7)}. Si viene al caso, decíselo con naturalidad («te escribo la semana que viene»), sin prometer nada más.` };
}

const DIAS_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
function diaDeLaSemana(f: string): string {
  return DIAS_SEMANA[new Date(`${f}T12:00:00Z`).getUTCDay()];
}

const HERRAMIENTAS: Def[] = [
  {
    nombre: "anotar_ficha",
    descripcion: "Anota en la ficha de ESTA charla lo que dijo el cliente. Usala cada vez que el cliente da un dato. Lo verificado (CABA, el catastro, el CUIT) no se anota acá: lo ponen las otras herramientas.",
    esquema: esquemaFicha,
    ejecutar: anotarFicha as Def["ejecutar"],
  },
  {
    nombre: "validar_cuit",
    descripcion: "Valida el dígito verificador de un CUIT o CUIL. No dice si ya es cliente ni de quién es.",
    esquema: esquemaCuit,
    ejecutar: validarCuitHerr as Def["ejecutar"],
  },
  {
    nombre: "verificar_direccion",
    descripcion: "Verifica la dirección de la obra (USIG y catastro de la Ciudad): si es CABA, cuánto mide el frente de la parcela y si es esquina. La anota en la ficha. Sólo para bandeja de protección, andamio de fachada o algo que se arma sobre la vereda (sobre_la_vereda): para lo demás, la dirección va con anotar_ficha.",
    esquema: esquemaDireccion,
    ejecutar: verificarDireccion as Def["ejecutar"],
  },
  {
    nombre: "preparar_cotizacion_facil",
    descripcion: "Con la ficha completa de una bandeja, decide con reglas del servidor si es una bandeja fácil y, si lo es, deja la cotización PENDIENTE para que la revise el equipo. Devuelve sólo «pendiente» (con su número), «faltan datos» o «no es fácil». Nunca devuelve montos.",
    esquema: esquemaNada,
    ejecutar: prepararCotizacionFacil as Def["ejecutar"],
  },
  {
    nombre: "cotizar_alquiler_simple",
    descripcion: "Alquiler simple (andamio sin montaje que arma el cliente: módulos, baranda, tablones, ruedas o tornillones). Anota lo que te dijo (se suma en cada llamada: pasá sólo lo nuevo), busca el flete por la dirección (sólo Capital) o anota que lo retira en el depósito, y arma con las reglas del servidor el andamio que le sirve. Devuelve qué falta preguntar, qué tenés que confirmar con el cliente, «enviado» (el sistema ya le mandó el presupuesto, justo antes de tu respuesta), «pendiente» (lo aprueba el equipo y lo manda el sistema) o «no es fácil» con qué hacer. Nunca devuelve montos.",
    esquema: esquemaAlquiler,
    ejecutar: cotizarAlquiler as Def["ejecutar"],
  },
  {
    nombre: "preparar_pedido_simple",
    descripcion: "Deja PENDIENTE un pedido de alquiler de material sin montaje para que una persona ponga el precio: lo que no entra en las reglas de cotizar_alquiler_simple (cuando te dice que lo cotiza un vendedor), una cantidad razonable de piezas sueltas que no son un andamio armado (pocas piezas sueltas no se alquilan: ver el prompt) o una escalera. El retiro en el depósito y los módulos que suma a su propio andamio los cotiza cotizar_alquiler_simple. Si el cliente no sabe qué piezas necesita, sabe_piezas en false: lo calcula el equipo.",
    esquema: esquemaSimple,
    ejecutar: prepararPedidoSimple as Def["ejecutar"],
  },
  {
    nombre: "pedir_tecnico",
    descripcion: "Para trabajos que no son fáciles (fachadas, esquinas, fuera de CABA, obras grandes, escaleras): el servidor propone a quién va y deja la asignación PENDIENTE del botón de una persona. Devuelve sólo «pendiente». El motivo «visita» es sólo si el cliente pidió que alguien vaya a ver: si hace falta una visita, la decide el equipo.",
    esquema: esquemaTecnico,
    ejecutar: pedirTecnico as Def["ejecutar"],
  },
  {
    nombre: "cliente_acepta_alquiler",
    descripcion: "Cuando el presupuesto de alquiler simple YA le llegó y el cliente dice que sí: anota la aceptación con el día y la franja de entrega, o en que pasa a retirarlo por el depósito (los valida), avisa al equipo y te dice cómo pedirle los documentos.",
    esquema: esquemaAceptar,
    ejecutar: clienteAceptaAlquiler as Def["ejecutar"],
  },
  {
    nombre: "revisar_documentos",
    descripcion: "Qué documentos del alquiler (DNI de frente y de dorso, servicios a su nombre) ya llegaron y cuáles faltan. Las fotos las revisa el sistema; vos no las ves. Si el cliente dice que tiene un solo servicio a su nombre, solo_tiene_un_servicio en true.",
    esquema: esquemaDocumentos,
    ejecutar: revisarDocumentos as Def["ejecutar"],
  },
  {
    nombre: "pedir_retiro",
    descripcion: "El cliente avisa que terminó un alquiler sin montaje: que retiremos el andamio, o que lo devuelve en el depósito si lo retiró él. Valida el día y la franja (24 h de anticipación, nunca el mismo día, ni domingos ni feriados; el retiro, sábados de 8 a 12; el depósito, de lunes a viernes de 10 a 12 o de 13 a 16), lo anota y avisa al equipo.",
    esquema: esquemaRetiro,
    ejecutar: pedirRetiro as Def["ejecutar"],
  },
  {
    nombre: "empezar_otro_pedido",
    descripcion: "Cuando el cliente, que ya tiene un pedido en esta charla (un presupuesto que le mandamos o que está armando el equipo), pide presupuesto para OTRO trabajo u otra obra. Guarda el pedido anterior y deja la ficha lista para el nuevo: después preguntá todo lo del pedido nuevo. Un cambio al mismo pedido (más metros, otra fecha, sumar algo) no es otro pedido: no la uses. Usala antes de anotar nada del pedido nuevo.",
    esquema: esquemaOtroPedido,
    ejecutar: empezarOtroPedido as Def["ejecutar"],
  },
  {
    nombre: "agendar_seguimiento",
    descripcion: "Sólo cuando el cliente contesta el seguimiento de una propuesta que ya le mandamos: registra en Odoo lo que dijo y cuándo volver a escribirle (ver «Seguimiento de propuestas»), o que eligió a otro o no sigue (la marca perdida). Si eligió a otro y después cuenta con qué empresa o por qué, usala otra vez con eligio_a_otro, competidor y motivo. Si quiere avanzar o pregunta por montos o condiciones, no la uses: derivá.",
    esquema: esquemaAgendar,
    ejecutar: agendarSeguimiento as Def["ejecutar"],
  },
  {
    nombre: "anotar_postulante",
    descripcion: "Sólo si escribe buscando trabajo o para dejar un CV (ver «Si busca trabajo»): anota en su ficha de postulante lo que contestó (pasá sólo lo nuevo) y lo guarda para RRHH. Devuelve qué falta preguntar, o «listo» cuando ya está todo (o con termino en true, si no quiere seguir). Nunca lo uses con un cliente.",
    esquema: esquemaPostulante,
    ejecutar: anotarPostulante as Def["ejecutar"],
  },
  {
    nombre: "derivar_a_persona",
    descripcion: "Pasa la charla a una persona del equipo, con un motivo de la lista y un resumen. Después de esto no seguís atendiendo la charla.",
    esquema: esquemaDerivar,
    ejecutar: derivarAPersona as Def["ejecutar"],
  },
  {
    nombre: "mostrar_referencia",
    descripcion: "Le manda al cliente una imagen de referencia de lo que hacemos (bandeja de protección peatonal, andamio de fachada o torre de andamio), con un epígrafe, para confirmar que es lo que necesita. Una vez por tipo y por charla: si ya salió, no la repite.",
    esquema: esquemaReferencia,
    ejecutar: mostrarReferencia as Def["ejecutar"],
  },
  {
    nombre: "mostrar_fachada",
    descripcion: "Le manda al cliente la foto de Google (Street View) del edificio de la obra, con el frente marcado en naranja, para que confirme que es ese; y te dice cómo se ve la planta baja (normal o de doble altura). Sólo para bandeja de protección y andamio de fachada en Capital, después de verificar_direccion. Una vez por dirección.",
    esquema: esquemaFachada,
    ejecutar: mostrarFachada as Def["ejecutar"],
  },
];

const POR_NOMBRE = new Map(HERRAMIENTAS.map((h) => [h.nombre, h]));
export const NOMBRES_HERRAMIENTAS = HERRAMIENTAS.map((h) => h.nombre);

let definiciones: Anthropic.Beta.BetaToolUnion[] | null = null;

/** Las definiciones para la API, en un orden fijo (cambiarlas hace perder el caché una vez). */
export function definicionesSofia(): Anthropic.Beta.BetaToolUnion[] {
  if (definiciones) return definiciones;
  definiciones = HERRAMIENTAS.map((h) => {
    const esquema = z.toJSONSchema(h.esquema, { io: "input" }) as Record<string, unknown>;
    delete esquema.$schema;
    return { name: h.nombre, description: h.descripcion, input_schema: esquema as Anthropic.Beta.BetaTool.InputSchema };
  });
  return definiciones;
}

export async function ejecutarHerramientaSofia(nombre: string, input: unknown, ctx: ContextoHerramienta): Promise<ResultadoHerramienta> {
  const h = POR_NOMBRE.get(nombre);
  if (!h) return { contenido: `No existe la herramienta «${nombre}».`, esError: true };
  const p = h.esquema.safeParse(input ?? {});
  if (!p.success) {
    const detalle = p.error.issues.map((x) => `${x.path.join(".") || "(entrada)"}: ${x.message}`).join("; ");
    return { contenido: `Entrada inválida: ${detalle}`, esError: true };
  }
  try {
    return await h.ejecutar(p.data as never, ctx);
  } catch (e) {
    return { contenido: `Falló: ${e instanceof Error ? e.message : String(e)}`, esError: true };
  }
}
