// WhatsApp de clientes: las lecturas de la bandeja (lista y detalle) y lo que cambia el
// estado de una charla (tomar, soltar, cerrar). Del lado del servidor, con service role,
// detrás de exigirModulo("clientes-whatsapp") en cada ruta.

import type { SupabaseClient } from "@supabase/supabase-js";
import { nivelEn, type Acceso } from "@/lib/auth/acceso";
import { crearAlertas } from "@/lib/alertas/servicio";
import { avisarPush } from "./push";
import { leerInicio, tituloCharla, type AdjuntoVista, type CharlaListada, type EstadoCharla, type ItemHilo, type TarjetaEnLista } from "./vista";
import { anotarEvento } from "./webhook";
import { coincide, digitosDe, limpiarBusqueda, normalizar, patronFlexible, recorte } from "./busqueda";
import { PLANTILLAS_SEGUIMIENTO } from "./seguimiento/reglas";
import { DIAS_EN_SEGUIMIENTOS, descartarSinHilo, seguimientoEnBandeja, ultimoSeguimiento, type FilaDespues, type FilaSeguimientoHilo } from "./seguimiento/en-bandeja";
import { ESTADOS_QUE_VENCEN_AL_CERRAR, avisosAlCerrar, eventoAlCerrar, tarjetasQueVencen, type TarjetaAlCerrar } from "./cerrar";
import type { ItemSeguimiento } from "./seguimiento/reglas";

/** Las cerradas que se muestran de entrada (las más recientes); las abiertas, todas. «Ver más» suma de a 60. */
export const CERRADAS_EN_LISTA = 60;
const CERRADAS_MAXIMO = 2000;
/** Lo que devuelve la búsqueda, como mucho. */
const RESULTADOS_BUSQUEDA = 50;
/** Lo último del hilo que se manda a la pantalla. */
const ITEMS_EN_DETALLE = 400;

// Los dos últimos salen de la ficha (sin columna nueva): gama alta y qué trabajo va a hacer el
// cliente. Un solo literal: así el cliente de Supabase entiende el select.
const COLUMNAS_CHARLA =
  "id, telefono, nombre_perfil, estado, motivo, asistente_id, ultimo_mensaje_at, ultimo_entrante_at, ultimo_resumen, sin_leer, opt_out, created_at, segmento:ficha->>segmento, tarea:ficha->>tarea, pareja_tecnico, pareja_asistente, inicio:ficha->inicio, origen, ficha_contacto:ficha->>contacto, ficha_nombre:ficha->>nombre, trabajo:ficha->>trabajo, postulante:ficha->postulante->puestos, cerrada_at";

type FilaCharla = {
  id: string;
  telefono: string;
  nombre_perfil: string | null;
  estado: EstadoCharla;
  motivo: string | null;
  asistente_id: string | null;
  ultimo_mensaje_at: string | null;
  ultimo_entrante_at: string | null;
  ultimo_resumen: string | null;
  sin_leer: number;
  opt_out: boolean;
  created_at: string;
  segmento: string | null;
  tarea: string | null;
  pareja_tecnico: string | null;
  pareja_asistente: string | null;
  inicio: unknown;
  origen: string | null;
  ficha_contacto: string | null;
  ficha_nombre: string | null;
  trabajo: string | null;
  /** Los puestos de la ficha de postulante (JS, 17/12): si existe, busca trabajo. */
  postulante: unknown;
  cerrada_at: string | null;
};

/**
 * Los perfiles se guardan cinco minutos (cambian casi nunca y cada lista de la bandeja los pedía
 * al final, una consulta más en fila: JS, 10/12, «todo tarda»). Sólo se piden los que faltan.
 */
const PERFILES_MS = 5 * 60_000;
const perfiles = new Map<string, { at: number; nombre: string; apellido: string }>();

/** id → nombre de pila (y apellido si hay dos con el mismo nombre). */
export async function nombresDe(db: SupabaseClient, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unicos.length) return new Map();
  const ahora = Date.now();
  const faltan = unicos.filter((id) => !(ahora - (perfiles.get(id)?.at ?? 0) < PERFILES_MS));
  if (faltan.length) {
    const { data } = await db.from("user_profiles").select("id, nombre, apellido").in("id", faltan);
    for (const f of (data ?? []) as { id: string; nombre: string; apellido: string }[]) perfiles.set(f.id, { at: ahora, nombre: f.nombre, apellido: f.apellido });
  }
  const filas = unicos.flatMap((id) => {
    const p = perfiles.get(id);
    return p ? [{ id, nombre: p.nombre, apellido: p.apellido }] : [];
  });
  const repetidos = new Set(filas.map((f) => f.nombre).filter((n, i, a) => a.indexOf(n) !== i));
  return new Map(filas.map((f) => [f.id, repetidos.has(f.nombre) ? `${f.nombre} ${f.apellido}`.trim() : f.nombre]));
}

