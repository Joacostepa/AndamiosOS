"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Truck } from "lucide-react";
import { useParaLogistica } from "@/hooks/use-habilitaciones";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

// Lo que Habilitaciones le deja a Logística (Sistemas #6): el estado de la documentación,
// si va personal reducido, si se aprobó un contratista adicional.
//
// NO SON LAS NOTAS DE LA OBRA. Aquellas son la charla con el área de SyH del cliente y se
// quedan en Habilitaciones; esto es UN texto, el vigente, para quien planifica. Por eso se
// edita en lugar de sumarse, vive en Odoo (x_hab_obs) y se lee en el panel de la OT del
// tablero, al lado de las observaciones de Comercial. Cada cambio queda en el historial.

export function ParaLogistica({ otId, texto }: { otId: number; texto: string | null }) {
  const guardar = useParaLogistica(otId);
  // Arranca con lo guardado; quien la usa le pone `key={texto}` para que vuelva a
  // arrancar cuando lo guardado cambia.
  const [valor, setValor] = useState(texto ?? "");
  const cambio = valor.trim() !== (texto ?? "").trim();

  return (
    <section className="rounded-md border">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <Truck className="h-3.5 w-3.5 text-muted-foreground" />
        <h3 className="text-[13px] font-semibold">Para Logística</h3>
        <span className="ml-auto text-[11px] text-muted-foreground">se ve en el panel de la OT del tablero</span>
      </header>
      <div className="space-y-2 px-3 py-2">
        <Textarea
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          placeholder="Ej: documentación aprobada · van 3 operarios como máximo · se aprobó el contratista de electricidad"
          className="min-h-16 text-[13px]"
          maxLength={2000}
        />
        {cambio && (
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setValor(texto ?? "")}>
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={guardar.isPending}
              onClick={() =>
                guardar.mutate(valor.trim() || null, {
                  onSuccess: () => toast.success("Guardado: Logística lo ve en el tablero"),
                  onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo guardar"),
                })
              }
            >
              Guardar
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
