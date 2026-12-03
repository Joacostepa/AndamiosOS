// Creación de alertas. Un solo lugar por el que pasan todos los avisos de la app.
//
// POR QUÉ NO SON TRIGGERS DE POSTGRES: los tres avisos hablan de OTs, y las OTs viven en
// Odoo. Un trigger sobre `hab_ots` sólo tendría el `odoo_ot_id` a mano, así que el aviso
// diría "OT 8412" en vez de "Armado · S01933 · Granz SRL" — que es lo único que le
// permite a alguien decidir si le importa sin abrir nada. El título hay que ir a
// buscarlo a Odoo, y eso no se hace desde un trigger.
//
// LA IDEMPOTENCIA ES DE LA BASE, NO DEL CÓDIGO: `alertas.clave` tiene un índice único, y
// acá se inserta con ignoreDuplicates. Por eso el barrido diario puede reinsertar los
// mismos avisos sin pensar, y por eso dos pestañas abiertas a la vez no duplican nada.
// Ningún llamador necesita saber qué ya avisó.

import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Rol } from "@/lib/auth/acceso";
import { enviarASlack } from "./slack";

type DB = SupabaseClient;

/**
 * Los avisos que existen hoy.
 *
 * `ot_urgente` sale de `x_urgencia = alta` en Odoo, un campo que hoy nadie marca (medido
 * el 2026-09-01: 60 OTs activas en baja, 4 en media, 0 en alta). El aviso está bien y no
 * va a sonar hasta que alguien marque una — por eso la ficha de OT ahora tiene el botón
 * para marcarla desde la app, que antes obligaba a entrar a Odoo.
 *
 * `ot_deshabilitada` es el reverso de `ot_habilitada`, y existe porque faltaba la mitad
 * fea del par: habilitar avisaba "ya se puede programar" y revertir no avisaba nada. Si la
 * obra ya se había planificado con esa habilitación, quien planifica no se enteraba de que
 * se cayó — se enteraba el día que la cuadrilla no podía entrar a la obra.
 */