function aCharla(f: FilaCharla, nombres: Map<string, string>): CharlaListada {
  return {
    id: f.id,
    telefono: f.telefono,
    nombre: tituloCharla({ contacto: f.ficha_contacto, aNombreDe: f.ficha_nombre, perfil: f.nombre_perfil }),
    perfil: f.nombre_perfil,
    estado: f.estado,
    motivo: f.motivo,
    asistente: f.asistente_id ? { id: f.asistente_id, nombre: nombres.get(f.asistente_id) ?? "otra persona" } : null,
    ultimoMensajeAt: f.ultimo_mensaje_at,
    ultimoEntranteAt: f.ultimo_entrante_at,
    ultimoResumen: f.ultimo_resumen,
    sinLeer: f.sin_leer,
    optOut: f.opt_out,
    createdAt: f.created_at,
    segmento: f.segmento === "gama_alta" ? "gama_alta" : null,
    tarea: f.tarea?.trim() || null,
    pareja: f.pareja_tecnico || f.pareja_asistente ? { tecnico: f.pareja_tecnico, asistente: f.pareja_asistente } : null,
    inicio: leerInicio(f.inicio),
    canal: f.origen === "mail" || f.origen === "web" ? f.origen : null,
    trabajo: TRABAJOS.has(f.trabajo ?? "") ? (f.trabajo as CharlaListada["trabajo"]) : null,
    // Busca trabajo y no pidió un trabajo: no es una charla de ventas (JS, 17/12).
    postulante: f.postulante != null && !TRABAJOS.has(f.trabajo ?? ""),
    cerradaAt: f.cerrada_at ?? null,
  };
}

const TRABAJOS = new Set(["bandeja", "alquiler_simple", "fachada", "otro"]);

/**
 * Las abiertas, todas, y las últimas `cuantasCerradas` cerradas, con cuántas cerradas hay en
 * total (JS, 02/12: «las cerradas siempre marcan 60 y no me deja ver las anteriores»).
 */
export async function listarCharlas(db: SupabaseClient, cuantasCerradas = CERRADAS_EN_LISTA): Promise<{ charlas: CharlaListada[]; totalCerradas: number }> {
  const limite = Math.min(Math.max(Math.trunc(cuantasCerradas) || CERRADAS_EN_LISTA, 1), CERRADAS_MAXIMO);
  const [abiertas, cerradas] = await Promise.all([
    db.from("cli_conversaciones").select(COLUMNAS_CHARLA).neq("estado", "cerrada").order("ultimo_mensaje_at", { ascending: false, nullsFirst: false }),
    db.from("cli_conversaciones").select(COLUMNAS_CHARLA, { count: "exact" }).eq("estado", "cerrada").order("ultimo_mensaje_at", { ascending: false, nullsFirst: false }).limit(limite),
  ]);
  if (abiertas.error) throw new Error(abiertas.error.message);
  if (cerradas.error) throw new Error(cerradas.error.message);
  const filas = [...(abiertas.data ?? []), ...(cerradas.data ?? [])] as FilaCharla[];
  // Lo de la fila que no está en la charla (rediseño de Comercial, etapa 4): las tarjetas que
  // esperan un OK, la última propuesta que salió y los WhatsApp de las 8. Si una lectura falla, la
  // lista sigue sin eso.
  const [nombres, pendientes, propuestas, programadas] = await Promise.all([
    nombresDe(db, filas.map((f) => f.asistente_id)),
    tarjetasPendientes(db),
    propuestasEnviadas(db),
    mailsProgramados(db),
  ]);
  return {
    charlas: filas.map((f) => {
      const p = f.estado === "cerrada" ? null : pendientes.get(f.id) ?? null;
      return { ...aCharla(f, nombres), okDesde: p?.desde ?? null, tarjeta: p?.tarjeta ?? null, propuesta: propuestas.get(f.id) ?? null, programado: programadas.has(f.id) };
    }),
    totalCerradas: cerradas.count ?? cerradas.data?.length ?? 0,
  };
}

/**
 * Las tarjetas que esperan un OK, por charla: desde cuándo (la más vieja: a las 24 h pasa a
 * «Atrasada», etapa 3) y cuál es, para la fila de «Para aprobar» (etapa 4). Si la lectura falla,
 * la lista sigue sin eso.
 */
async function tarjetasPendientes(db: SupabaseClient): Promise<Map<string, { desde: string; tarjeta: TarjetaEnLista }>> {
  const { data, error } = await db
    .from("cli_aprobaciones")
    .select("conversacion_id, created_at, numero, tipo, carril, monto_propuesto, resumen")
    .eq("estado", "pendiente")
    .order("created_at", { ascending: true })
    .limit(500);
  const porCharla = new Map<string, { desde: string; tarjeta: TarjetaEnLista }>();
  if (error) return porCharla;
  type F = { conversacion_id: string; created_at: string; numero: number | string; tipo: TarjetaEnLista["tipo"]; carril: string | null; monto_propuesto: number | string | null; resumen: string | null };
  for (const f of (data ?? []) as F[]) {
    const ya = porCharla.get(f.conversacion_id);
    if (ya) {
      ya.tarjeta.cuantas++;
      continue;
    }
    const monto = f.monto_propuesto === null ? null : Number(f.monto_propuesto);
    porCharla.set(f.conversacion_id, {
      desde: f.created_at,
      tarjeta: { numero: Number(f.numero), tipo: f.tipo, carril: f.carril, monto: monto !== null && Number.isFinite(monto) ? monto : null, resumen: f.resumen?.trim() || null, cuantas: 1 },
    });
  }
  return porCharla;
}

/** Lo que se lee para la fila y cambia poco: se guarda un minuto (la lista consulta cada 8 s). */
const MEMORIA_MS = 60_000;
let memoriaPropuestas: { at: number; valor: Map<string, string> } | null = null;

/**
 * La última propuesta (S0) que salió por cada charla, para la etapa «Propuesta enviada» de «Todo»:
 * el PDF de la propuesta (con plantilla o dentro de la ventana) y las tarjetas que se aprobaron.
 * Las que salieron desde el celular de alguien no se ven. Si falla, sin eso.
 */
