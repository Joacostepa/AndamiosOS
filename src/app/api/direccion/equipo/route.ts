import { NextResponse, type NextRequest } from "next/server";
import { exigirSociosApi } from "@/lib/direccion/permisos-servidor";
import { registrarAuditoria } from "@/lib/direccion/auditoria";
import { respuestaPantalla } from "../_comun";

// GET /api/direccion/equipo — la pantalla Equipo (RespuestaPantalla).
// Reservada: sólo con direccion-socios (proxy + exigirSociosApi). Registra la apertura.

export async function GET(req: NextRequest) {
  const s = await exigirSociosApi();
  if (s instanceof NextResponse) return s;
  await registrarAuditoria(s.userId, "abrir_equipo", { via: "api" });
  return respuestaPantalla("equipo", req);
}

// Calcula en vivo contra Odoo (unos 10 s) y además lee Cobranzas y En la calle.
export const maxDuration = 300;
