// El vínculo charla ↔ presupuesto (rediseño de Comercial, etapa 1; JS, 10/12). SOLO server-side,
// con service role, detrás de exigirModulo en cada ruta. docs/comercial/rediseno/propuesta.md §2.4.
//
//   · crearDesdeCharla: «Cotizar con estos datos» (la ficha de Tomás), «Abrir en el cotizador»
//     (la tarjeta de Tomás) o «Editar el S0» (la última propuesta de la charla). Crea un
//     presupuesto del cotizador rápido atado a la charla (asistente_conversaciones.cli_conversacion_id),
//     ya completo, con las fotos y los planos copiados y la dirección verificada (el catastro, si
//     Tomás no lo consultó, y el conflicto de canal). Si ya hay uno en curso, abre ése.
//   · franjaParaCharla: lo que muestra la franja «Presupuesto» de la charla (lo ve todo el equipo,
//     decisión 12).
//   · seguirYo: otro sigue el presupuesto que empezó alguien (decisión 12): queda registrado en
//     la charla.
//   · alMandarDesdeCotizador: después de que la propuesta salió por la charla (decisión 13), la
//     tarjeta pendiente se cierra como «tomada» y la charla vuelve a Tomás.

import type { SupabaseClient } from "@supabase/supabase-js";
import { recalcular, normalizarBorrador } from "@/lib/asistente/borrador";
import { guardarBorrador, leerBorrador, vendedorDe, type Conversacion } from "@/lib/asistente/datos";
import { consultarLote } from "@/lib/catastro/caba";
import { conflictoCanal } from "@/lib/odoo/comercial";
import { abrirConversacion } from "@/lib/asistente/nueva-conversacion";
import { leerFicha, type FichaSofia } from "@/lib/clientes/herramientas";
import { fichaParaOtraCotizacion } from "@/lib/clientes/otro-pedido";
import { leerPayloadAlquiler } from "@/lib/clientes/aprobacion-alquiler";
import { leerCharla, nombresDe } from "@/lib/clientes/bandeja";
import { anotarEvento } from "@/lib/clientes/webhook";
import { pastilla, telefonoLegible, type CharlaListada } from "@/lib/clientes/vista";
import {
  armarDesdeCharla, elegirArchivosCharla, extensionDe, franjaDeCharla, loteDeLaFicha, ultimaPropuestaConMomento,
  type ArchivoCharla, type ArchivoHilo, type EntradaCharla, type Franja, type Precarga, type PresupuestoDeCharla, type TarjetaDeCharla,
  type VerificacionDireccion,
} from "./desde-charla";
import { hoyBA, leerTarifas } from "./servidor";
import { leerCharlaConIa, type PropuestaIA } from "./interpretar";
import {
  charlaParaIa, filtrarParaCharla, legiblePorIa, MAX_PARA_IA, nuevosDesde, sumarPropuestas, type LecturaCharla, type RenglonHilo,
} from "./leer-charla";
import { conclusionCanal, resumenCortoBorrador } from "@/lib/asistente/herramientas";

type Db = SupabaseClient;
export type Quien = { id: string; nombre: string };

const BUCKET = "comercial";

function falla(que: string, e: { message: string } | null): never {
  throw new Error(`${que}: ${e?.message ?? "sin detalle"}`);
}

/** Un error para la pantalla, con el código HTTP. */
export class ErrorCharla extends Error {
  constructor(mensaje: string, readonly status: number, readonly datos?: Record<string, unknown>) {
    super(mensaje);
  }
}

type FilaCharla = { id: string; telefono: string; ficha: FichaSofia; perfil: string | null };

async function leerFichaCharla(db: Db, charlaId: string): Promise<FilaCharla> {
  const { data, error } = await db.from("cli_conversaciones").select("id, telefono, ficha, nombre_perfil").eq("id", charlaId).maybeSingle();
  if (error) falla("No se pudo leer la charla", error);
  if (!data) throw new ErrorCharla("No existe esa charla.", 404);
  return { id: data.id as string, telefono: data.telefono as string, ficha: leerFicha(data.ficha, data.telefono as string), perfil: (data.nombre_perfil as string | null) ?? null };
}

// ── Los presupuestos atados a la charla ─────────────────────────────────────────────────

export type PresupuestoAtado = PresupuestoDeCharla & { borradorId: string | null; precarga: Precarga | null };

