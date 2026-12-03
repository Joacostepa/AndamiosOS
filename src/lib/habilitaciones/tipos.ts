// Tipos del módulo Habilitaciones — compartidos entre servidor y cliente.
//
// Ver docs/habilitaciones/modulo.md. Lo importante para leer este archivo:
// el ESTADO de la habilitación vive en Odoo y la GESTIÓN en Supabase.

/** Estados de un requisito. `observado` es el que hoy no existe en ningún lado. */
export type EstadoRequisito = "pendiente" | "enviado" | "observado" | "aprobado";

/** Los 4 valores escribibles de x_hab_estado en Odoo. */
import type { TrabajoOt } from "@/lib/tablero/tipos";
import type { GrupoRequisito } from "./grupos";
export type { TrabajoOt };

export type HabEstado = "pendiente" | "en_curso" | "habilitada" | "no_aplica";

/** x_hab_etapa: COMPUTADO en Odoo, readonly. La app nunca lo escribe. */
export type HabEtapa = "a" | "b" | "c" | "d" | "e" | "f";

/** x_hab_alerta: COMPUTADO en Odoo, readonly. */
export type HabAlerta = "ok" | "proxima" | "critica" | "atrasada" | "vencida";

/**
 * x_hab_semaforo: COMPUTADO en Odoo, readonly.
 *
 * SIN GRIS: una obra está habilitada o no lo está. El gris significaba "no aplica" y se
 * leía como "sin datos", que es otra cosa — una obra que no necesita tramitar nada no
 * tiene nada que la frene, así que va en verde.
 */
export type HabSemaforo = "rojo" | "amarillo" | "verde" | "vencida";

export type ModalidadPermiso = "sin_permiso" | "con_expediente" | "esperar_permiso";
export type TramiteEstado = "no_presentado" | "presentado" | "emitido";

// `requisitos` y `habilitacion` existen desde el 09/10 (migración 20261009000001). Antes
// agregar o borrar un requisito no dejaba rastro, y habilitar o revertir se guardaba como
// "Aprobación", mezclado con las aprobaciones de cada papel.
export type TipoGestion =
  | "triage" | "consulta" | "reclamo" | "envio" | "aprobacion"
  | "observacion" | "permiso" | "renovacion" | "excepcion" | "posposicion"
  | "requisitos" | "habilitacion" | "logistica";

/**
 * Las etapas dicen QUÉ PASÓ, no de quién es la pelota.
 *
 * Hasta el 09/10 decían de quién era ("Del cliente — tiene que validar lo que le
 * mandamos"), y la etapa no alcanza para saberlo: la `c` sólo dice que salió AL MENOS UN
 * papel, y ahí hay obras con todo aprobado esperando que las habilitemos y obras con la
 * mitad sin mandar. De quién es la pelota lo dice ahora `esperaDe`, que mira los
 * requisitos.
 */
export const ETAPA_LABEL: Record<HabEtapa, string> = {
  a: "En la cola, sin papeles mandados",
  b: "Se le consultó al cliente qué pide",
  c: "Se mandaron papeles",
  d: "Habilitada",
  e: "Vencida — hay que renovar",
  f: "No aplica",
};

// LEÍDAS COMO RESPUESTA A "¿con qué se arma?". El campo dejó de ser una lista suelta:
// ahora es la segunda pregunta, y sólo aparece cuando la orden lleva gestoría de
// implantación. Los valores son los mismos de siempre — lo que cambió es el encuadre.
export const MODALIDAD_LABEL: Record<ModalidadPermiso, string> = {
  esperar_permiso: "Se arma con el permiso emitido",
  con_expediente: "Se arma con el número de expediente",
  sin_permiso: "Se arma sin expediente ni permiso",
};

export const TRAMITE_LABEL: Record<TramiteEstado, string> = {
  no_presentado: "No presentado",
  presentado: "Presentado",
  emitido: "Emitido",
};

