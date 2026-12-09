import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { fetchFicha, guardarParaLogistica, guardarPlataforma } from "@/lib/habilitaciones/servicio";
import { errorResponse, invalido, parseOtId, sesion, sincronizarLuego } from "../_comun";

// GET   /api/habilitaciones/:otId — la ficha: los dos trámites, requisitos, notas e historial.
// PATCH /api/habilitaciones/:otId — el vencimiento de la habilitación, si los papeles se
//                                     cargan por plataforma, o lo que se le deja a
//                                     Logística (Sistemas #6). Uno por pedido.
//
// El vencimiento es el único input de Odoo que no se deriva de los requisitos: lo pone
// Agustina cuando el cliente le dice hasta cuándo vale la documentación. Odoo se encarga
// del resto — pasada la fecha computa el semáforo `vencida` y la etapa `e` solo.

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ otId: string }> }) {
  const otId = parseOtId((await ctx.params).otId);
  if (!otId) return invalido("Id de OT inválido");

  try {
    const { db } = await sesion();
    const ficha = await fetchFicha(db, otId);
    if (!ficha) return NextResponse.json({ error: "La OT no existe en Odoo" }, { status: 404 });
    return NextResponse.json({ ficha });
  } catch (e) {
    return errorResponse(e);
  }
}

// Año 20xx: el <input type="date"> entrega "0001-01-01" si se sale del campo con el año a
// medio escribir, y el 09/12 cuatro OTs quedaron así (vencidas, y la ficha del tablero se caía).
const schema = z.object({
  vencimiento: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/).nullable(),
});

const plataformaSchema = z.object({
  porPlataforma: z.boolean(),
  plataformaNombre: z.string().trim().max(120).nullable().optional(),
});

// El mismo techo que las notas de la obra.
const logisticaSchema = z.object({ paraLogistica: z.string().max(2000).nullable() });

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ otId: string }> }) {
  const otId = parseOtId((await ctx.params).otId);
  if (!otId) return invalido("Id de OT inválido");

  const cuerpo = await req.json().catch(() => null);

  const plataforma = plataformaSchema.safeParse(cuerpo);
  if (plataforma.success) {
    try {
      const { db, userId } = await sesion();
      await guardarPlataforma(db, otId, plataforma.data.porPlataforma, plataforma.data.plataformaNombre ?? null, userId);
      return NextResponse.json({ ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  }

  const logistica = logisticaSchema.safeParse(cuerpo);
  if (logistica.success) {
    try {
      const { db, userId } = await sesion();
      await guardarParaLogistica(db, otId, logistica.data.paraLogistica, userId);
      return NextResponse.json({ ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  }

  // Un texto demasiado largo no es una fecha mal escrita: que el mensaje diga qué pasó.
  if (cuerpo && typeof cuerpo === "object" && ("porPlataforma" in cuerpo || "paraLogistica" in cuerpo)) {
    return invalido("El texto es demasiado largo");
  }

  const parsed = schema.safeParse(cuerpo);
  if (!parsed.success) return invalido("Fecha de vencimiento inválida");

  try {
    const { db } = await sesion();
    const { error } = await db
      .from("hab_ots")
      .update({ hab_vencimiento: parsed.data.vencimiento, sync_estado: "pendiente" })
      .eq("odoo_ot_id", otId);
    if (error) throw new Error(error.message);
    sincronizarLuego(db, otId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
