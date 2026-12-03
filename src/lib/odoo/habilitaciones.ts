// Habilitaciones contra Odoo — lecturas de x_aba_orden_trabajo y de sale.order.
//
// SOLO server-side. Se consume desde /api/habilitaciones/*.
//
// QUÉ ESCRIBE Y QUÉ NO: la app escribe CUATRO campos de la OT —x_hab_estado,
// x_hab_fecha_consulta, x_hab_fecha_envio, x_hab_fecha (y x_hab_vencimiento)— y los
// campos de permiso de la venta. Los otros cuatro x_hab_* (etapa, semáforo, alerta,
// días) son COMPUTADOS: Odoo los recalcula en la misma transacción que su input, así que
// escribirlos no hace falta.
//
// Y escribirlos tampoco falla, que es peor: verificado contra Odoo 19, el write se
// acepta y el valor persiste hasta que cambia alguno de sus depends. Un derivado escrito
// a mano no da error, da una mentira con fecha de vencimiento. Por eso `escribirInputs`
// es la única puerta de escritura de este módulo hacia la OT.
//
// EL PERMISO VA EN LA VENTA, NO EN LA OT: es municipal, por dirección, y el armado y el
// desarme de la misma obra lo comparten. Además es el único join que existe —x_obra_id
// está vacío en las 1003 OTs y x_order_id al 100%—. Verificado que una venta no cubre
// dos direcciones: de 567 ventas con OTs, 436 tienen 2 (armado + desarme) y 131 una.

import { searchRead, read, write } from "./client";
import { CAMPOS_TRABAJO, leerTrabajo, type FilaTrabajo } from "./trabajo";
import type {
  HabAlerta, HabEstado, HabEtapa, HabSemaforo, InputsHabilitacion,
  JornadaHab, ModalidadPermiso, Permiso, TramiteEstado, UrgenciaOt,
} from "@/lib/habilitaciones/tipos";
import type { TrabajoOt } from "@/lib/tablero/tipos";

type M2O = [number, string] | false;

function m2oId(v: M2O | undefined): number | null {
  return Array.isArray(v) ? v[0] : null;
}
function m2oName(v: M2O | undefined): string | null {
  return Array.isArray(v) ? v[1] : null;
}
function str(v: string | false | null | undefined): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}
const OT = "x_aba_orden_trabajo";
const VENTA = "sale.order";

/** Las OTs vivas. Una OT completada o cancelada no tiene habilitación que gestionar. */
const ACTIVAS = [["x_estado", "in", ["pendiente", "en_proceso"]]];

const CAMPOS_OT = [
  "x_name", "x_estado", "x_tipo", "x_order_id", "x_fecha_programada", "x_tecnico",
  "x_direccion_obra",
  // La prioridad de la OT. La decide una persona (desde Odoo o la ficha de OT de la app);
  // acá sólo se lee.
  "x_urgencia", "x_motivo_urgencia",
  // Computados en Odoo — se LEEN, nunca se escriben. x_hab_alerta y el `vencida` del
  // semáforo se recalculan en la app con el día de hoy (ver derivacion.ts), y x_hab_dias
  // ya no se lee: contaba desde la consulta, que casi nadie registra.
  "x_hab_etapa", "x_hab_semaforo", "x_hab_alerta",
  // Escribibles — son los inputs de los de arriba.
  "x_hab_estado", "x_hab_fecha_consulta", "x_hab_fecha_envio", "x_hab_fecha",
  "x_hab_vencimiento", "x_hab_obs", "x_hab_responsable_id",
];

// La clasificación del trabajo viaja con el permiso: la venta ya se lee entera para el
// permiso, así que sumar estos cinco campos no cuesta ninguna llamada más.
const CAMPOS_VENTA = [
  "name", "x_permiso_modalidad", "x_permiso_definida", "x_tramite_estado",
  "x_expediente_nro", "x_expediente_fecha", "x_permiso_fecha", "x_studio_tcnico",
  "x_lleva_permiso",
  ...CAMPOS_TRABAJO,
];

