import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { nivelEn } from "@/lib/auth/acceso";
import { listarPresupuestos } from "@/lib/cotizador-rapido/presupuestos-servidor";
import { errorResponse, exigirModulo } from "../_comun";

// GET /api/comercial/presupuestos — la lista única de Presupuestos (rediseño de Comercial,
// etapa 5): los propios y, para quien atiende la bandeja, los que salieron de una charla y tiene
// otra persona (decisión 12: se siguen desde la charla con «Seguir yo», no se abren acá).
// `bandeja`: si puede abrir la charla (el link «ver charla» de cada fila).

export const dynamic = "force-dynamic";

export async function GET() {
  const quien = await exigirModulo("cotizador", "ver");
  if (quien instanceof NextResponse) return quien;
  try {
    const bandeja = nivelEn(quien.acceso, "clientes-whatsapp") !== null;
    const presupuestos = await listarPresupuestos(createAdminClient(), quien.userId, { equipo: bandeja });
    return NextResponse.json({ presupuestos, bandeja });
  } catch (e) {
    return errorResponse(e);
  }
}
