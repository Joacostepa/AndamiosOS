// Tipos de dominio del tablero, compartidos entre el servidor (capa Odoo) y el
// cliente (hooks y componentes). Viven acá y no en src/lib/odoo/asignaciones.ts para
// que el bundle del browser nunca tenga que tocar el módulo server-only de Odoo.
//
// Ya vienen normalizados: sin `false` de Odoo, sin tuplas many2one.

import type { FraccionStr } from "./fracciones";

export type { FraccionStr };

export type EstadoAsignacion = "tentativa" | "confirmada";

export type CuadrillaTablero = {
  id: number;
  nombre: string;
  tercerizada: boolean;
};

/**
 * Qué clase de trabajo es la OT. Es el `x_tipo` de Odoo, con sus mismas etiquetas.
 *
 * Copiadas de la selección del campo, no inventadas: si en Odoo se agrega un valor,
 * `tipoOtLabel` lo muestra crudo en vez de mentir con "Otro" — un tipo desconocido tiene
 * que verse raro en pantalla, no disfrazarse del que menos importa.
 */
export const TIPOS_OT = {
  armado: "Armado",
  desarme: "Desarme",
  ampliacion: "Ampliación",
  desmonte_parcial: "Desmonte parcial",
  mantenimiento: "Mantenimiento",
  otro: "Otro",
} as const;

export type TipoOt = keyof typeof TIPOS_OT;

export function tipoOtLabel(t: string | null | undefined): string {
  if (!t) return TIPOS_OT.otro;
  return TIPOS_OT[t as TipoOt] ?? t;
}

// ─── Qué se arma ────────────────────────────────────────────────────────────
//
// La clasificación que Comercial carga en la solapa "Trabajo a ejecutar" de la orden de
// venta. Vive en sale.order y la leen dos módulos —el tablero y habilitaciones— así que
// el tipo y las etiquetas van acá, en un solo lugar.

export const TIPOS_TRABAJO_OBRA = {
  pantalla_proteccion: "Pantalla de protección",
  estructura_pantalla: "Estructura + pantalla",
  estructura_sin_pantalla: "Estructura sin pantalla",
  torre: "Torre",
  plataforma: "Plataforma",
  sercha: "Sercha",
  apuntalamiento_vertical: "Apuntalamiento vertical",
} as const;

export const TIPOS_TRABAJO_EVENTO = {
  tribuna: "Tribuna",
  escenario: "Escenario",
  otros: "Otros",
} as const;

export type TrabajoOt = {
  ambito: "obra" | "evento" | null;
  /** El tipo que corresponde al ámbito, ya resuelto: no hay que elegir entre dos campos. */
  tipo: string | null;
  tipoLabel: string | null;
  /**
   * Alambre de concertina sobre la bandeja de protección.
   *
   * YA VIENE RESUELTO CONTRA EL TIPO. En Odoo el campo puede quedar en "sí" y escondido si
   * alguien lo contesta y después cambia el tipo a uno sin bandeja; acá eso no llega nunca,
   * porque el que lo lee de Odoo exige además que el tipo sea uno de los tres que la
   * llevan. Un solo lugar donde acordarse, en vez de en cada pantalla.
   */
  alambre: boolean;
  /** null = nadie contestó todavía, que no es lo mismo que "no lleva". */
  syhPresencial: boolean | null;
  /**
   * A quién de la obra hay que mandarle la documentación de NUESTRO personal (ART, curso
   * de altura, psicofísico) para que nos habiliten a entrar.
   *
   * OJO: no confundir con `syhPresencial`, que es lo contrario —si nosotros tenemos que
   * poner un técnico de Seguridad e Higiene en obra—. Éste es el destinatario de los
   * papeles, y es el dato que le faltaba al circuito de habilitaciones: sus etapas y sus
   * gestiones giran alrededor de un ida y vuelta con el cliente del que no se guardaba
   * con QUIÉN.
   *
   * null = no hay ninguno de los tres datos cargados.
   */
  syhObra: { nombre: string | null; celular: string | null; email: string | null } | null;
};

