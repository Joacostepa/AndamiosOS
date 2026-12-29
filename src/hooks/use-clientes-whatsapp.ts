"use client";

import { useMemo } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import type { CharlaListada, DetalleCharla, ItemHilo, ListaCharlas } from "@/lib/clientes/vista";
import type { FranjaCharla } from "@/lib/cotizador-rapido/charla";
import { cuantasNecesitan, unirSeguimientos } from "@/lib/clientes/vistas-bandeja";
import { enPestanaSeguimientos } from "@/lib/clientes/seguimiento/en-bandeja";
import { avisosAlCerrar, ESTADOS_QUE_VENCEN_AL_CERRAR } from "@/lib/clientes/cerrar";
import type { ItemSeguimiento } from "@/lib/clientes/seguimiento/reglas";
import type { Auditoria, CorreccionAlquilerPedida, CorreccionPedida, ResultadoDecision, TarjetasCharla, VistaCorreccion } from "@/lib/clientes/vista-aprobacion";

// La bandeja de WhatsApp de clientes del lado de la pantalla.
//
// EN VIVO POR CONSULTA PERIÓDICA (como `seguirTurno` del asistente): la lista cada 8 s y la
// charla abierta cada 4 s, sólo con la pestaña a la vista (react-query no consulta en segundo
// plano). Con las ~6 charlas por día que se esperan alcanza; si un día pesa, se pasa a Supabase
// Realtime (la migración ya deja la lectura por RLS para quien tiene el módulo).

const BASE = "/api/comercial/clientes";

// ── Interfaz optimista (JS, 10/12: «todo tarda en efectuarse») ──────────────────────────
// Tomar, soltar, archivar, pasar a Tomás, pasar a alguien y mandar un mensaje se ven en la
// pantalla al instante: se cambia lo que hay en memoria y el pedido sigue de fondo. Si falla,
// vuelve como estaba y avisa. Lo que manda algo al cliente desde una tarjeta o escribe en Odoo
// (aprobar, «Mandar ya», «No es así») sigue esperando al servidor, con el botón ocupado.
//
// Mientras hay un cambio en vuelo, la consulta periódica no pisa lo que se ve con datos de antes
// del cambio: devuelve lo que hay en memoria. Al terminar, se pide de nuevo de verdad.

const enVuelo = new Map<string, number>();
const hayEnVuelo = (id?: string | null) => (id ? (enVuelo.get(id) ?? 0) > 0 : enVuelo.size > 0);
function marcarEnVuelo(id: string, delta: 1 | -1) {
  const n = (enVuelo.get(id) ?? 0) + delta;
  if (n > 0) enVuelo.set(id, n);
  else enVuelo.delete(id);
}

type QC = ReturnType<typeof useQueryClient>;

/** Lo que cambia en la charla al instante. */
export type CambioCharla = Partial<Pick<CharlaListada, "estado" | "asistente" | "motivo" | "cerradaAt" | "sinLeer">>;

/**
 * Cambia la charla en la lista y en el detalle (y suma `item` al hilo). Devuelve cómo volver
 * atrás si el pedido falla.
 */
