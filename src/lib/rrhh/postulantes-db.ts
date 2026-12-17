// Postulantes en la base (rrhh_postulantes). SOLO server-side, con el cliente de servicio: lo
// llaman Tomás (agente.ts, al anotar) y la API de RRHH (detrás de exigirModulo «postulantes»).
// Lo puro (puestos, qué falta, renglones) está en postulantes.ts.

import type { SupabaseClient } from "@supabase/supabase-js";
import { crearAlertas } from "@/lib/alertas/servicio";
import {
  leerPostulante, renglonesPostulante, ventanaDeLaEntrevista,
  type DatosPostulante, type EstadoCv, type EstadoPostulante, type Ieric, type Puesto,
} from "./postulantes";

const CAMPOS =
  "id, conversacion_id, origen, telefono, nombre, puestos, experiencia, ieric, localidad, trabaja_actualmente, disponibilidad, registro, soldadura, referencias, cv, notas, completo_at, estado, nota_rrhh, estado_por, estado_at, created_at, updated_at";

type Fila = {
  id: string;
  conversacion_id: string | null;
  origen: "whatsapp" | "manual";
  telefono: string;
  nombre: string | null;
  puestos: string[] | null;
  experiencia: string | null;
  ieric: Ieric | null;
  localidad: string | null;
  trabaja_actualmente: boolean | null;
  disponibilidad: string | null;
  registro: string | null;
  soldadura: string | null;
  referencias: string | null;
  cv: EstadoCv | null;
  notas: string | null;
  completo_at: string | null;
  estado: EstadoPostulante;
  nota_rrhh: string | null;
  estado_por: string | null;
  estado_at: string | null;
  created_at: string;
  updated_at: string;
};

/** Un postulante como lo ve la pantalla de RRHH. */
export type Postulante = DatosPostulante & {
  id: string;
  conversacionId: string | null;
  origen: "whatsapp" | "manual";
  telefono: string;
  estado: EstadoPostulante;
  notaRrhh: string | null;
  /** Quién cambió el estado por última vez, y cuándo. */
  estadoPor: string | null;
  estadoAt: string | null;
  createdAt: string;
  updatedAt: string;
};

function aPostulante(f: Fila, nombres: Map<string, string>): Postulante {
  const datos = leerPostulante({
    nombre: f.nombre, puestos: f.puestos ?? [], experiencia: f.experiencia, ieric: f.ieric, localidad: f.localidad,
    trabajaActualmente: f.trabaja_actualmente, disponibilidad: f.disponibilidad, registro: f.registro, soldadura: f.soldadura,
    referencias: f.referencias, cv: f.cv, notas: f.notas, completoAt: f.completo_at,
  })!;
  return {
    ...datos,
    id: f.id,
    conversacionId: f.conversacion_id,
    origen: f.origen,
    telefono: f.telefono,
    estado: f.estado,
    notaRrhh: f.nota_rrhh,
    estadoPor: f.estado_por ? nombres.get(f.estado_por) ?? null : null,
    estadoAt: f.estado_at,
    createdAt: f.created_at,
    updatedAt: f.updated_at,
  };
}

async function nombresDe(db: SupabaseClient, ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unicos.length) return new Map();
  const { data } = await db.from("user_profiles").select("id, nombre").in("id", unicos);
  return new Map(((data ?? []) as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]));
}

/**
 * Lo que anotó Tomás → la fila de esta charla (una por charla: se crea la primera vez y después se
 * completa). No toca lo que maneja RRHH (estado, nota). Devuelve el id.
 */
export async function guardarPostulanteDeCharla(
  db: SupabaseClient,
  o: { conversacionId: string; telefono: string; datos: DatosPostulante },
): Promise<string> {
  const d = o.datos;
  const { data, error } = await db
    .from("rrhh_postulantes")
    .upsert({
      conversacion_id: o.conversacionId,
      origen: "whatsapp",
      telefono: o.telefono,
      nombre: d.nombre,
      puestos: d.puestos,
      experiencia: d.experiencia,
      ieric: d.ieric,
      localidad: d.localidad,
      trabaja_actualmente: d.trabajaActualmente,
      disponibilidad: d.disponibilidad,
      registro: d.registro,
      soldadura: d.soldadura,
      referencias: d.referencias,
      cv: d.cv,
      notas: d.notas,
      completo_at: d.completoAt,
      updated_at: new Date().toISOString(),
    }, { onConflict: "conversacion_id" })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}

/**
 * Tomás terminó la entrevista: un aviso en la campanita para cada persona con Postulantes en
 * «editar» (hoy, Juan Agustín). Los admin no: lo ven en la pantalla si quieren. Nunca tira.
 */
