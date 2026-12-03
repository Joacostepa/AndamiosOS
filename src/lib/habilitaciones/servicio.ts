// Servicio de Habilitaciones — junta la gestión (Supabase) con el estado (Odoo).
//
// SOLO server-side. Es el único lugar donde los dos sistemas se tocan.
//
// EL REPARTO, en una línea: Odoo tiene el estado que el tablero lee; Supabase tiene la
// gestión que nadie lee desde Odoo. El criterio es un dueño por dato.
//
// EL ÚNICO PUNTO QUE PUEDE FALLAR EN SILENCIO es el push de los inputs a Odoo, y por eso
// existe `hab_ots.sync_estado`: si el push se cae por un 429, un timeout o un deploy en
// el medio, la fila queda en `error`, se ve en el contador de la bandeja y la
// reconciliación la repara. Sin esa marca, el tablero mostraría un semáforo viejo y
// nadie se enteraría.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  agendaDe, escribirInputs, escribirParaLogistica, fetchOt, fetchOtsActivas, leerOt, otsExistentes, primerasJornadas,
  urlOdooOt, urlOdooVenta,
} from "@/lib/odoo/habilitaciones";
import { claveDe, crearAlertas, type NuevaAlerta } from "@/lib/alertas/servicio";
import {
  TABLA as TABLA_COMENTARIOS, borrarComentario, comentar, fijarComentario,
} from "@/lib/comentarios-ot";
import {
  agruparBandeja, alertaDe, DIAS_DEDUP_CONSULTA, derivarInputs, esperaDe, esperaElPermiso,
  fechaDeArmado, hoyISO, semaforoHoy, vueltaDePospuesta, type DatosEspera,
} from "./derivacion";
import type {
  Bandeja, EstadoRequisito, FichaHabilitacion, FilaBandeja, Gestion, InputsHabilitacion,
  Nota, Paquete, Requisito, TipoGestion,
} from "./tipos";
import { GRUPO_LABEL, type GrupoRequisito } from "./grupos";

type DB = SupabaseClient;

/**
 * Lo que se pidió no se puede hacer así. Las rutas lo devuelven como 400 con el mensaje
 * tal cual, porque está escrito para quien apretó el botón (ver errorResponse).
 */
export class OperacionInvalida extends Error {}

const BUCKET = "habilitaciones";

/**
 * MODO SÓLO LECTURA, para probar en local contra la base de producción.
 *
 * Abrir la bandeja o una ficha ESCRIBE: siembra las OTs nuevas, el requisito de SyH, mueve
 * las pospuestas y manda avisos a la campanita y a Slack. Es lo que tiene que pasar en
 * producción, pero no desde una prueba local con código sin publicar: Agustina vería obras
 * moverse y le llegarían avisos de algo que todavía no existe. Con HAB_SOLO_LECTURA=1 en el
 * entorno del servidor de desarrollo la lectura calcula todo igual y no escribe nada.
 */
const soloLectura = () => process.env.HAB_SOLO_LECTURA === "1";

/** "2026-10-09T14:03:00+00:00" → "2026-10-09". Las cabeceras guardan timestamps. */
const dia = (ts: string | null | undefined) => (ts ? String(ts).slice(0, 10) : null);

type FilaHabOt = {
  odoo_ot_id: number;
  created_at: string;
  triage: "aplica" | "no_aplica" | null;
  triage_fecha: string | null;
  hab_estado: string | null;
  hab_fecha_consulta: string | null;
  hab_fecha_envio: string | null;
  hab_fecha: string | null;
  hab_vencimiento: string | null;
  habilitada_el: string | null;
  habilitada_motivo: string | null;
  habilitador: { nombre: string | null } | null;
  pospuesta_hasta: string | null;
  pospuesta_motivo: string | null;
  pospuesta_aviso: string | null;
  pospusador: { nombre: string | null } | null;
  sync_estado: "pendiente" | "sincronizado" | "error" | "huerfana";
  sync_error: string | null;
  sync_intentos: number;
  por_plataforma: boolean;
  plataforma_nombre: string | null;
};

/**
 * Las cabeceras locales de las OTs pedidas, creando las que falten.
 *
 * LAS OBRAS ENTRAN SOLAS: al crearse la OT en Odoo la habilitación aparece en `Recién
 * llegadas` sin que nadie la dé de alta. Eso se logra acá — no hay webhook ni alta
 * manual: la bandeja lee las OTs activas de Odoo y siembra la fila local que falte, con
 * `triage = null`, que es exactamente lo que significa "recién llegada".
 *
 * Devuelve además QUÉ OTs se sembraron en esta corrida. Ese dato es la detección de "OT
 * nueva" para las notificaciones: acá y en ningún otro lado se sabe que una OT apareció
 * por primera vez, porque las OTs no se dan de alta en Supabase — se descubren leyendo
 * Odoo. El aviso lo crea fetchBandeja, que es quien tiene los títulos.
 */
// El nombre de quien habilitó viaja embebido en la misma consulta: ir a buscarlo aparte
// sería otra ida a Supabase, que es lo único que cuesta (ver fetchGestionDe).
const COLUMNAS_CABECERA =
  "odoo_ot_id, created_at, triage, triage_fecha, hab_estado, hab_fecha_consulta, hab_fecha_envio, hab_fecha, hab_vencimiento, habilitada_el, habilitada_motivo, habilitador:user_profiles!habilitada_por(nombre), pospuesta_hasta, pospuesta_motivo, pospuesta_aviso, pospusador:user_profiles!pospuesta_por(nombre), sync_estado, sync_error, sync_intentos, por_plataforma, plataforma_nombre";

async function cabecerasDe(
  db: DB,
  otIds: number[],
): Promise<{ mapa: Map<number, FilaHabOt>; nuevas: number[] }> {
  if (otIds.length === 0) return { mapa: new Map(), nuevas: [] };

  const { data, error } = await db
    .from("hab_ots")
    .select(COLUMNAS_CABECERA)
    .in("odoo_ot_id", otIds);
  if (error) throw new Error(error.message);

  const mapa = new Map<number, FilaHabOt>(
    (data ?? []).map((f) => [f.odoo_ot_id, f as unknown as FilaHabOt]),
  );

  const faltantes = otIds.filter((id) => !mapa.has(id));
  if (faltantes.length > 0 && !soloLectura()) {
    const { data: creadas, error: e2 } = await db
      .from("hab_ots")
      .upsert(faltantes.map((odoo_ot_id) => ({ odoo_ot_id })), { onConflict: "odoo_ot_id" })
      .select(COLUMNAS_CABECERA);
    if (e2) throw new Error(e2.message);
    for (const f of creadas ?? []) mapa.set(f.odoo_ot_id, f as unknown as FilaHabOt);
  }

  return { mapa, nuevas: faltantes };
}

/**
 * El requisito que nace de que el cliente haya contratado técnico de Seguridad e Higiene.
 *
 * POR QUÉ UN REQUISITO Y NO UNA ETIQUETA MÁS. Este módulo ya sabe perseguir papeles: los
 * requisitos se mandan, se rebotan con motivo, se aprueban, cuentan en el "3/4" de la fila
 * y bloquean declarar la obra habilitada hasta estar todos aprobados. La documentación del
 * técnico de SyH es exactamente eso — un papel que hay que mandar y que el cliente tiene
 * que aprobar antes de dejar entrar a la cuadrilla—, así que entra por la puerta que ya
 * existe en vez de estrenar una. Un cartel avisa; un requisito se persigue.
 *
 * ORIGEN "manual" Y NO "paquete" a propósito: aplicarPaquete borra los pendientes de
 * origen `paquete` que no estén en el paquete nuevo, y este requisito no pertenece a
 * ninguno — cambiar de paquete lo borraría y la próxima lectura lo volvería a crear, en un
 * ciclo que ensucia el historial.
 *
 * NO SE BORRA si después alguien pasa la orden a "SyH: no". Es el mismo criterio que ya
 * rige el triage: deshacer una decisión no destruye el trabajo hecho. Deja de exigirse
 * para las obras nuevas y listo.
 */
