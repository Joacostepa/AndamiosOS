import { NextRequest, NextResponse, after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarPropuestaDesdeOdoo } from "@/lib/clientes/propuesta-odoo";

// POST /api/odoo/webhooks/enviar-propuesta?secret=...
//
// «Enviar propuesta por WhatsApp» del menú Acción de la orden de venta en Odoo (JS, 08/12;
// scripts/odoo-accion-enviar-propuesta.mjs). Odoo manda el id de las órdenes elegidas; se
// contesta enseguida (Odoo no espera la respuesta) y el envío va en after(). El resultado queda
// como nota en cada orden (src/lib/clientes/propuesta-odoo.ts).

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Odoo manda { _id, _model, … } por registro; se aceptan también { id }, { ids } y listas. */
function ids(body: unknown): number[] {
  const pick = (r: unknown) => Number((r as { _id?: unknown; id?: unknown })?._id ?? (r as { id?: unknown })?.id ?? r) || 0;
  if (Array.isArray(body)) return body.map(pick).filter(Boolean);
  if (body && typeof body === "object") {
    const b = body as Record<string, unknown>;
    if (Array.isArray(b.records)) return b.records.map(pick).filter(Boolean);
    if (Array.isArray(b.ids)) return b.ids.map((x) => Number(x)).filter(Boolean);
    const id = Number(b._id ?? b.id ?? b.record_id) || 0;
    return id ? [id] : [];
  }
  return [];
}

export async function POST(req: NextRequest) {
  if (!process.env.ODOO_SYNC_SECRET || req.nextUrl.searchParams.get("secret") !== process.env.ODOO_SYNC_SECRET) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  if (req.nextUrl.searchParams.get("model") && req.nextUrl.searchParams.get("model") !== "sale.order") {
    return NextResponse.json({ error: "Sólo órdenes de venta" }, { status: 400 });
  }
  const body: unknown = await req.json().catch(() => ({}));
  const modelos = (Array.isArray(body) ? body : [body]).map((r) => (r && typeof r === "object" ? (r as { _model?: unknown })._model : undefined)).filter((m) => m !== undefined);
  if (modelos.some((m) => m !== "sale.order")) return NextResponse.json({ error: "Sólo órdenes de venta" }, { status: 400 });
  const ordenes = [...new Set(ids(body))].slice(0, 10);
  if (ordenes.length === 0) return NextResponse.json({ error: "Sin id en el payload" }, { status: 400 });
  after(async () => {
    const db = createAdminClient();
    for (const id of ordenes) {
      const r = await enviarPropuestaDesdeOdoo(db, id);
      console.log(`[enviar-propuesta ${id}] ${r.ok ? "ok" : "no"}: ${r.texto}`);
    }
  });
  return NextResponse.json({ ok: true, encoladas: ordenes }, { status: 202 });
}