export const TIPO_GESTION_LABEL: Record<TipoGestion, string> = {
  triage: "Triage",
  consulta: "Consulta",
  reclamo: "Reclamo",
  envio: "Envío",
  aprobacion: "Aprobación",
  observacion: "Observación",
  permiso: "Permiso",
  renovacion: "Renovación",
  excepcion: "Excepción",
  posposicion: "Posposición",
  requisitos: "Requisitos",
  habilitacion: "Habilitación",
  logistica: "Para Logística",
};

/** De quién es el próximo movimiento y desde cuándo. Lo calcula esperaDe (derivacion.ts). */
export type Espera = {
  /** Qué hay que hacer, como dato: decide el botón de la fila y su texto largo. */
  clave: "triar" | "cargar" | "corregir" | "habilitar" | "mandar" | "cliente_pide" | "cliente_revisa";
  pelota: "nuestra" | "cliente";
  /** Qué falta, corto: "mandar Nómina ART", "el cliente revisa 3 de 8". */
  texto: string;
  /** Desde cuándo está así. Null si no hay fecha de dónde sacarlo. */
  desde: string | null;
  dias: number | null;
  /** Pasó el umbral de su situación: se pinta en rojo. */
  rojo: boolean;
};

/** Lo que la app SÍ escribe en Odoo. Los otros cuatro x_hab_* son computados. */
export type InputsHabilitacion = {
  hab_estado: HabEstado | null;
  hab_fecha_consulta: string | null;
  hab_fecha_envio: string | null;
  hab_fecha: string | null;
  hab_vencimiento: string | null;
};

export type Requisito = {
  id: string;
  odoo_ot_id: number;
  nombre: string;
  estado: EstadoRequisito;
  fecha_envio: string | null;
  fecha_resolucion: string | null;
  motivo_obs: string | null;
  origen: "paquete" | "manual";
  orden: number;
  /** Operarios / Empresa / Vehículos. null = el que sugiere el nombre (grupos.ts). */
  grupo?: GrupoRequisito | null;
  adjuntos?: AdjuntoRequisito[];
};

export type AdjuntoRequisito = { nombre: string; path: string; tamano: number | null };

export type Nota = {
  id: string;
  odoo_ot_id: number;
  texto: string;
  fijada: boolean;
  autor_id: string | null;
  autor_nombre?: string | null;
  created_at: string;
};

export type Gestion = {
  id: string;
  odoo_ot_id: number;
  tipo: TipoGestion;
  detalle: string | null;
  autor_id: string | null;
  autor_nombre?: string | null;
  created_at: string;
};

export type Paquete = {
  id: string;
  nombre: string;
  requisitos: string[];
  orden: number;
  es_default: boolean;
  activo: boolean;
};

export type EstadoSync = "pendiente" | "sincronizado" | "error" | "huerfana";

/** La fila de `hab_ots`: cabecera local de la habilitación. */
export type HabOt = InputsHabilitacion & {
  odoo_ot_id: number;
  triage: "aplica" | "no_aplica" | null;
  triage_fecha: string | null;
  sync_estado: EstadoSync;
  sync_error: string | null;
  sync_intentos: number;
};

/** Los datos de permiso, que viven en `sale.order`. */
export type Permiso = {
  ventaId: number | null;
  ventaNombre: string | null;
  /**
   * ¿La orden lleva gestoría de implantación (GCBA)? Es lo que ABA cobra, y la primera de
   * las dos preguntas: `modalidad` —con qué se arma— sólo tiene sentido cuando esto es
   * true. null = nadie contestó.
   */
  llevaPermiso: boolean | null;
  modalidad: ModalidadPermiso | null;
  modalidadDefinida: string | null;
  tramite: TramiteEstado | null;
  expedienteNro: string | null;
  expedienteFecha: string | null;
  permisoFecha: string | null;
  /** sale.order.x_studio_tcnico — many2one a hr.employee. A quién se le pide la modalidad. */
  tecnicoId: number | null;
  tecnicoNombre: string | null;
};