export const REQUISITO_SYH = "Documentación de técnico de SyH";

/** Orden alto: va al final del listado, después de los papeles del paquete. */
const ORDEN_SYH = 500;

async function sembrarRequisitoSyh(db: DB, otIds: number[]): Promise<void> {
  if (otIds.length === 0) return;
  const { error } = await db.from("hab_requisitos").insert(
    otIds.map((odoo_ot_id) => ({
      odoo_ot_id,
      nombre: REQUISITO_SYH,
      origen: "manual" as const,
      orden: ORDEN_SYH,
    })),
  );
  if (error) throw new Error(error.message);
}

// ─── Bandeja ────────────────────────────────────────────────────────────────

export async function fetchBandeja(db: DB): Promise<Bandeja> {
  // Los conteos salen SIN filtrar por otId, para poder pedirlos en paralelo con Odoo en
  // vez de esperar a saber qué OTs hay. Las dos tablas son chicas —110 requisitos en
  // total, y las notas fijadas son un puñado— así que traerlas enteras cuesta lo mismo
  // que traer un subconjunto: contra Supabase se paga por request (~300 ms fijos), no por
  // fila. Las filas de OTs que no están en la bandeja simplemente no se leen del mapa.
  const hoy = hoyISO();
  const [otsOdoo, requisitos, notas, jornadas, vueltas] = await Promise.all([
    fetchOtsActivas(),
    db.from("hab_requisitos").select("id, odoo_ot_id, estado, nombre, fecha_envio, fecha_resolucion, orden").order("orden"),
    db.from(TABLA_COMENTARIOS).select("odoo_ot_id, texto").eq("ambito", "habilitacion").eq("fijada", true),
    // Para las pospuestas: si Operaciones planificó la obra, la vuelta se adelanta.
    primerasJornadas(hoy),
    // Cuándo volvió cada obra a la cola por última vez —lo nuestro empieza a contar de
    // nuevo ahí (ver esperaDe)— y cuántos reclamos lleva, para el botón de la fila.
    db.from("hab_gestiones").select("odoo_ot_id, tipo, created_at").in("tipo", ["posposicion", "reclamo"]),
  ]);
  if (requisitos.error) throw new Error(requisitos.error.message);
  if (notas.error) throw new Error(notas.error.message);
  if (vueltas.error) throw new Error(vueltas.error.message);

  const otIds = otsOdoo.map((o) => o.ot.id);
  const { mapa: cabeceras, nuevas } = await cabecerasDe(db, otIds);

  const conteo = new Map<number, { total: number; aprobados: number; observados: number }>();
  const reqsPorOt = new Map<number, (DatosEspera["requisitos"][number] & { id: string })[]>();
  for (const r of requisitos.data ?? []) {
    const c = conteo.get(r.odoo_ot_id) ?? { total: 0, aprobados: 0, observados: 0 };
    c.total++;
    if (r.estado === "aprobado") c.aprobados++;
    if (r.estado === "observado") c.observados++;
    conteo.set(r.odoo_ot_id, c);
    reqsPorOt.set(r.odoo_ot_id, [...(reqsPorOt.get(r.odoo_ot_id) ?? []), r]);
  }

  const vueltaEl = new Map<number, string>();
  const reclamos = new Map<number, number>();
  for (const g of vueltas.data ?? []) {
    if (g.tipo === "reclamo") {
      reclamos.set(g.odoo_ot_id, (reclamos.get(g.odoo_ot_id) ?? 0) + 1);
      continue;
    }
    const d = dia(g.created_at)!;
    if (d > (vueltaEl.get(g.odoo_ot_id) ?? "")) vueltaEl.set(g.odoo_ot_id, d);
  }

  const fijadas = new Map<number, string[]>();
  for (const n of notas.data ?? []) {
    fijadas.set(n.odoo_ot_id, [...(fijadas.get(n.odoo_ot_id) ?? []), n.texto]);
  }

  const filas: FilaBandeja[] = otsOdoo.map(({ ot, permiso, trabajo }) => {
    const base = leerOt(ot);
    const cab = cabeceras.get(ot.id);
    const semaforo = semaforoHoy({
      semaforo: base.semaforo, vencimiento: base.vencimiento, estadoOt: base.estadoOt, hoy,
    });
    return {
      otId: base.otId,
      titulo: base.titulo,
      direccionObra: base.direccionObra,
      ventaNombre: base.ventaNombre,
      tipo: base.tipo,
      urgencia: base.urgencia,
      motivoUrgencia: base.motivoUrgencia,
      estadoOt: base.estadoOt,
      fechaProgramada: base.fechaProgramada,
      etapa: base.etapa,
      // Calculadas hoy y no leídas de Odoo: ver "Lo que depende de HOY" en derivacion.ts.
      alerta: alertaDe({ semaforo, fechaProgramada: base.fechaProgramada, estadoOt: base.estadoOt, hoy }),
      semaforo,
      // Se completa después de resolverPospuestas, que puede devolver obras a la cola.
      espera: null,
      vencimiento: base.vencimiento,
      triage: cab?.triage ?? null,
      habilitadaEl: cab?.habilitada_el ?? null,
      habilitadaMotivo: cab?.habilitada_motivo ?? null,
      habilitadaPor: cab?.habilitador?.nombre ?? null,
      primeraJornada: jornadas.get(ot.id) ?? null,
      // La guardada; resolverPospuestas la corrige (o la borra) antes de agrupar.
      pospuestaHasta: cab?.pospuesta_hasta ?? null,
      pospuestaMotivo: cab?.pospuesta_motivo ?? null,
      pospuestaPor: cab?.pospusador?.nombre ?? null,
      syncEstado: cab?.sync_estado ?? "pendiente",
      modalidad: permiso.modalidad,
      tramite: permiso.tramite,
      expedienteNro: permiso.expedienteNro,
      expedienteFecha: permiso.expedienteFecha,
      tecnicoNombre: permiso.tecnicoNombre,
      trabajo,
      requisitos: conteo.get(ot.id) ?? { total: 0, aprobados: 0, observados: 0 },
      reqs: (reqsPorOt.get(ot.id) ?? []).map((r) => ({ id: r.id, nombre: r.nombre, estado: r.estado })),
      reclamos: reclamos.get(ot.id) ?? 0,
      notasFijadas: fijadas.get(ot.id) ?? [],
      url: urlOdooOt(ot.id),
    };
  });

  // El aviso de OT nueva. Va acá y no en cabecerasDe porque el título ("Armado · S01933
  // · Granz SRL") sale de Odoo y sólo está armado a esta altura. Si falla, crearAlertas
  // loguea y sigue: la bandeja no se cae por una notificación.
  if (nuevas.length > 0 && !soloLectura()) {
    const porId = new Map(filas.map((f) => [f.otId, f]));
    await crearAlertas(
      db,
      nuevas.map((otId) => {
        const f = porId.get(otId);
        return {
          tipo: "ot_nueva" as const,
          clave: claveDe("ot_nueva", otId),
          titulo: f?.titulo ?? `OT ${otId}`,
          descripcion: f?.fechaProgramada
            ? `Programada para el ${f.fechaProgramada}. Falta triarla.`
            : "Todavía sin fecha programada. Falta triarla.",
          prioridad: "media" as const,
          enlace: `/habilitaciones/${otId}`,
        };
      }),
    );
  }

  // El requisito de SyH, para las obras en gestión donde el cliente contrató técnico y
  // todavía no lo tienen. Es UNA escritura y sólo cuando falta algo: el listado completo
  // de requisitos ya vino en la lectura de arriba, así que detectarlo no cuesta una
  // consulta más. La fila recién lo va a contar en la próxima lectura, que con el refresco
  // de la bandeja llega sola.
  const yaTieneSyh = new Set(
    (requisitos.data ?? []).filter((r) => r.nombre === REQUISITO_SYH).map((r) => r.odoo_ot_id),
  );
  if (!soloLectura()) {
    await sembrarRequisitoSyh(
      db,
      filas
        .filter((f) => f.trabajo.syhPresencial === true && f.triage === "aplica" && !yaTieneSyh.has(f.otId))
        .map((f) => f.otId),
    );
  }

  // Antes de agrupar: puede devolver obras a la cola, y la que vuelve tiene que caer en su
  // grupo en esta misma lectura, no en la próxima.
  await resolverPospuestas(db, filas, cabeceras);

  for (const f of filas) {
    const cab = cabeceras.get(f.otId);
    // La que volvió en esta misma lectura todavía no tiene su "Volvió a la bandeja" en lo
    // que se leyó del historial: vuelve hoy.
    const volvioRecien = !!cab?.pospuesta_hasta && !f.pospuestaHasta;
    f.espera = esperaDe(
      {
        triage: f.triage,
        habilitada: !!f.habilitadaEl,
        creadaEl: dia(cab?.created_at),
        triadaEl: dia(cab?.triage_fecha),
        vueltaEl: volvioRecien ? hoy : (vueltaEl.get(f.otId) ?? null),
        fechaConsulta: cab?.hab_fecha_consulta ?? null,
        requisitos: reqsPorOt.get(f.otId) ?? [],
      },
      hoy,
    );
  }

  if (!soloLectura()) await avisarPermisos(db, filas, hoy);

  const grupos = agruparBandeja(filas.filter((f) => !f.pospuestaHasta), hoy);
  return {
    grupos,
    total: grupos.reduce((n, g) => n + g.filas.length, 0),
    desincronizadas: filas.filter((f) => f.syncEstado === "error").length,
    noAplican: filas
      .filter((f) => f.triage === "no_aplica")
      .sort((a, b) => a.titulo.localeCompare(b.titulo)),
    // Sólo las OTs activas, porque es lo que se lee de Odoo: una obra ya completada no
    // tiene habilitación que corregir. La más reciente arriba — un error de habilitación
    // se descubre enseguida, no a los tres meses.
    habilitadas: filas
      .filter((f) => f.triage === "aplica" && f.habilitadaEl)
      .sort((a, b) => b.habilitadaEl!.localeCompare(a.habilitadaEl!)),
    // Una pospuesta que después se habilitó o se marcó "no aplica" ya no está esperando
    // nada: se ve en su lista, no acá.
    pospuestas: filas
      .filter((f) => f.pospuestaHasta && f.triage !== "no_aplica" && !f.habilitadaEl)
      .sort((a, b) => a.pospuestaHasta!.localeCompare(b.pospuestaHasta!)),
  };
}