export async function presupuestosDeCharla(db: Db, charlaId: string): Promise<PresupuestoAtado[]> {
  const { data, error } = await db
    .from("asistente_conversaciones")
    .select("id, usuario_id, borrador_id, created_at, precarga")
    .eq("cli_conversacion_id", charlaId)
    .eq("estado", "activa")
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) falla("No se pudieron leer los presupuestos de la charla", error);
  const convs = (data ?? []) as { id: string; usuario_id: string; borrador_id: string | null; created_at: string; precarga: Precarga | null }[];
  if (!convs.length) return [];
  const ids = convs.map((c) => c.borrador_id).filter((x): x is string => !!x);
  const [{ data: bs }, nombres] = await Promise.all([
    ids.length
      ? db.from("cotizacion_borradores").select("id, estado, odoo_venta_nombre, updated_at, neto:resultado->totales->subtotal").in("id", ids)
      : Promise.resolve({ data: [] }),
    nombresDe(db, convs.map((c) => c.usuario_id)),
  ]);
  type B = { id: string; estado: PresupuestoDeCharla["estado"]; odoo_venta_nombre: string | null; updated_at: string; neto: number | string | null };
  const porId = new Map(((bs ?? []) as B[]).map((b) => [b.id, b]));
  return convs.map((c) => {
    const b = c.borrador_id ? porId.get(c.borrador_id) : undefined;
    const neto = b?.neto === null || b?.neto === undefined ? null : Number(b.neto);
    return {
      id: c.id, borradorId: c.borrador_id, precarga: c.precarga ?? null,
      duenoId: c.usuario_id, duenoNombre: nombres.get(c.usuario_id) ?? "otra persona",
      estado: b?.estado ?? "en_curso", venta: b?.odoo_venta_nombre ?? null,
      neto: neto !== null && Number.isFinite(neto) ? neto : null,
      actualizado: b?.updated_at ?? c.created_at,
    };
  });
}

/** La tarjeta de Tomás con precio que espera un OK (la más nueva). */
async function tarjetaPendiente(db: Db, charlaId: string): Promise<TarjetaDeCharla | null> {
  const { data } = await db
    .from("cli_aprobaciones")
    .select("id, numero, carril, monto_propuesto")
    .eq("conversacion_id", charlaId)
    .eq("tipo", "precio")
    .eq("estado", "pendiente")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const monto = data.monto_propuesto === null ? null : Number(data.monto_propuesto);
  return { id: data.id as string, numero: Number(data.numero), monto: monto !== null && Number.isFinite(monto) ? monto : null, sinPrecio: data.carril === "simple" };
}

/** La última propuesta (S0) que salió por la charla, y cuándo: plantillas, avisos y tarjetas aprobadas. */
async function ultimaPropuesta(db: Db, charlaId: string): Promise<{ s0: string; momento: string } | null> {
  const [{ data: hilo }, { data: tarjetas }] = await Promise.all([
    db.from("cli_hilo")
      .select("texto, nombre:adjunto->>nombre, momento")
      .eq("conversacion_id", charlaId)
      .or("autor.eq.plantilla,direccion.eq.evento")
      .order("momento", { ascending: false })
      .limit(60),
    db.from("cli_aprobaciones")
      .select("odoo_venta_nombre, decidido_at")
      .eq("conversacion_id", charlaId)
      .not("odoo_venta_nombre", "is", null)
      .in("estado", ["aprobada", "corregida", "falta_plantilla"])
      .order("decidido_at", { ascending: false })
      .limit(5),
  ]);
  const filas = [
    ...((hilo ?? []) as { texto: string | null; nombre: string | null; momento: string }[]).filter((h) => /propuesta/i.test(`${h.texto ?? ""} ${h.nombre ?? ""}`)),
    ...((tarjetas ?? []) as { odoo_venta_nombre: string; decidido_at: string | null }[]).map((t) => ({ texto: t.odoo_venta_nombre, nombre: null, momento: t.decidido_at ?? "" })),
  ];
  return ultimaPropuestaConMomento(filas);
}

export type FranjaCharla = { franja: Franja; puedeCotizar: boolean };

export async function franjaParaCharla(db: Db, charlaId: string, yo: string, puedeCotizar: boolean): Promise<FranjaCharla> {
  const [charla, presupuestos, tarjeta, s0] = await Promise.all([
    leerFichaCharla(db, charlaId), presupuestosDeCharla(db, charlaId), tarjetaPendiente(db, charlaId), ultimaPropuesta(db, charlaId),
  ]);
  return { franja: franjaDeCharla({ puedeCotizar, yo, presupuestos, tarjeta, ultimaPropuesta: s0?.s0 ?? null, ultimaPropuestaAt: s0?.momento ?? null, ficha: charla.ficha }), puedeCotizar };
}