async function alInstante(qc: QC, id: string, cambio: CambioCharla | null, item?: ItemHilo): Promise<() => void> {
  marcarEnVuelo(id, 1);
  await Promise.all([qc.cancelQueries({ queryKey: ["clientes-charla", id] }), qc.cancelQueries({ queryKey: ["clientes-charlas"] })]);
  const detalle = qc.getQueryData<DetalleCharla>(["clientes-charla", id]);
  // Cómo estaba la fila de ESTA charla en cada lista: al volver atrás se repone sólo eso (otra
  // charla, u otro mensaje de esta, pueden estar cambiando a la vez).
  const filasAntes = new Map<string, { charla?: CharlaListada; seguimiento?: CharlaListada }>();
  if (cambio) {
    for (const [clave, l] of qc.getQueriesData<ListaCharlas>({ queryKey: ["clientes-charlas"] })) {
      if (l) filasAntes.set(JSON.stringify(clave), { charla: l.charlas.find((c) => c.id === id), seguimiento: l.seguimientos?.find((c) => c.id === id) });
    }
    const tocar = <T extends CharlaListada>(c: T): T => (c.id === id ? { ...c, ...cambio } : c);
    qc.setQueriesData<ListaCharlas>({ queryKey: ["clientes-charlas"] }, (l) => (l ? { ...l, charlas: l.charlas.map(tocar), seguimientos: l.seguimientos?.map(tocar) } : l));
  }
  if (detalle) {
    qc.setQueryData<DetalleCharla>(["clientes-charla", id], {
      ...detalle,
      charla: cambio ? { ...detalle.charla, ...cambio } : detalle.charla,
      items: item ? [...detalle.items, item] : detalle.items,
    });
  }
  return () => {
    if (cambio) {
      for (const [clave, l] of qc.getQueriesData<ListaCharlas>({ queryKey: ["clientes-charlas"] })) {
        const antes = filasAntes.get(JSON.stringify(clave));
        if (!l || !antes) continue;
        const reponer = <T extends CharlaListada>(c: T, a?: CharlaListada): T => (c.id === id && a ? (a as T) : c);
        qc.setQueryData<ListaCharlas>(clave, { ...l, charlas: l.charlas.map((c) => reponer(c, antes.charla)), seguimientos: l.seguimientos?.map((c) => reponer(c, antes.seguimiento)) });
      }
    }
    const ahora = qc.getQueryData<DetalleCharla>(["clientes-charla", id]);
    if (ahora && detalle) {
      qc.setQueryData<DetalleCharla>(["clientes-charla", id], {
        ...ahora,
        charla: cambio ? detalle.charla : ahora.charla,
        items: item ? ahora.items.filter((it) => it.id !== item.id) : ahora.items,
      });
    }
  };
}

/** Al terminar (bien o mal): deja de proteger lo que se ve y pide todo de nuevo de verdad. */
function alTerminar(qc: QC, id: string, extra: unknown[][] = []) {
  marcarEnVuelo(id, -1);
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["clientes-charla", id] }),
    qc.invalidateQueries({ queryKey: ["clientes-charlas"] }),
    ...extra.map((queryKey) => qc.invalidateQueries({ queryKey })),
  ]);
}

/** Yo, con mi nombre, de lo que ya está en memoria (la lista o el detalle). */
function yoDe(qc: QC, id: string): { id: string; nombre: string } | null {
  const lista = qc.getQueriesData<ListaCharlas>({ queryKey: ["clientes-charlas"] }).find(([, l]) => !!l)?.[1];
  const yo = lista?.yo ?? qc.getQueryData<DetalleCharla>(["clientes-charla", id])?.yo;
  return yo ? { id: yo, nombre: lista?.yoNombre || "vos" } : null;
}

/** La charla como está en memoria ahora (el detalle o la lista). */
export function charlaEnMemoria(qc: QC, id: string): CharlaListada | null {
  const d = qc.getQueryData<DetalleCharla>(["clientes-charla", id])?.charla;
  if (d) return d;
  for (const [, l] of qc.getQueriesData<ListaCharlas>({ queryKey: ["clientes-charlas"] })) {
    const c = l?.charlas.find((x) => x.id === id) ?? l?.seguimientos?.find((x) => x.id === id);
    if (c) return c;
  }
  return null;
}

export class ErrorPedido extends Error {
  constructor(mensaje: string, readonly status: number, readonly codigo?: string, readonly datos?: Record<string, unknown>) {
    super(mensaje);
  }
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ({ error?: string; codigo?: string } & Record<string, unknown>) | null;
    throw new ErrorPedido(body?.error ?? `Error ${res.status}`, res.status, body?.codigo, body ?? undefined);
  }
  return (await res.json()) as T;
}