// ─── Ficha ──────────────────────────────────────────────────────────────────

/**
 * Sólo lo que vive en Supabase: requisitos, notas, historial. NO TOCA ODOO.
 *
 * Existe separado por una razón de latencia concreta: marcar un requisito o aplicar un
 * paquete cambia únicamente datos de Supabase, pero refrescar la ficha entera obliga a
 * releer la OT y su venta en Odoo —dos llamadas SECUENCIALES de ~300 ms cada una, porque
 * hay que leer la OT para saber cuál es la venta—. Eran ~2 segundos de espera para traer
 * datos que no habían cambiado.
 *
 * Las mutaciones devuelven esto y el hook lo mete en la caché con setQueryData, sin
 * refetch. Ver use-habilitaciones.ts.
 */
export type BloqueGestion = {
  requisitos: Requisito[];
  notas: Nota[];
  gestiones: Gestion[];
  reclamos: number;
};

export async function fetchGestionDe(db: DB, otId: number): Promise<BloqueGestion> {
  // UNA ida a la base, no tres. Medido: cada request a Supabase cuesta ~300 ms FIJOS
  // desde Argentina —una fila cuesta lo mismo que sesenta, con 23 ms de RTT—, así que lo
  // único que importa acá es la CANTIDAD de idas, no el tamaño de lo que se trae. Las
  // tres consultas iban en Promise.all y aun así pagaban ~460 ms; la función las resuelve
  // adentro de Postgres y arma el mismo objeto, joins de autor incluidos.
  const { data, error } = await db.rpc("hab_gestion_de", { p_ot_id: otId });
  if (error) throw new Error(error.message);
  return normalizarBloque(data);
}

/** El JSON que devuelven las funciones de Postgres, con los tipos del módulo. */
function normalizarBloque(data: unknown): BloqueGestion {
  const b = (data ?? {}) as {
    requisitos?: Requisito[];
    notas?: Nota[];
    gestiones?: Gestion[];
    reclamos?: number;
  };
  return {
    requisitos: b.requisitos ?? [],
    notas: b.notas ?? [],
    gestiones: b.gestiones ?? [],
    reclamos: b.reclamos ?? 0,
  };
}

export async function fetchFicha(db: DB, otId: number): Promise<FichaHabilitacion | null> {
  // LAS TRES EN PARALELO. Antes se esperaba a Odoo —dos llamadas encadenadas, ~500 ms—
  // y recién después salían las de Supabase, pero ninguna de las dos depende de la otra:
  // se piden por otId, que ya viene en la URL. Serializarlas sumaba un tramo entero de
  // espera a cada apertura de ficha para nada.
  const [enOdoo, cabeceras, gestion] = await Promise.all([
    fetchOt(otId, { agenda: true }),
    cabecerasDe(db, [otId]),
    fetchGestionDe(db, otId),
  ]);
  if (!enOdoo) return null;

  const base = leerOt(enOdoo.ot);
  const cab = cabeceras.mapa.get(otId);

  // Si la OT se sembró ACÁ, el aviso tiene que salir igual. Entrar por la URL directa a
  // una OT que todavía nadie vio es raro pero posible, y sin esto esa OT no avisaría
  // NUNCA: la cabecera ya existiría, así que ni la bandeja ni el barrido la contarían
  // como nueva y el aviso se perdería en silencio.
  if (cabeceras.nuevas.length > 0 && !soloLectura()) {
    await crearAlertas(db, [
      {
        tipo: "ot_nueva",
        clave: claveDe("ot_nueva", otId),
        titulo: base.titulo,
        descripcion: base.fechaProgramada
          ? `Programada para el ${base.fechaProgramada}. Falta triarla.`
          : "Todavía sin fecha programada. Falta triarla.",
        prioridad: "media",
        enlace: `/habilitaciones/${otId}`,
      },
    ]);
  }

  // La misma regla que la bandeja, sin escribir nada: la ficha sólo muestra. Si ya le tocó
  // volver, se muestra en la cola aunque la bandeja todavía no la haya despertado.
  const hoy = hoyISO();
  const primeraJornada = (enOdoo.agenda?.jornadas ?? []).find((j) => j.fecha >= hoy)?.fecha ?? null;
  const vuelta = cab?.pospuesta_hasta
    ? vueltaDePospuesta({ hasta: cab.pospuesta_hasta, fechaProgramada: base.fechaProgramada, primeraJornada })
    : null;
  const semaforo = semaforoHoy({
    semaforo: base.semaforo, vencimiento: base.vencimiento, estadoOt: base.estadoOt, hoy,
  });
  // La última vez que volvió a la cola. Si ya le tocó volver pero la bandeja todavía no
  // la despertó, volvió en la fecha que le tocaba.
  const ultimaVuelta = gestion.gestiones
    .filter((g) => g.tipo === "posposicion")
    .map((g) => dia(g.created_at)!)
    .sort()
    .pop() ?? null;

  return {
    otId: base.otId,
    titulo: base.titulo,
    direccionObra: base.direccionObra,
    tipo: base.tipo,
    pospuestaHasta: vuelta && vuelta.fecha > hoy ? vuelta.fecha : null,
    pospuestaMotivo: cab?.pospuesta_motivo ?? null,
    pospuestaPor: cab?.pospusador?.nombre ?? null,
    urgencia: base.urgencia,
    motivoUrgencia: base.motivoUrgencia,
    detalleTecnico: enOdoo.ejecutar?.detalleTecnico ?? null,
    estructuraConfirmadaEl: enOdoo.ejecutar?.estructuraConfirmadaEl ?? null,
    fechas: {
      desde: enOdoo.agenda?.fechaDesde ?? null,
      antesDe: enOdoo.agenda?.fechaAntesDe ?? null,
      comprometida: enOdoo.agenda?.fechaComprometida ?? null,
      firmeza: enOdoo.agenda?.fechaFirmeza ?? null,
    },
    jornadas: enOdoo.agenda?.jornadas ?? [],
    estadoOt: base.estadoOt,
    fechaProgramada: base.fechaProgramada,
    etapa: base.etapa,
    semaforo,
    alerta: alertaDe({ semaforo, fechaProgramada: base.fechaProgramada, estadoOt: base.estadoOt, hoy }),
    creadaEl: dia(cab?.created_at),
    triadaEl: dia(cab?.triage_fecha),
    vueltaEl: vuelta && vuelta.fecha <= hoy ? vuelta.fecha : ultimaVuelta,
    fechaConsulta: base.fechaConsulta,
    fechaEnvio: base.fechaEnvio,
    fechaHabilitada: base.fechaHabilitada,
    vencimiento: base.vencimiento,
    observaciones: base.observaciones,
    vendedora: enOdoo.vendedora ?? null,
    porPlataforma: cab?.por_plataforma ?? false,
    plataformaNombre: cab?.plataforma_nombre ?? null,
    triage: cab?.triage ?? null,
    habilitadaEl: cab?.habilitada_el ?? null,
    habilitadaMotivo: cab?.habilitada_motivo ?? null,
    habilitadaPor: cab?.habilitador?.nombre ?? null,
    syncEstado: cab?.sync_estado ?? "pendiente",
    syncError: cab?.sync_error ?? null,
    permiso: enOdoo.permiso,
    trabajo: enOdoo.trabajo,
    ...gestion,
    url: urlOdooOt(otId),
    urlVenta: urlOdooVenta(enOdoo.permiso.ventaId),
  };
}

