// Anotar lo que costó un pedido a Claude que no es una respuesta de Tomás en una charla (esas ya
// quedan en cli_api_mensajes.costo_usd). Va a ia_gasto y se ve en Comercial › Parámetros › Gasto
// de Tomás (JS, 17/12/2026). Migración: 20261217000002_ia_gasto.sql.
//
// NUNCA TIRA: si no se puede anotar, se pierde el dato y sigue lo que se estaba haciendo. La base
// se importa recién al anotar, así los módulos que lo usan siguen probándose con `node --test`.

import { costoUsd } from "../asistente/costo.ts";

export type OrigenGasto = "documentos" | "seguimiento" | "mail" | "fachada" | "mejorar_texto" | "cotizador";

export async function anotarGasto(o: {
  origen: OrigenGasto;
  modelo: string;
  /** El `usage` de la respuesta: con esto se calcula el costo. */
  uso?: unknown;
  /** O el costo ya calculado (los documentos, que suman varios pedidos). */
  usd?: number;
  conversacionId?: string | null;
}): Promise<void> {
  try {
    const uso = o.uso && typeof o.uso === "object" ? (o.uso as Record<string, unknown>) : null;
    const usd = o.usd ?? costoUsd(uso, o.modelo);
    if (!(usd > 0)) return;
    const { createAdminClient } = await import("../supabase/admin.ts");
    const { error } = await createAdminClient().from("ia_gasto").insert({
      origen: o.origen,
      modelo: o.modelo,
      costo_usd: Math.round(usd * 100_000) / 100_000,
      uso,
      conversacion_id: o.conversacionId ?? null,
    });
    if (error) console.error("[ia-gasto]", o.origen, error.message);
  } catch (e) {
    console.error("[ia-gasto]", o.origen, e);
  }
}