export type FilaOtHab = {
  id: number;
  x_name: string | false;
  x_direccion_obra: string | false;
  x_estado: string | false;
  x_tipo: string | false;
  x_order_id: M2O;
  x_fecha_programada: string | false;
  x_tecnico: string | false;
  x_urgencia: string | false;
  x_motivo_urgencia: string | false;
  x_hab_etapa: string | false;
  x_hab_semaforo: string | false;
  x_hab_alerta: string | false;
  x_hab_estado: string | false;
  x_hab_fecha_consulta: string | false;
  x_hab_fecha_envio: string | false;
  x_hab_fecha: string | false;
  x_hab_vencimiento: string | false;
  x_hab_obs: string | false;
  x_hab_responsable_id: M2O;
};

type FilaVenta = Partial<FilaTrabajo> & {
  id: number;
  name: string | false;
  x_permiso_modalidad: string | false;
  x_permiso_definida: string | false;
  x_tramite_estado: string | false;
  x_expediente_nro: string | false;
  x_expediente_fecha: string | false;
  x_permiso_fecha: string | false;
  x_studio_tcnico: M2O;
  x_lleva_permiso: string | false;
};

export type OtConPermiso = {
  ot: FilaOtHab;
  permiso: Permiso;
  /** Qué se arma y qué necesita. Ver src/lib/odoo/trabajo.ts. */
  trabajo: TrabajoOt;
  /**
   * El "Qué hay que ejecutar" del tablero. Sólo lo trae `fetchOt` (la ficha): en la
   * bandeja no se muestra, y son ~200 caracteres por OT que nadie iba a leer.
   */
  ejecutar?: { detalleTecnico: string | null; estructuraConfirmadaEl: string | null };
  /**
   * La vendedora de la venta (user_id), con su mail para ponerla en copia (Sistemas #6).
   * Sólo con `fetchOt(id, { agenda: true })`, que es la ficha: es una lectura más a
   * res.users y la bandeja no la muestra.
   */
  vendedora?: { nombre: string; email: string | null } | null;
  /**
   * Las fechas del acuerdo y las jornadas del tablero. Sólo con `fetchOt(id, { agenda:
   * true })`, que es la ficha: los avisos y las rutas que llaman a fetchOt por el título
   * no tienen por qué pagar la lectura de asignaciones.
   */
  agenda?: {
    fechaDesde: string | null;
    fechaAntesDe: string | null;
    fechaComprometida: string | null;
    fechaFirmeza: string | null;
    jornadas: JornadaHab[];
  };
};

function mapPermiso(v: FilaVenta | undefined, tecnicoOt: string | null): Permiso {
  if (!v) {
    return {
      ventaId: null, ventaNombre: null, llevaPermiso: null, modalidad: null,
      modalidadDefinida: null, tramite: null, expedienteNro: null, expedienteFecha: null,
      permisoFecha: null, tecnicoId: null, tecnicoNombre: tecnicoOt,
    };
  }
  return {
    ventaId: v.id,
    ventaNombre: str(v.name),
    // null = nadie contestó todavía. Distinto de "no lleva", que es una decisión tomada.
    llevaPermiso: str(v.x_lleva_permiso) === null ? null : str(v.x_lleva_permiso) === "si",
    modalidad: (str(v.x_permiso_modalidad) as ModalidadPermiso | null) ?? null,
    modalidadDefinida: str(v.x_permiso_definida),
    tramite: (str(v.x_tramite_estado) as TramiteEstado | null) ?? null,
    expedienteNro: str(v.x_expediente_nro),
    expedienteFecha: str(v.x_expediente_fecha),
    permisoFecha: str(v.x_permiso_fecha),
    tecnicoId: m2oId(v.x_studio_tcnico),
    // x_studio_tcnico es many2one a hr.employee y llega a una persona real; x_tecnico de
    // la OT es un char de dos letras (GS/JS/JR) que no rutea a nadie. Se usa de respaldo
    // para las ventas donde el many2one no está cargado (362 de 400 lo tienen).
    tecnicoNombre: m2oName(v.x_studio_tcnico) ?? tecnicoOt,
  };
}

