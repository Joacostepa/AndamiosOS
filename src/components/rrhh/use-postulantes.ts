"use client";

// RRHH › Postulantes contra /api/rrhh/postulantes (la API exige sesión y el módulo
// «postulantes»; «editar» para el PATCH). Query keys bajo ["rrhh", "postulantes"].
// Los tipos vienen de postulantes-db.ts SÓLO como tipos: ese archivo es del servidor.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EstadoPostulante } from "@/lib/rrhh/postulantes";
import type { MensajeCharla, Postulante } from "@/lib/rrhh/postulantes-db";

export type { MensajeCharla, Postulante };

const CLAVE = ["rrhh", "postulantes"] as const;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error("No hay conexión. Revisá internet y probá de nuevo.");
  }
  const cuerpo = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !cuerpo) throw new Error(cuerpo?.error ?? "Algo falló. Probá de nuevo.");
  return cuerpo;
}

export function usePostulantes() {
  return useQuery({
    queryKey: CLAVE,
    queryFn: () => api<{ postulantes: Postulante[] }>("/api/rrhh/postulantes").then((r) => r.postulantes),
  });
}

export function usePostulante(id: string | null) {
  return useQuery({
    queryKey: [...CLAVE, id],
    queryFn: () => api<{ postulante: Postulante; charla: MensajeCharla[] }>(`/api/rrhh/postulantes/${id}`),
    enabled: !!id,
    // Las URLs de los archivos vencen en 1 h: que no se queden viejas en pantalla.
    staleTime: 5 * 60 * 1000,
  });
}

export function useCambiarPostulante() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...cambios }: { id: string; estado?: EstadoPostulante; notaRrhh?: string | null }) =>
      api<{ postulante: Postulante }>(`/api/rrhh/postulantes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambios),
      }).then((r) => r.postulante),
    onSuccess: () => qc.invalidateQueries({ queryKey: CLAVE }),
  });
}