export function trabajoTipoLabel(t: TrabajoOt): string | null {
  return t.tipoLabel;
}

/** Tipos de trabajo interno que Operaciones le asigna a una cuadrilla. */
export const TIPOS_TAREA = {
  deposito: "Depósito",
  mantenimiento: "Mantenimiento",
  traslado: "Traslado",
  retiro: "Retiro de material",
  capacitacion: "Capacitación",
  otro: "Otro",
} as const;

export type TipoTarea = keyof typeof TIPOS_TAREA;

/**
 * LA GUARDIA NO ESTÁ EN TIPOS_TAREA, a propósito: de ahí salen el desplegable del diálogo de
 * tareas y el enum de /api/planificacion/tareas, y una guardia no la crea una persona a
 * mano —la pone el sistema (guardias-contrato.md §1.2)—. Es una fila de tablero_tareas con
 * tipo 'guardia' (TIPO_GUARDIA en guardias-tipos.ts) que sólo escriben las rutas de
 * /api/planificacion/guardias. Acá sólo se le da nombre para la oficina; al capataz le
 * llega como depósito (tareaParaCapataz en guardias.ts).
 */
export function tipoTareaLabel(t: string | null | undefined): string {
  if (t === "guardia") return "Guardia";
  return TIPOS_TAREA[(t ?? "otro") as TipoTarea] ?? TIPOS_TAREA.otro;
}

/**
 * De dónde salió la fila. El tablero lee de dos bases —las obras de Odoo, las tareas
 * operativas de Supabase— y las mezcla en un solo array para que la capacidad de la
 * celda y el armado de bloques no tengan que saberlo. Esto es lo único que las separa,
 * y lo miran sólo las escrituras, para saber a qué backend escribir.
 */
export type OrigenAsignacion = "ot" | "tarea";

/**
 * Datos propios de una tarjeta de operaciones. Van EN la asignación y no en un mapa
 * aparte —al revés que las OTs, que se buscan por id en `ots`— porque una tarea no
 * tiene ficha ni existe fuera del tablero: todo lo que hay que mostrar cabe acá.
 */
export type DatosTarea = {
  /** Días de la misma tarea. Es la clave con la que se agrupan en una tarjeta. */
  grupoId: number;
  titulo: string;
  tipo: string;
  /** Sin parte diario: el cierre de una tarea es un sí o un no. */
  hecha: boolean;
  /**
   * Una guardia que nadie usó y terminó en depósito (rellenada · deposito, guardias-tipos.ts):
   * viaja como la tarea "Depósito" que fue, con `tipo` 'deposito', para que esGuardia() no la
   * confunda con una activa. Es SÓLO LECTURA: la fila sigue siendo tipo 'guardia' en la base y
   * la RLS no deja tocarla con la sesión. Ausente en las tareas comunes.
   */
  deGuardia?: boolean;
};