// ── Crear el presupuesto desde la charla ────────────────────────────────────────────────

/** Los renglones del hilo con un archivo (fotos, planos), los más nuevos primero. */
async function archivosDelHilo(db: Db, charlaId: string): Promise<ArchivoHilo[]> {
  const { data, error } = await db
    .from("cli_hilo")
    .select("id, direccion, tipo, adjunto, momento")
    .eq("conversacion_id", charlaId)
    .not("adjunto->>path", "is", null)
    .order("momento", { ascending: false })
    .limit(200);
  if (error) return [];
  return ((data ?? []) as { id: string; direccion: ArchivoHilo["direccion"]; tipo: string; adjunto: Record<string, unknown> | null; momento: string }[]).map((f) => ({
    id: f.id, direccion: f.direccion, tipo: f.tipo, momento: f.momento,
    path: typeof f.adjunto?.path === "string" ? f.adjunto.path : null,
    mime: typeof f.adjunto?.mime === "string" ? f.adjunto.mime : null,
    nombre: typeof f.adjunto?.nombre === "string" ? f.adjunto.nombre : null,
  }));
}

/** Copia esos archivos de la charla a los adjuntos del presupuesto. Los que fallan no van. */
async function copiarAlPresupuesto(db: Db, convId: string, elegidos: ArchivoHilo[], o: { fachadaId: string | null; prefijo: string; nuevo?: boolean }): Promise<ArchivoCharla[]> {
  const copias = await Promise.all(elegidos.map(async (x, i): Promise<ArchivoCharla | null> => {
    const destino = `adjuntos/${convId}/${o.prefijo}-${i + 1}-${x.id.slice(0, 8)}.${extensionDe(x.mime!)}`;
    const { error: e } = await db.storage.from(BUCKET).copy(x.path!, destino);
    if (e) {
      console.error("[cotizador] copiar archivo de la charla", x.id, e.message);
      return null;
    }
    return { path: destino, nombre: x.nombre ?? `archivo-${i + 1}`, mime: x.mime!, fachada: x.id === o.fachadaId, hiloId: x.id, momento: x.momento, ...(o.nuevo ? { nuevo: true } : {}) };
  }));
  return copias.filter((c): c is ArchivoCharla => c !== null);
}

/** Copia las fotos y los planos de la charla a los adjuntos del presupuesto (decisión 19). */
async function copiarArchivos(db: Db, charlaId: string, convId: string, smp: string | null, desde: string | null = null): Promise<ArchivoCharla[]> {
  // Con otro pedido, sólo lo de después (las fotos de la otra obra no van).
  const elegidos = elegirArchivosCharla((await archivosDelHilo(db, charlaId)).filter((x) => !desde || x.momento > desde), smp);
  const fachada = elegidos[0] && elegidos[0].direccion === "saliente" ? elegidos[0].id : null;
  return copiarAlPresupuesto(db, convId, elegidos, { fachadaId: fachada, prefijo: "charla" });
}

/** Lo que dejó Tomás en una tarjeta, para la precarga (según el carril). */
function entradaDeTarjeta(fila: { numero: number; carril: string | null; payload: Record<string, unknown> | null }): Partial<EntradaCharla> {
  const numero = Number(fila.numero);
  const payload = fila.payload ?? {};
  if (fila.carril === "alquiler") {
    try {
      const lineas = leerPayloadAlquiler(payload).resultado.precio?.lineas ?? [];
      return lineas.length ? { alquiler: { numero, lineas } } : {};
    } catch {
      return {};
    }
  }
  if (fila.carril === "simple") {
    const piezas = ((payload.alquiler as { piezas?: { descripcion: string; cantidad: number }[] } | undefined)?.piezas ?? []).filter((p) => p && typeof p.descripcion === "string");
    return { simple: { numero, piezas } };
  }
  if (payload.datos && typeof payload.datos === "object") return { tarjeta: { numero, datos: normalizarBorrador(payload.datos) } };
  return {};
}

/** Lo que no contesta en este tiempo queda para verificar en la pantalla: «Cotizar» no espera más. */
const TOPE_VERIFICAR_MS = 8000;

function conTope<T>(p: Promise<T>): Promise<T | null> {
  return Promise.race([p.catch((e) => { console.error("[cotizar desde la charla] verificar la dirección", e); return null; }), new Promise<null>((r) => setTimeout(() => r(null), TOPE_VERIFICAR_MS))]);
}

