"use client";

import { useQuery } from "@tanstack/react-query";
import type { Tarifas } from "@/lib/cotizador/tipos";
import type { Render } from "@/lib/parametros-cotizacion/tipos";
import type { AccionVista, BorradorVista, Evento, PdfVista } from "@/lib/asistente/eventos";
import type { Formulario } from "@/lib/cotizador-rapido/formulario";
import type { PropuestaIA } from "@/lib/cotizador-rapido/interpretar";
import { recortarPegado } from "@/lib/cotizador-rapido/pegado";
import type { FilaPresupuesto } from "@/lib/cotizador-rapido/presupuestos";
import type { ModoLectura, ResultadoLectura } from "@/lib/cotizador-rapido/charla";

// El cotizador rápido del lado de la pantalla: tarifas para calcular al instante, y las llamadas
// a /api/comercial/asistente/cotizador (guardar el formulario, herramientas, interpretar, confirmar).

const BASE = "/api/comercial/asistente/cotizador";

export class ErrorConBorrador extends Error {
  constructor(mensaje: string, public status: number, public borrador: BorradorVista | null) {
    super(mensaje);
  }
}

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  const body = (await res.json().catch(() => null)) as (T & { error?: string; borrador?: BorradorVista }) | null;
  if (!res.ok) throw new ErrorConBorrador(body?.error ?? `Error ${res.status}`, res.status, body?.borrador ?? null);
  return body as T;
}

export function useContextoCotizador() {
  return useQuery({
    queryKey: ["cotizador-contexto"],
    queryFn: () => pedir<{ tarifas: Tarifas; renders: Render[] }>(BASE),
    staleTime: 30 * 60_000,
  });
}

/** La lista única de Presupuestos (etapa 5). `bandeja`: puede abrir las charlas. */
export function usePresupuestos() {
  return useQuery({
    queryKey: ["presupuestos"],
    queryFn: () => pedir<{ presupuestos: FilaPresupuesto[]; bandeja: boolean }>("/api/comercial/presupuestos"),
    staleTime: 20_000,
    refetchInterval: 60_000,
  });
}

export function crearCotizacion(tipo?: Formulario["tipo"]) {
  return pedir<{ conversacion: { id: string } }>(BASE, { method: "POST", body: JSON.stringify(tipo ? { tipo } : {}) });
}

export function guardarFormulario(conversacionId: string, version: number, formulario: Formulario) {
  return pedir<{ borrador: BorradorVista }>(`${BASE}/${conversacionId}`, { method: "PUT", body: JSON.stringify({ version, formulario }) });
}

export type RespuestaAccion = { contenido: unknown; esError: boolean; borrador: BorradorVista; eventos: Evento[] };

export function llamarHerramienta(conversacionId: string, nombre: string, input: Record<string, unknown> = {}) {
  return pedir<RespuestaAccion>(`${BASE}/${conversacionId}/accion`, { method: "POST", body: JSON.stringify({ nombre, input }) });
}

/**
 * Lee lo pegado con la IA. Un texto más largo que el tope se recorta acá (el principio y el
 * final) en lugar de fallar: `recortado` y `original` lo dicen para avisarle al vendedor.
 */
export async function interpretar(conversacionId: string, texto: string, adjuntos: { path: string; tipo: string; nombre: string }[]) {
  const r = recortarPegado(texto);
  const body = await pedir<{ propuesta: PropuestaIA; usoUsd: number; recortado?: boolean; original?: number }>(`${BASE}/${conversacionId}/interpretar`, { method: "POST", body: JSON.stringify({ texto: r.texto, adjuntos }) });
  return { ...body, recortado: r.recortado || !!body.recortado, original: r.recortado ? r.original : body.original ?? texto.length };
}

// La lectura y lo resuelto escriben los dos la precarga entera (leer, sumar, guardar): de a una
// por presupuesto, si no dos «Aplicar» seguidos (o un «Aplicar» mientras trae lo nuevo) se pisan
// y lo descartado vuelve a aparecer al recargar.
const colaCharla = new Map<string, Promise<unknown>>();
function enCola<T>(conversacionId: string, fn: () => Promise<T>): Promise<T> {
  const antes = colaCharla.get(conversacionId) ?? Promise.resolve();
  const esta = antes.catch(() => null).then(fn);
  const fin = esta.catch(() => null);
  colaCharla.set(conversacionId, fin);
  void fin.then(() => { if (colaCharla.get(conversacionId) === fin) colaCharla.delete(conversacionId); });
  return esta;
}