export type AsignacionTablero = {
  id: number;
  /**
   * De qué lado vive. Por defecto "ot": todo lo que ya existía lo es, y así el tipo no
   * obliga a tocar cada sitio que construye una asignación.
   */
  origen?: OrigenAsignacion;
  /** 0 cuando `origen` es "tarea": no hay OT detrás. */
  otId: number;
  /** Sólo en las tareas operativas. */
  tarea?: DatosTarea;
  fecha: string; // yyyy-MM-dd
  cuadrillaId: number | null;
  fraccion: number; // 0.10 | 0.25 | 0.50 | 0.75 | 1
  estado: EstadoAsignacion;
  ordenDia: number;
  notas: string | null;
  /** Parte diario del cierre. Si tiene valor, la jornada ya se cerró. */
  parteId: number | null;
  /**
   * Por qué esta jornada NO se desplaza: "la grúa está alquilada", "el evento es el
   * sábado", "el consorcio abre sólo ese día". Con texto está fija; null, no.
   *
   * ES UN SOLO CAMPO Y NO UN PAR booleano+motivo a propósito: el motivo es obligatorio,
   * así que "fija sin motivo" y "motivo colgado en una obra ya soltada" son estados que
   * sólo pueden existir para estar mal.
   *
   * VA EN LA JORNADA Y NO EN LA OT. Una obra de 3 horas es una sola asignación de ¼, y
   * fijarla no toca el resto de lo que la cuadrilla tiene ese día. Si viviera en la OT,
   * fijar una obra de 8 jornadas congelaría las ocho, y el día que llueve en la jornada 3
   * las jornadas 4 a 8 quedarían clavadas en un plan que tampoco se puede ejecutar.
   *
   * NO ES LO MISMO QUE `estado`. Confirmada es "esta fecha se le prometió al cliente";
   * fija es "esta fecha no se puede cambiar ni aunque llueva". Una obra confirmada se
   * corre igual cuando se suspende el día —hay que avisarle al cliente, nada más—; una
   * fija se queda y obliga a que alguien decida.
   */
  motivoFija: string | null;
  /**
   * Va a la tarde (x_tarde): en el casillero se dibuja abajo y deja libre el espacio de
   * arriba (Sistemas #19). Opcional: ausente es false, como todo lo anterior al campo.
   */
  tarde?: boolean;
  /**
   * Cuadrilla de APOYO: va a ayudar a la principal de la obra ese día (x_apoyo en Odoo).
   * Ausente o false = principal, que es todo lo que existía antes. Ver
   * docs/tablero-planificacion/apoyo.md y src/lib/tablero/apoyo.ts.
   *
   * Ocupa capacidad en la fila de SU cuadrilla como cualquier asignación, pero no es una
   * jornada más de la obra: no suma días al avance ni a la duración, no tiene parte propio
   * (lo carga la principal y le cierra la jornada a los dos) y no cuenta como pendiente.
   *
   * Opcional por lo mismo que `origen`: que el tipo no obligue a tocar cada lugar que arma
   * una asignación. Leelo siempre con `esApoyo()`.
   */
  apoyo?: boolean;
};

/** Alta de una tarjeta de operaciones. Una fila por día. */
export type NuevaTarea = {
  titulo: string;
  tipo: TipoTarea;
  notas?: string | null;
  cuadrillaId: number | null;
  fecha: string;
  fraccion: FraccionStr;
  ordenDia?: number;
};

export type CambioTarea = {
  titulo?: string;
  tipo?: TipoTarea;
  notas?: string | null;
  cuadrillaId?: number | null;
  fecha?: string;
  fraccion?: FraccionStr;
  ordenDia?: number;
  hecha?: boolean;
};

