import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { ErrorCharla, leerCharlaParaPresupuesto, nuevosParaPresupuesto, resolverPropuestas } from "@/lib/cotizador-rapido/charla";
import { MAX_PARA_IA } from "@/lib/cotizador-rapido/leer-charla";
import { conversacionPropia } from "@/lib/cotizador-rapido/servidor";
import { errorResponse, exigirModulo, invalido } from "../../../../_comun";

// La IA lee la charla de la que salió el presupuesto (rediseño de Comercial, etapa 6; decisiones
// 14 y 19 de JS, 10/12). docs/comercial/rediseno/propuesta.md §2.4, paso 3.
//
// GET   …/cotizador/:conversacion/charla — lo que el cliente dijo después de la última lectura
//       («2 mensajes nuevos de Marcela · Traer»).
// POST  …/cotizador/:conversacion/charla { modo, paths } — la lectura: «inicial» al abrir (una
//       vez: si ya se leyó, devuelve lo leído), «de_nuevo» con otras fotos, «traer» lo nuevo. No
//       toca el borrador: la pantalla propone y la persona acepta.
// PATCH …/cotizador/:conversacion/charla { resueltos } — lo que ya se aplicó o se descartó.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const id = z.string().uuid();

async function propia(idConv: string) {
  const quien = await exigirModulo("cotizador", "editar");
  if (quien instanceof NextResponse) return { error: quien };
  const db = createAdminClient();
  const conv = await conversacionPropia(db, idConv, quien.userId);
  if (!conv) return { error: NextResponse.json({ error: "No existe ese presupuesto." }, { status: 404 }) };
  return { db, conv };
}

function fallo(e: unknown) {
  if (e instanceof ErrorCharla) return NextResponse.json({ error: e.message, ...e.datos }, { status: e.status });
  return errorResponse(e);
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const p = await ctx.params;
  if (!id.safeParse(p.id).success) return invalido("Id inválido");
  try {
    const r = await propia(p.id);
    if ("error" in r) return r.error;
    return NextResponse.json(await nuevosParaPresupuesto(r.db, r.conv));
  } catch (e) {
    return fallo(e);
  }
}

const leer = z.object({
  modo: z.enum(["inicial", "de_nuevo", "traer"]),
  paths: z.array(z.string().max(300)).max(MAX_PARA_IA).default([]),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const p = await ctx.params;
  if (!id.safeParse(p.id).success) return invalido("Id inválido");
  const parsed = leer.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalido(parsed.error);
  try {
    const r = await propia(p.id);
    if ("error" in r) return r.error;
    // Sólo los archivos de este presupuesto.
    if (parsed.data.paths.some((x) => !x.startsWith(`adjuntos/${r.conv.id}/`))) return invalido("Ese archivo no es de este presupuesto.");
    return NextResponse.json(await leerCharlaParaPresupuesto(r.db, r.conv, parsed.data));
  } catch (e) {
    return fallo(e);
  }
}

const resolver = z.object({ resueltos: z.array(z.string().max(400)).min(1).max(100) });

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const p = await ctx.params;
  if (!id.safeParse(p.id).success) return invalido("Id inválido");
  const parsed = resolver.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalido(parsed.error);
  try {
    const r = await propia(p.id);
    if ("error" in r) return r.error;
    await resolverPropuestas(r.db, r.conv, parsed.data.resueltos);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fallo(e);
  }
}
