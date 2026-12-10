"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CalendarClock, Loader2, MoreHorizontal, Pause, Play, Send, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAccionSeguimiento, type AccionSeguimiento } from "@/hooks/use-clientes-whatsapp";
import { deQuePropuesta, diaBA, lineaSalteo, lineaSeguimiento, type SeguimientoEnBandeja } from "@/lib/clientes/seguimiento/en-bandeja";
import { cn } from "@/lib/utils";

// La franja «Seguimiento» de la charla (rediseño de Comercial, etapa 4b; maqueta F): en qué va el
// seguimiento de Tomás («S09233 · intento 2 de 3 + despedida · próximo 17/12») y lo que puede
// hacer una persona: Pausar, Cambiar la fecha, Mandar ya y No seguir, y «No es así» si Tomás marcó
// algo al contestar el cliente. Si Tomás la pasó a una persona, sólo lo dice: el seguimiento queda
// en pausa mientras la tenga alguien. Va debajo de la franja «Presupuesto».

const sumarDia = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function FranjaSeguimiento({ charlaId, s, puedeEditar, ahora }: { charlaId: string; s: SeguimientoEnBandeja; puedeEditar: boolean; ahora: number }) {
  const [abierta, setAbierta] = useState(false);
  const [paso, setPaso] = useState<"fecha" | "mandar" | "deshacer" | null>(null);
  const hoy = diaBA(new Date(ahora));
  // De mañana en adelante (hoy es «Mandar ya»): si el próximo es hoy, una semana.
  const [fecha, setFecha] = useState(() => (s.proximo && s.proximo > hoy ? s.proximo : sumarDia(hoy, 7)));
  const accion = useAccionSeguimiento(charlaId);
  const deQue = deQuePropuesta(s);

  const hacer = (a: AccionSeguimiento, extra: { fecha?: string } = {}) =>
    accion.mutate(
      { accion: a, ...extra },
      {
        onSuccess: (r) => {
          toast.success(r.texto);
          setPaso(null);
          setAbierta(false);
        },
        onError: (e) => toast.error(e.message),
      },
    );

  if (s.grupo === "pasada") {
    return (
      <Fila deQue={deQue}>
        <span className="text-muted-foreground">Tomás la pasó a una persona: el seguimiento queda en pausa mientras la tenga alguien.</span>
      </Fila>
    );
  }

  const texto = s.grupo === "contestaron" ? (s.accion?.texto ?? "contestó") : lineaSeguimiento(s);
  const salteo = s.grupo !== "contestaron" && !s.pausa && !s.noSeguir ? lineaSalteo(s, hoy) : null;
  const pendiente = accion.isPending;
  const spin = (a: AccionSeguimiento) => (pendiente && accion.variables?.accion === a ? <Loader2 className="animate-spin" /> : null);

  return (
    <Fila
      deQue={deQue}
      acciones={
        puedeEditar ? (
          <>
            {s.puedeDeshacer && s.grupo === "contestaron" && (
              <Button variant="ghost" className="h-9 gap-1 px-2 text-[13.5px] text-primary" onClick={() => setPaso("deshacer")} disabled={pendiente}>
                <Undo2 className="size-3.5" /> No es así
              </Button>
            )}
            <Button variant="ghost" className="h-9 gap-1 px-2 text-[13.5px]" onClick={() => setAbierta((x) => !x)} aria-expanded={abierta} title="Pausar, cambiar la fecha, mandar ya o no seguir">
              <MoreHorizontal className="size-4" /> <span className="max-sm:sr-only">Seguimiento</span>
            </Button>
          </>
        ) : null
      }
      abajo={
        <>
          {abierta && puedeEditar && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
              {s.pausa ? (
                <Chip onClick={() => hacer("reanudar")} disabled={pendiente}>{spin("reanudar") ?? <Play />} Reanudar</Chip>
              ) : (
                <Chip onClick={() => hacer("pausar")} disabled={pendiente || !!s.noSeguir}>{spin("pausar") ?? <Pause />} Pausar</Chip>
              )}
              <Chip onClick={() => setPaso(paso === "fecha" ? null : "fecha")} disabled={pendiente}><CalendarClock /> Cambiar la fecha</Chip>
              <Chip onClick={() => setPaso(paso === "mandar" ? null : "mandar")} disabled={pendiente || s.grupo === "hoy"} title={s.grupo === "hoy" ? "Ya le salió un seguimiento hoy" : undefined}><Send /> Mandar ya</Chip>
              {s.noSeguir ? (
                <Chip onClick={() => hacer("retomar")} disabled={pendiente}>{spin("retomar") ?? <Play />} Volver a seguir</Chip>
              ) : (
                <Chip onClick={() => hacer("no_seguir")} disabled={pendiente}>{spin("no_seguir") ?? <X />} No seguir</Chip>
              )}
            </div>
          )}
          {paso === "fecha" && puedeEditar && (
            <form
              className="flex flex-wrap items-center gap-2 pt-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                hacer("fecha", { fecha });
              }}
            >
              <label className="text-[13px] text-muted-foreground" htmlFor={`proximo-${charlaId}`}>Próximo contacto</label>
              <input
                id={`proximo-${charlaId}`}
                type="date"
                value={fecha}
                min={sumarDia(hoy, 1)}
                max={sumarDia(hoy, 183)}
                onChange={(e) => setFecha(e.target.value)}
                className="h-9 rounded-md border border-border bg-background px-2 text-[14px]"
              />
              <Button type="submit" className="h-9" disabled={pendiente || !fecha}>{spin("fecha")} Guardar</Button>
              <Button type="button" variant="ghost" className="h-9" onClick={() => setPaso(null)}>Cancelar</Button>
            </form>
          )}
          {paso === "mandar" && puedeEditar && (
            <Confirmar
              texto="Tomás lee la charla y le escribe ahora, sin esperar a la corrida. Si ve un motivo para no escribirle, lo saltea y te dice por qué."
              boton="Mandar ya"
              ocupado={pendiente}
              onSi={() => hacer("mandar_ya")}
              onNo={() => setPaso(null)}
            />
          )}
          {paso === "deshacer" && puedeEditar && (
            <Confirmar
              texto={`Deshacer «${s.accion?.texto ?? "lo que marcó Tomás"}»? En Odoo la oportunidad vuelve al seguimiento.`}
              boton="Sí, deshacer"
              ocupado={pendiente}
              onSi={() => hacer("no_es_asi")}
              onNo={() => setPaso(null)}
            />
          )}
        </>
      }
    >
      <span className={cn(s.pausa || s.noSeguir ? "text-hd-ambar" : "text-muted-foreground")}>{texto}</span>
      {salteo && <span className="text-muted-foreground"> · {salteo}</span>}
    </Fila>
  );
}