/** Todas las OTs activas con su permiso resuelto. Dos lecturas, no N+1. */
export async function fetchOtsActivas(): Promise<OtConPermiso[]> {
  const ots = await searchRead<FilaOtHab>(OT, ACTIVAS, CAMPOS_OT, {
    order: "x_fecha_programada, id",
    limit: 500,
  });

  const ventaIds = [...new Set(ots.map((o) => m2oId(o.x_order_id)).filter((x): x is number => x !== null))];
  const ventas = ventaIds.length ? await read<FilaVenta>(VENTA, ventaIds, CAMPOS_VENTA) : [];
  const porId = new Map(ventas.map((v) => [v.id, v]));

  return ots.map((ot) => {
    const venta = porId.get(m2oId(ot.x_order_id) ?? -1);
    return { ot, permiso: mapPermiso(venta, str(ot.x_tecnico)), trabajo: leerTrabajo(venta) };
  });
}

/** Una sola OT, para la ficha. */
export async function fetchOt(
  otId: number,
  opts: { agenda?: boolean } = {},
): Promise<OtConPermiso | null> {
  // Los mismos campos que lee el panel del tablero (fetchDetalleOt), sumados a las
  // lecturas que ya se hacían. Las jornadas van EN PARALELO con la OT: se piden por otId,
  // así que no hace falta esperar a leerla.
  const [filas, asignaciones] = await Promise.all([
    read<FilaOtHab & {
      x_detalle_tecnico: string | false;
      x_fecha_desde?: string | false;
      x_fecha_antes_de?: string | false;
      x_fecha_comprometida?: string | false;
      x_fecha_firmeza?: string | false;
    }>(
      OT,
      [otId],
      [
        ...CAMPOS_OT, "x_detalle_tecnico",
        ...(opts.agenda
          ? ["x_fecha_desde", "x_fecha_antes_de", "x_fecha_comprometida", "x_fecha_firmeza"]
          : []),
      ],
    ),
    opts.agenda
      ? searchRead<{ id: number; x_fecha: string | false; x_cuadrilla_id: M2O; x_estado: string | false; x_parte_id: M2O }>(
          "x_aba_asignacion",
          [["x_ot_id", "=", otId]],
          ["x_fecha", "x_cuadrilla_id", "x_estado", "x_parte_id"],
          { order: "x_fecha, id" },
        )
      : Promise.resolve([]),
  ]);
  const ot = filas[0];
  if (!ot) return null;

  const ventaId = m2oId(ot.x_order_id);
  const ventas = ventaId
    ? await read<FilaVenta & { x_estructura_fecha: string | false; user_id: M2O }>(
        VENTA, [ventaId], [...CAMPOS_VENTA, "x_estructura_fecha", ...(opts.agenda ? ["user_id"] : [])],
      )
    : [];
  const vendedoraId = opts.agenda ? m2oId(ventas[0]?.user_id ?? false) : null;
  // El mail no viene en el many2one. Si no se puede leer, la ficha muestra el nombre igual:
  // un mail que falta no puede tirar abajo la ficha entera.
  const usuario = vendedoraId
    ? (await read<{ id: number; email: string | false }>("res.users", [vendedoraId], ["email"]).catch(() => []))[0]
    : undefined;
  return {
    ...(vendedoraId
      ? { vendedora: { nombre: m2oName(ventas[0]!.user_id) ?? "—", email: str(usuario?.email ?? false) } }
      : {}),
    ot,
    permiso: mapPermiso(ventas[0], str(ot.x_tecnico)),
    trabajo: leerTrabajo(ventas[0]),
    ejecutar: {
      detalleTecnico: str(ot.x_detalle_tecnico),
      estructuraConfirmadaEl: str(ventas[0]?.x_estructura_fecha),
    },
    ...(opts.agenda
      ? {
          agenda: {
            fechaDesde: str(ot.x_fecha_desde),
            fechaAntesDe: str(ot.x_fecha_antes_de),
            fechaComprometida: str(ot.x_fecha_comprometida),
            fechaFirmeza: str(ot.x_fecha_firmeza),
            jornadas: asignaciones
              .filter((a) => str(a.x_fecha))
              .map((a) => ({
                fecha: str(a.x_fecha)!,
                cuadrilla: m2oName(a.x_cuadrilla_id),
                // Mismo criterio que la ficha de OT (ordenes.ts): lo que no es
                // confirmada es tentativa.
                estado: a.x_estado === "confirmada" ? ("confirmada" as const) : ("tentativa" as const),
                conParte: m2oId(a.x_parte_id) !== null,
              })),
          },
        }
      : {}),
  };
}

