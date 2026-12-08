import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarPropuestaDesdeOdoo } from "@/lib/clientes/propuesta-odoo";
import { borradorDe, conversacionPropia, leerTarifas } from "@/lib/cotizador-rapido/servidor";
import { errorResponse, exigirModulo, invalido } from "../../../../_comun";

// POST /api/comercial/asistente/cotizador/:conversacion/whatsapp — «Mandar con Tomás» del
// cotizador (JS, 08/12: «desde el cotizador enviar por WhatsApp con Tomás con la plantilla»). Lo
// mismo que «Enviar propuesta por WhatsApp» del menú Acción de Odoo (propuesta-odoo.ts): el
// último PDF adjunto a la orden, por el número de clientes con la plantilla «propuesta_lista»,
// la oportunidad a Propuesta Enviada y, si el cliente contesta, lo atiende Tomás. Espera el
// resultado (a diferencia del webhook de Odoo) para mostrarlo en la pantalla.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return invalido("Id inválido");
  const quien = await exigirModulo("asistente-comercial", "editar");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    const conv = await conversacionPropia(db, id, quien.userId);
    if (!conv) return NextResponse.json({ error: "No existe ese presupuesto." }, { status: 404 });
    const b = await borradorDe(db, conv, await leerTarifas(db));
    if (!b?.odoo_venta_id) return NextResponse.json({ error: "Primero guardalo en Odoo: se manda el PDF que queda adjunto en la orden." }, { status: 400 });
    const r = await enviarPropuestaDesdeOdoo(db, b.odoo_venta_id);
    return NextResponse.json(r, { status: r.ok ? 200 : 422 });
  } catch (e) {
    return errorResponse(e);
  }
}