/** `cerradas`: cuántas cerradas trae (60 de entrada; «Ver más» suma de a 60). */
function listaOEnMemoria(qc: QC, cerradas: number): Promise<ListaCharlas> {
  const ya = qc.getQueryData<ListaCharlas>(["clientes-charlas", cerradas]);
  if (ya && hayEnVuelo()) return Promise.resolve(ya);
  return pedir<ListaCharlas>(`${BASE}/conversaciones${cerradas !== 60 ? `?cerradas=${cerradas}` : ""}`);
}

export function useCharlas(cerradas = 60) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["clientes-charlas", cerradas],
    queryFn: () => listaOEnMemoria(qc, cerradas),
    refetchInterval: 8000,
    staleTime: 3000,
    // Al pedir más cerradas, la lista de antes queda a la vista hasta que llegan.
    placeholderData: keepPreviousData,
  });
}

/**
 * El número de «Te necesitan» para el menú (rediseño de Comercial, etapa 5: «Bandeja» con su
 * número). Es la misma lista que la bandeja (la misma clave: en la bandeja se consulta cada 8 s y
 * esto no suma nada), pero fuera de ella se consulta cada minuto. Cuenta con el selector con que
 * arranca la bandeja («Mías» las vendedoras, «Todo el equipo» los socios), no con el que se haya
 * elegido adentro.
 */
export function useCuentaBandeja(activo: boolean): number | null {
  const qc = useQueryClient();
  const lista = useQuery({
    queryKey: ["clientes-charlas", 60],
    queryFn: () => listaOEnMemoria(qc, 60),
    enabled: activo,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const equipo = useEquipoBandeja(activo && !!lista.data);
  const datos = lista.data;
  const personas = equipo.data?.personas;
  const cuando = lista.dataUpdatedAt;
  return useMemo(() => {
    if (!datos) return null;
    const unidas = unirSeguimientos(datos.charlas, datos.seguimientos ?? [], (c) => enPestanaSeguimientos(c.seguimiento));
    return cuantasNecesitan(unidas.todas, {
      quien: datos.quienInicial ?? "mias",
      yo: { id: datos.yo, nombre: datos.yoNombre ?? "" },
      personas: personas ?? [],
      enSeguimiento: unidas.enSeguimiento,
      ahora: cuando,
    });
  }, [datos, personas, cuando]);
}

/** La búsqueda en todas las charlas (JS, 02/12). Con menos de 2 letras no busca. */
export function useBuscarCharlas(q: string) {
  const t = q.trim();
  return useQuery({
    queryKey: ["clientes-buscar", t],
    queryFn: () => pedir<{ charlas: CharlaListada[] }>(`${BASE}/buscar?q=${encodeURIComponent(t)}`),
    enabled: t.length >= 2,
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  });
}

export function useCharla(id: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["clientes-charla", id],
    queryFn: () => {
      const ya = qc.getQueryData<DetalleCharla>(["clientes-charla", id]);
      if (ya && hayEnVuelo(id)) return Promise.resolve(ya);
      return pedir<DetalleCharla>(`${BASE}/conversaciones/${id}`);
    },
    enabled: !!id,
    refetchInterval: 4000,
    staleTime: 2000,
    // Si ya estaba (la pidió la lista al pasar el mouse), se muestra al toque y se vuelve a
    // pedir igual: ésa es la que la deja leída.
    refetchOnMount: "always",
  });
}

/**
 * Pasar el mouse por una charla de la lista la pide de antemano (JS, 25/11: tardaba en
 * cambiar de charla): el hilo y las tarjetas. Sin dejarla leída (?previa=1). Si ya está en
 * memoria y es reciente, no hace nada.
 */
