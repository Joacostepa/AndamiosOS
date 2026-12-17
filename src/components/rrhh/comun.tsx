import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { ESTADOS_POSTULANTE, IERIC, PUESTOS, type EstadoPostulante } from "@/lib/rrhh/postulantes";
import type { Postulante } from "./use-postulantes";

const TONO_ESTADO: Record<EstadoPostulante, string> = {
  nuevo: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/25",
  contactado: "bg-yellow-500/15 text-amber-800 dark:text-yellow-400 border-yellow-500/25",
  entrevistado: "bg-orange-500/15 text-orange-800 dark:text-orange-400 border-orange-500/25",
  contratado: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/25",
  descartado: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-400 border-zinc-500/25",
};

export function EstadoBadge({ estado, className }: { estado: EstadoPostulante; className?: string }) {
  return (
    <Badge variant="outline" className={cn(TONO_ESTADO[estado], className)}>
      {ESTADOS_POSTULANTE[estado] ?? estado}
    </Badge>
  );
}

/** El nombre, o el teléfono si Tomás todavía no lo sabe. */
export function nombreDe(p: Postulante): string {
  return p.nombre?.trim() || `+${p.telefono}`;
}

export function puestosDe(p: Postulante): string {
  return p.puestos.map((x) => PUESTOS[x]).join(", ");
}

export function iericDe(p: Postulante): string | null {
  return p.ieric ? IERIC[p.ieric] : null;
}

export const fechaCorta = (iso: string) => format(new Date(iso), "dd/MM");
export const fechaHora = (iso: string) => format(new Date(iso), "dd/MM/yyyy HH:mm");
export const hora = (iso: string) => format(new Date(iso), "HH:mm");

/** Para wa.me: sólo los dígitos (el teléfono ya viene de WhatsApp con el 549…). */
export const enlaceWhatsapp = (telefono: string) => `https://wa.me/${telefono.replace(/\D/g, "")}`;