/** x_urgencia de la OT. Vacío en Odoo se lee como "baja". */
export type UrgenciaOt = "alta" | "media" | "baja";

/** Una jornada de la OT en el tablero (x_aba_asignacion). */
export type JornadaHab = {
  fecha: string;
  cuadrilla: string | null;
  estado: "tentativa" | "confirmada";
  /** Ya tiene parte cargado: la jornada se ejecutó (o se registró que no). */
  conParte: boolean;
};

/** Una fila de la bandeja. */
export type FilaBandeja = {
  urgencia: UrgenciaOt;
  motivoUrgencia: string | null;
  /** La primera jornada del tablero de hoy en adelante. Null = nada planificado adelante. */
  primeraJornada: string | null;
  /** Hasta cuándo está pospuesta, ya corregida por la planificación. Null = en la cola. */
  pospuestaHasta: string | null;
  pospuestaMotivo: string | null;
  pospuestaPor: string | null;
  /** Qué se arma y qué necesita. Sale de la venta, igual que el permiso. */
  trabajo: TrabajoOt;
  otId: number;
  titulo: string;
  /** Campo propio en Odoo. Null en las OTs viejas: decide `direccionDeObra()`. */
  direccionObra: string | null;
  ventaNombre: string | null;
  tipo: string;
  estadoOt: string;
  fechaProgramada: string | null;
  etapa: HabEtapa | null;
  /** Calculada con el día de hoy (alertaDe), no leída de x_hab_alerta. */
  alerta: HabAlerta | null;
  /** El de Odoo, corregido por el día de hoy (semaforoHoy). */
  semaforo: HabSemaforo | null;
  /** Qué falta y desde cuándo. Null si no está en trámite. Reemplaza a x_hab_dias. */
  espera: Espera | null;
  vencimiento: string | null;
  triage: "aplica" | "no_aplica" | null;
  /** Cuándo alguien la declaró habilitada. Null si no lo está (o si "no aplica"). */
  habilitadaEl: string | null;
  habilitadaMotivo: string | null;
  habilitadaPor: string | null;
  syncEstado: EstadoSync;
  modalidad: ModalidadPermiso | null;
  tramite: TramiteEstado | null;
  expedienteNro: string | null;
  expedienteFecha: string | null;
  tecnicoNombre: string | null;
  requisitos: { total: number; aprobados: number; observados: number };
  /**
   * Cada requisito con su estado, para las acciones de la fila ("Marcar enviado", "Aprobar
   * 3") y para deshacerlas: el aviso sabe qué papeles movió y a dónde volverlos.
   */
  reqs: { id: string; nombre: string; estado: EstadoRequisito }[];
  /** Cuántas veces se le reclamó al cliente. El botón dice "2º reclamo". */
  reclamos: number;
  notasFijadas: string[];
  url: string;
};

/** Los grupos de la bandeja: de quién es la pelota (ver grupoDe en derivacion.ts). */
export type ClaveGrupo =
  | "urgentes" | "nuevas" | "para_hacer" | "cliente" | "permiso" | "por_vencer";

export type GrupoBandeja = {
  clave: ClaveGrupo;
  titulo: string;
  /** La línea gris al lado del título: qué entra y cuándo se pone en rojo. */
  nota: string;
  filas: FilaBandeja[];
  peligro: boolean;
  /** Arranca plegado: no hay nada que hacer hoy, pero tiene que estar a mano. */
  plegado: boolean;
};