/**
 * La dirección de la charla, verificada al crear el presupuesto (JS, 15/12: «está fallando lo de
 * buscar si la dirección se cotizó con otro vendedor y tengo que validarla dos veces»): antes el
 * conflicto de canal corría recién al salir del campo de la dirección y al guardar. El catastro,
 * sólo si Tomás no lo consultó y no es de provincia (sólo funciona en CABA); el conflicto de
 * canal, siempre. Lo que no contesta queda en null.
 */
async function verificarDireccionCharla(db: Db, ficha: FichaSofia, usuarioId: string): Promise<VerificacionDireccion | null> {
  const direccion = ficha.direccion?.trim();
  if (!direccion) return null;
  const catastro = ficha.enCaba !== false && !loteDeLaFicha(ficha)
    ? conTope(consultarLote({ direccion, enCaba: ficha.enCaba }).then((r): VerificacionDireccion["catastro"] =>
        r.estado === "encontrado" ? { estado: "encontrado", lote: r.lote }
        : r.estado === "puerta_no_oficial" ? { estado: "puerta_no_oficial" }
        : r.estado === "fuera_de_caba" ? { estado: "fuera_de_caba" }
        : null))
    : Promise.resolve(null);
  const canal = conTope((async () => {
    const [r, vendedor] = await Promise.all([conflictoCanal(direccion), vendedorDe(db, usuarioId)]);
    return conclusionCanal(r, vendedor.tecnicoNombre).texto;
  })());
  const [c, k] = await Promise.all([catastro, canal]);
  return { catastro: c ?? null, canal: k };
}

export type PedidoCotizar = {
  charlaId: string;
  quien: Quien;
  /** «Abrir en el cotizador» desde esta tarjeta de Tomás. */
  aprobacionId?: string | null;
  /** «Editar el S0»: el presupuesto de Odoo a abrir. */
  s0?: string | null;
  /** «Empezar otro» aunque haya uno en curso de otra persona. */
  nuevo?: boolean;
  /**
   * «Nueva cotización» (JS, 29/12): otro pedido en la misma charla, después de una propuesta. Sin
   * el pedido anterior y con la persona que escribe como cliente (otro-pedido.ts); la IA lee sólo
   * lo de después. Si ya hay uno en curso, abre ése (como «Cotizar»).
   */
  otro?: boolean;
};

/**
 * El presupuesto del cotizador para la charla. Si ya hay uno en curso (y no se pidió otro), ése:
 * el propio se abre; el de otra persona devuelve 409 con quién lo tiene (la franja ofrece «Seguir
 * yo» o «Empezar otro»).
 */
