import { after, NextRequest, NextResponse } from "next/server";
import { atenderConSofia } from "@/lib/clientes/agente";
import { createAdminClient } from "@/lib/supabase/admin";
import { hayGmail } from "@/lib/clientes/mail/gmail";
import { correrMail, mailActivo } from "@/lib/clientes/mail/correr";

// GET/POST /api/cron/mail-clientes — las consultas que llegan por mail y por el formulario de la
// web (JS, 08/12; src/lib/clientes/mail/). Vercel Cron lo dispara cada 5 minutos (vercel.json).
//
// Sólo corre con `clientes_mail_activo` = 1 y `clientes_mail_desde` puesto en Parámetros, y con
// las claves de Gmail (GMAIL_*). `?simular=1` lee y clasifica los mails de los últimos 3 días (o
// desde `clientes_mail_desde`) y devuelve lo que haría, sin escribir ni mandar nada (anda aunque
// esté apagado). Protegido por CRON_SECRET, como los otros crons.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function autorizado(req: NextRequest): boolean {
  const esperado = process.env.CRON_SECRET;
  if (!esperado) return false;
  return req.headers.get("authorization") === `Bearer ${esperado}` || req.headers.get("x-cron-secret") === esperado;
}

async function correr(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (!hayGmail()) return NextResponse.json({ ok: true, sinGmail: true });
  const simular = req.nextUrl.searchParams.get("simular") === "1";
  const db = createAdminClient();
  if (!simular && !(await mailActivo(db))) return NextResponse.json({ ok: true, apagado: true });
  try {
    const r = await correrMail(db, { simular });
    // Las charlas de Tomás que recibieron un mail con la ventana abierta: contesta él, después de
    // responder (un turno puede llevar varios minutos y no entra en la corrida).
    if (r.atender.length) after(async () => { for (const id of r.atender) await atenderConSofia(db, id); });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("[mail-clientes]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export const GET = correr;
export const POST = correr;