export type TipoAlerta =
  | "ot_nueva" | "ot_habilitada" | "ot_urgente" | "ot_deshabilitada"
  /**
   * Una obra pospuesta en Habilitaciones volvió a la bandeja, o Operaciones la planificó. Y
   * desde el 09/10, una que esperaba el permiso: salió, o faltan 10 días para armar.
   */
  | "hab_pospuesta"
  /**
   * Novedad de un expediente de TAD: observado, permiso emitido, archivado. Los crea el
   * robot (robot/worker-tad.mjs) directo en la tabla, no por crearAlertas: corre fuera de
   * Next. Están acá para que la campanita y Slack los conozcan.
   */
  | "permiso_novedad"
  /** El robot de TAD no puede revisar (login, TAD caído, pantalla cambiada). */
  | "permiso_robot"
  /** Endoso de la póliza: quedó lista, no se pudo revisar, o Segucom no la sube. */
  | "permiso_endoso"
  /**
   * El asistente comercial le avisa algo a los administradores (el "avisar a Joaquín" del
   * criterio: la misma dirección ya cotizada por otro vendedor, un caso que no encaja).
   * SÓLO CAMPANITA: no sale a Slack, así el modelo lo puede usar sin pedir confirmación.
   */
  | "asistente_aviso"
  /**
   * Pañol (docs/panol/modulo.md §7). Los crea el barrido diario a partir de la misma bandeja
   * que ve el encargado (src/lib/panol/avisos.ts). Van a `deposito` y al canal del pañol.
   */
  | "panol_ajuste" | "panol_stock" | "panol_vencida" | "panol_faltante" | "panol_inspeccion"
  | "panol_sin_alta" | "panol_resumen" | "panol_baja"
  /**
   * Hoja del día (docs/equipos-del-dia/modulo.md §8 y §9): sólo los rojos (hojas sin mandar a
   * las 19, sin abrir a las 6:30, un "No pude" del chofer, nadie busca a una cuadrilla). Los
   * crea la lectura del día (src/lib/hoja-dia/servicio.ts). SÓLO CAMPANITA en la fase 1: el
   * "No pude" a #logistica-operativa es de la fase 2.
   */
  | "hoja_dia"
  /**
   * Legajos ↔ empleados de Odoo (src/lib/personal/sync-odoo.ts): un legajo que se creó solo,
   * o un empleado que no se pudo cruzar (dos legajos con el mismo nombre, sin régimen). Van
   * a CADA persona con Legajos en editar (destinatarioId), no a un rol. SÓLO CAMPANITA.
   */
  | "personal_odoo"
  /**
   * Sistemas (docs/sistemas/contrato.md §5): un reporte nuevo (`sistemas_reporte`) o uno que
   * frena el trabajo (`sistemas_bloqueante`, el único que sale a Slack #sistemas) les llega a
   * CADA revisor; `sistemas_novedad` (cambio de estado o mensaje de Sistemas) a quien reportó;
   * `sistemas_respuesta` (mensaje o «Sigue pasando» de quien reportó) a los revisores. Los
   * títulos nunca llevan la descripción: cualquier admin ve todas las alertas.
   */
  | "sistemas_reporte" | "sistemas_bloqueante" | "sistemas_novedad" | "sistemas_respuesta"
  /**
   * Guardias y comodines del tablero (docs/tablero-planificacion/guardias-contrato.md). Los
   * crea el servidor con la service role, UNA FILA POR PERSONA (destinatarioId) y con
   * espejoSlack sólo en la primera, como Sistemas:
   *   · `guardia_puesta`: la corrida del viernes dice qué guardias puso y cuáles no entraron
   *     (a Planificación y a JS; sale a #planificacion si hay webhook);
   *   · `guardia_relleno`: a las 13 h, una guardia de mañana sigue libre y estos son los
   *     candidatos para rellenarla (a Planificación; sólo campanita);
   *   · `guardia_solicitud`: alguien pidió autorización (a JS; sale a #planificacion,
   *     destacado: es lo único de esto que espera una respuesta);
   *   · `guardia_respuesta`: JS aprobó o rechazó (a quien pidió; sólo campanita);
   *   · `comodin_vencido`: YA NO SE CREA. Avisaba un desarme que pasaba los 7 días hábiles
   *     como comodín; desde el 18/10 el comodín es una marca manual sin vencimiento
   *     (guardias-contrato.md §2, decidido por JS). Queda en el tipo para que las alertas
   *     que ya se crearon se sigan leyendo y Slack siga sabiendo cómo dibujarlas;
   *   · `guardia_problema`: algo de una guardia quedó a medias y hay que mirarlo a mano (el
   *     corrimiento corrió las obras pero no pudo marcar la guardia que pisaron). A
   *     Planificación; sólo campanita.
   * La palabra "guardia" no sale de la oficina: ninguno de estos va al capataz.
   */
  | "guardia_puesta" | "guardia_relleno" | "guardia_solicitud" | "guardia_respuesta" | "comodin_vencido"
  | "guardia_problema"
  /**
   * Sistemas #15: Planificación sumó una obra a HOY (la creó o la movió desde otro día). A
   * Agustina (destinatarioId), para que mande el aviso de obra que ya no estaba en la lista
   * de la mañana. SÓLO CAMPANITA. Ver src/lib/habilitaciones/aviso-obra.ts.
   */
  | "hab_obra_hoy";

export type Prioridad = "baja" | "media" | "alta" | "critica";

export type NuevaAlerta = {
  tipo: TipoAlerta;
  /** Identidad de negocio. Ver claveDe(). */
  clave: string;
  titulo: string;
  descripcion?: string | null;
  prioridad?: Prioridad;
  /** Ruta interna de la app. El aviso tiene que llevar a algún lado. */
  enlace?: string | null;
  /** null = todos. Por defecto van a operaciones (salvo que vaya a una persona). */
  destinatarioRol?: Rol | null;
  /** Una persona puntual (user_profiles.id). Con esto el rol por defecto pasa a null. */
  destinatarioId?: string | null;
  /**
   * false = sólo campanita, aunque el tipo vaya a un canal. Para un aviso que se crea una vez
   * por destinatario (el bloqueante de Sistemas, una fila por revisor) y tiene que salir a
   * Slack UNA sola vez: la primera fila lleva true y el resto false. Por defecto, true.
   */
  espejoSlack?: boolean;
};

