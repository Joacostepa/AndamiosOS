// La notificación de obra sumada a hoy (Sistemas #15). Ver aviso-obra.ts.
//
// Corre en after(): planificar tiene que responder al instante, y un aviso que no se pudo
// mandar no puede voltear la jornada que se acaba de crear o mover.

import { after } from "next/server";
import { read, searchRead } from "@/lib/odoo/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { crearAlertas } from "@/lib/alertas/servicio";
import { hoyBA } from "@/lib/tablero/dias-habiles";
import { direccionDeObra } from "@/lib/tablero/titulo";
import { DESTINATARIA_AVISO_OBRA, obrasAgregadasHoy, type CambioDeFecha } from "./aviso-obra";

type M2O = [number, string] | false;

export function avisarObrasDeHoyLuego(cambios: CambioDeFecha[]): void {
  const hoy = hoyBA();
  // Lo de todos los días (crear para mañana, mover la semana que viene) no lee nada.
  if (!cambios.some((c) => c.fechaNueva === hoy && c.fechaAntes !== hoy)) return;

  after(async () => {
    try {
      const otIds = [...new Set(cambios.filter((c) => c.fechaNueva === hoy).map((c) => c.otId))];
      const propias = cambios.map((c) => c.asignacionId);
      const otrasDeHoy = await searchRead<{ id: number; x_ot_id: M2O }>(
        "x_aba_asignacion",
        [["x_ot_id", "in", otIds], ["x_fecha", "=", hoy], ["id", "not in", propias]],
        ["x_ot_id"],
      );
      const yaEstaban = new Set(otrasDeHoy.map((a) => (a.x_ot_id ? a.x_ot_id[0] : 0)));
      const nuevas = obrasAgregadasHoy(cambios, hoy, yaEstaban);
      if (nuevas.length === 0) return;

      const ots = await read<{ id: number; x_name: string | false; x_direccion_obra: string | false }>(
        "x_aba_orden_trabajo", nuevas, ["x_name", "x_direccion_obra"],
      );
      await crearAlertas(
        createAdminClient(),
        ots.map((o) => ({
          tipo: "hab_obra_hoy" as const,
          // Una por obra y por día: sacarla y volver a ponerla no avisa dos veces.
          clave: `hab_obra_hoy:${o.id}:${hoy}`,
          titulo: `Se sumó una obra para hoy: ${direccionDeObra({ titulo: o.x_name || `OT #${o.id}`, direccionObra: o.x_direccion_obra || null })}`,
          descripcion: "Mandá el aviso de obra y marcalo en «Próximas 2 semanas».",
          prioridad: "alta" as const,
          enlace: `/habilitaciones/${o.id}`,
          destinatarioId: DESTINATARIA_AVISO_OBRA,
          espejoSlack: false,
        })),
      );
    } catch (e) {
      console.error("[aviso-obra] no se pudo avisar la obra sumada a hoy", e);
    }
  });
}