/**
 * Escribe los cuatro inputs en la OT. Odoo recalcula etapa, semáforo, alerta y días.
 *
 * Se mandan siempre los cinco campos (incluido el vencimiento) y no un diff: el estado
 * completo se deriva de los requisitos en cada cambio, así que un write parcial dejaría
 * combinaciones imposibles —por ejemplo `habilitada` con fecha de envío nula—.
 */
export async function escribirInputs(otId: number, inputs: InputsHabilitacion): Promise<void> {
  await write(OT, [otId], {
    x_hab_estado: inputs.hab_estado ?? false,
    x_hab_fecha_consulta: inputs.hab_fecha_consulta ?? false,
    x_hab_fecha_envio: inputs.hab_fecha_envio ?? false,
    x_hab_fecha: inputs.hab_fecha ?? false,
    x_hab_vencimiento: inputs.hab_vencimiento ?? false,
  });
}

/**
 * Lo que Habilitaciones le deja a Logística, en x_hab_obs (Sistemas #6). Lo lee el panel
 * de la OT del tablero (asignaciones.ts). Es la otra excepción a escribirInputs, como el
 * responsable: no se deriva de los requisitos, lo escribe Agustina tal cual.
 */
export async function escribirParaLogistica(otId: number, texto: string | null): Promise<void> {
  await write(OT, [otId], { x_hab_obs: texto || false });
}

/** El responsable de la habilitación. Hoy está vacío en las 400 OTs. */
export async function asignarResponsable(otId: number, uid: number): Promise<void> {
  await write(OT, [otId], { x_hab_responsable_id: uid });
}

// El permiso NO SE ESCRIBE desde la app (decisión de JS, 09/10): con qué se arma lo carga
// Comercial al cotizar, el trámite y el expediente los escribe la gestoría de permisos, y si
// algo está mal se corrige en la venta, en Odoo. Antes la ficha de Habilitaciones lo
// editaba, y pasar de "esperar el permiso" a "sin permiso" le sacaba el freno al tablero
// sin que quedara quién.

/** El permiso de una OT junto con QUÉ HACE esa OT, que es lo que decide si el permiso aplica. */
export type PermisoDeOt = { permiso: Permiso; tipoOt: string | null };

/**
 * El permiso de las OTs pedidas, para el candado del tablero.
 *
 * Es la única lectura que el tablero necesita para decidir si una jornada se puede
 * confirmar, y no toca Supabase: los tres campos que deciden viven en sale.order. Si
 * Supabase estuviera caído la planificación sigue funcionando.
 *
 * DEVUELVE TAMBIÉN EL TIPO DE OT porque el permiso vive en la VENTA y ahí es de la obra
 * entera: el armado y el desarme de la misma obra comparten modalidad, y sin saber cuál
 * es cuál el desarme hereda un freno que no le corresponde. Sale de la lectura que ya se
 * hacía, así que no agrega ni un viaje a Odoo.
 */
export async function permisosDeOts(otIds: number[]): Promise<Map<number, PermisoDeOt>> {
  const ids = [...new Set(otIds)].filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return new Map();

  const ots = await read<{ id: number; x_order_id: M2O; x_tecnico: string | false; x_tipo: string | false }>(
    OT, ids, ["x_order_id", "x_tecnico", "x_tipo"],
  );
  const ventaIds = [...new Set(ots.map((o) => m2oId(o.x_order_id)).filter((x): x is number => x !== null))];
  const ventas = ventaIds.length ? await read<FilaVenta>(VENTA, ventaIds, CAMPOS_VENTA) : [];
  const porId = new Map(ventas.map((v) => [v.id, v]));

  return new Map(
    ots.map((o) => [
      o.id,
      {
        permiso: mapPermiso(porId.get(m2oId(o.x_order_id) ?? -1), str(o.x_tecnico)),
        tipoOt: str(o.x_tipo),
      },
    ]),
  );
}