// mapNota y mapGestion ya no existen: el join del autor lo hace hab_gestion_de en la
// misma consulta, así que el `autor_nombre` llega armado desde Postgres.

// ─── Posponer ───────────────────────────────────────────────────────────────

/** "7/10". Para el historial y los avisos, que son texto plano. */
function fechaCorta(fecha: string): string {
  const [, m, d] = fecha.split("-");
  return `${Number(d)}/${Number(m)}`;
}

/** La posposición no se puede hacer tal como se pidió. La ruta lo devuelve como 400. */
export class PosponerInvalido extends OperacionInvalida {}

/**
 * Posponer una obra hasta una fecha.
 *
 * Se guarda la vuelta YA CORREGIDA: si se pide hasta el 30 y la obra se arma el 5, queda
 * hasta el 25. Así lo que dice la lista de pospuestas es lo que va a pasar.
 *
 * `pospuesta_aviso` arranca con la primera jornada que la obra ya tenía: posponer una obra
 * planificada no puede disparar en la próxima lectura "Operaciones planificó la obra".
 */
export async function posponer(
  db: DB,
  otId: number,
  opts: { hasta: string; motivo: string | null; autorId: string | null },
): Promise<{ hasta: string }> {
  const hoy = hoyISO();
  if (opts.hasta <= hoy) throw new PosponerInvalido("La fecha tiene que ser posterior a hoy");

  const [agenda] = await Promise.all([agendaDe(otId, hoy), cabecerasDe(db, [otId])]);
  if (!agenda) throw new PosponerInvalido("La OT no existe en Odoo");

  const vuelta = vueltaDePospuesta({ hasta: opts.hasta, ...agenda });
  if (vuelta.fecha <= hoy) {
    throw new PosponerInvalido(
      "La obra se arma en menos de 10 días: ya es momento de mandar la documentación",
    );
  }

  const { error } = await db
    .from("hab_ots")
    .update({
      pospuesta_hasta: vuelta.fecha,
      pospuesta_motivo: opts.motivo,
      pospuesta_por: opts.autorId,
      pospuesta_el: new Date().toISOString(),
      pospuesta_aviso: agenda.primeraJornada,
    })
    .eq("odoo_ot_id", otId);
  if (error) throw new Error(error.message);

  const recorte = vuelta.fecha < opts.hasta
    ? ` (se pidió hasta el ${fechaCorta(opts.hasta)}; la obra va antes)`
    : "";
  await registrarGestion(
    db,
    otId,
    "posposicion",
    `Pospuesta hasta el ${fechaCorta(vuelta.fecha)}${recorte}${opts.motivo ? ` — ${opts.motivo}` : ""}`,
    opts.autorId,
  );
  return { hasta: vuelta.fecha };
}

/** Sacarla de pospuestas antes de tiempo. */
export async function reactivar(db: DB, otId: number, autorId: string | null): Promise<void> {
  const { error } = await db
    .from("hab_ots")
    .update({
      pospuesta_hasta: null, pospuesta_motivo: null, pospuesta_por: null,
      pospuesta_el: null, pospuesta_aviso: null,
    })
    .eq("odoo_ot_id", otId);
  if (error) throw new Error(error.message);
  await registrarGestion(db, otId, "posposicion", "Se reactivó: vuelve a la bandeja", autorId);
}

/**
 * Aplica la regla de vuelta a las pospuestas de la bandeja. Muta `pospuestaHasta` de cada
 * fila: queda la fecha corregida, o null si la obra vuelve a la cola.
 *
 * VIVE EN LA LECTURA DE LA BANDEJA, como la siembra de OTs nuevas, porque es el único lugar
 * donde se ven juntas la posposición (Supabase) y la planificación (Odoo). Así funciona
 * aunque la obra se planifique directo en Odoo y sin un proceso aparte.
 *
 * TRES COSAS PUEDEN PASAR, y cada una deja rastro:
 *   · Le tocó volver → se borra la posposición, va al historial y se avisa. Alta si fue
 *     porque Operaciones la planificó: ahí hay una jornada real esperando.
 *   · La vuelta se adelantó → se guarda la fecha nueva, que nunca se aleja sola.
 *   · Operaciones la planificó sin que le toque volver todavía → se avisa una vez por
 *     cada fecha nueva, con cuándo vuelve.
 *
 * Las escrituras van condicionadas al valor leído: dos lecturas de la bandeja en paralelo
 * no dejan dos veces "volvió a la bandeja" en el historial. Los avisos ya son idempotentes
 * por clave.
 *
 * Y UNA CUARTA, desde el 09/10: la pospuesta "porque lleva permiso" que ya entra en
 * "Esperan el permiso" deja de estar pospuesta. Ese grupo hace solo lo que el posponer
 * hacía a mano —esperar y volver—, y además vuelve cuando el permiso sale. Así las que
 * estaban pospuestas antes del cambio pasan solas, y las que se pospongan así después
 * también. No avisa: no hay nada que hacer con ellas todavía.
 *
 * En modo sólo lectura calcula lo mismo sobre las filas, sin escribir ni avisar.
 */