export function usePrefetchCharla() {
  const qc = useQueryClient();
  return (id: string) => {
    // El hilo no va por prefetchQuery: si la charla se abre mientras esto viaja, react-query
    // reusaría este pedido (que no la deja leída) en vez de hacer el de verdad. Se pide aparte
    // y se guarda sólo si nadie la abrió mientras tanto.
    const clave = ["clientes-charla", id];
    const q = qc.getQueryCache().find({ queryKey: clave, exact: true });
    if (q && (q.getObserversCount() > 0 || Date.now() - q.state.dataUpdatedAt < 15_000)) return;
    const desde = Date.now();
    pedir<DetalleCharla>(`${BASE}/conversaciones/${id}?previa=1`)
      .then((d) => {
        const ahora = qc.getQueryCache().find({ queryKey: clave, exact: true });
        if (ahora && (ahora.getObserversCount() > 0 || ahora.state.dataUpdatedAt > desde)) return;
        qc.setQueryData(clave, d);
      })
      .catch(() => {});
    void qc.prefetchQuery({
      queryKey: ["clientes-aprobaciones", id],
      queryFn: () => pedir<TarjetasCharla>(`${BASE}/conversaciones/${id}/aprobaciones`),
      staleTime: 15_000,
    });
  };
}

function refrescar(qc: ReturnType<typeof useQueryClient>, id: string) {
  void qc.invalidateQueries({ queryKey: ["clientes-charla", id] });
  void qc.invalidateQueries({ queryKey: ["clientes-charlas"] });
}

export type PedidoEstado = {
  accion: "tomar" | "soltar" | "cerrar" | "devolver" | "pasar" | "desarchivar";
  forzar?: boolean;
  nota?: string;
  para?: string;
  /** «desarchivar» (el Deshacer de «Archivar»): cómo estaba la charla. */
  antes?: { estado: "bot" | "espera_ok" | "humano" | "derivada"; asistenteId: string | null; motivo: string | null };
  /**
   * Cómo se ve al instante (no viaja al servidor). Sin esto, la pantalla espera la respuesta:
   * lo usa quien llama cuando el servidor puede pedir una confirmación (archivar con algo
   * pendiente, tomar una que tiene otra persona).
   */
  alInstante?: CambioCharla | null;
};

/** Cómo queda la charla con cada acción, igual que `cambiarEstado` (bandeja.ts). */
export function cambioDe(b: Omit<PedidoEstado, "alInstante">, o: { yo: { id: string; nombre: string } | null; antes: CharlaListada | null; para?: { id: string; nombre: string } | null }): CambioCharla | null {
  switch (b.accion) {
    case "tomar":
      return o.yo ? { estado: "humano", asistente: o.yo, cerradaAt: null } : null;
    case "soltar":
      return { estado: "derivada", asistente: null };
    case "cerrar":
      return { estado: "cerrada", cerradaAt: new Date().toISOString(), sinLeer: 0 };
    case "devolver":
      return { estado: "bot", asistente: null, motivo: null };
    case "pasar":
      return o.para ? { estado: "humano", asistente: o.para } : null;
    case "desarchivar": {
      if (!b.antes) return null;
      const quien = b.antes.asistenteId;
      const nombre = quien && o.antes?.asistente?.id === quien ? o.antes.asistente.nombre : quien === o.yo?.id ? o.yo?.nombre : null;
      return { estado: b.antes.estado, asistente: quien ? { id: quien, nombre: nombre ?? "otra persona" } : null, motivo: b.antes.motivo, cerradaAt: null };
    }
  }
}