async function propuestasEnviadas(db: SupabaseClient): Promise<Map<string, string>> {
  if (memoriaPropuestas && Date.now() - memoriaPropuestas.at < MEMORIA_MS) return memoriaPropuestas.valor;
  const [pdfs, tarjetas] = await Promise.all([
    db.from("cli_hilo")
      .select("conversacion_id, nombre:adjunto->>nombre, momento")
      .eq("direccion", "saliente")
      .eq("tipo", "document")
      .neq("estado", "error")
      .ilike("adjunto->>nombre", "Propuesta %")
      .order("momento", { ascending: false })
      .limit(2000),
    db.from("cli_aprobaciones")
      .select("conversacion_id, odoo_venta_nombre, decidido_at")
      .not("odoo_venta_nombre", "is", null)
      .in("estado", ["aprobada", "corregida", "falta_plantilla"])
      .order("decidido_at", { ascending: false })
      .limit(2000),
  ]);
  const ultima = new Map<string, { s0: string; momento: string }>();
  const anotar = (id: string, texto: string | null, momento: string | null) => {
    const s0 = texto?.match(/\bS\d{4,6}\b/)?.[0];
    if (!s0) return;
    const ya = ultima.get(id);
    if (!ya || (momento ?? "") > ya.momento) ultima.set(id, { s0, momento: momento ?? "" });
  };
  if (!pdfs.error) for (const f of (pdfs.data ?? []) as { conversacion_id: string; nombre: string | null; momento: string }[]) anotar(f.conversacion_id, f.nombre, f.momento);
  if (!tarjetas.error) for (const f of (tarjetas.data ?? []) as { conversacion_id: string; odoo_venta_nombre: string; decidido_at: string | null }[]) anotar(f.conversacion_id, f.odoo_venta_nombre, f.decidido_at);
  const valor = new Map([...ultima].map(([id, x]) => [id, x.s0]));
  if (!pdfs.error && !tarjetas.error) memoriaPropuestas = { at: Date.now(), valor };
  return valor;
}

/** Las charlas con un WhatsApp esperando las 8 (una consulta por mail o por la web). Si falla, ninguna. */
async function mailsProgramados(db: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await db.from("cli_mails").select("conversacion_id").eq("estado", "espera_8").not("conversacion_id", "is", null).limit(500);
  if (error) return new Set();
  return new Set(((data ?? []) as { conversacion_id: string }[]).map((f) => f.conversacion_id));
}

type FilaSeguimiento = FilaSeguimientoHilo & { conversacion_id: string };

/** De a cuántas charlas se piden juntas (el filtro va en la URL). */
const LOTE_IDS = 100;
const LOTE_HILO = 20;

function lotes<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/**
 * La pestaña «Seguimientos» (rediseño de Comercial, etapa 1b): las charlas cuyo último movimiento
 * es un seguimiento de propuesta de Tomás, con su grupo (seguimiento/en-bandeja.ts). Lee los
 * seguimientos de los últimos DIAS_EN_SEGUIMIENTOS días, sus charlas (también las cerradas que no
 * entran en la lista) y lo que pasó en cada una después del último.
 */
/**
 * La pestaña se arma con 4 a 12 consultas y la bandeja la pide cada 8 s por pestaña abierta: se
 * guarda 15 s (JS, 10/12: «todo tarda»). El estado de cada charla igual se ve al día: la pantalla
 * lo toma de la lista. `olvidarSeguimientos` la tira (al tocar un seguimiento).
 */
const SEGUIMIENTOS_MS = 15_000;
let memoriaSeguimientos: { at: number; valor: Promise<CharlaListada[]> } | null = null;

export function olvidarSeguimientos() {
  memoriaSeguimientos = null;
}

export function listarSeguimientos(db: SupabaseClient, ahora?: Date): Promise<CharlaListada[]> {
  if (ahora) return leerSeguimientos(db, ahora);
  if (memoriaSeguimientos && Date.now() - memoriaSeguimientos.at < SEGUIMIENTOS_MS) return memoriaSeguimientos.valor;
  const valor = leerSeguimientos(db, new Date());
  const esta = { at: Date.now(), valor };
  memoriaSeguimientos = esta;
  valor.catch(() => {
    if (memoriaSeguimientos === esta) memoriaSeguimientos = null;
  });
  return valor;
}