export async function avisarPostulanteNuevo(db: SupabaseClient, o: { postulanteId: string; datos: DatosPostulante; telefono: string }): Promise<void> {
  try {
    const { data } = await db.from("user_profiles").select("id").eq("activo", true).eq("permisos->>postulantes", "editar");
    const ids = ((data ?? []) as { id: string }[]).map((u) => u.id);
    if (!ids.length) {
      console.warn("[postulantes] nadie tiene Postulantes en «editar»: el aviso no le llega a nadie", o.postulanteId);
      return;
    }
    const quien = o.datos.nombre ?? `+${o.telefono}`;
    const descripcion = renglonesPostulante(o.datos).slice(0, 4).join(" · ");
    await crearAlertas(db, ids.map((id) => ({
      tipo: "asistente_aviso" as const,
      clave: `postulante:${o.postulanteId}:${id}`,
      titulo: `Postulante nuevo · ${quien}`,
      descripcion,
      prioridad: "media" as const,
      enlace: `/rrhh/postulantes?p=${o.postulanteId}`,
      destinatarioId: id,
      espejoSlack: false,
    })));
  } catch (e) {
    console.error("[postulantes] aviso", o.postulanteId, e);
  }
}

export async function listarPostulantes(db: SupabaseClient): Promise<Postulante[]> {
  const { data, error } = await db.from("rrhh_postulantes").select(CAMPOS).order("created_at", { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  const filas = (data ?? []) as Fila[];
  const nombres = await nombresDe(db, filas.map((f) => f.estado_por));
  return filas.map((f) => aPostulante(f, nombres));
}

/** Un mensaje de la charla, para leerla desde RRHH sin entrar a la bandeja de clientes. */
export type MensajeCharla = {
  id: string;
  momento: string;
  de: "postulante" | "tomas" | "aba";
  texto: string | null;
  archivo: { nombre: string; mime: string | null; url: string } | null;
};

/** El postulante y su charla (los textos y los archivos, con URLs firmadas por 1 h). */
export async function detallePostulante(db: SupabaseClient, id: string): Promise<{ postulante: Postulante; charla: MensajeCharla[] } | null> {
  const { data, error } = await db.from("rrhh_postulantes").select(CAMPOS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const f = data as Fila;
  const postulante = aPostulante(f, await nombresDe(db, [f.estado_por]));
  if (!f.conversacion_id) return { postulante, charla: [] };

  // Sólo la entrevista (revisión 17/12): la charla es una por teléfono y puede tener antes o después
  // un pedido de ventas (presupuestos, fotos del DNI de un alquiler) que RRHH no tiene que ver.
  const { desde, hasta } = ventanaDeLaEntrevista(f.created_at, f.completo_at);
  const { data: hilo, error: e2 } = await db
    .from("cli_hilo")
    .select("id, direccion, autor, tipo, texto, transcripcion, adjunto, momento")
    .eq("conversacion_id", f.conversacion_id)
    .neq("direccion", "evento")
    .gte("momento", desde)
    .lte("momento", hasta)
    .order("momento", { ascending: false })
    .limit(200);
  if (e2) throw new Error(e2.message);
  type FilaHilo = { id: string; direccion: "entrante" | "saliente"; autor: string; tipo: string; texto: string | null; transcripcion: string | null; adjunto: { path?: string; nombre?: string; mime?: string } | null; momento: string };
  const filas = ((hilo ?? []) as FilaHilo[]).reverse();
  const conArchivo = filas.filter((h) => typeof h.adjunto?.path === "string");
  const urls = new Map<string, string>();
  if (conArchivo.length) {
    const { data: firmadas } = await db.storage.from("comercial").createSignedUrls(conArchivo.map((h) => h.adjunto!.path!), 3600);
    (firmadas ?? []).forEach((s, i) => s.signedUrl && urls.set(conArchivo[i].id, s.signedUrl));
  }
  const charla = filas.map((h): MensajeCharla => ({
    id: h.id,
    momento: h.momento,
    de: h.direccion === "entrante" ? "postulante" : h.autor === "ia" ? "tomas" : "aba",
    texto: h.transcripcion ?? h.texto,
    archivo: urls.has(h.id) ? { nombre: h.adjunto?.nombre ?? "archivo", mime: h.adjunto?.mime ?? null, url: urls.get(h.id)! } : null,
  }));
  return { postulante, charla };
}

/** Lo que cambia RRHH: el estado y su nota. Devuelve el postulante actualizado, o null si no existe. */
export async function actualizarPostulante(
  db: SupabaseClient,
  id: string,
  cambios: { estado?: EstadoPostulante; notaRrhh?: string | null },
  userId: string,
): Promise<Postulante | null> {
  const ahora = new Date().toISOString();
  const fila: Record<string, unknown> = { updated_at: ahora };
  if (cambios.estado) Object.assign(fila, { estado: cambios.estado, estado_por: userId, estado_at: ahora });
  if (cambios.notaRrhh !== undefined) fila.nota_rrhh = cambios.notaRrhh?.trim() || null;
  const { data, error } = await db.from("rrhh_postulantes").update(fila).eq("id", id).select(CAMPOS).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const f = data as Fila;
  return aPostulante(f, await nombresDe(db, [f.estado_por]));
}

export type { Puesto };