export async function crearDesdeCharla(db: Db, p: PedidoCotizar): Promise<{ conversacionId: string; yaEstaba: boolean }> {
  const charla = await leerFichaCharla(db, p.charlaId);
  const atados = await presupuestosDeCharla(db, p.charlaId);
  // Otro pedido: la ficha sin el pedido anterior (o la que ya empezó Tomás) y desde cuándo leer.
  const anterior = p.otro && !p.s0 ? await ultimaPropuesta(db, p.charlaId) : null;
  const otro = p.otro && !p.s0 ? fichaParaOtraCotizacion(charla.ficha, { ultimaPropuestaAt: anterior?.momento ?? null, perfil: charla.perfil, ahora: new Date().toISOString() }) : null;
  const ficha = otro?.ficha ?? charla.ficha;
  const otroDesde = otro?.desde ?? null;

  if (!p.nuevo) {
    const vivos = atados.filter((x) => x.estado !== "descartado");
    let mismo: PresupuestoAtado | undefined;
    if (p.s0) mismo = vivos.find((x) => x.venta === p.s0);
    else if (p.aprobacionId) {
      const { data: t } = await db.from("cli_aprobaciones").select("numero").eq("id", p.aprobacionId).maybeSingle();
      mismo = t ? vivos.find((x) => x.precarga?.tarjetaNumero === Number(t.numero) && x.estado !== "enviado") : undefined;
    } else {
      // El propio primero: si hay uno mío y otro de otra persona, «Cotizar» abre el mío. «Nueva
      // cotización» sólo reabre otra «nueva» (no un borrador olvidado del pedido anterior).
      const enCurso = vivos.filter((x) => (x.estado === "en_curso" || x.estado === "en_odoo") && (!otro || x.precarga?.otroDesde !== undefined));
      mismo = enCurso.find((x) => x.duenoId === p.quien.id) ?? enCurso[0];
    }
    if (mismo) {
      if (mismo.duenoId === p.quien.id) return { conversacionId: mismo.id, yaEstaba: true };
      throw new ErrorCharla(`${mismo.duenoNombre} ya está cotizando esta charla.`, 409, { presupuesto: mismo.id, dueno: mismo.duenoNombre });
    }
  }

  let entradaTarjeta: Partial<EntradaCharla> = {};
  if (p.aprobacionId) {
    const { data: t, error } = await db.from("cli_aprobaciones").select("id, numero, conversacion_id, tipo, carril, payload").eq("id", p.aprobacionId).maybeSingle();
    if (error) falla("No se pudo leer la tarjeta", error);
    if (!t || t.conversacion_id !== p.charlaId) throw new ErrorCharla("Esa tarjeta no es de esta charla.", 404);
    if (t.tipo !== "precio") throw new ErrorCharla("Esa tarjeta no tiene un presupuesto para abrir.", 400);
    entradaTarjeta = entradaDeTarjeta(t as { numero: number; carril: string | null; payload: Record<string, unknown> | null });
  } else if (!p.s0) {
    // Lo último que armó Tomás para un alquiler simple o un pedido simple (aunque ya se haya decidido).
    // Con otro pedido, sólo lo de después: lo del pedido anterior no va.
    let qt = db
      .from("cli_aprobaciones")
      .select("numero, carril, payload")
      .eq("conversacion_id", p.charlaId)
      .eq("tipo", "precio")
      .in("carril", ["alquiler", "simple"])
      .neq("estado", "vencida");
    if (otroDesde) qt = qt.gt("created_at", otroDesde);
    const { data: t } = await qt.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (t && (!otro || otro.yaEmpezado) && (ficha.trabajo === "alquiler_simple" || ficha.trabajo === "otro" || ficha.trabajo === null)) {
      entradaTarjeta = entradaDeTarjeta(t as { numero: number; carril: string | null; payload: Record<string, unknown> | null });
      delete entradaTarjeta.tarjeta;
    }
  }

  const [conv, tarifas] = await Promise.all([abrirConversacion(db, p.quien.id), leerTarifas(db)]);
  const { error: eConv } = await db.from("asistente_conversaciones").update({ titulo: "Cotizador" }).eq("id", conv.id);
  if (eConv) falla("No se pudo crear el presupuesto", eConv);
  const b = await leerBorrador(db, conv.borrador_id!);
  if (!b) throw new Error("No se pudo crear el presupuesto.");

  // Las fotos y la dirección, a la vez (la dirección no la verifica «Editar el S0»: la trae la orden).
  const [archivos, verificacion] = await Promise.all([
    copiarArchivos(db, p.charlaId, conv.id, ficha.fachada?.smp ?? ficha.lote?.smp ?? null, otroDesde),
    p.s0 ? Promise.resolve(null) : verificarDireccionCharla(db, ficha, p.quien.id),
  ]);
  const armado = armarDesdeCharla(b.datos, { charlaId: p.charlaId, telefono: charla.telefono, ficha, archivos, verificacion, ...entradaTarjeta }, { tarifas });
  const precarga: Precarga = p.s0 ? { ...armado.precarga, desde: "s0", s0: p.s0 } : otro ? { ...armado.precarga, otroDesde } : armado.precarga;
  const resultado = recalcular(armado.datos, { tarifas, lista: null, hoy: hoyBA() });
  await guardarBorrador(db, b, { datos: armado.datos, resultado, origen: "panel", patch: { desdeCharla: { charla: p.charlaId, desde: precarga.desde } }, autorId: p.quien.id });
  // Se ata a la charla recién con todo cargado: si algo de lo anterior falla, la charla no queda
  // con un presupuesto vacío que «Cotizar» abriría la próxima vez.
  const { error: ePre } = await db.from("asistente_conversaciones").update({ cli_conversacion_id: p.charlaId, precarga }).eq("id", conv.id);
  if (ePre) falla("No se pudo atar el presupuesto a la charla", ePre);

  const que = p.s0 ? `abrió ${p.s0} en el cotizador para editarla`
    : precarga.desde === "tarjeta" ? `abrió la cotización #${precarga.tarjetaNumero} de Tomás en el cotizador`
    : otro ? `empezó otra cotización en esta charla${anterior ? ` (la anterior: ${anterior.s0})` : ""}`
    : "empezó a cotizar esta charla en el cotizador";
  await anotarEvento(db, p.charlaId, `${p.quien.nombre} ${que}.`, p.quien.id);
  return { conversacionId: conv.id, yaEstaba: false };
}

// ── Seguir yo ───────────────────────────────────────────────────────────────────────────