export type OtTablero = {
  id: number;
  titulo: string;
  /**
   * La dirección de obra como campo propio (`x_direccion_obra` en Odoo), no como pedazo del
   * título. Null en las OTs viejas: ahí manda el fallback de `direccionDeObra()`.
   */
  direccionObra: string | null;
  /**
   * Cómo se reconoce el lugar desde la calle: "Banco Galicia", "Edificio Edesur".
   *
   * NO va en la línea principal de la tarjeta: ahí manda la dirección y el ancho está
   * peleado. Vive en el tooltip, en el panel y en la ficha, que es donde la cuadrilla
   * mira antes de salir.
   */
  referenciaObra: string | null;
  /**
   * QUÉ HAY QUE EJECUTAR: la estructura concreta que la cuadrilla tiene que montar o
   * bajar ("Pantalla 12ML + Alambre"). Lo escribe Comercial en la OT.
   *
   * ESTÁ TAMBIÉN EN DetalleOt, y no es una duplicación por descuido: ahí se lee al abrir
   * la ficha de UNA obra, con su fecha de confirmación en obra al lado; acá viaja con el
   * tablero entero porque el toggle "qué ejecutar" lo pinta en las 52 tarjetas a la vez, y
   * pedirlo de a una sería un RPC por tarjeta.
   */
  detalleTecnico: string | null;
  tipo: string;
  estado: string;
  urgencia: string;
  motivoUrgencia: string | null;
  /** Jornadas previstas. x_duracion_est manda; x_jornadas_num es el fallback. */
  jornadas: number;
  /**
   * Nadie cargó x_duracion_est: `jornadas` viene del fallback y no de una estimación.
   *
   * IMPORTA porque el fallback miente en silencio. En las OTs importadas x_jornadas_num
   * es 0 o 1, así que la bandeja resta contra un total que nadie puso: al 06/09/2026 hay
   * 35 OTs activas así, y una de ellas —San Martín 1225— tiene 17 jornadas planificadas
   * contra un "estimado" de 1. Sin esta marca no hay forma de distinguir una obra de una
   * jornada de una obra de la que no se sabe nada.
   *
   * Es sólo el arrastre de la importación de agosto: de las 30 OTs creadas desde
   * entonces, las 30 tienen estimado. Se apaga solo a medida que las viejas se cierran.
   */
  sinEstimar: boolean;
  personalPorJornada: number;
  cuadrillaPrevistaId: number | null;
  habSemaforo: string;
  habAlerta: string | null;
  habVencimiento: string | null;
  tecnico: string | null;
  contactoObra: string | null;
  telObra: string | null;
  observaciones: string | null;
  /**
   * Lo que Habilitaciones le deja a Logística (x_hab_obs): estado de la documentación,
   * personal reducido, contratista adicional aprobado. Sistemas #6. Opcional para no
   * tocar las OTs armadas a mano en los tests.
   */
  paraLogistica?: string | null;
  diasObra: number;
  horasHombre: number;
  cantDocs: number;
  docIds: number[];
  /**
   * Adjuntos cargados en la propia OT (croquis, fotos de lo que hay que ejecutar).
   *
   * Va aparte de `cantDocs`, que cuenta los de la VENTA y es un computado de Odoo. El panel
   * suma los dos para decidir si pide los adjuntos: mirando sólo cantDocs, una OT con
   * instrucciones pero sin papeles de la venta decía "Sin documentación adjunta" y no los
   * pedía nunca.
   */
  cantInstrucciones: number;
  ordenVenta: string | null;
  /** Lo que dice el plan. La escribe el tablero. */
  fechaProgramada: string | null;
  /**
   * Lo que Comercial le prometió al cliente. La escribe una persona en Odoo y el tablero
   * NO la toca: es contra esto que se mide si la planificación llega tarde.
   */
  fechaComprometida: string | null;
  /**
   * El PISO: antes de esta fecha la obra no puede entrar. Lo acuerda Comercial con el
   * cliente ("a partir del 12 puede entrar").
   *
   * SON TRES FECHAS Y NO HAY QUE MEZCLARLAS. `fechaDesde` y `fechaAntesDe` son la VENTANA
   * del cliente —restricciones, y el tablero las valida—; `fechaComprometida` es NUESTRA
   * promesa dentro de esa ventana, que ordena la cola y mide el desvío pero no restringe
   * nada. El caso que las separa: el cliente pide "antes del 15" y Comercial promete el
   * 12; perder el 12 es un desvío, perder el 15 es incumplir.
   *
   * Casi siempre es null: la mayoría de las obras entran cuando hay lugar.
   */
  fechaDesde: string | null;
  /**
   * El TECHO: la obra tiene que estar TERMINADA antes de esta fecha. Lo pone el cliente
   * ("necesito la protección armada antes del 15") y junto con `fechaDesde` describe la
   * ventana real.
   *
   * OJO CON LA ASIMETRÍA: el piso se mide contra el primer día y esto contra el ÚLTIMO de
   * la obra entera. Ver src/lib/tablero/ventana.ts.
   */
  fechaAntesDe: string | null;
  /**
   * NOSOTROS ponemos un técnico de Seguridad e Higiene en esta obra (`x_syh_presencial` =
   * "si" en la venta; es lo mismo que `TrabajoOt.syhPresencial`, que viaja sólo en la ficha).
   *
   * VIAJA CON EL TABLERO porque Planificación lo tiene que ver sin abrir la obra: la tarjeta
   * lleva un casco y el encabezado del día avisa cuando caen varias el mismo día (el técnico
   * es uno y no puede estar en dos obras). Al 13/10/2026 son 14 OTs, así que la consulta
   * que lo trae es de ids y no pesa.
   *
   * false también cuando nadie contestó: para la grilla "no sabemos" y "no" se ven igual.
   */
  syh: boolean;
  /**
   * Cuándo se creó la OT en Odoo (`create_date`, UTC, como lo devuelve Odoo). Lo usa una regla
   * de guardias-contrato.md: una urgencia usa la guardia sin pedir nada sólo si la OT se creó
   * hace 3 días hábiles o menos (§1.3). (Hasta el 18/10 también contaba la espera de un
   * comodín sin piso; desde que el comodín es una marca manual, ya no.) Para pasarlo a fecha de
   * acá: fechaBADeOdoo().
   *
   * Opcional hasta que fetchTablero lo traiga en todas sus lecturas; sin el dato, la urgencia
   * NO cumple la regla (pasa por JS): falla cerrado.
   */
  creadaEl?: string | null;
  url: string;
};

