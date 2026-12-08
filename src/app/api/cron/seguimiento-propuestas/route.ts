import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { seguimientoActivo } from "@/lib/clientes/interruptor";
import { correrSeguimiento } from "@/lib/clientes/seguimiento/correr";

// GET/POST /api/cron/seguimiento-propuestas — el seguimiento de las propuestas por Tomás (JS,
// 08/12; src/lib/clientes/seguimiento/). Vercel Cron lo dispara de lunes a viernes a las 10, 10:15,
// 10:30 y 10:45 de Argentina (vercel.json): cada corrida toma lo que sigue vencido, así entra todo
// aunque sea mucho (JS: «podés hacer todas mañana»). Los feriados no hace nada.
//
// Sólo corre con `clientes_seguimiento_activo` = 1 en Parámetros. `?simular=1` lee, decide y
// devuelve lo que haría, sin mandar ni escribir nada (anda aunque esté apagado). `?hoy=AAAA-MM-DD`
// sólo para simular. Protegido por CRON_SECRET, como los otros crons.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function autorizado(req: NextRequest): boolean {
  const esperado = process.env.CRON_SECRET;
  if (!esperado) return false;
  return req.headers.get("authorization") === `Bearer ${esperado}` || req.headers.get("x-cron-secret") === esperado;
}

async function correr(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const simular = req.nextUrl.searchParams.get("simular") === "1";
  const hoy = req.nextUrl.searchParams.get("hoy");
  if (hoy && (!simular || !/^\d{4}-\d{2}-\d{2}$/.test(hoy))) return NextResponse.json({ error: "'hoy' va como AAAA-MM-DD y sólo para simular" }, { status: 400 });
  const db = createAdminClient();
  if (!simular && !(await seguimientoActivo(db))) return NextResponse.json({ ok: true, apagado: true });
  try {
    const r = await correrSeguimiento(db, { simular, ...(hoy ? { hoy } : {}) });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[seguimiento-propuestas]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = correr;
export const POST = correr;