/** Otro sigue el presupuesto que empezó alguien (decisión 12): pasa a ser suyo y queda en la charla. */
export async function seguirYo(db: Db, charlaId: string, conversacionId: string, quien: Quien): Promise<void> {
  const { data, error } = await db.from("asistente_conversaciones").select("id, usuario_id, borrador_id, cli_conversacion_id").eq("id", conversacionId).maybeSingle();
  if (error) falla("No se pudo leer el presupuesto", error);
  if (!data || data.cli_conversacion_id !== charlaId) throw new ErrorCharla("Ese presupuesto no es de esta charla.", 404);
  if (data.usuario_id === quien.id) return;
  const anterior = (await nombresDe(db, [data.usuario_id as string])).get(data.usuario_id as string) ?? "otra persona";
  const { data: movida, error: e1 } = await db
    .from("asistente_conversaciones")
    .update({ usuario_id: quien.id, updated_at: new Date().toISOString() })
    .eq("id", conversacionId)
    .eq("usuario_id", data.usuario_id)
    .select("id");
  if (e1) falla("No se pudo pasar el presupuesto", e1);
  if (!movida?.length) throw new ErrorCharla("Alguien lo cambió recién. Volvé a mirar.", 409);
  // El borrador también (de él salen los PDF y el guardado en Odoo).
  if (data.borrador_id) {
    const { error: e2 } = await db.from("cotizacion_borradores").update({ usuario_id: quien.id }).eq("id", data.borrador_id);
    if (e2) falla("No se pudo pasar el presupuesto", e2);
  }
  await anotarEvento(db, charlaId, `${quien.nombre} siguió el presupuesto que había empezado ${anterior}.`, quien.id);
}

// ── Después de mandar la propuesta por la charla ────────────────────────────────────────

/**
 * La propuesta salió desde el cotizador por la charla (decisión 13 de JS): las tarjetas de Tomás
 * que esperaban un OK se cierran como «tomada» (las de texto bloqueado no: son otra cosa) y la
 * charla vuelve a Tomás, que sigue la propuesta (el seguimiento lo arrancó marcarPropuestaEnviada).
 * El borrador queda «enviado». Devuelve lo que pasó, para el aviso.
 */
export async function alMandarDesdeCotizador(
  db: Db,
  p: { charlaId: string; quien: Quien; venta: string; borradorId: string | null; iaActiva: boolean },
): Promise<string> {
  const ahora = new Date().toISOString();
  const partes: string[] = [];
  const { data: cerradas } = await db
    .from("cli_aprobaciones")
    .update({ estado: "tomada", decidido_por: p.quien.id, decidido_at: ahora, motivo_correccion: `Se mandó ${p.venta} desde el cotizador.`, updated_at: ahora })
    .eq("conversacion_id", p.charlaId)
    .eq("estado", "pendiente")
    .in("tipo", ["precio", "tecnico", "traspaso"])
    .select("numero");
  const numeros = ((cerradas ?? []) as { numero: number }[]).map((x) => `#${x.numero}`);
  if (numeros.length) partes.push(`${numeros.length === 1 ? "La tarjeta" : "Las tarjetas"} ${numeros.join(", ")} ${numeros.length === 1 ? "quedó" : "quedaron"} como tomada${numeros.length === 1 ? "" : "s"}.`);
  if (p.borradorId) await db.from("cotizacion_borradores").update({ estado: "enviado", updated_at: ahora }).eq("id", p.borradorId);

  if (p.iaActiva) {
    const charla: CharlaListada | null = await leerCharla(db, p.charlaId);
    if (charla && charla.estado !== "bot" && charla.estado !== "cerrada" && !charla.optOut) {
      let q = db.from("cli_conversaciones").update({ estado: "bot", asistente_id: null, tomada_at: null, motivo: null, updated_at: ahora }).eq("id", p.charlaId).eq("estado", charla.estado);
      q = charla.asistente ? q.eq("asistente_id", charla.asistente.id) : q.is("asistente_id", null);
      const { data: movida } = await q.select("id");
      if (movida?.length) partes.push("La charla vuelve a Tomás.");
    } else if (charla?.estado === "bot") partes.push("La charla sigue con Tomás.");
  }
  const texto = partes.join(" ");
  await anotarEvento(db, p.charlaId, `${p.quien.nombre} mandó la propuesta ${p.venta} desde el cotizador.${texto ? ` ${texto}` : ""}`, p.quien.id);
  return texto;
}

// ── Para el editor del cotizador ────────────────────────────────────────────────────────

export type VinculoCharla = {
  charla: { id: string; nombre: string; estado: CharlaListada["estado"]; pastilla: string; telefono: string } | null;
  precarga: (Omit<Precarga, "archivos"> & { archivos: (ArchivoCharla & { url: string | null })[] }) | null;
};