async function resolverPospuestas(
  db: DB,
  filas: FilaBandeja[],
  cabeceras: Map<number, FilaHabOt>,
): Promise<void> {
  const hoy = hoyISO();
  const alertas: NuevaAlerta[] = [];
  const escrituras: Promise<void>[] = [];

  function escribir(
    otId: number,
    antes: string,
    cambio: Record<string, unknown>,
    gestion: string | null,
  ) {
    if (soloLectura()) return;
    escrituras.push(
      (async () => {
        const { data, error } = await db
          .from("hab_ots")
          .update(cambio)
          .eq("odoo_ot_id", otId)
          .eq("pospuesta_hasta", antes)
          .select("odoo_ot_id");
        if (error) throw new Error(error.message);
        // Si otra lectura ya la movió, no se duplica el historial.
        if (gestion && (data ?? []).length > 0) {
          await registrarGestion(db, otId, "posposicion", gestion, null);
        }
      })(),
    );
  }

  const sinPosponer = {
    pospuesta_hasta: null, pospuesta_motivo: null, pospuesta_por: null,
    pospuesta_el: null, pospuesta_aviso: null,
  };

  for (const f of filas) {
    const cab = cabeceras.get(f.otId);
    if (!cab?.pospuesta_hasta) continue;

    const guardada = cab.pospuesta_hasta;

    if (/permis/i.test(cab.pospuesta_motivo ?? "") && esperaElPermiso(f, hoy)) {
      f.pospuestaHasta = null;
      escribir(
        f.otId,
        guardada,
        sinPosponer,
        "Pasa a «Esperan el permiso»: vuelve sola cuando sale el permiso, o 10 días antes de armar",
      );
      continue;
    }
    const vuelta = vueltaDePospuesta({
      hasta: guardada,
      fechaProgramada: f.fechaProgramada,
      primeraJornada: f.primeraJornada,
    });
    const enlace = `/habilitaciones/${f.otId}`;
    const razon =
      vuelta.causa === "planificacion"
        ? `Operaciones la planificó para el ${fechaCorta(f.primeraJornada!)}`
        : vuelta.causa === "programada"
          ? `Se arma el ${fechaCorta(f.fechaProgramada!)}`
          : `Llegó la fecha elegida`;

    if (vuelta.fecha <= hoy) {
      f.pospuestaHasta = null;
      escribir(f.otId, guardada, sinPosponer, `Volvió a la bandeja — ${razon}`);
      alertas.push({
        tipo: "hab_pospuesta",
        clave: claveDe("hab_pospuesta", f.otId, `vuelve:${guardada}`),
        titulo: `Volvió a la bandeja — ${f.titulo}`,
        descripcion: `${razon}. Estaba pospuesta${cab.pospuesta_motivo ? `: ${cab.pospuesta_motivo}` : "."}`,
        prioridad: vuelta.causa === "planificacion" ? "alta" : "media",
        enlace,
      });
      continue;
    }

    f.pospuestaHasta = vuelta.fecha;
    const cambio: Record<string, unknown> = {};
    let gestion: string | null = null;

    if (vuelta.fecha < guardada) {
      cambio.pospuesta_hasta = vuelta.fecha;
      gestion = `Se adelantó la vuelta al ${fechaCorta(vuelta.fecha)} — ${razon}`;
    }

    const planificadaNueva =
      f.primeraJornada && f.primeraJornada !== cab.pospuesta_aviso ? f.primeraJornada : null;
    if (planificadaNueva) {
      cambio.pospuesta_aviso = planificadaNueva;
      alertas.push({
        tipo: "hab_pospuesta",
        clave: claveDe("hab_pospuesta", f.otId, `planificada:${planificadaNueva}`),
        titulo: `Planificaron una obra pospuesta — ${f.titulo}`,
        descripcion: `Operaciones la planificó para el ${fechaCorta(planificadaNueva)}. Vuelve a la bandeja el ${fechaCorta(vuelta.fecha)}.`,
        prioridad: "media",
        enlace,
      });
    }

    if (Object.keys(cambio).length > 0) escribir(f.otId, guardada, cambio, gestion);
  }

  await Promise.all(escrituras);
  if (!soloLectura()) await crearAlertas(db, alertas);
}

/**
 * Los avisos de "Esperan el permiso": ese grupo arranca plegado, así que cuando una obra
 * sale de ahí alguien tiene que enterarse. Igual que con las pospuestas que vuelven.
 *
 * Dos razones, una vez cada una (la clave lo garantiza):
 *   · salió el permiso → la gestoría escribió "emitido" en Odoo; hay que mandar los papeles.
 *   · faltan 10 días para armar y el permiso no salió → hay que mandarlos igual, para no
 *     descubrir el faltante el día que la cuadrilla llega. Una vez por fecha de armado.
 *
 * Se calcula en cada lectura y no hace falta guardar nada: lo que está en el grupo hoy
 * sale de los datos de hoy.
 */
async function avisarPermisos(db: DB, filas: FilaBandeja[], hoy: string): Promise<void> {
  const alertas: NuevaAlerta[] = [];
  for (const f of filas) {
    if (f.pospuestaHasta || f.triage !== "aplica" || f.habilitadaEl) continue;
    if (f.modalidad !== "esperar_permiso" || !["armado", "ampliacion"].includes(f.tipo)) continue;
    const enlace = `/habilitaciones/${f.otId}`;
    if (f.tramite === "emitido") {
      alertas.push({
        tipo: "hab_pospuesta",
        clave: claveDe("hab_pospuesta", f.otId, "permiso-emitido"),
        titulo: `Salió el permiso — ${f.titulo}`,
        descripcion: "Se arma con el permiso emitido y ya salió: hay que mandar los papeles.",
        prioridad: "alta",
        enlace,
      });
      continue;
    }
    const armado = fechaDeArmado(f);
    // Sólo hacia adelante: una fecha que ya pasó es una obra atrasada, y eso ya lo dice el
    // grupo de urgentes.
    if (armado && armado >= hoy && !esperaElPermiso(f, hoy)) {
      alertas.push({
        tipo: "hab_pospuesta",
        clave: claveDe("hab_pospuesta", f.otId, `permiso-a-10-dias:${armado}`),
        titulo: `Volvió a la bandeja — ${f.titulo}`,
        descripcion: `Se arma el ${fechaCorta(armado)} y el permiso todavía no salió: hay que mandar los papeles igual.`,
        prioridad: "media",
        enlace,
      });
    }
  }
  await crearAlertas(db, alertas);
}

// ─── Gestiones (append-only) ────────────────────────────────────────────────

export async function registrarGestion(
  db: DB,
  otId: number,
  tipo: TipoGestion,
  detalle: string | null,
  autorId: string | null,
): Promise<void> {
  const { error } = await db.from("hab_gestiones").insert({
    odoo_ot_id: otId, tipo, detalle, autor_id: autorId,
  });
  if (error) throw new Error(error.message);
}

/**
 * ¿Ya se registró un pedido de modalidad reciente para esta OT?
 *
 * Un bloque de 4 jornadas confirmadas no puede dejar 4 `consulta` idénticas: el
 * historial se llenaría de pedidos que además nadie mandó por fuera del sistema.
 */
