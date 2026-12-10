"use client";

import { useMemo } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import type { CharlaListada, DetalleCharla, ListaCharlas } from "@/lib/clientes/vista";
import type { FranjaCharla } from "@/lib/cotizador-rapido/charla";
import { cuantasNecesitan, unirSeguimientos } from "@/lib/clientes/vistas-bandeja";
import { enPestanaSeguimientos } from "@/lib/clientes/seguimiento/en-bandeja";
import type { Auditoria, CorreccionAlquilerPedida, CorreccionPedida, ResultadoDecision, TarjetasCharla, VistaCorreccion } from "@/lib/clientes/vista-aprobacion";

// La bandeja de WhatsApp de clientes del lado de la pantalla.
//
// EN VIVO POR CONSULTA PERIÓDICA (como `seguirTurno` del asistente): la lista cada 8 s y la
// charla abierta cada 4 s, sólo con la pestaña a la vista (react-query no consulta en segundo
// plano). Con las ~6 charlas por día que se esperan alcanza; si un día pesa, se pasa a Supabase
// Realtime (la migración ya deja la lectura por RLS para quien tiene el módulo).

const BASE = "/api/comercial/clientes";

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
export function useCharlas(cerradas = 60) {
  return useQuery({
    queryKey: ["clientes-charlas", cerradas],
    queryFn: () => pedir<ListaCharlas>(`${BASE}/conversaciones${cerradas !== 60 ? `?cerradas=${cerradas}` : ""}`),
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
  const lista = useQuery({
    queryKey: ["clientes-charlas", 60],
    queryFn: () => pedir<ListaCharlas>(`${BASE}/conversaciones`),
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
  return useQuery({
    queryKey: ["clientes-charla", id],
    queryFn: () => pedir<DetalleCharla>(`${BASE}/conversaciones/${id}`),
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

export function useCambiarEstado(id: string | null) {
  const qc = useQueryClient();
  return useMutation<{ ok: true }, ErrorPedido, {
    accion: "tomar" | "soltar" | "cerrar" | "devolver" | "pasar" | "desarchivar";
    forzar?: boolean;
    nota?: string;
    para?: string;
    /** «desarchivar» (el Deshacer de «Archivar»): cómo estaba la charla. */
    antes?: { estado: "bot" | "espera_ok" | "humano" | "derivada"; asistenteId: string | null; motivo: string | null };
  }>({
    mutationFn: (b) => pedir(`${BASE}/conversaciones/${id}`, { method: "PATCH", body: JSON.stringify(b) }),
    onSettled: () => id && refrescar(qc, id),
  });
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

export function useResponder(id: string | null) {
  const qc = useQueryClient();
  return useMutation<{ ok: true; id: string }, ErrorPedido, { texto?: string; archivo?: ArchivoSubido }>({
    mutationFn: (b) => pedir(`${BASE}/conversaciones/${id}/responder`, { method: "POST", body: JSON.stringify(b) }),
    onSettled: () => id && refrescar(qc, id),
  });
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
  | { accion: "cotizar"; aprobacionId?: string | null; s0?: string | null; nuevo?: boolean }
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
