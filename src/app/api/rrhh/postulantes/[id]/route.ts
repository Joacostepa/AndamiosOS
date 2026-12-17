import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { exigirModulo } from "@/lib/auth/servidor";
import { actualizarPostulante, detallePostulante } from "@/lib/rrhh/postulantes-db";
import { LISTA_ESTADOS } from "@/lib/rrhh/postulantes";

// GET   /api/rrhh/postulantes/:id — el postulante y su charla con Tomás (textos y archivos, como
//       el CV, con URLs firmadas por 1 h): RRHH la lee sin entrar a la bandeja de clientes.
// PATCH { estado?, notaRrhh? } — lo que maneja RRHH (nuevo, contactado, entrevistado…).

export const dynamic = "force-dynamic";

const uuid = z.string().uuid();
const cambios = z.object({
  estado: z.enum(LISTA_ESTADOS).optional(),
  notaRrhh: z.string().max(2000).nullable().optional(),
}).strict().refine((c) => c.estado !== undefined || c.notaRrhh !== undefined, "No hay nada para cambiar.");

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "Id inválido" }, { status: 400 });
  const quien = await exigirModulo(["postulantes"], "ver");
  if (quien instanceof NextResponse) return quien;
  try {
    const d = await detallePostulante(createAdminClient(), id);
    if (!d) return NextResponse.json({ error: "Ese postulante no existe." }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    console.error("[postulantes] detalle", id, e);
    return NextResponse.json({ error: "No se pudo leer el postulante." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "Id inválido" }, { status: 400 });
  const quien = await exigirModulo(["postulantes"], "editar");
  if (quien instanceof NextResponse) return quien;
  const p = cambios.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues.map((i) => i.message).join(" · ") }, { status: 400 });
  try {
    const actualizado = await actualizarPostulante(createAdminClient(), id, p.data, quien.userId);
    if (!actualizado) return NextResponse.json({ error: "Ese postulante no existe." }, { status: 404 });
    return NextResponse.json({ postulante: actualizado });
  } catch (e) {
    console.error("[postulantes] cambio", id, e);
    return NextResponse.json({ error: "No se pudo guardar el cambio." }, { status: 500 });
  }
}
