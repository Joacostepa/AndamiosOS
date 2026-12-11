import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { leerCharla, nombresDe, olvidarSeguimientos } from "@/lib/clientes/bandeja";
import { ACCIONES_SEGUIMIENTO, accionSeguimiento } from "@/lib/clientes/seguimiento/acciones";
import { errorResponse, exigirModulo, invalido } from "../../../../_comun";

// POST /api/comercial/clientes/conversaciones/:id/seguimiento — { accion, fecha? }: lo que hace una
// persona con el seguimiento de Tomás desde la bandeja (rediseño de Comercial, etapa 4b): pausar,
// reanudar, no_seguir, retomar, fecha (con `fecha` AAAA-MM-DD), mandar_ya y no_es_asi. Ver
// src/lib/clientes/seguimiento/acciones.ts. «Mandar ya» corre la corrida para esa charla (Tomás
// lee la charla y decide), por eso el plazo largo.

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const schema = z.object({
  accion: z.enum(ACCIONES_SEGUIMIENTO),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return invalido("Id inválido");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalido(parsed.error);
  const quien = await exigirModulo("clientes-whatsapp", "editar");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    if (!(await leerCharla(db, id))) return NextResponse.json({ error: "No existe esa charla." }, { status: 404 });
    const yo = { id: quien.userId, nombre: (await nombresDe(db, [quien.userId])).get(quien.userId) ?? "Alguien" };
    const r = await accionSeguimiento(db, id, yo, parsed.data);
    // La pestaña «Seguimientos» se guarda unos segundos: que se vea el cambio ya.
    olvidarSeguimientos();
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r);
  } catch (e) {
    return errorResponse(e);
  }
}