/** La charla de la que salió el presupuesto (para «← Charla») y la precarga con los links de los archivos. */
export async function vinculoParaEditor(db: Db, conv: Conversacion, yo: string): Promise<VinculoCharla> {
  if (!conv.cli_conversacion_id) return { charla: null, precarga: null };
  const charla = await leerCharla(db, conv.cli_conversacion_id).catch(() => null);
  const pre = conv.precarga ?? null;
  let precarga: VinculoCharla["precarga"] = null;
  if (pre) {
    const paths = (pre.archivos ?? []).map((a) => a.path);
    let urls: Record<string, string> = {};
    if (paths.length) {
      const { data } = await db.storage.from(BUCKET).createSignedUrls(paths, 3600);
      urls = Object.fromEntries((data ?? []).filter((x) => x.signedUrl && x.path).map((x) => [x.path!, x.signedUrl]));
    }
    precarga = { ...pre, archivos: (pre.archivos ?? []).map((a) => ({ ...a, url: urls[a.path] ?? null })) };
  }
  return {
    charla: charla ? { id: charla.id, nombre: charla.nombre || charla.perfil || telefonoLegible(charla.telefono), estado: charla.estado, pastilla: pastilla(charla, yo).texto, telefono: charla.telefono } : null,
    precarga,
  };
}

// ── La IA lee la charla (etapa 6, decisiones 14 y 19 de JS) ─────────────────────────────

/** inicial: al abrir, una vez · de_nuevo: «Volver a leer» con otras fotos · traer: «Traer lo nuevo». */
export type ModoLectura = "inicial" | "de_nuevo" | "traer";

export type ResultadoLectura = {
  lectura: LecturaCharla;
  /** Lo que propone ESTA lectura (con «Traer», sólo lo nuevo). */
  propuesta: PropuestaIA;
  /** Ya estaba leída (la lectura inicial no se repite). */
  ya: boolean;
  /** Cuántos mensajes del cliente y archivos leyó esta vez. */
  mensajes: number;
  archivos: number;
  /** Los archivos que llegaron con «Traer lo nuevo» y se copiaron al presupuesto. */
  copiados: number;
};

async function renglonesDeCharla(db: Db, charlaId: string): Promise<RenglonHilo[]> {
  const { data, error } = await db
    .from("cli_hilo")
    .select("id, direccion, autor, tipo, texto, transcripcion, asunto:adjunto->>asunto, archivo:adjunto->>nombre, momento")
    .eq("conversacion_id", charlaId)
    .order("momento", { ascending: false })
    .limit(400);
  if (error) falla("No se pudo leer la charla", error);
  return (data ?? []) as RenglonHilo[];
}

function precargaDe(conv: Conversacion): Precarga {
  if (!conv.cli_conversacion_id || !conv.precarga) throw new ErrorCharla("Este presupuesto no salió de una charla.", 400);
  return conv.precarga;
}

async function guardarPrecarga(db: Db, convId: string, precarga: Precarga): Promise<void> {
  const { error } = await db.from("asistente_conversaciones").update({ precarga }).eq("id", convId);
  if (error) falla("No se pudo guardar lo que leyó la IA", error);
}

/**
 * La IA lee la charla para el presupuesto (decisión 14): los mensajes del cliente y las fotos con
 * tilde (`paths`, 6 como mucho, decisión 19). No toca el borrador: devuelve la propuesta y la
 * pantalla llena lo vacío para aceptar y propone el resto (aplicarPropuesta). Lo leído queda en
 * la precarga, así no se vuelve a leer al recargar y «Traer lo nuevo» sabe desde dónde.
 */
