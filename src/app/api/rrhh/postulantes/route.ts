import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { exigirModulo } from "@/lib/auth/servidor";
import { listarPostulantes } from "@/lib/rrhh/postulantes-db";

// GET /api/rrhh/postulantes — la lista de RRHH › Postulantes (JS, 17/12): los que entrevistó
// Tomás por WhatsApp, del más nuevo al más viejo. Datos personales: sólo con el módulo.

export const dynamic = "force-dynamic";

export async function GET() {
  const quien = await exigirModulo(["postulantes"], "ver");
  if (quien instanceof NextResponse) return quien;
  try {
    return NextResponse.json({ postulantes: await listarPostulantes(createAdminClient()) });
  } catch (e) {
    console.error("[postulantes] lista", e);
    return NextResponse.json({ error: "No se pudo leer la lista de postulantes." }, { status: 500 });
  }
}