function Fila({ deQue, children, acciones, abajo }: { deQue: string | null; children: React.ReactNode; acciones?: React.ReactNode; abajo?: React.ReactNode }) {
  return (
    <div className="border-b border-border bg-muted/30 px-3 py-1.5 text-[13.5px]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-nowrap">
        <span className="shrink-0 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">Seguimiento</span>
        <span className="min-w-0 flex-1 basis-[calc(100%-110px)] sm:basis-auto sm:truncate">
          {deQue && <b className="font-semibold">{deQue} · </b>}
          {children}
        </span>
        {acciones && <span className="ml-auto flex shrink-0 items-center gap-1">{acciones}</span>}
      </div>
      {abajo}
    </div>
  );
}

function Chip({ children, ...p }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...p}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-[13px] font-medium hover:bg-muted disabled:opacity-50 [&_svg]:size-3.5"
    >
      {children}
    </button>
  );
}

function Confirmar({ texto, boton, ocupado, onSi, onNo }: { texto: string; boton: string; ocupado: boolean; onSi: () => void; onNo: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1.5" role="alert">
      <span className="min-w-0 flex-1 text-[13px]">{texto}</span>
      <Button className="h-9" disabled={ocupado} onClick={onSi}>{ocupado && <Loader2 className="animate-spin" />} {boton}</Button>
      <Button variant="ghost" className="h-9" onClick={onNo}>Cancelar</Button>
    </div>
  );
}
