import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { nivelEn } from "@/lib/auth/acceso";
import { nombresDe } from "@/lib/clientes/bandeja";
import { crearDesdeCharla, ErrorCharla, franjaParaCharla, seguirYo } from "@/lib/cotizador-rapido/charla";
import { errorResponse, exigirModulo, invalido } from "../../../../_comun";

// La franja «Presupuesto» de la charla (rediseño de Comercial, etapa 1; JS, 10/12):
// docs/comercial/rediseno/propuesta.md §2.4.
//
// GET  /api/comercial/clientes/conversaciones/:id/presupuesto — qué muestra la franja: el
//      presupuesto del cotizador atado a la charla (lo ve todo el equipo, decisión 12), la
//      tarjeta de Tomás que espera un OK, la última propuesta (un seguimiento) o «Todavía no se
//      cotizó».
// POST { accion: "cotizar", aprobacionId?, s0?, nuevo?, otro? } — «Cotizar con estos datos», «Abrir en
//      el cotizador» (desde la tarjeta de Tomás), «Editar el S0» o «Nueva cotización» (otro: otro
//      pedido en la misma charla, JS 29/12): el presupuesto del cotizador
//      ya completo y atado a la charla. Si ya hay uno en curso, ése. Pide el cotizador (decisión
//      11: lo tiene todo el que atiende la bandeja).
// POST { accion: "seguir", presupuesto } — «Seguir yo»: el presupuesto de otra persona pasa a
//      ser propio; queda anotado en la charla.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const uuid = z.string().uuid();

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) return invalido("Id inválido");
  const quien = await exigirModulo("clientes-whatsapp", "ver");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    const puedeCotizar = nivelEn(quien.acceso, "clientes-whatsapp") === "editar" && nivelEn(quien.acceso, "cotizador") === "editar";
    return NextResponse.json(await franjaParaCharla(db, id, quien.userId, puedeCotizar));
  } catch (e) {
    if (e instanceof ErrorCharla) return NextResponse.json({ error: e.message, ...e.datos }, { status: e.status });
    return errorResponse(e);
  }
}

const schema = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("cotizar"),
    aprobacionId: uuid.nullish(),
    s0: z.string().regex(/^S\d{4,6}$/, "Número de presupuesto inválido").nullish(),
    nuevo: z.boolean().optional(),
    /** «Nueva cotización»: otro pedido en la misma charla (JS, 29/12). */
    otro: z.boolean().optional(),
  }),
  z.object({ accion: z.literal("seguir"), presupuesto: uuid }),
]);

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) return invalido("Id inválido");
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalido(parsed.error);
  const quien = await exigirModulo("clientes-whatsapp", "editar");
  if (quien instanceof NextResponse) return quien;
  if (nivelEn(quien.acceso, "cotizador") !== "editar") {
    return NextResponse.json({ error: "No tenés el cotizador: pedíselo a JS." }, { status: 403 });
  }
  try {
    const db = createAdminClient();
    const yo = { id: quien.userId, nombre: (await nombresDe(db, [quien.userId])).get(quien.userId) ?? "Alguien" };
    const b = parsed.data;
    if (b.accion === "seguir") {
      await seguirYo(db, id, b.presupuesto, yo);
      return NextResponse.json({ conversacionId: b.presupuesto });
    }
    const r = await crearDesdeCharla(db, { charlaId: id, quien: yo, aprobacionId: b.aprobacionId ?? null, s0: b.s0 ?? null, nuevo: b.nuevo, otro: b.otro });
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof ErrorCharla) return NextResponse.json({ error: e.message, ...e.datos }, { status: e.status });
    return errorResponse(e);
  }
}