/**
 * La clave que hace idempotente al aviso.
 *
 * Un aviso por tipo y por OT, PARA SIEMPRE: si una obra se habilita, se revierte y se
 * vuelve a habilitar, el segundo aviso no se crea. Es a propósito — la campanita cuenta
 * novedades, no transiciones, y repetir el mismo cartel es la forma más rápida de que la
 * gente deje de mirarlo. El historial de idas y vueltas ya vive en hab_gestiones.
 */
export function claveDe(tipo: TipoAlerta, otId: number, sufijo?: string): string {
  // El sufijo es para los avisos que SÍ se repiten por obra con sentido distinto cada vez:
  // "Operaciones planificó la obra pospuesta para el 7/10" y, si la mueven, "…para el 2/10"
  // son dos novedades. Sigue siendo idempotente: la misma fecha no avisa dos veces.
  return sufijo ? `${tipo}:${otId}:${sufijo}` : `${tipo}:${otId}`;
}

/**
 * Inserta las que falten y devuelve cuántas se crearon de verdad.
 *
 * No tira si algo falla: un aviso que no se pudo crear no puede voltear la operación que
 * lo originó —habilitar una obra, abrir la bandeja—. Queda en el log del servidor.
 */
export async function crearAlertas(db: DB, alertas: NuevaAlerta[]): Promise<number> {
  if (alertas.length === 0) return 0;

  const filas = alertas.map((a) => ({
    tipo: a.tipo,
    clave: a.clave,
    titulo: a.titulo,
    descripcion: a.descripcion ?? null,
    prioridad: a.prioridad ?? "media",
    enlace: a.enlace ?? null,
    destinatario_rol: a.destinatarioRol !== undefined ? a.destinatarioRol : a.destinatarioId ? null : "operativo",
    destinatario_id: a.destinatarioId ?? null,
  }));

  // `clave` además de `id` porque con ignoreDuplicates el select devuelve SÓLO las filas
  // que se insertaron, y la clave es lo que permite volver de esas filas a los avisos
  // originales para mandarlos a Slack. Sin ella habría que adivinar cuáles fueron.
  const { data, error } = await db
    .from("alertas")
    .upsert(filas, { onConflict: "clave", ignoreDuplicates: true })
    .select("id, clave");

  if (error) {
    console.error("[alertas] no se pudieron crear los avisos", error.message);
    return 0;
  }

  const creadas = data ?? [];
  if (creadas.length > 0) {
    const nuevas = new Set(creadas.map((f) => f.clave as string));
    espejarEnSlack(alertas.filter((a) => nuevas.has(a.clave) && a.espejoSlack !== false));
  }
  return creadas.length;
}

/**
 * Empuja los avisos nuevos a Slack sin hacer esperar a nadie.
 *
 * VA EN after() Y NO SE ESPERA. crearAlertas() se llama desde el render de la bandeja de
 * habilitaciones, que es una pantalla que la gente abre todo el día: sumarle dos POST a
 * Slack —cada uno con su viaje de red— sería pagar latencia visible por un mensaje que a
 * nadie le urge medio segundo antes. Un `void promesa` suelto tampoco sirve, porque en
 * serverless la función se congela al devolver la respuesta y el fetch queda a mitad de
 * camino; `after()` es lo que mantiene viva la instancia hasta que termine.
 *
 * ESTÁ ACÁ ADENTRO Y NO EN CADA LLAMADOR a propósito: son cinco lugares los que crean
 * avisos hoy y van a ser más. Colgado del único punto por el que pasan todos, un aviso
 * nuevo llega a Slack sin que quien lo escriba tenga que acordarse de nada.
 */
function espejarEnSlack(nuevas: NuevaAlerta[]): void {
  if (nuevas.length === 0) return;
  try {
    after(() => enviarASlack(nuevas));
  } catch {
    // after() exige un contexto de request. Si algún día esto se llama desde un script
    // suelto, el aviso ya quedó guardado en la base y sólo se pierde el eco en Slack.
    void enviarASlack(nuevas);
  }
}