/** Jornada ya ejecutada (o no ejecutada) según el parte diario. */
export type ParteTablero = {
  id: number;
  otId: number;
  fecha: string;
  cuadrillaId: number | null;
  estado: string; // previsto | ejecutado | no_ejecutado
  motivoNoEjec: string | null;
};

/**
 * Lo que se lee al ABRIR la ficha de una OT, y sólo entonces.
 *
 * Va aparte del payload del tablero a propósito: eso trae 52 OTs en la llamada que más
 * se repite, y nada de esto hace falta hasta que alguien hace clic en una tarjeta.
 *
 * Mezcla la OT con su orden de venta porque la pregunta del que planifica no distingue:
 * quién es el cliente y dónde queda la obra viven en sale.order, no en la OT.
 */
export type DetalleOt = {
  /**
   * QUÉ HAY QUE EJECUTAR: la estructura concreta que la cuadrilla tiene que montar o
   * bajar. Es la primera pregunta del que abre la tarjeta y hasta ahora el panel no la
   * contestaba — el único texto era `observaciones`, que es otra cosa (accesos, horarios).
   *
   * Lo escribe Comercial en la OT de Odoo, precargado con el párrafo técnico de la
   * propuesta de la venta.
   */
  detalleTecnico: string | null;
  /**
   * Cuándo Operaciones confirmó en obra el estado de la estructura. Si tiene fecha, el
   * detalle técnico de arriba NO es lo vendido: es lo que se armó de verdad.
   */
  estructuraConfirmadaEl: string | null;
  /** De la orden de venta. Hasta ahora el cliente salía de partir el título de la OT,
   *  que no siempre lo trae ("Desarme · S00719 · Av. Callao 1810"). */
  cliente: string | null;
  direccionObra: string | null;
  /** Cómo se reconoce el lugar desde la calle ("Banco Galicia"). Lo carga Comercial. */
  referenciaObra: string | null;
  /**
   * Teléfono de la ficha de obra del cliente en Odoo. La OT tiene su propio contacto
   * (x_tel_obra) pero está cargado en el 12% de las OTs; éste, en la mayoría.
   */
  telFichaCliente: string | null;
  /** Nombre completo. En la OT el técnico son iniciales ("GS"), que no dicen nada. */
  tecnicoNombre: string | null;
  vendedor: string | null;
  /** Etapa del trámite de habilitación (a…f). Ver ETAPA_LABEL. */
  habEtapa: string | null;
  /** "Tentativa — puede moverse" / "Confirmada — fecha firme", sobre la fecha comprometida. */
  fechaFirmeza: string | null;
  /** Rango ya ejecutado, calculado por Odoo: "11/02 al 25/07/2026 (6 jornadas)". */
  periodo: string | null;
  /** Desvío de lo ejecutado contra lo estimado ("-34%"). */
  desvio: string | null;
  /** Sugerencia de duración con su explicación (sirve sobre todo para el desarme). */
  duracionSugerida: string | null;
  /**
   * Qué se arma, y qué necesita esta jornada además de la cuadrilla: el alambre de
   * concertina y si el cliente contrató un técnico de SyH que tiene que estar en obra.
   * Lo carga Comercial en la venta; acá se muestra, no se edita.
   */
  trabajo: TrabajoOt;
  /**
   * LO QUE QUEDÓ ARMADO DE VERDAD en esta intervención, sellado por Operaciones al cerrar
   * la última jornada. Es un hecho verificado por alguien que estuvo, no una previsión.
   *
   * NO ES `detalleTecnico`, y la diferencia importa: aquél dice lo que HAY QUE hacer y se
   * lee antes de salir; éste dice lo que se HIZO y se lee después. Cuando la obra deja
   * estructura en pie, este texto es además el que hereda la OT de desarme.
   *
   * Es el snapshot de ESTA orden de trabajo. El estado vigente de la obra —que puede
   * venir de una ampliación posterior— vive en la venta.
   */
  ejecutadoReal: string | null;
  /**
   * La orden de venta de la que cuelga esta OT. Viaja porque los contactos de obra se
   * crean contra ELLA y no contra la OT: sin esto el panel tendría que volver a leer la
   * OT sólo para saber a qué orden pertenece.
   */
  ventaId: number | null;
  /**
   * Quiénes atienden en la obra. Son de la ORDEN, no de la OT: el armado, el desarme y la
   * ampliación son la misma obra y la misma gente, así que una OT nueva los tiene por
   * definición en vez de arrancar de cero.
   *
   * Distinto de `contactoObra`/`telObra` de la OT, que es el contacto de ESA jornada y lo
   * precarga Odoo desde la ficha del cliente.
   */
  contactosObra: ContactoObra[];
};

