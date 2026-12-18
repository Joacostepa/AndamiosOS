import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { leerCharla, leerHilo } from "@/lib/clientes/bandeja";
import { mejorarTexto } from "@/lib/clientes/mejorar-texto";
import { MAX_TEXTO } from "@/lib/whatsapp/formato";
import { errorResponse, exigirModulo, invalido } from "../../../../_comun";

// POST /api/comercial/clientes/conversaciones/:id/mejorar — «Mejorar con IA» (JS, 30/11):
// { texto } → { texto } con el borrador reescrito en el tono de Tomás, usando la charla de
// contexto (mejorar-texto.ts). No manda nada ni toca la charla: la propuesta vuelve a la caja.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  texto: z.string().trim().min(1, "Escribí algo para mejorar.").max(MAX_TEXTO, `El mensaje no puede pasar de ${MAX_TEXTO} caracteres.`),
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
    const charla = await leerCharla(db, id);
    if (!charla) return NextResponse.json({ error: "No existe esa charla." }, { status: 404 });
    const texto = await mejorarTexto(await leerHilo(db, id), parsed.data.texto, id);
    return NextResponse.json({ texto }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