async function leerSeguimientos(db: SupabaseClient, ahora: Date): Promise<CharlaListada[]> {
  const desde = new Date(ahora.getTime() - DIAS_EN_SEGUIMIENTOS * 86_400_000).toISOString();
  const { data, error } = await db
    .from("cli_hilo")
    .select("conversacion_id, momento, texto, fecha:adjunto->>fecha, propuestas:adjunto->propuestas, obra:adjunto->>obra, agendado:adjunto->agendado, intento:adjunto->>intento, leads:adjunto->leads")
    .eq("autor", "plantilla")
    .eq("direccion", "saliente")
    .neq("estado", "error")
    .in("adjunto->>plantilla", PLANTILLAS_SEGUIMIENTO)
    .gte("momento", desde)
    .order("momento", { ascending: false })
    .limit(3000);
  if (error) throw new Error(error.message);
  const porCharla = new Map<string, FilaSeguimiento[]>();
  for (const f of (data ?? []) as FilaSeguimiento[]) porCharla.set(f.conversacion_id, [...(porCharla.get(f.conversacion_id) ?? []), f]);
  if (!porCharla.size) return [];

  const filas: FilaCharla[] = [];
  for (const ids of lotes([...porCharla.keys()], LOTE_IDS)) {
    const { data: cs, error: e } = await db.from("cli_conversaciones").select(COLUMNAS_CHARLA).in("id", ids);
    if (e) throw new Error(e.message);
    filas.push(...((cs ?? []) as FilaCharla[]));
  }
  const candidatas = filas
    .map((f) => ({ f, ultimo: ultimoSeguimiento(porCharla.get(f.id) ?? [])! }))
    .filter(({ f, ultimo }) => !!ultimo && !descartarSinHilo({ estado: f.estado, ultimoEntranteAt: f.ultimo_entrante_at, ultimoMensajeAt: f.ultimo_mensaje_at }, ultimo, ahora));
  if (!candidatas.length) return [];

  // Lo que pasó en cada charla después de su último seguimiento (un filtro por charla), junto
  // con los nombres (antes iban en fila).
  const despues = new Map<string, FilaDespues[]>();
  const nombresP = nombresDe(db, candidatas.map(({ f }) => f.asistente_id));
  await Promise.all(lotes(candidatas, LOTE_HILO).map(async (lote) => {
    const { data: hs, error: e } = await db
      .from("cli_hilo")
      .select("conversacion_id, direccion, autor, tipo, texto, transcripcion, estado, momento, plantilla:adjunto->>plantilla")
      .or(lote.map(({ f, ultimo }) => `and(conversacion_id.eq.${f.id},momento.gt."${ultimo.momento}")`).join(","))
      .order("momento", { ascending: true })
      .limit(1000);
    if (e) throw new Error(e.message);
    for (const h of (hs ?? []) as (FilaDespues & { conversacion_id: string })[]) despues.set(h.conversacion_id, [...(despues.get(h.conversacion_id) ?? []), h]);
  }));

  const nombres = await nombresP;
  return candidatas.flatMap(({ f }) => {
    const seguimiento = seguimientoEnBandeja({
      charla: { estado: f.estado, ultimoEntranteAt: f.ultimo_entrante_at, ultimoMensajeAt: f.ultimo_mensaje_at },
      seguimientos: porCharla.get(f.id) ?? [],
      despues: despues.get(f.id) ?? [],
      ahora,
    });
    return seguimiento ? [{ ...aCharla(f, nombres), seguimiento }] : [];
  });
}

type FilaBuscada = FilaCharla & { a_nombre: string | null; contacto: string | null; direccion: string | null; mail: string | null };

/**
 * Busca en todas las charlas, abiertas y cerradas (JS, 02/12): el nombre del perfil, el
 * teléfono, la ficha y lo que se escribió (también lo transcripto de los audios). Lo más
 * reciente primero. `coincidencia`: dónde apareció, si no es el nombre.
 */
export async function buscarCharlas(db: SupabaseClient, qCruda: string): Promise<CharlaListada[]> {
  const q = limpiarBusqueda(qCruda);
  if (normalizar(q).length < 2) return [];
  const p = `"${patronFlexible(q)}"`;
  const digitos = digitosDe(q);
  const columnas = `${COLUMNAS_CHARLA}, a_nombre:ficha->>nombre, contacto:ficha->>contacto, direccion:ficha->>direccion, mail:ficha->>mail`;
  const enFicha = ["nombre_perfil", "ficha->>nombre", "ficha->>contacto", "ficha->>direccion", "ficha->>mail", "ficha->>tarea"].map((c) => `${c}.ilike.${p}`);
  if (digitos) enFicha.push(`telefono.ilike."*${digitos}*"`);
  const [porFicha, porHilo] = await Promise.all([
    db.from("cli_conversaciones").select(columnas).or(enFicha.join(",")).order("ultimo_mensaje_at", { ascending: false, nullsFirst: false }).limit(300),
    db.from("cli_hilo").select("conversacion_id, texto, transcripcion").neq("direccion", "evento").or(`texto.ilike.${p},transcripcion.ilike.${p}`).order("momento", { ascending: false }).limit(1000),
  ]);
  if (porFicha.error) throw new Error(porFicha.error.message);
  if (porHilo.error) throw new Error(porHilo.error.message);

  const encontradas = new Map<string, { fila: FilaCharla; coincidencia: string | null }>();
  for (const f of (porFicha.data ?? []) as unknown as FilaBuscada[]) {
    const coincidencia =
      coincide(f.nombre_perfil, q) || (digitos && f.telefono.includes(digitos)) ? null
      : coincide(f.a_nombre, q) ? `A nombre de: ${f.a_nombre}`
      : coincide(f.contacto, q) ? `Escribe: ${f.contacto}`
      : coincide(f.direccion, q) ? `Dirección: ${f.direccion}`
      : coincide(f.mail, q) ? `Mail: ${f.mail}`
      : coincide(f.tarea, q) ? `Trabajo: ${f.tarea}`
      : undefined;
    if (coincidencia !== undefined) encontradas.set(f.id, { fila: f, coincidencia });
  }
  // Del hilo, el mensaje más reciente que coincide de cada charla.
  const delHilo = new Map<string, string>();
  for (const h of (porHilo.data ?? []) as { conversacion_id: string; texto: string | null; transcripcion: string | null }[]) {
    if (delHilo.has(h.conversacion_id) || encontradas.has(h.conversacion_id)) continue;
    const t = coincide(h.texto, q) ? h.texto : coincide(h.transcripcion, q) ? h.transcripcion : null;
    if (t) delHilo.set(h.conversacion_id, recorte(t, q));
  }
  if (delHilo.size) {
    const { data, error } = await db.from("cli_conversaciones").select(COLUMNAS_CHARLA).in("id", [...delHilo.keys()]);
    if (error) throw new Error(error.message);
    for (const f of (data ?? []) as FilaCharla[]) encontradas.set(f.id, { fila: f, coincidencia: `«${delHilo.get(f.id)}»` });
  }
  const orden = [...encontradas.values()]
    .sort((a, b) => (b.fila.ultimo_mensaje_at ?? "").localeCompare(a.fila.ultimo_mensaje_at ?? ""))
    .slice(0, RESULTADOS_BUSQUEDA);
  const nombres = await nombresDe(db, orden.map((e) => e.fila.asistente_id));
  return orden.map((e) => ({ ...aCharla(e.fila, nombres), coincidencia: e.coincidencia }));
}