export function useCambiarEstado(id: string | null) {
  const qc = useQueryClient();
  return useMutation<{ ok: true }, ErrorPedido, PedidoEstado, { volver: () => void } | undefined>({
    // Los cambios de una charla salen de a uno y en orden (archivar y enseguida «Deshacer»).
    scope: id ? { id: `charla-${id}` } : undefined,
    mutationFn: (b) => pedir(`${BASE}/conversaciones/${id}`, { method: "PATCH", body: JSON.stringify({ ...b, alInstante: undefined }) }),
    onMutate: async (b) => (id && b.alInstante ? { volver: await alInstante(qc, id, b.alInstante) } : undefined),
    // Lo que ya se vio al instante y no salió se avisa acá, no en quien llamó: ese botón puede ya
    // no estar en pantalla (la fila cambió, el panel se cerró). La confirmación de «Archivar» la
    // muestra la charla.
    onError: (e, _b, ctx) => {
      if (!ctx) return;
      ctx.volver();
      if (e.codigo !== "confirmar") toast.error(`${e.message} Quedó como estaba.`);
    },
    onSettled: (_r, _e, b) => {
      if (!id) return;
      if (b.alInstante) void alTerminar(qc, id);
      else refrescar(qc, id);
    },
  });
}

/** Lo que se ve al instante con una acción, si no hace falta esperar al servidor. */
export function useCambioAlInstante(id: string | null) {
  const qc = useQueryClient();
  return (b: Omit<PedidoEstado, "alInstante">, para?: { id: string; nombre: string } | null) =>
    id ? cambioDe(b, { yo: yoDe(qc, id), antes: charlaEnMemoria(qc, id), para }) : null;
}

/**
 * Si «Archivar» no va a pedir confirmación (sin pregunta sin contestar, sin tarjetas que se
 * vencen, sin WhatsApp de las 8), con lo que ya está en memoria: entonces se archiva al instante.
 * Ante la duda, false: la pantalla espera al servidor, que es el que decide.
 */
export function useArchivarSinPreguntas(id: string | null) {
  const qc = useQueryClient();
  return (): boolean => {
    if (!id) return false;
    const detalle = qc.getQueryData<DetalleCharla>(["clientes-charla", id]);
    const tarjetas = qc.getQueryData<TarjetasCharla>(["clientes-aprobaciones", id]);
    const fila = qc.getQueriesData<ListaCharlas>({ queryKey: ["clientes-charlas"] }).map(([, l]) => l?.charlas.find((c) => c.id === id)).find(Boolean);
    if (!detalle || !tarjetas || !fila) return false;
    return !avisosAlCerrar({
      hilo: detalle.items.filter((it) => it.estado !== "enviando") as unknown as ItemSeguimiento[],
      tarjetas: tarjetas.tarjetas.filter((t) => (ESTADOS_QUE_VENCEN_AL_CERRAR as string[]).includes(t.estado)),
      mailProgramado: !!fila.programado,
    }).length;
  };
}

export type AccionSeguimiento = "pausar" | "reanudar" | "no_seguir" | "retomar" | "fecha" | "mandar_ya" | "no_es_asi";

/**
 * Lo que hace una persona con el seguimiento de Tomás (rediseño de Comercial, etapa 4b): pausar,
 * cambiar la fecha, mandar ya, no seguir y «No es así». Devuelve el texto para mostrar.
 */