export type Bandeja = {
  grupos: GrupoBandeja[];
  total: number;
  desincronizadas: number;
  /**
   * Las marcadas "no aplica". Van APARTE de `grupos` y no suman al total: no están en
   * trámite. Pero tienen que ser alcanzables — el triage por lote resuelve decenas de
   * obras de un clic y un clic de más no puede ser irreversible.
   */
  noAplican: FilaBandeja[];
  /**
   * Las declaradas habilitadas, la más reciente primero. Tampoco suman al total. Existen
   * por lo mismo que `noAplican`: habilitar saca la obra de los grupos, y sin esta lista
   * la única forma de volver sobre un error era acordarse de la dirección y tipear la URL.
   */
  habilitadas: FilaBandeja[];
  /**
   * Las pospuestas, la que vuelve antes primero. Tampoco suman al total: no hay nada que
   * hacer con ellas todavía. Vuelven solas a su grupo (ver vueltaDePospuesta).
   */
  pospuestas: FilaBandeja[];
};

export type FichaHabilitacion = {
  /** Qué se arma y qué necesita. Sale de la venta, igual que el permiso. */
  trabajo: TrabajoOt;
  otId: number;
  titulo: string;
  /** Campo propio en Odoo. Null en las OTs viejas: decide `direccionDeObra()`. */
  direccionObra: string | null;
  tipo: string;
  urgencia: UrgenciaOt;
  motivoUrgencia: string | null;
  /** x_detalle_tecnico de la OT: el mismo "Qué hay que ejecutar" que ve Operaciones. */
  detalleTecnico: string | null;
  /** x_estructura_fecha de la venta: cuándo se confirmó en obra lo que se armó. */
  estructuraConfirmadaEl: string | null;
  /** Las fechas del acuerdo con el cliente, cargadas en la OT. */
  fechas: {
    desde: string | null;
    antesDe: string | null;
    comprometida: string | null;
    /** x_fecha_firmeza: "confirmada" o tentativa. */
    firmeza: string | null;
  };
  /** Las jornadas del tablero, en orden. Vacío = la obra está en la bandeja sin asignar. */
  jornadas: JornadaHab[];
  /** Hasta cuándo está pospuesta, ya corregida por la planificación. Null = en la cola. */
  pospuestaHasta: string | null;
  pospuestaMotivo: string | null;
  pospuestaPor: string | null;
  estadoOt: string;
  fechaProgramada: string | null;
  etapa: HabEtapa | null;
  semaforo: HabSemaforo | null;
  alerta: HabAlerta | null;
  // Las tres fechas con las que la ficha calcula la espera (esperaDe) en pantalla. Se
  // calcula allá y no acá porque marcar un requisito parchea la ficha sin volver a
  // pedirla: una espera armada en el servidor quedaría vieja después de cada clic.
  /** Cuándo entró la obra a la bandeja (hab_ots.created_at). */
  creadaEl: string | null;
  triadaEl: string | null;
  /** La última vez que volvió de pospuesta o se reactivó. */
  vueltaEl: string | null;
  fechaConsulta: string | null;
  fechaEnvio: string | null;
  fechaHabilitada: string | null;
  vencimiento: string | null;
  /**
   * x_hab_obs de la OT: lo que Habilitaciones le deja a Logística (estado de la
   * documentación, personal reducido, contratista adicional aprobado). Se ve en el panel
   * de la OT del tablero (Sistemas #6).
   */
  observaciones: string | null;
  /** La vendedora de la venta (sale.order.user_id), para ponerla en copia en los mails. */
  vendedora: { nombre: string; email: string | null } | null;
  /** Los papeles se cargan en una plataforma del cliente, no por mail. */
  porPlataforma: boolean;
  plataformaNombre: string | null;
  triage: "aplica" | "no_aplica" | null;
  /** Fecha en que alguien declaró habilitada la obra. null = todavía no se habilitó. */
  habilitadaEl: string | null;
  /** Sólo si se habilitó sin tener todo aprobado: la excepción, documentada. */
  habilitadaMotivo: string | null;
  habilitadaPor: string | null;
  syncEstado: EstadoSync;
  syncError: string | null;
  permiso: Permiso;
  requisitos: Requisito[];
  notas: Nota[];
  gestiones: Gestion[];
  reclamos: number;
  url: string;
  urlVenta: string | null;
};