/** Una persona de la obra, colgada de la orden de venta. */
export type ContactoObra = {
  id: number;
  nombre: string;
  /** Texto libre: "encargado", "la que abre", "arquitecta". */
  rol: string | null;
  telefono: string | null;
  email: string | null;
};

export type DocumentoOt = {
  id: number;
  nombre: string;
  mimetype: string;
  /** Lo subió Comercial EN LA OT para la cuadrilla, no viene de la orden de venta. */
  instruccion: boolean;
  url: string;
};

/**
 * Avance de una OT en el tablero. Permite distinguir la obra que nunca se planificó de
 * la que se empezó y quedó suspendida a mitad, esperando retomarse.
 */
export type ProgresoOt = {
  otId: number;
  /**
   * DÍAS DISTINTOS con asignación principal en el tablero (en cualquier fecha). Los apoyos
   * no cuentan, y dos asignaciones de la obra el mismo día cuentan una: es un día de obra.
   * Las de parte no ejecutado tampoco (ver DOM_TOMADAS en lib/odoo/asignaciones.ts).
   */
  asignadas: number;
  /** De esos días, los que ya tienen parte diario cargado (y ejecutado). */
  cerradas: number;
};

export type TableroPayload = {
  cuadrillas: CuadrillaTablero[];
  asignaciones: AsignacionTablero[];
  ots: OtTablero[];
  partes: ParteTablero[];
  progreso: ProgresoOt[];
};

export type NuevaAsignacion = {
  otId: number;
  fecha: string;
  cuadrillaId: number | null;
  fraccion: FraccionStr;
  estado: EstadoAsignacion;
  ordenDia: number;
  notas?: string | null;
  /** true = es un apoyo a la principal de esa obra y ese día. Ausente = principal. */
  apoyo?: boolean;
};

export type CambioAsignacion = {
  fecha?: string;
  cuadrillaId?: number | null;
  fraccion?: FraccionStr;
  estado?: EstadoAsignacion;
  ordenDia?: number;
  notas?: string | null;
  /** Texto = fijar a este día; null = soltar. */
  motivoFija?: string | null;
  /** A la tarde (true) o a la mañana (false). Sólo cambia dónde se dibuja en el casillero. */
  tarde?: boolean;
  /** Pasar a apoyo (true) o a principal (false). Es lo que usa "Hacer principal". */
  apoyo?: boolean;
};

export type MovimientoAsignacion = {
  id: number;
  fecha: string;
  cuadrillaId?: number | null;
  ordenDia?: number;
};