export function useAccionSeguimiento(id: string | null) {
  const qc = useQueryClient();
  return useMutation<{ ok: true; texto: string }, ErrorPedido, { accion: AccionSeguimiento; fecha?: string }>({
    mutationFn: (b) => pedir(`${BASE}/conversaciones/${id}/seguimiento`, { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => id && refrescar(qc, id),
  });
}

export type Pareja = { tecnico: string | null; asistente: string | null };

/** «Asignar»: a quién se le puede pasar una charla y las parejas que se pueden elegir. */
export function useEquipoBandeja(activo: boolean) {
  return useQuery({
    queryKey: ["clientes-equipo"],
    queryFn: () => pedir<{ personas: { id: string; nombre: string }[]; parejas: Pareja[] }>(`${BASE}/equipo`),
    enabled: activo,
    staleTime: 5 * 60_000,
  });
}

/** Asignar o cambiar la pareja de la charla, fuera de la tarjeta. */
export function useCambiarPareja(id: string | null) {
  const qc = useQueryClient();
  return useMutation<{ ok: true; avisos: string[] }, ErrorPedido, Pareja & { avisar: boolean }>({
    mutationFn: (b) => pedir(`${BASE}/conversaciones/${id}/pareja`, { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => id && refrescar(qc, id),
  });
}

/** Borra la charla entera (sólo admin, para pruebas). */
export function useBorrarCharla(id: string | null) {
  const qc = useQueryClient();
  return useMutation<{ ok: true }, ErrorPedido, void>({
    mutationFn: () => pedir(`${BASE}/conversaciones/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ["clientes-charla", id] });
      void qc.invalidateQueries({ queryKey: ["clientes-charlas"] });
    },
  });
}

export type ArchivoSubido = { path: string; mime: string; nombre: string };

/** Sube un archivo para mandarle al cliente: URL firmada y directo a Storage. */
export async function subirArchivo(id: string, archivo: File): Promise<ArchivoSubido> {
  const mime = archivo.type || "application/octet-stream";
  const destino = await pedir<{ path: string; token: string }>(`${BASE}/conversaciones/${id}/adjuntos`, {
    method: "POST",
    body: JSON.stringify({ tipo: mime }),
  });
  const { error } = await createClient().storage.from("comercial").uploadToSignedUrl(destino.path, destino.token, archivo, { contentType: mime });
  if (error) throw new Error(`No se pudo subir ${archivo.name}: ${error.message}`);
  return { path: destino.path, mime, nombre: archivo.name };
}

let numeroProvisorio = 0;

/** El tipo de mensaje de un archivo, como lo guarda el servidor. */
function tipoDeArchivo(mime: string): string {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "document";
}

/**
 * Mandar un mensaje: aparece en el hilo al instante con el relojito («enviando»), como en
 * WhatsApp, y si la charla no era tuya pasa a ser tuya. Los mensajes de una charla salen de a uno
 * y en orden. Si falla, el mensaje se saca y quien llama devuelve el texto a la caja.
 */
export function useResponder(id: string | null) {
  const qc = useQueryClient();
  return useMutation<{ ok: true; id: string }, ErrorPedido, { texto?: string; archivo?: ArchivoSubido }, { volver: () => void } | undefined>({
    scope: id ? { id: `charla-${id}` } : undefined,
    mutationFn: (b) => pedir(`${BASE}/conversaciones/${id}/responder`, { method: "POST", body: JSON.stringify(b) }),
    onMutate: async (b) => {
      if (!id) return undefined;
      const yo = yoDe(qc, id);
      const antes = charlaEnMemoria(qc, id);
      const item: ItemHilo = {
        id: `provisorio-${++numeroProvisorio}`,
        direccion: "saliente",
        autor: "persona",
        autorNombre: yo?.nombre ?? null,
        tipo: b.archivo ? tipoDeArchivo(b.archivo.mime) : "text",
        texto: b.texto ?? null,
        adjunto: b.archivo ? { tipo: "archivo", mime: b.archivo.mime, nombre: b.archivo.nombre, url: null, pendiente: true, error: null } : null,
        transcripcion: null,
        estado: "enviando",
        errorCodigo: null,
        errorDetalle: null,
        momento: new Date().toISOString(),
      };
      const mia = antes?.estado === "humano" && antes.asistente?.id === yo?.id;
      const cambio: CambioCharla | null = !mia && yo ? { estado: "humano", asistente: yo, cerradaAt: null } : null;
      return { volver: await alInstante(qc, id, cambio, item) };
    },
    // Acá y no en la caja: la caja puede ya no estar (se cambió de charla) o haber mandado otro.
    onError: (e, b, ctx) => {
      ctx?.volver();
      toast.error(`No salió tu mensaje: ${e.message}`, { description: b.texto ? "Volvió a la caja para mandarlo de nuevo." : undefined });
      if (id) devolverALaCaja(id, { texto: b.texto ?? "", archivo: b.archivo ?? null });
    },
    onSettled: () => {
      if (id) void alTerminar(qc, id);
    },
  });
}

/**
 * Un mensaje que no salió vuelve a la caja de su charla, esté abierta o no: si está abierta lo
 * toma al instante; si no, cuando se abra.
 */
const devueltos = new Map<string, { texto: string; archivo: ArchivoSubido | null }>();
const avisarDevuelto = new Set<() => void>();
function devolverALaCaja(id: string, m: { texto: string; archivo: ArchivoSubido | null }) {
  const ya = devueltos.get(id);
  devueltos.set(id, { texto: [ya?.texto, m.texto].filter(Boolean).join("\n"), archivo: m.archivo ?? ya?.archivo ?? null });
  for (const f of avisarDevuelto) f();
}
/** Lo que volvió a la caja de esta charla (y se saca de la espera). */
export function tomarDevuelto(id: string): { texto: string; archivo: ArchivoSubido | null } | null {
  const m = devueltos.get(id) ?? null;
  devueltos.delete(id);
  return m;
}
export function escucharDevueltos(f: () => void): () => void {
  avisarDevuelto.add(f);
  return () => {
    avisarDevuelto.delete(f);
  };
}

/** «Mejorar con IA» (JS, 30/11): el borrador reescrito en el tono de Tomás. No manda nada. */
export function useMejorarTexto(id: string | null) {
  return useMutation<{ texto: string }, ErrorPedido, string>({
    mutationFn: (texto) => pedir(`${BASE}/conversaciones/${id}/mejorar`, { method: "POST", body: JSON.stringify({ texto }) }),
  });
}

// ── La tarjeta de aprobación (paso 6) ───────────────────────────────────────────────────

export function useAprobaciones(id: string | null) {
  return useQuery({
    queryKey: ["clientes-aprobaciones", id],
    queryFn: () => pedir<TarjetasCharla>(`${BASE}/conversaciones/${id}/aprobaciones`),
    enabled: !!id,
    refetchInterval: 6000,
    staleTime: 2000,
  });
}

export type PedidoTarjeta =
  | {
      accion: "aprobar";
      montoVisto: number;
      correccion?: CorreccionPedida | null;
      /** Sólo en un alquiler simple (carril «alquiler»). */
      correccionAlquiler?: CorreccionAlquilerPedida | null;
      confirmarVentana?: boolean;
      despues?: "sofia" | "persona" | "vendedora" | null;
    }
  | { accion: "reintentar" }
  | { accion: "tomar"; motivo?: string }
  | { accion: "confirmar"; elegida?: { tecnico: string | null; asistente: string | null } | null; avisar: boolean; despues?: "sofia" | "persona" | "vendedora" | null }
  | { accion: "mandar"; texto: string; despues?: "sofia" | "persona" | "vendedora" | null };

export function useDecidir(charlaId: string) {
  const qc = useQueryClient();
  return useMutation<Extract<ResultadoDecision, { ok: true }>, ErrorPedido, { aprobacionId: string; pedido: PedidoTarjeta }>({
    mutationFn: ({ aprobacionId, pedido }) => pedir(`${BASE}/conversaciones/${charlaId}/aprobaciones/${aprobacionId}`, { method: "POST", body: JSON.stringify(pedido) }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["clientes-aprobaciones", charlaId] });
      refrescar(qc, charlaId);
    },
  });
}

/** «Recalcular» al corregir: el nuevo, antes de mandar. No escribe nada. */
export function useVistaCorreccion(charlaId: string) {
  return useMutation<VistaCorreccion, ErrorPedido, { aprobacionId: string; correccion: CorreccionPedida }>({
    mutationFn: ({ aprobacionId, correccion }) =>
      pedir(`${BASE}/conversaciones/${charlaId}/aprobaciones/${aprobacionId}`, { method: "POST", body: JSON.stringify({ accion: "corregir", correccion }) }),
  });
}

/** «Recalcular» al corregir un alquiler simple: la tarjeta con la corrección. No escribe nada. */
export function useVistaCorreccionAlquiler(charlaId: string) {
  return useMutation<VistaCorreccion, ErrorPedido, { aprobacionId: string; correccion: CorreccionAlquilerPedida }>({
    mutationFn: ({ aprobacionId, correccion }) =>
      pedir(`${BASE}/conversaciones/${charlaId}/aprobaciones/${aprobacionId}`, { method: "POST", body: JSON.stringify({ accion: "corregir_alquiler", correccionAlquiler: correccion }) }),
  });
}

export function urlPdfVistaPrevia(charlaId: string, aprobacionId: string, correccion?: CorreccionPedida | null): string {
  const base = `${BASE}/conversaciones/${charlaId}/aprobaciones/${aprobacionId}/pdf`;
  return correccion ? `${base}?correccion=${encodeURIComponent(JSON.stringify(correccion))}` : base;
}

export function useAuditoria(habilitado: boolean) {
  return useQuery({
    queryKey: ["clientes-auditoria"],
    queryFn: () => pedir<Auditoria>(`${BASE}/revisar`),
    enabled: habilitado,
    refetchInterval: 60_000,
    staleTime: 20_000,
  });
}

// ── La franja «Presupuesto» (rediseño de Comercial, etapa 1) ────────────────────────────

/** Qué muestra la franja: el presupuesto atado a la charla, la tarjeta de Tomás, el seguimiento… */
export function useFranjaPresupuesto(id: string | null) {
  return useQuery({
    queryKey: ["clientes-presupuesto", id],
    queryFn: () => pedir<FranjaCharla>(`${BASE}/conversaciones/${id}/presupuesto`),
    enabled: !!id,
    refetchInterval: 10_000,
    staleTime: 4000,
  });
}

export type PedidoPresupuesto =
  | { accion: "cotizar"; aprobacionId?: string | null; s0?: string | null; nuevo?: boolean; otro?: boolean }
  | { accion: "seguir"; presupuesto: string };

/**
 * «Cotizar con estos datos», «Abrir en el cotizador», «Editar el S0» y «Seguir yo»: devuelve el
 * presupuesto del cotizador a abrir (la pantalla va ahí, en la misma pestaña: decisión 20).
 */
export function usePresupuestoCharla(id: string) {
  const qc = useQueryClient();
  return useMutation<{ conversacionId: string; yaEstaba?: boolean }, ErrorPedido, PedidoPresupuesto>({
    mutationFn: (b) => pedir(`${BASE}/conversaciones/${id}/presupuesto`, { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["clientes-presupuesto", id] });
      void qc.invalidateQueries({ queryKey: ["clientes-charla", id] });
    },
  });
}

/** «Mandar con Tomás» desde la franja: el mismo del cotizador (sale por esta charla). */
export function useMandarDesdeFranja(charlaId: string) {
  const qc = useQueryClient();
  return useMutation<{ ok: boolean; texto: string }, ErrorPedido, string>({
    mutationFn: async (presupuesto) => {
      const r = await fetch(`/api/comercial/asistente/cotizador/${presupuesto}/whatsapp`, { method: "POST" });
      const body = (await r.json().catch(() => ({}))) as { ok?: boolean; texto?: string; error?: string };
      if (!body.ok) throw new ErrorPedido(body.texto ?? body.error ?? "No se pudo mandar por WhatsApp.", r.status);
      return { ok: true, texto: body.texto ?? "" };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["clientes-presupuesto", charlaId] });
      void qc.invalidateQueries({ queryKey: ["clientes-aprobaciones", charlaId] });
      refrescar(qc, charlaId);
    },
  });
}