/**
 * La primera jornada de hoy en adelante de cada OT activa, en UNA lectura.
 *
 * Filtra por el estado de la OT con un dominio sobre el many2one, así no hace falta saber
 * antes qué OTs hay: va en paralelo con fetchOtsActivas y no suma espera a la bandeja.
 */
export async function primerasJornadas(hoy: string): Promise<Map<number, string>> {
  const filas = await searchRead<{ x_ot_id: M2O; x_fecha: string | false }>(
    "x_aba_asignacion",
    [["x_fecha", ">=", hoy], ["x_ot_id.x_estado", "in", ["pendiente", "en_proceso"]]],
    ["x_ot_id", "x_fecha"],
    { order: "x_fecha, id", limit: 3000 },
  );
  const mapa = new Map<number, string>();
  for (const f of filas) {
    const id = m2oId(f.x_ot_id);
    const fecha = str(f.x_fecha);
    // Vienen ordenadas por fecha: la primera que aparece de cada OT es la más temprana.
    if (id && fecha && !mapa.has(id)) mapa.set(id, fecha);
  }
  return mapa;
}

/** Lo mínimo para posponer una obra: su fecha programada y su primera jornada. */
export async function agendaDe(
  otId: number,
  hoy: string,
): Promise<{ fechaProgramada: string | null; primeraJornada: string | null } | null> {
  const [ots, jornadas] = await Promise.all([
    read<{ id: number; x_fecha_programada: string | false }>(OT, [otId], ["x_fecha_programada"]),
    searchRead<{ x_fecha: string | false }>(
      "x_aba_asignacion",
      [["x_ot_id", "=", otId], ["x_fecha", ">=", hoy]],
      ["x_fecha"],
      { order: "x_fecha, id", limit: 1 },
    ),
  ]);
  if (!ots[0]) return null;
  return {
    fechaProgramada: str(ots[0].x_fecha_programada),
    primeraJornada: str(jornadas[0]?.x_fecha),
  };
}

/** Los ids de OT que siguen existiendo en Odoo, para detectar filas huérfanas. */
export async function otsExistentes(otIds: number[]): Promise<Set<number>> {
  const ids = [...new Set(otIds)].filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return new Set();
  const filas = await searchRead<{ id: number }>(OT, [["id", "in", ids]], ["id"], { limit: ids.length });
  return new Set(filas.map((f) => f.id));
}

/** Normaliza una fila cruda de Odoo a los tipos del módulo. */
export function leerOt(ot: FilaOtHab) {
  return {
    otId: ot.id,
    titulo: str(ot.x_name) ?? `OT #${ot.id}`,
    direccionObra: str(ot.x_direccion_obra),
    tipo: str(ot.x_tipo) ?? "otro",
    estadoOt: str(ot.x_estado) ?? "pendiente",
    fechaProgramada: str(ot.x_fecha_programada),
    // Vacío es "baja": así lo lee también el tablero (asignaciones.ts).
    urgencia: (str(ot.x_urgencia) as UrgenciaOt | null) ?? "baja",
    motivoUrgencia: str(ot.x_motivo_urgencia),
    etapa: str(ot.x_hab_etapa) as HabEtapa | null,
    semaforo: str(ot.x_hab_semaforo) as HabSemaforo | null,
    alerta: str(ot.x_hab_alerta) as HabAlerta | null,
    habEstado: str(ot.x_hab_estado) as HabEstado | null,
    fechaConsulta: str(ot.x_hab_fecha_consulta),
    fechaEnvio: str(ot.x_hab_fecha_envio),
    fechaHabilitada: str(ot.x_hab_fecha),
    vencimiento: str(ot.x_hab_vencimiento),
    observaciones: str(ot.x_hab_obs),
    ventaId: m2oId(ot.x_order_id),
    ventaNombre: m2oName(ot.x_order_id),
  };
}

export function urlOdooOt(otId: number): string {
  const root = (process.env.ODOO_URL ?? "").replace(/\/+$/, "");
  return `${root}/odoo/${OT}/${otId}`;
}

export function urlOdooVenta(ventaId: number | null): string | null {
  if (!ventaId) return null;
  const root = (process.env.ODOO_URL ?? "").replace(/\/+$/, "");
  return `${root}/odoo/sale.order/${ventaId}`;
}