export async function leerCharla(db: SupabaseClient, id: string): Promise<CharlaListada | null> {
  const { data, error } = await db.from("cli_conversaciones").select(COLUMNAS_CHARLA).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const f = data as FilaCharla;
  return aCharla(f, await nombresDe(db, [f.asistente_id]));
}

type FilaHilo = {
  id: string;
  direccion: ItemHilo["direccion"];
  autor: ItemHilo["autor"];
  autor_id: string | null;
  tipo: string;
  texto: string | null;
  adjunto: Record<string, unknown> | null;
  transcripcion: string | null;
  estado: ItemHilo["estado"];
  error_codigo: number | null;
  error_detalle: string | null;
  momento: string;
};

function mailDe(a: Record<string, unknown> | null): ItemHilo["mail"] {
  return { canal: a?.canal === "web" ? "web" : "mail", asunto: typeof a?.asunto === "string" ? a.asunto : null, de: typeof a?.de === "string" ? a.de : null };
}

function aAdjunto(id: string, a: Record<string, unknown> | null): AdjuntoVista | null {
  if (!a) return null;
  if (typeof a.lat === "number" && typeof a.lng === "number") {
    return { tipo: "ubicacion", lat: a.lat, lng: a.lng, nombre: (a.nombre as string) ?? null, direccion: (a.direccion as string) ?? null };
  }
  const pendiente = a.pendiente === true;
  const path = typeof a.path === "string" ? a.path : null;
  // Un texto de plantilla (el seguimiento) guarda sólo de qué plantilla es: no hay archivo.
  if (!path && !pendiente && !a.error && typeof a.plantilla === "string") return null;
  // Un mail (tipo «email»): el asunto y el remitente van aparte (mailDe), no es un archivo.
  if (!path && !pendiente && !a.error && typeof a.gmail === "string") return null;
  // Si se pudo bajar pero falló la transcripción, el adjunto está bien: el error va aparte.
  const error = !path && typeof a.error === "string" ? a.error : null;
  return {
    tipo: "archivo",
    mime: (a.mime as string) ?? null,
    nombre: (a.nombre as string) ?? "archivo",
    url: path ? `/api/comercial/clientes/medios/${id}` : null,
    pendiente,
    error,
  };
}