export async function hayConsultaReciente(db: DB, otId: number): Promise<boolean> {
  const desde = new Date(Date.now() - DIAS_DEDUP_CONSULTA * 86_400_000).toISOString();
  const { data, error } = await db
    .from("hab_gestiones")
    .select("id")
    .eq("odoo_ot_id", otId)
    .eq("tipo", "consulta")
    .gte("created_at", desde)
    .limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export async function contarConsultas(db: DB, otId: number): Promise<number> {
  const { count, error } = await db
    .from("hab_gestiones")
    .select("id", { count: "exact", head: true })
    .eq("odoo_ot_id", otId)
    .eq("tipo", "consulta");
  if (error) throw new Error(error.message);
  return count ?? 0;
}

// ─── Triage ─────────────────────────────────────────────────────────────────

/**
 * Triage por lote. Escribe en Supabase y devuelve enseguida; Odoo se sincroniza después.
 *
 * POR QUÉ POR LOTE: con ~68 entradas por mes, si el triage no es de un clic la bandeja
 * se llena de ruido y deja de significar algo — que es exactamente lo que le pasó a la
 * planilla que este módulo reemplaza.
 *
 * POR QUÉ OPTIMISTA: cada RPC a Odoo tarda ~800 ms sin importar la concurrencia.
 * Resolver 4 obras contra Odoo serían 4 × 800 ms en la acción más frecuente del módulo.
 */
export type DecisionTriage = "aplica" | "no_aplica" | "pendiente";

const DETALLE_TRIAGE: Record<DecisionTriage, string> = {
  aplica: "Aplica — se creó el paquete Básico",
  no_aplica: "No aplica",
  pendiente: "Vuelta a la cola — se deshizo el triage",
};

export async function triar(
  db: DB,
  otIds: number[],
  decision: DecisionTriage,
  autorId: string | null,
): Promise<void> {
  await cabecerasDe(db, otIds);

  const { error } = await db
    .from("hab_ots")
    .update({
      // `pendiente` deshace el triage: la obra vuelve a "Recién llegadas". El triage por
      // lote resuelve decenas de obras de un clic, así que un clic de más no puede ser
      // irreversible — y la vuelta atrás queda registrada como cualquier otra decisión.
      triage: decision === "pendiente" ? null : decision,
      triage_fecha: decision === "pendiente" ? null : new Date().toISOString(),
      triage_autor: decision === "pendiente" ? null : autorId,
      sync_estado: "pendiente",
      // TRIAR NO ES CONSULTAR. Antes "Aplica" sellaba la fecha de consulta en el mismo
      // gesto, y la obra saltaba a "esperando al cliente" sin que nadie lo hubiera
      // llamado: el tablero afirmaba que la pelota la tenía el cliente cuando la teníamos
      // nosotros. Decidir que la obra necesita habilitación y haberle preguntado qué pide
      // son dos cosas, y la segunda tiene su propio gesto (registrarConsulta).
      //
      // Volver a la cola sí borra la consulta: si la obra deja de aplicar, la fecha de
      // consulta no describe nada.
      ...(decision === "pendiente" ? { hab_fecha_consulta: null } : {}),
    })
    .in("odoo_ot_id", otIds);
  if (error) throw new Error(error.message);

  const sembradas = decision === "aplica" ? await sembrarPaqueteDefault(db, otIds) : new Set<number>();

  // Volver a la cola NO borra los requisitos, las notas ni el historial: si la obra ya
  // había pasado por "aplica", vuelve al estado en que estaba. Deshacer una decisión no
  // puede destruir el trabajo hecho antes de tomarla.
  const { error: e2 } = await db.from("hab_gestiones").insert(
    otIds.map((odoo_ot_id) => ({
      odoo_ot_id,
      tipo: "triage" as const,
      // "Aplica" en una obra que ya tenía requisitos no crea nada: no decirlo.
      detalle: decision === "aplica" && !sembradas.has(odoo_ot_id) ? "Aplica" : DETALLE_TRIAGE[decision],
      autor_id: autorId,
    })),
  );
  if (e2) throw new Error(e2.message);
}

/**
 * Crea el paquete por defecto (Básico = Nómina ART) en las OTs que no tengan requisitos.
 *
 * Cubre el 82% de las obras: para esas, configurar los requisitos es un clic y el
 * listado de la ficha no se toca nunca. El listado es maquinaria para el 18% restante.
 */
async function sembrarPaqueteDefault(db: DB, otIds: number[]): Promise<Set<number>> {
  const { data: paquete } = await db
    .from("hab_paquetes").select("requisitos").eq("es_default", true).maybeSingle();
  const nombres: string[] = paquete?.requisitos ?? ["Nómina ART"];
  if (nombres.length === 0) return new Set();

  const { data: yaTienen, error } = await db
    .from("hab_requisitos").select("odoo_ot_id").in("odoo_ot_id", otIds);
  if (error) throw new Error(error.message);
  const conRequisitos = new Set((yaTienen ?? []).map((r) => r.odoo_ot_id));

  const sinRequisitos = otIds.filter((id) => !conRequisitos.has(id));
  const nuevos = sinRequisitos.flatMap((odoo_ot_id) =>
    nombres.map((nombre, i) => ({
      odoo_ot_id, nombre, origen: "paquete" as const, orden: i * 10,
    })),
  );
  if (nuevos.length === 0) return new Set();

  const { error: e2 } = await db.from("hab_requisitos").insert(nuevos);
  if (e2) throw new Error(e2.message);
  return new Set(sinRequisitos);
}

/** Reemplaza los requisitos de origen `paquete`, respetando los agregados a mano. */
export async function aplicarPaquete(
  db: DB, otId: number, paqueteId: string, autorId: string | null,
): Promise<void> {
  const { data: paquete, error } = await db
    .from("hab_paquetes").select("nombre, requisitos").eq("id", paqueteId).single();
  if (error) throw new Error(error.message);

  const { data: actuales } = await db
    .from("hab_requisitos").select("id, nombre, estado, origen").eq("odoo_ot_id", otId);

  const nombres: string[] = paquete?.requisitos ?? [];
  const existentes = new Set((actuales ?? []).map((r) => r.nombre));

  // Se borran sólo los del paquete anterior que nadie tocó: uno ya enviado o aprobado es
  // trabajo hecho, y cambiar de paquete no puede borrar trabajo hecho.
  const quitados = (actuales ?? [])
    .filter((r) => r.origen === "paquete" && r.estado === "pendiente" && !nombres.includes(r.nombre));
  if (quitados.length > 0) {
    await db.from("hab_requisitos").delete().in("id", quitados.map((r) => r.id));
  }

  const aCrear = nombres
    .filter((n) => !existentes.has(n))
    .map((nombre, i) => ({ odoo_ot_id: otId, nombre, origen: "paquete" as const, orden: i * 10 }));
  if (aCrear.length > 0) {
    const { error: e2 } = await db.from("hab_requisitos").insert(aCrear);
    if (e2) throw new Error(e2.message);
  }

  const cambios = [
    aCrear.length > 0 ? `se agregó ${aCrear.map((r) => r.nombre).join(", ")}` : null,
    quitados.length > 0 ? `se quitó ${quitados.map((r) => r.nombre).join(", ")}` : null,
  ].filter(Boolean);
  await registrarGestion(
    db,
    otId,
    "requisitos",
    `Paquete ${paquete?.nombre ?? ""}: ${cambios.length > 0 ? cambios.join("; ") : "no cambió nada"}`,
    autorId,
  );
}

export async function listarPaquetes(db: DB): Promise<Paquete[]> {
  const { data, error } = await db
    .from("hab_paquetes").select("*").eq("activo", true).order("orden");
  if (error) throw new Error(error.message);
  return (data ?? []) as Paquete[];
}

// ─── Requisitos ─────────────────────────────────────────────────────────────

/**
 * Mueve un requisito de estado y devuelve la ficha fresca, TODO EN UNA IDA A LA BASE.
 *
 * Antes eran cinco round trips secuenciales —select previo, update, insert del historial,
 * y tres selects para devolver el bloque— y a ~300 ms fijos cada uno daban ~1,5 s en la
 * acción más frecuente del módulo. La función `hab_mover_requisito` hace las cinco cosas
 * en la misma transacción (ver la migración 20260904000001).
 *
 * De paso desaparece la lectura previa: el sellado de `fecha_envio` se resuelve con un
 * COALESCE adentro del UPDATE, así que ya no hace falta leer el requisito para saber si
 * ya tenía fecha. Y el autor sale de `auth.uid()`, o sea del JWT que ya viaja en la
 * request: la ruta tampoco necesita preguntarle a Supabase quién es el usuario.
 *
 * El historial sigue siendo append-only por RLS: la función es SECURITY INVOKER.
 */
export async function moverRequisito(
  db: DB,
  requisitoId: string,
  estado: EstadoRequisito,
  motivo: string | null,
): Promise<{ otId: number; gestion: BloqueGestion }> {
  const { data, error } = await db.rpc("hab_mover_requisito", {
    p_requisito_id: requisitoId,
    p_estado: estado,
    p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
  return {
    otId: (data as { otId: number }).otId,
    gestion: normalizarBloque(data),
  };
}

/**
 * Marcar TODOS los requisitos de una obra de una vez.
 *
 * La oficina manda un mail con todos los papeles y el cliente contesta "está todo bien":
 * son gestos únicos que el modelo obligaba a registrar de a uno —con el paquete Completo,
 * dieciséis clics por obra—. Los botones por requisito siguen estando: a veces se manda
 * de a uno y se aprueba de a uno, y esto no reemplaza eso, lo acompaña.
 *
 * Sólo mueve lo que corresponde: "marcar todo enviado" no toca lo ya aprobado ni pisa
 * una observación pendiente de corregir, y "aprobar todo" no resucita lo observado sin
 * que alguien lo mire. Un botón masivo que atropella estados es peor que no tenerlo.
 */
export async function marcarTodosLosRequisitos(
  db: DB,
  otId: number,
  estado: "enviado" | "aprobado",
): Promise<{ movidos: number; gestion: BloqueGestion }> {
  // Cuatro idas a la base pasaron a una, por lo mismo que moverRequisito. El registro en
  // el historial va adentro de la función y sólo si movió algo.
  const { data, error } = await db.rpc("hab_mover_todos", { p_ot_id: otId, p_estado: estado });
  if (error) throw new Error(error.message);
  return {
    movidos: (data as { movidos: number }).movidos,
    gestion: normalizarBloque(data),
  };
}

/**
 * Registrar que ya se le consultó al cliente qué papeles pide.
 *
 * Es lo que mueve la obra de "la pelota es nuestra" a "la pelota es del cliente", y
 * ahora es un gesto propio en vez de un efecto del triage.
 */
export async function registrarConsulta(db: DB, otId: number, autorId: string | null): Promise<void> {
  const { error } = await db
    .from("hab_ots")
    .update({ hab_fecha_consulta: hoyISO(), sync_estado: "pendiente" })
    .eq("odoo_ot_id", otId);
  if (error) throw new Error(error.message);
  await registrarGestion(db, otId, "consulta", "Se le consultó al cliente qué documentación pide", autorId);
}

/**
 * Declarar la obra habilitada, o revertir esa declaración.
 *
 * Al habilitar, `motivo` sólo se guarda cuando faltan requisitos por aprobar: es la
 * excepción documentada, el mismo patrón que el candado usa para el expediente faltante.
 * Existe porque a veces el cliente autoriza por teléfono y los papeles llegan después, y
 * un sistema que no admite eso se termina esquivando.
 *
 * Al revertir, `motivo` es obligatorio (decisión de JS, 09/10): Operaciones recibe un
 * aviso crítico, y un "se revirtió" sin porqué no le dice qué revisar. Corrientes 4285 se
 * revirtió el 07/10 y nadie sabía por qué.
 *
 * NO SE HABILITA UNA OBRA SIN TRIAR. Quedaba verde en Odoo pero seguía en "Recién
 * llegadas" y no aparecía en "Habilitadas", que filtra por triage. Primero se decide si
 * aplica.
 */
export async function declararHabilitacion(
  db: DB,
  otId: number,
  opts: { habilitar: boolean; motivo: string | null; autorId: string | null },
): Promise<void> {
  if (opts.habilitar) {
    const { data: cab, error: e0 } = await db
      .from("hab_ots").select("triage").eq("odoo_ot_id", otId).maybeSingle();
    if (e0) throw new Error(e0.message);
    if (!cab?.triage) {
      throw new OperacionInvalida("Primero decidí si la habilitación aplica: la obra todavía no se trió");
    }
  }

  const { error } = await db
    .from("hab_ots")
    .update(
      opts.habilitar
        ? {
            habilitada_el: hoyISO(),
            habilitada_por: opts.autorId,
            habilitada_motivo: opts.motivo,
            sync_estado: "pendiente",
          }
        : { habilitada_el: null, habilitada_por: null, habilitada_motivo: null, sync_estado: "pendiente" },
    )
    .eq("odoo_ot_id", otId);
  if (error) throw new Error(error.message);

  await registrarGestion(
    db,
    otId,
    "habilitacion",
    opts.habilitar
      ? opts.motivo
        ? `Habilitada por excepción — ${opts.motivo}`
        : "Habilitada con todos los requisitos aprobados"
      : `${PREFIJO_REVERSION}${opts.motivo ? ` — ${opts.motivo}` : ""}`,
    opts.autorId,
  );
}

/** Con esto empieza el detalle de toda reversión: es lo que cuenta cuántas hubo. */
export const PREFIJO_REVERSION = "Se revirtió la habilitación";

/**
 * Cuántas veces se revirtió la habilitación de una obra. Los avisos a Operaciones llevan
 * este número en la clave (ver la ruta de habilitación): sin él, la segunda reversión y la
 * re-habilitación posterior no avisaban, porque la clave ya existía.
 *
 * Cuenta también las viejas, que se guardaban como "aprobacion".
 */
export async function contarReversiones(db: DB, otId: number): Promise<number> {
  const { count, error } = await db
    .from("hab_gestiones")
    .select("id", { count: "exact", head: true })
    .eq("odoo_ot_id", otId)
    .in("tipo", ["habilitacion", "aprobacion"])
    .like("detalle", `${PREFIJO_REVERSION}%`);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

// ─── Requisitos: agregar, quitar, cambiar de paquete ────────────────────────
//
// TODO QUEDA EN EL HISTORIAL desde el 09/10. Antes agregar un requisito, borrarlo o
// cambiar de paquete no dejaba rastro, y el módulo promete lo contrario: "un error se
// corrige agregando, no tapando". Va como tipo `requisitos`.

export async function agregarRequisito(
  db: DB, otId: number, nombre: string, autorId: string | null,
): Promise<void> {
  const { data } = await db
    .from("hab_requisitos").select("orden").eq("odoo_ot_id", otId)
    .order("orden", { ascending: false }).limit(1).maybeSingle();
  const { error } = await db.from("hab_requisitos").insert({
    odoo_ot_id: otId, nombre, origen: "manual", orden: (data?.orden ?? 0) + 10,
  });
  if (error) throw new Error(error.message);
  await registrarGestion(db, otId, "requisitos", `Se agregó: ${nombre}`, autorId);
}

// ─── Sistemas #6: plataforma, grupos y lo que se le deja a Logística ────────

/**
 * Los papeles de la obra se cargan en una plataforma del cliente (y cuál). Queda en el
 * historial sólo si cambió algo: guardar el mismo nombre dos veces no es un hecho.
 */
export async function guardarPlataforma(
  db: DB, otId: number, porPlataforma: boolean, nombre: string | null, autorId: string | null,
): Promise<void> {
  const limpio = porPlataforma ? nombre?.trim() || null : null;
  const { data: antes, error: e0 } = await db
    .from("hab_ots").select("por_plataforma, plataforma_nombre").eq("odoo_ot_id", otId).single();
  if (e0) throw new Error(e0.message);
  if (antes.por_plataforma === porPlataforma && (antes.plataforma_nombre ?? null) === limpio) return;
  const { error } = await db
    .from("hab_ots").update({ por_plataforma: porPlataforma, plataforma_nombre: limpio }).eq("odoo_ot_id", otId);
  if (error) throw new Error(error.message);
  await registrarGestion(
    db, otId, "requisitos",
    porPlataforma ? `Se cargan por plataforma${limpio ? `: ${limpio}` : ""}` : "Ya no se cargan por plataforma",
    autorId,
  );
}

/** Mover un papel a Operarios / Empresa / Vehículos. */
export async function cambiarGrupoRequisito(
  db: DB, otId: number, requisitoId: string, grupo: GrupoRequisito, autorId: string | null,
): Promise<void> {
  const { data, error } = await db
    .from("hab_requisitos").update({ grupo }).eq("id", requisitoId).eq("odoo_ot_id", otId)
    .select("nombre").single();
  if (error) throw new Error(error.message);
  await registrarGestion(db, otId, "requisitos", `${data.nombre}: va en ${GRUPO_LABEL[grupo]}`, autorId);
}

/**
 * Lo que Habilitaciones le deja a Logística. Vive en Odoo (x_hab_obs) porque lo lee el
 * tablero, que no depende de Supabase; el historial dice quién lo cambió y qué dejó.
 */
export async function guardarParaLogistica(
  db: DB, otId: number, texto: string | null, autorId: string | null,
): Promise<void> {
  const limpio = texto?.trim() || null;
  await escribirParaLogistica(otId, limpio);
  await registrarGestion(db, otId, "logistica", limpio ?? "Se borraron las observaciones para Logística", autorId);
}

/**
 * Sacar un requisito que el cliente no pide.
 *
 * SÓLO SI ESTÁ PENDIENTE. Uno enviado o aprobado es trabajo hecho ante el cliente —la misma
 * regla que aplicarPaquete—, y antes se borraba con un clic, aprobados incluidos. Si de
 * verdad hay que sacarlo, primero se vuelve a pendiente, y eso también queda registrado.
 *
 * Se llevan sus archivos: antes quedaban sueltos en Storage, colgando de un requisito que
 * ya no existía y sin forma de verlos desde la app.
 */
export async function borrarRequisito(
  db: DB, requisitoId: string, autorId: string | null,
): Promise<number> {
  const { data, error: e0 } = await db
    .from("hab_requisitos").select("odoo_ot_id, nombre, estado").eq("id", requisitoId).single();
  if (e0) throw new Error(e0.message);
  if (data.estado !== "pendiente") {
    throw new OperacionInvalida(
      "Sólo se puede quitar un requisito pendiente. Si ya se mandó o se aprobó, primero volvelo a pendiente",
    );
  }
  const otId = data.odoo_ot_id as number;

  const prefijo = `habilitaciones/${otId}/${requisitoId}`;
  const { data: archivos } = await db.storage.from(BUCKET).list(prefijo);
  const nombres = (archivos ?? []).filter((f) => f.id !== null).map((f) => f.name);
  if (nombres.length > 0) {
    const { error: e1 } = await db.storage.from(BUCKET).remove(nombres.map((n) => `${prefijo}/${n}`));
    if (e1) throw new Error(e1.message);
  }

  const { error } = await db.from("hab_requisitos").delete().eq("id", requisitoId);
  if (error) throw new Error(error.message);

  await registrarGestion(
    db,
    otId,
    "requisitos",
    `Se quitó: ${data.nombre}${nombres.length > 0 ? ` (con ${nombres.length === 1 ? "su archivo" : `sus ${nombres.length} archivos`}: ${nombres.join(", ")})` : ""}`,
    autorId,
  );
  return otId;
}

// ─── Notas ──────────────────────────────────────────────────────────────────

// Las notas de la obra viven en ot_comentarios, la misma tabla que el panel del tablero,
// pero en OTRO ÁMBITO: acá es 'habilitacion' y allá 'operaciones'. Son dos conversaciones
// sobre la misma OT con dos interlocutores distintos — con el área de SyH del cliente por
// los papeles, y con quien está en la obra por la jornada— y compartieron hilo durante un
// día. El panel del tablero terminó mostrando 19 líneas de trámite y una sola útil.
//
// La tabla tiene UN SOLO DUEÑO (src/lib/comentarios-ot.ts) y este módulo la usa a través
// de él. El ámbito se clava acá, no lo eligen las rutas: que una ruta pueda decidir en
// qué conversación escribe es exactamente cómo se vuelven a mezclar.
//
// `notasFijadasDe` ya no existe: la usaba el panel del tablero para mostrar sólo lo
// fijado, y de 20 notas cargadas había CERO fijadas — o sea, el panel nunca mostró una.
// Ahora cada pantalla muestra su hilo entero y el pin sólo decide el orden.

const AMBITO_HAB = "habilitacion" as const;

export function agregarNota(db: DB, otId: number, texto: string, fijada: boolean) {
  return comentar(db, otId, texto, AMBITO_HAB, fijada);
}

export { fijarComentario as fijarNota, borrarComentario as borrarNota };

// ─── Sincronización con Odoo ────────────────────────────────────────────────

/**
 * Deriva los inputs desde los requisitos y los empuja a Odoo.
 *
 * Se llama SIEMPRE desde `after()`, fuera del camino crítico: la UI ya es optimista y
 * ninguna pantalla depende de que Odoo haya contestado. Un fallo acá no puede tirar
 * abajo la escritura que el usuario pidió; queda marcado y la reconciliación lo repara.
 */
export async function sincronizarOt(db: DB, otId: number): Promise<void> {
  const { data: cab, error } = await db
    .from("hab_ots")
    .select("triage, triage_fecha, hab_fecha_consulta, hab_vencimiento, habilitada_el, sync_intentos")
    .eq("odoo_ot_id", otId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  const { data: reqs, error: e2 } = await db
    .from("hab_requisitos").select("*").eq("odoo_ot_id", otId).order("orden");
  if (e2) throw new Error(e2.message);

  const inputs = derivarInputs(
    (reqs ?? []) as Requisito[],
    {
      hab_fecha_consulta: cab?.hab_fecha_consulta ?? null,
      hab_vencimiento: cab?.hab_vencimiento ?? null,
    },
    {
      triage: cab?.triage ?? null,
      habilitadaEl: cab?.habilitada_el ?? null,
      // Una obra que no aplica queda habilitada desde el día en que se decidió que no
      // aplicaba: es la fecha que corresponde mostrar, no la de hoy.
      triadaEl: cab?.triage_fecha ? String(cab.triage_fecha).slice(0, 10) : null,
    },
  );

  try {
    await escribirInputs(otId, inputs);
    await guardarEspejo(db, otId, inputs, { ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await guardarEspejo(db, otId, inputs, { ok: false, error: msg, intentos: (cab?.sync_intentos ?? 0) + 1 });
    throw e;
  }
}

async function guardarEspejo(
  db: DB,
  otId: number,
  inputs: InputsHabilitacion,
  res: { ok: boolean; error?: string; intentos?: number },
): Promise<void> {
  await db.from("hab_ots").update({
    ...inputs,
    sync_estado: res.ok ? "sincronizado" : "error",
    sync_error: res.ok ? null : (res.error ?? "").slice(0, 500),
    sync_intentos: res.ok ? 0 : (res.intentos ?? 1),
    sync_fecha: new Date().toISOString(),
  }).eq("odoo_ot_id", otId);
}

/**
 * Red de seguridad. Recalcula los inputs de todas las OTs que quedaron `pendiente` o
 * `error` y repara Odoo. Idempotente: `derivarInputs` sale de las fechas de los propios
 * requisitos, no de `hoy`, así que correrlo dos veces da lo mismo.
 *
 * Marca `huerfana` —no borra— la fila cuya OT ya no existe en Odoo. Borrar en cascada
 * desde un sistema que no controlamos es la forma de perder datos sin enterarse.
 */
export async function reconciliar(db: DB): Promise<{ reparadas: number; fallidas: number; huerfanas: number }> {
  const { data, error } = await db
    .from("hab_ots").select("odoo_ot_id").in("sync_estado", ["pendiente", "error"]).limit(200);
  if (error) throw new Error(error.message);

  const ids = (data ?? []).map((f) => f.odoo_ot_id as number);
  if (ids.length === 0) return { reparadas: 0, fallidas: 0, huerfanas: 0 };

  const vivas = await otsExistentes(ids);
  const huerfanas = ids.filter((id) => !vivas.has(id));
  if (huerfanas.length > 0) {
    await db.from("hab_ots").update({ sync_estado: "huerfana" }).in("odoo_ot_id", huerfanas);
  }

  let reparadas = 0;
  let fallidas = 0;
  for (const id of ids.filter((i) => vivas.has(i))) {
    try {
      await sincronizarOt(db, id);
      reparadas++;
    } catch {
      fallidas++;
    }
  }
  return { reparadas, fallidas, huerfanas: huerfanas.length };
}
