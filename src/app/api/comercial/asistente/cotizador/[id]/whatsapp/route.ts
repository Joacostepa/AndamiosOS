import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarPropuestaDesdeOdoo } from "@/lib/clientes/propuesta-odoo";
import { nombresDe } from "@/lib/clientes/bandeja";
import { iaClientesActiva } from "@/lib/clientes/interruptor";
import { alMandarDesdeCotizador } from "@/lib/cotizador-rapido/charla";
import { borradorDe, conversacionPropia, leerTarifas } from "@/lib/cotizador-rapido/servidor";
import { errorResponse, exigirModulo, invalido } from "../../../../_comun";

// POST /api/comercial/asistente/cotizador/:conversacion/whatsapp — «Mandar con Tomás» del
// cotizador (JS, 08/12: «desde el cotizador enviar por WhatsApp con Tomás con la plantilla»). Lo
// mismo que «Enviar propuesta por WhatsApp» del menú Acción de Odoo (propuesta-odoo.ts): el
// último PDF adjunto a la orden, por el número de clientes con la plantilla «propuesta_lista»,
// la oportunidad a Propuesta Enviada y, si el cliente contesta, lo atiende Tomás. Espera el
// resultado (a diferencia del webhook de Odoo) para mostrarlo en la pantalla.
//
// Si el presupuesto salió de una charla (rediseño de Comercial, etapa 1, JS 10/12), sale por ESA
// charla, sin buscarla por teléfono; y después (decisión 13) la tarjeta de Tomás que esperaba un
// OK queda «tomada» y la charla vuelve a Tomás.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return invalido("Id inválido");
  const quien = await exigirModulo("cotizador", "editar");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    const conv = await conversacionPropia(db, id, quien.userId);
    if (!conv) return NextResponse.json({ error: "No existe ese presupuesto." }, { status: 404 });
    const b = await borradorDe(db, conv, await leerTarifas(db));
    if (!b?.odoo_venta_id) return NextResponse.json({ error: "Primero guardalo en Odoo: se manda el PDF que queda adjunto en la orden." }, { status: 400 });
    const charlaId = conv.cli_conversacion_id ?? null;
    const yo = { id: quien.userId, nombre: (await nombresDe(db, [quien.userId])).get(quien.userId) ?? "Alguien" };
    const r = await enviarPropuestaDesdeOdoo(db, b.odoo_venta_id, charlaId ? { conversacionId: charlaId, quien: yo } : {});
    // `extra`: lo que pasó con la tarjeta y la charla, aparte, para el panel Resumen (etapa 2).
    let extra: string | null = null;
    if (r.ok && charlaId && r.conversacionId) {
      try {
        extra = (await alMandarDesdeCotizador(db, {
          charlaId: r.conversacionId, quien: yo, venta: b.odoo_venta_nombre ?? "la propuesta", borradorId: b.id, iaActiva: await iaClientesActiva(db),
        })) || null;
      } catch (e) {
        // La propuesta ya salió: lo de la tarjeta y la charla se arregla a mano si falla.
        extra = `No se pudo cerrar la tarjeta ni pasar la charla a Tomás: ${e instanceof Error ? e.message : e}.`;
      }
      if (extra) r.texto = `${r.texto} ${extra}`;
    }
    return NextResponse.json({ ...r, charla: charlaId, extra }, { status: r.ok ? 200 : 422 });
  } catch (e) {
    return errorResponse(e);
  }
}