export async function leerHilo(db: SupabaseClient, conversacionId: string): Promise<ItemHilo[]> {
  const { data, error } = await db
    .from("cli_hilo")
    .select("id, direccion, autor, autor_id, tipo, texto, adjunto, transcripcion, estado, error_codigo, error_detalle, momento")
    .eq("conversacion_id", conversacionId)
    .order("momento", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(ITEMS_EN_DETALLE);
  if (error) throw new Error(error.message);
  const filas = ((data ?? []) as FilaHilo[]).reverse();
  const nombres = await nombresDe(db, filas.map((f) => f.autor_id));
  return filas.map((f) => ({
    id: f.id,
    direccion: f.direccion,
    autor: f.autor,
    autorNombre: f.autor_id ? nombres.get(f.autor_id) ?? null : null,
    tipo: f.tipo,
    texto: f.texto,
    adjunto: aAdjunto(f.id, f.adjunto),
    mail: f.tipo === "email" ? mailDe(f.adjunto) : null,
    transcripcion: f.transcripcion,
    estado: f.estado,
    errorCodigo: f.error_codigo,
    errorDetalle: f.error_detalle,
    momento: f.momento,
  }));
}

/** El último wamid del cliente (para las tildes azules al abrir la charla). */
export async function ultimoEntrante(db: SupabaseClient, conversacionId: string): Promise<string | null> {
  const { data } = await db
    .from("cli_hilo")
    .select("wamid")
    .eq("conversacion_id", conversacionId)
    .eq("direccion", "entrante")
    .not("wamid", "is", null)
    .order("momento", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.wamid as string | undefined) ?? null;
}

export type Accion = "tomar" | "soltar" | "cerrar" | "devolver" | "pasar";

/** Quien puede quedarse con una charla: activo y con la bandeja en «editar». */
export type PersonaBandeja = { id: string; nombre: string };

/**
 * La gente a la que se le puede pasar una charla (JS, 16/11): activos y con «WhatsApp de
 * clientes» en «editar» (los admin también). Con el nombre como lo muestra la bandeja.
 */
export async function equipoBandeja(db: SupabaseClient): Promise<PersonaBandeja[]> {
  const { data, error } = await db.from("user_profiles").select("id, nombre, apellido, rol, activo, permisos").eq("activo", true);
  if (error) throw new Error(error.message);
  const filas = (data ?? []) as { id: string; nombre: string; apellido: string | null; rol: Acceso["rol"]; activo: boolean; permisos: Acceso["permisos"] | null }[];
  const pueden = filas.filter((f) => nivelEn({ rol: f.rol, activo: f.activo, permisos: f.permisos ?? {}, debeCambiarClave: false }, "clientes-whatsapp") === "editar");
  const nombres = await nombresDe(db, pueden.map((f) => f.id));
  return pueden.map((f) => ({ id: f.id, nombre: nombres.get(f.id) ?? f.nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

const sinTildes = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/**
 * La persona de la bandeja que corresponde a un nombre de pila de las parejas («Rocío», «Agustina»).
 * null si no tiene la bandeja en «editar» o si hay más de una con ese nombre.
 */
export async function personaPorNombre(db: SupabaseClient, nombre: string | null): Promise<PersonaBandeja | null> {
  if (!nombre) return null;
  const n = sinTildes(nombre);
  const { data } = await db.from("user_profiles").select("id, nombre").eq("activo", true);
  const mismas = ((data ?? []) as { id: string; nombre: string }[]).filter((f) => sinTildes(f.nombre) === n);
  if (mismas.length !== 1) return null;
  const equipo = await equipoBandeja(db);
  return equipo.find((p) => p.id === mismas[0].id) ?? null;
}

/** La campanita de quien recibe una charla (sólo a esa persona, sin Slack). */
export async function avisarQueLaTiene(db: SupabaseClient, conversacionId: string, para: PersonaBandeja, deQuien: string, cliente: string): Promise<void> {
  await crearAlertas(db, [{
    tipo: "asistente_aviso",
    clave: `clientes_pasada:${conversacionId}:${para.id}:${Date.now()}`,
    titulo: `WhatsApp de clientes · ${deQuien} te pasó una charla`,
    descripcion: `La charla con ${cliente} ahora la tenés vos.`,
    prioridad: "alta",
    enlace: `/comercial/clientes?c=${conversacionId}`,
    destinatarioId: para.id,
    espejoSlack: false,
  }]).catch((e) => console.error("[clientes] aviso de charla pasada", e));
  await avisarPush(db, { tipo: "necesita", conversacionId, texto: `${deQuien} te pasó la charla`, soloPara: para.id });
}

/** Lo que contesta «Cerrar» si hay un WhatsApp esperando las 8 (la pantalla ofrece «Cerrarla igual»). */
export { AVISO_PROGRAMADO } from "./cerrar";

/** Lo que hay que confirmar antes de hacer la acción (la pantalla ofrece «Cerrarla igual» → forzar). */
export type Confirmar = { confirmar: string };

/**
 * Tomar, soltar, cerrar o devolver a Sofía. Devuelve null si se pudo, el motivo si no, o lo que
 * hay que confirmar antes (`{ confirmar }`, sólo al cerrar sin `forzar`).
 * - tomar: si la tiene otra persona, hace falta `forzar` (la pantalla pregunta antes).
 * - soltar: sólo quien la tiene; queda sin tomar.
 * - cerrar: cualquiera con el módulo en «editar». Si el cliente vuelve a escribir, se reabre
 *   y vuelve a quien la tenía. Antes pregunta (avisosAlCerrar en cerrar.ts) y al cerrar vence las
 *   tarjetas pendientes y las que fallaron sin salir.
 * - devolver: la charla vuelve a Sofía («bot»), con una nota opcional que ella lee en su próximo
 *   turno (queda como evento de la persona en el hilo). Si la tiene otra persona, no. La ruta
 *   chequea antes que Sofía esté prendida.
 * - pasar: la charla queda con `para` (JS, 16/11: «Soltar» sólo la dejaba sin tomar). Si la
 *   tiene otra persona, hace falta `forzar`, como al tomar. A quien la recibe le llega a la
 *   campanita. La ruta chequea antes que `para` tenga la bandeja en «editar».
 */
export async function cambiarEstado(
  db: SupabaseClient,
  charla: CharlaListada,
  accion: Accion,
  yo: { id: string; nombre: string },
  forzar = false,
  nota: string | null = null,
  para: PersonaBandeja | null = null,
): Promise<string | Confirmar | null> {
  const ahora = new Date().toISOString();
  const mia = charla.estado === "humano" && charla.asistente?.id === yo.id;
  if (accion === "pasar") {
    if (!para) return "Elegí a quién pasársela.";
    if (charla.estado === "cerrada") return "La charla está cerrada: si el cliente vuelve a escribir, se reabre.";
    if (para.id === yo.id) return cambiarEstado(db, charla, "tomar", yo, forzar);
    if (charla.estado === "humano" && charla.asistente?.id === para.id) return null;
    const deOtro = charla.estado === "humano" && charla.asistente && charla.asistente.id !== yo.id ? charla.asistente : null;
    if (deOtro && !forzar) return `La tiene ${deOtro.nombre}.`;
    let q = db
      .from("cli_conversaciones")
      .update({ estado: "humano", asistente_id: para.id, tomada_at: ahora, updated_at: ahora })
      .eq("id", charla.id)
      .eq("estado", charla.estado);
    q = charla.asistente ? q.eq("asistente_id", charla.asistente.id) : q.is("asistente_id", null);
    const { data, error } = await q.select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) return "Alguien la cambió recién. Volvé a mirar.";
    await anotarEvento(db, charla.id, `${yo.nombre} le pasó la charla a ${para.nombre}${deOtro ? ` (la tenía ${deOtro.nombre})` : ""}.`, yo.id);
    await avisarQueLaTiene(db, charla.id, para, yo.nombre, charla.nombre || charla.telefono);
    return null;
  }
  if (accion === "tomar") {
    if (mia) return null;
    const deOtro = charla.estado === "humano" && charla.asistente && charla.asistente.id !== yo.id ? charla.asistente : null;
    if (deOtro && !forzar) return `La tiene ${deOtro.nombre}.`;
    let q = db
      .from("cli_conversaciones")
      .update({ estado: "humano", asistente_id: yo.id, tomada_at: ahora, cerrada_at: null, cerrada_por: null, updated_at: ahora })
      .eq("id", charla.id)
      .eq("estado", charla.estado);
    // Que nadie la haya tomado entre que se leyó y ahora.
    q = charla.asistente ? q.eq("asistente_id", charla.asistente.id) : q.is("asistente_id", null);
    const { data, error } = await q.select("id");
    if (error) {
      if (error.code === "23505") return "El cliente ya tiene otra charla abierta: seguí en esa.";
      throw new Error(error.message);
    }
    if (!data?.length) return "Alguien la cambió recién. Volvé a mirar.";
    await anotarEvento(db, charla.id, deOtro ? `${yo.nombre} tomó la charla (la tenía ${deOtro.nombre}).` : `${yo.nombre} tomó la charla.`, yo.id);
    return null;
  }
  if (accion === "soltar") {
    if (!mia) return "Sólo la puede soltar quien la tiene.";
    const { data, error } = await db
      .from("cli_conversaciones")
      // «Soltada por…»: la tuvo una persona, así que Tomás no contesta en espera (turno.ts).
      .update({ estado: "derivada", asistente_id: null, tomada_at: null, motivo: `Soltada por ${yo.nombre}${charla.motivo ? ` · ${charla.motivo}` : ""}`.slice(0, 300), updated_at: ahora })
      .eq("id", charla.id)
      .eq("estado", "humano")
      .eq("asistente_id", yo.id)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) return "Alguien la cambió recién. Volvé a mirar.";
    await anotarEvento(db, charla.id, `${yo.nombre} soltó la charla: queda sin tomar.`, yo.id);
    return null;
  }
  if (accion === "devolver") {
    if (charla.estado === "bot") return null;
    if (charla.estado === "cerrada") return "La charla está cerrada: si el cliente vuelve a escribir, se reabre.";
    if (charla.estado === "humano" && charla.asistente && charla.asistente.id !== yo.id) return `La tiene ${charla.asistente.nombre}: que la devuelva ella.`;
    let q = db
      .from("cli_conversaciones")
      .update({ estado: "bot", asistente_id: null, tomada_at: null, motivo: null, updated_at: ahora })
      .eq("id", charla.id)
      .eq("estado", charla.estado);
    q = charla.asistente ? q.eq("asistente_id", charla.asistente.id) : q.is("asistente_id", null);
    const { data, error } = await q.select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) return "Alguien la cambió recién. Volvé a mirar.";
    const n = nota?.trim();
    await anotarEvento(db, charla.id, `${yo.nombre} devolvió la charla a Tomás.${n ? ` Nota para Tomás: ${n}` : ""}`, yo.id);
    return null;
  }
  // cerrar
  if (charla.estado === "cerrada") return null;
  // Antes de cerrar se pregunta (JS, 09/12 y rediseño §2.1): un WhatsApp de una consulta por mail
  // esperando las 8 (cerrada, el cron no la manda), una pregunta del cliente que nadie contestó y
  // las tarjetas que se van a vencer.
  const { data: tarjetasLeidas, error: eT } = await db
    .from("cli_aprobaciones")
    .select("id, numero, estado, pasos")
    .eq("conversacion_id", charla.id)
    .in("estado", ESTADOS_QUE_VENCEN_AL_CERRAR)
    .order("numero");
  if (eT) throw new Error(eT.message);
  const tarjetas = (tarjetasLeidas ?? []) as (TarjetaAlCerrar & { id: string })[];
  if (!forzar) {
    const [{ count }, { data: ultimos }] = await Promise.all([
      db.from("cli_mails").select("id", { count: "exact", head: true }).eq("conversacion_id", charla.id).eq("estado", "espera_8"),
      db.from("cli_hilo")
        .select("direccion, autor, tipo, texto, transcripcion, estado, momento")
        .eq("conversacion_id", charla.id)
        .neq("direccion", "evento")
        .order("momento", { ascending: false })
        .limit(30),
    ]);
    const avisos = avisosAlCerrar({ hilo: ((ultimos ?? []) as ItemSeguimiento[]).reverse(), tarjetas, mailProgramado: !!count });
    if (avisos.length) return { confirmar: avisos.join(" ") };
  }
  const { data, error } = await db
    .from("cli_conversaciones")
    .update({ estado: "cerrada", cerrada_at: ahora, cerrada_por: yo.id, sin_leer: 0, updated_at: ahora })
    .eq("id", charla.id)
    .neq("estado", "cerrada")
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return "Alguien la cambió recién. Volvé a mirar.";
  // Las tarjetas que esperaban el OK y las «error» que no salieron se vencen (tarjetasQueVencen:
  // las que salieron a medias, las «falta_plantilla» y las «ejecutando» quedan como están).
  // Condicionado al estado: si alguien la aprobó recién, queda como está.
  const ids = tarjetasQueVencen(tarjetas).map((t) => t.id);
  let vencidas: { numero: number }[] = [];
  if (ids.length) {
    const { data: v, error: eV } = await db
      .from("cli_aprobaciones")
      .update({ estado: "vencida", decidido_por: yo.id, decidido_at: ahora, updated_at: ahora })
      .in("id", ids)
      .in("estado", ESTADOS_QUE_VENCEN_AL_CERRAR)
      .select("numero");
    if (eV) console.error("[clientes] vencer las tarjetas al cerrar", eV);
    vencidas = (v ?? []) as { numero: number }[];
  }
  await anotarEvento(db, charla.id, eventoAlCerrar(yo.nombre, vencidas.map((v) => Number(v.numero)).sort((a, b) => a - b)), yo.id);
  return null;
}

/** Cuánto dura «Deshacer» después de archivar (la pantalla lo ofrece unos 8 s; el servidor da margen). */
export const DESHACER_ARCHIVO_MS = 2 * 60_000;

/** Cómo estaba la charla antes de archivarla (lo manda la pantalla, que la tenía a la vista). */
export type AntesDeArchivar = { estado: Exclude<EstadoCharla, "cerrada">; asistenteId: string | null; motivo: string | null };

/**
 * «Deshacer» después de archivar (rediseño de Comercial, etapa 4: «Archivada. Si el cliente
 * escribe, vuelve», con Deshacer unos segundos). La charla vuelve como estaba y las tarjetas que
 * se vencieron al archivarla vuelven a esperar el OK (son las que se vencieron en el mismo
 * momento: `decidido_at` = `cerrada_at`). Sólo quien la archivó y dentro de DESHACER_ARCHIVO_MS.
 * Devuelve null si se pudo o el motivo si no.
 */
export async function desarchivar(db: SupabaseClient, id: string, yo: { id: string; nombre: string }, antes: AntesDeArchivar): Promise<string | null> {
  const { data: c, error: eC } = await db.from("cli_conversaciones").select("estado, cerrada_at, cerrada_por").eq("id", id).maybeSingle();
  if (eC) throw new Error(eC.message);
  if (!c || c.estado !== "cerrada") return "Ya no está archivada: el cliente escribió o alguien la abrió.";
  if (c.cerrada_por !== yo.id) return "La archivó otra persona: tomala si la querés seguir.";
  if (!c.cerrada_at || Date.now() - Date.parse(c.cerrada_at as string) > DESHACER_ARCHIVO_MS) return "Ya pasó el momento de deshacer: tomala si la querés seguir.";
  const ahora = new Date().toISOString();
  const { data, error } = await db
    .from("cli_conversaciones")
    .update({
      estado: antes.estado,
      asistente_id: antes.asistenteId,
      motivo: antes.motivo,
      cerrada_at: null,
      cerrada_por: null,
      updated_at: ahora,
    })
    .eq("id", id)
    .eq("estado", "cerrada")
    .eq("cerrada_at", c.cerrada_at)
    .select("id");
  if (error) {
    if (error.code === "23505") return "El cliente ya tiene otra charla abierta: seguí en esa.";
    throw new Error(error.message);
  }
  if (!data?.length) return "Alguien la cambió recién. Volvé a mirar.";
  // Las tarjetas que venció este archivo (mismo momento y misma persona) vuelven como estaban: las
  // que esperaban el OK, a esperarlo; las «error» que no salieron (guardan su error), a «error»,
  // para que se reintenten y no se vuelvan a aprobar de cero (revisión de la etapa 4).
  const vencidasPorEste = () =>
    db.from("cli_aprobaciones")
      .update({ estado: "pendiente", decidido_por: null, decidido_at: null, updated_at: ahora })
      .eq("conversacion_id", id)
      .eq("estado", "vencida")
      .eq("decidido_por", yo.id)
      .eq("decidido_at", c.cerrada_at);
  const [pend, err] = await Promise.all([
    vencidasPorEste().is("error", null).select("numero"),
    db.from("cli_aprobaciones")
      .update({ estado: "error", updated_at: ahora })
      .eq("conversacion_id", id)
      .eq("estado", "vencida")
      .eq("decidido_por", yo.id)
      .eq("decidido_at", c.cerrada_at)
      .not("error", "is", null)
      .select("numero"),
  ]);
  if (pend.error) console.error("[clientes] devolver las tarjetas al deshacer el archivo", pend.error);
  if (err.error) console.error("[clientes] devolver las tarjetas con error al deshacer el archivo", err.error);
  const numeros = [...((pend.data ?? []) as { numero: number }[]), ...((err.data ?? []) as { numero: number }[])].map((v) => `#${v.numero}`);
  await anotarEvento(db, id, `${yo.nombre} deshizo el archivo: la charla vuelve como estaba.${numeros.length ? ` ${numeros.length === 1 ? "La tarjeta" : "Las tarjetas"} ${numeros.join(", ")} ${numeros.length === 1 ? "vuelve" : "vuelven"} a esperar el OK.` : ""}`, yo.id);
  return null;
}

/**
 * Borra una charla entera, para volver a probar desde cero (pedido de JS, 16/10). Sólo admin.
 * En cascada se van el hilo, la historia de Sofía (cli_api_mensajes) y las aprobaciones; los
 * registros crudos de whatsapp_entrantes quedan, sin el vínculo. También borra los adjuntos de
 * Storage (clientes/<id>/). NO toca Odoo (una orden que se aprobó queda) ni el WhatsApp del
 * cliente: lo que ya le llegó sigue en su celular.
 */
export async function borrarCharla(db: SupabaseClient, id: string): Promise<void> {
  const carpeta = `clientes/${id}`;
  const { data: archivos } = await db.storage.from("comercial").list(carpeta, { limit: 1000 });
  const paths = (archivos ?? []).map((a) => `${carpeta}/${a.name}`);
  if (paths.length) await db.storage.from("comercial").remove(paths);
  // Las copias de las fotos y los PDF que vio Tomás (Files API de Anthropic, agente.ts).
  const { data: conArchivo } = await db.from("cli_hilo").select("adjunto").eq("conversacion_id", id).not("adjunto->>anthropic_file_id", "is", null);
  const fileIds = (conArchivo ?? []).map((f) => (f.adjunto as { anthropic_file_id?: string } | null)?.anthropic_file_id).filter((x): x is string => !!x);
  if (fileIds.length) {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const cliente = new Anthropic();
    await Promise.all(fileIds.map((f) => cliente.files.delete(f).catch((e) => console.error("[clientes] borrar archivo de Anthropic", f, e))));
  }
  const { error } = await db.from("cli_conversaciones").delete().eq("id", id);
  if (error) throw new Error(`No se pudo borrar la charla: ${error.message}`);
}