export async function leerCharlaParaPresupuesto(db: Db, conv: Conversacion, p: { modo: ModoLectura; paths: string[] }): Promise<ResultadoLectura> {
  const pre = precargaDe(conv);
  const charlaId = conv.cli_conversacion_id!;
  if (p.modo === "inicial" && pre.ia) return { lectura: pre.ia, propuesta: pre.ia.propuesta, ya: true, mensajes: pre.ia.mensajes, archivos: pre.ia.archivos, copiados: 0 };

  const traer = p.modo === "traer";
  // Con otro pedido en la charla, la IA lee sólo lo de después de la propuesta anterior (JS, 29/12).
  const desde = traer ? pre.ia?.hasta ?? conv.created_at : pre.otroDesde ?? null;
  const [renglones, b] = await Promise.all([renglonesDeCharla(db, charlaId), conv.borrador_id ? leerBorrador(db, conv.borrador_id) : Promise.resolve(null)]);
  const charla = charlaParaIa(renglones, desde);

  // Con «Traer lo nuevo», las fotos y los planos nuevos del cliente se copian al presupuesto (y
  // aparecen en la tira) y son los que lee la IA.
  let archivos = pre.archivos ?? [];
  let adjuntos: ArchivoCharla[];
  let copiados = 0;
  if (traer) {
    const yaCopiados = new Set(archivos.map((a) => a.hiloId));
    const nuevos = (await archivosDelHilo(db, charlaId))
      .filter((x) => x.direccion === "entrante" && x.path && x.mime && legiblePorIa(x.mime) && x.tipo !== "sticker" && (!desde || x.momento > desde) && !yaCopiados.has(x.id))
      .slice(0, MAX_PARA_IA);
    const copias = nuevos.length ? await copiarAlPresupuesto(db, conv.id, nuevos, { fachadaId: null, prefijo: `nuevo-${Date.now().toString(36)}`, nuevo: true }) : [];
    copiados = copias.length;
    archivos = [...archivos, ...copias];
    adjuntos = copias;
  } else {
    const pedidos = new Set(p.paths);
    adjuntos = archivos.filter((a) => pedidos.has(a.path) && legiblePorIa(a.mime)).slice(0, MAX_PARA_IA);
  }

  const ahora = new Date().toISOString();
  const hasta = [charla.hasta, pre.ia?.hasta ?? null].filter((x): x is string => !!x).sort().at(-1) ?? ahora;
  let propuesta: PropuestaIA = { tipo: null, s0: null, campos: [], filas: [], nota: null };
  let leidos = 0;
  if (charla.mensajes || adjuntos.length) {
    const r = await leerCharlaConIa({
      db, charla: charla.texto, nuevo: traer,
      adjuntos: adjuntos.map((a) => ({ path: a.path, tipo: a.mime, nombre: a.nombre })),
      actual: b ? resumenCortoBorrador(b) : null,
    });
    propuesta = filtrarParaCharla(r.propuesta);
    leidos = r.archivosLeidos;
  }
  // Lo resuelto mientras leía (Aplicar o Descartar en la pantalla) no se pierde.
  const { data: ahoraPre } = await db.from("asistente_conversaciones").select("precarga").eq("id", conv.id).maybeSingle();
  const resueltosAhora = ((ahoraPre?.precarga as Precarga | null)?.ia?.resueltos ?? []) as string[];
  const lectura: LecturaCharla = {
    at: ahora,
    hasta,
    mensajes: traer ? (pre.ia?.mensajes ?? 0) + charla.mensajes : charla.mensajes,
    archivos: traer ? (pre.ia?.archivos ?? 0) + leidos : leidos,
    propuesta: traer && pre.ia ? sumarPropuestas(pre.ia.propuesta, propuesta) : propuesta,
    resueltos: [...new Set([...(pre.ia?.resueltos ?? []), ...resueltosAhora])],
  };
  await guardarPrecarga(db, conv.id, { ...pre, archivos, ia: lectura });
  return { lectura, propuesta, ya: false, mensajes: charla.mensajes, archivos: leidos, copiados };
}

/** Lo que ya se aplicó o se descartó de lo que propuso la IA: no se vuelve a proponer. */
export async function resolverPropuestas(db: Db, conv: Conversacion, claves: string[]): Promise<void> {
  const pre = precargaDe(conv);
  if (!pre.ia || !claves.length) return;
  const resueltos = [...new Set([...pre.ia.resueltos, ...claves])].slice(-300);
  await guardarPrecarga(db, conv.id, { ...pre, ia: { ...pre.ia, resueltos } });
}

/** Lo que el cliente dijo o mandó después de la última lectura (para «Traer lo nuevo»). */
export async function nuevosParaPresupuesto(db: Db, conv: Conversacion): Promise<{ mensajes: number; archivos: number }> {
  const pre = conv.precarga;
  if (!conv.cli_conversacion_id || !pre?.ia?.hasta) return { mensajes: 0, archivos: 0 };
  const { data, error } = await db
    .from("cli_hilo")
    .select("direccion, tipo, momento")
    .eq("conversacion_id", conv.cli_conversacion_id)
    .eq("direccion", "entrante")
    .gt("momento", pre.ia.hasta)
    .limit(100);
  if (error) return { mensajes: 0, archivos: 0 };
  return nuevosDesde((data ?? []) as { direccion: RenglonHilo["direccion"]; tipo: string; momento: string }[], pre.ia.hasta);
}