/** La lectura de la charla por la IA (etapa 6): inicial al abrir, de nuevo con otras fotos o «Traer lo nuevo». */
export function leerCharla(conversacionId: string, modo: ModoLectura, paths: string[] = []) {
  return enCola(conversacionId, () => pedir<ResultadoLectura>(`${BASE}/${conversacionId}/charla`, { method: "POST", body: JSON.stringify({ modo, paths }) }));
}

/** Lo ya aplicado o descartado de lo que propuso la IA (no se vuelve a proponer). No falla nunca. */
export async function resolverPropuestasIa(conversacionId: string, resueltos: string[]): Promise<void> {
  if (!resueltos.length) return;
  await enCola(conversacionId, () =>
    fetch(`${BASE}/${conversacionId}/charla`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resueltos: resueltos.slice(0, 100) }) }),
  ).catch(() => null);
}

/** Lo que el cliente dijo después de la última lectura («2 mensajes nuevos de Marcela · Traer»). */
export function useNuevosDeCharla(conversacionId: string, activo: boolean) {
  return useQuery({
    queryKey: ["cotizador-charla-nuevos", conversacionId],
    queryFn: () => pedir<{ mensajes: number; archivos: number }>(`${BASE}/${conversacionId}/charla`),
    enabled: activo,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
}

/** Borra un presupuesto vacío (el que se creó para leer un pegado que falló). No falla nunca. */
export async function borrarSiVacio(conversacionId: string): Promise<void> {
  await fetch(`${BASE}/${conversacionId}`, { method: "DELETE" }).catch(() => null);
}

export type RespuestaMandar = { ok: boolean; texto: string; conversacionId?: string; etapa?: string; extra?: string; error?: string };

/** «Mandar con Tomás»: la propuesta guardada, por el WhatsApp de clientes (o por la charla atada). */
export async function mandarConTomas(conversacionId: string): Promise<RespuestaMandar> {
  const res = await fetch(`${BASE}/${conversacionId}/whatsapp`, { method: "POST" });
  const r = (await res.json().catch(() => null)) as RespuestaMandar | null;
  if (!r) return { ok: false, texto: `No se pudo mandar por WhatsApp (error ${res.status}).` };
  return { ...r, texto: r.texto ?? r.error ?? "No se pudo mandar por WhatsApp." };
}

/** «Mejorar con IA» del alcance del desglosado: el texto mejorado (no toca el borrador). */
export function mejorarAlcance(conversacionId: string, texto: string) {
  return pedir<{ texto: string; usoUsd: number }>(`${BASE}/${conversacionId}/alcance`, { method: "POST", body: JSON.stringify({ texto }) });
}

export type RespuestaConfirmar = { ok: boolean; motivo: string | null; accion: AccionVista; borrador: BorradorVista | null; pdf: PdfVista | null; whatsapp: string | null };

export function decidirAccion(accionId: string, decision: "confirmar" | "rechazar" | "reintentar") {
  return pedir<RespuestaConfirmar>(`${BASE}/acciones/${accionId}`, { method: "POST", body: JSON.stringify({ decision }) });
}

/** La propuesta de la IA leída en la pantalla de inicio, para aplicarla al abrir el presupuesto. */
const CLAVE = (id: string) => `cotizador-propuesta-${id}`;
export function dejarPropuesta(id: string, p: PropuestaIA) {
  try {
    sessionStorage.setItem(CLAVE(id), JSON.stringify(p));
  } catch {
    // Sin sessionStorage la propuesta se pierde: el vendedor la pega de nuevo.
  }
}
export function tomarPropuesta(id: string): PropuestaIA | null {
  try {
    const s = sessionStorage.getItem(CLAVE(id));
    if (!s) return null;
    sessionStorage.removeItem(CLAVE(id));
    return JSON.parse(s) as PropuestaIA;
  } catch {
    return null;
  }
}
