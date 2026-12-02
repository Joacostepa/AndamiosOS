import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buscarCharlas } from "@/lib/clientes/bandeja";
import type { CharlaListada } from "@/lib/clientes/vista";
import { errorResponse, exigirModulo } from "../../_comun";

// GET /api/comercial/clientes/buscar?q=… — la búsqueda de la bandeja (JS, 02/12): en todas las
// charlas, abiertas y cerradas, por nombre, teléfono, la ficha y lo que se escribió
// (bandeja.ts, buscarCharlas). Hasta 50, lo más reciente primero.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const quien = await exigirModulo("clientes-whatsapp", "ver");
  if (quien instanceof NextResponse) return quien;
  try {
    const charlas: CharlaListada[] = await buscarCharlas(createAdminClient(), req.nextUrl.searchParams.get("q") ?? "");
    return NextResponse.json({ charlas }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
