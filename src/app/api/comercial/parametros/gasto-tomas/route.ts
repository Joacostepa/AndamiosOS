import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { exigirSociosApi } from "@/lib/direccion/permisos-servidor";
import { enBuenosAires } from "@/lib/clientes/horario";
import { tituloCharla } from "@/lib/clientes/vista";
import { desdeParaResumen, resumirGasto, sumarDias, type FilaGastoDia, type RespuestaGastoTomas } from "@/lib/ia/gasto-resumen";
import { errorResponse } from "../../_comun";

// GET /api/comercial/parametros/gasto-tomas?dias=30 — lo que gasta la IA de Comercial por día,
// en dólares (JS, 17/12/2026). SÓLO SOCIOS: el proxy pide Parámetros y acá, además, Dirección
// con socios. Las sumas las hace la base (ia_gasto_por_dia, ia_gasto_charlas, migración
// 20261217000002) y el resumen, gasto-resumen.ts.

export const dynamic = "force-dynamic";

/** El día de Buenos Aires a las 0 h (Argentina no cambia la hora). */
const ceroHoras = (fecha: string) => `${fecha}T00:00:00-03:00`;

export async function GET(req: NextRequest) {
  const quien = await exigirSociosApi();
  if (quien instanceof NextResponse) return quien;
  const dias = [30, 60, 90].includes(Number(req.nextUrl.searchParams.get("dias"))) ? Number(req.nextUrl.searchParams.get("dias")) : 30;
  const hoy = enBuenosAires(new Date()).fecha;

  try {
    const db = createAdminClient();
    const [porDia, charlas] = await Promise.all([
      db.rpc("ia_gasto_por_dia", { p_desde: ceroHoras(desdeParaResumen(hoy, dias)) }),
      db.rpc("ia_gasto_charlas", { p_desde: ceroHoras(sumarDias(hoy, -(dias - 1))), p_limite: 10 }),
    ]);
    if (porDia.error) throw porDia.error;
    if (charlas.error) throw charlas.error;

    const filasCharlas = (charlas.data ?? []) as { conversacion_id: string; usd: number | string; turnos: number | string; ultimo: string }[];
    const nombres = new Map<string, string>();
    if (filasCharlas.length) {
      const { data } = await db
        .from("cli_conversaciones")
        .select("id, telefono, nombre_perfil, contacto:ficha->>contacto, a_nombre:ficha->>nombre")
        .in("id", filasCharlas.map((c) => c.conversacion_id));
      for (const c of (data ?? []) as { id: string; telefono: string; nombre_perfil: string | null; contacto: string | null; a_nombre: string | null }[]) {
        nombres.set(c.id, tituloCharla({ contacto: c.contacto, aNombreDe: c.a_nombre, perfil: c.nombre_perfil }) ?? `+${c.telefono}`);
      }
    }

    const respuesta: RespuestaGastoTomas = {
      ...resumirGasto((porDia.data ?? []) as FilaGastoDia[], hoy, dias),
      hoyFecha: hoy,
      charlas: filasCharlas.map((c) => ({
        id: c.conversacion_id,
        nombre: nombres.get(c.conversacion_id) ?? "Charla borrada",
        usd: Math.round(Number(c.usd) * 100) / 100,
        turnos: Number(c.turnos) || 0,
        ultimo: c.ultimo,
      })),
    };
    return NextResponse.json(respuesta);
  } catch (e) {
    return errorResponse(e);
  }
}
