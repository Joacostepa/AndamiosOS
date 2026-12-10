"use client";

import { AlertTriangle, ArrowLeft, FileText, Info, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DetalleConversacion } from "@/hooks/use-asistente";
import { alternarRender, rendersElegidos, type Formulario } from "@/lib/cotizador-rapido/formulario";
import { cn } from "@/lib/utils";
import { Chip } from "./campos";

// Lo del cotizador que viene de la charla (rediseño de Comercial, etapa 1; JS, 10/12):
//   · la banda «← Charla de Marcela · WhatsApp» (vuelve en la misma pestaña, decisión 20);
//   · los avisos arriba del formulario (lo que marcó Tomás, la esquina, la foto de la fachada),
//     los metros para elegir (decisión 16) y «Conviene pedir»;
//   · la tira «De la charla»: las fotos y los planos copiados, con «Usar en el PDF» y «Leer con IA»
//     (decisión 19: la fachada de Tomás primero; la IA lee recién cuando se toca «Completar»).

type Vinculo = NonNullable<DetalleConversacion["charla"]>;
type PrecargaVista = NonNullable<DetalleConversacion["precarga"]>;

const m = (n: number) => `${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })} m`;

export function BandaCharla({ charla, onVolver }: { charla: Vinculo; onVolver: () => void }) {
  return (
    <Button variant="ghost" className="h-11 max-w-full gap-1.5 px-2 text-[15px]" onClick={onVolver} aria-label={`Volver a la charla de ${charla.nombre}`}>
      <ArrowLeft className="size-5 shrink-0" />
      <span className="truncate"><span className="sm:hidden">Charla</span><span className="hidden sm:inline">Charla de {charla.nombre}</span></span>
      <span className="hidden items-center gap-1 text-[13px] text-muted-foreground md:inline-flex"><MessageCircle className="size-3.5" /> WhatsApp · {charla.pastilla}</span>
    </Button>
  );
}

const TONO = {
  ambar: "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  rojo: "border-destructive/50 bg-destructive/10 text-destructive",
  gris: "border-border bg-muted/50 text-foreground",
} as const;

export function AvisosCharla({ precarga, f, cambiar }: { precarga: PrecargaVista; f: Formulario; cambiar: (fn: (f: Formulario) => Formulario) => void }) {
  const mt = precarga.metros;
  const mostrarMetros = !!mt && f.tipo === "bandeja" && (f.bandeja.metros === mt.cliente || f.bandeja.metros === mt.catastro);
  const conviene = precarga.conviene.filter(() => !f.cliente.cuit.trim());
  if (!precarga.avisos.length && !mostrarMetros && !conviene.length) return null;
  const usarMetros = (v: number) => cambiar((x) => ({ ...x, bandeja: { ...x.bandeja, metros: v } }));
  return (
    <section className="flex flex-col gap-1.5" aria-label="Lo que dice la charla">
      {precarga.avisos.map((a, i) => (
        <details key={i} className={cn("rounded-lg border px-3 py-2 text-[14px]", TONO[a.tono])}>
          <summary className={cn("flex min-h-7 items-center gap-2 font-medium", a.detalle ? "cursor-pointer" : "list-none")}>
            {a.tono === "gris" ? <Info className="size-4 shrink-0" /> : <AlertTriangle className="size-4 shrink-0" />} {a.titulo}
          </summary>
          {a.detalle && <p className="mt-1 pl-6 text-[13.5px] opacity-90">{a.detalle}</p>}
        </details>
      ))}
      {mostrarMetros && mt && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[14px] text-amber-800 dark:text-amber-200">
          <AlertTriangle className="size-4 shrink-0" />
          <span className="min-w-[200px] flex-1">
            <b>Metros:</b> el cliente dijo <b>{m(mt.cliente)}</b>, el catastro da <b>{m(mt.catastro)}</b>. Va <b>{m(mt.elegido)}</b> por defecto: {mt.porQue}.
          </span>
          <span className="flex gap-1.5">
            <Chip activo={f.bandeja.metros === mt.cliente} onClick={() => usarMetros(mt.cliente)} className="bg-background text-foreground">{m(mt.cliente)}</Chip>
            <Chip activo={f.bandeja.metros === mt.catastro} onClick={() => usarMetros(mt.catastro)} className="bg-background text-foreground">{m(mt.catastro)}</Chip>
          </span>
        </div>
      )}
      {conviene.length > 0 && (
        <p className="flex items-center gap-2 rounded-lg border border-amber-500/40 px-3 py-2 text-[13.5px] text-amber-800 dark:text-amber-200">
          <Info className="size-4 shrink-0" /> <span><b>Conviene pedir:</b> {conviene.join(", ")} · no bloquea</span>
        </p>
      )}
    </section>
  );
}

export function TiraCharla({ precarga, f, cambiar, paraIa, onIa }: {
  precarga: PrecargaVista; f: Formulario; cambiar: (fn: (f: Formulario) => Formulario) => void;
  /** Los paths marcados para «Leer con IA» (van con «Completar»). */
  paraIa: ReadonlySet<string>;
  onIa: (path: string, si: boolean) => void;
}) {
  const archivos = precarga.archivos;
  if (!archivos.length) return null;
  const elegidos = new Set(rendersElegidos(f.render).map((r) => r.path).filter(Boolean));
  const alternarPdf = (path: string) => cambiar((x) => ({ ...x, render: alternarRender(x.render, { renderId: null, path }) }));
  const fotos = archivos.filter((a) => a.mime.startsWith("image/")).length;
  const planos = archivos.length - fotos;
  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="border-b border-border bg-muted/40 px-4 py-2.5 text-[14px]">
        <b>De la charla</b> <span className="text-muted-foreground">· {[fotos ? `${fotos} foto${fotos === 1 ? "" : "s"}` : null, planos ? `${planos} plano${planos === 1 ? "" : "s"}` : null].filter(Boolean).join(" y ")}, ya copiados</span>
      </div>
      <div className="flex gap-3 overflow-x-auto p-3">
        {archivos.map((a) => {
          const imagen = a.mime.startsWith("image/");
          return (
            <div key={a.path} className="flex w-36 shrink-0 flex-col gap-1.5 text-[13px]">
              <a href={a.url ?? undefined} target="_blank" rel="noreferrer" className="relative block aspect-[4/3] overflow-hidden rounded-lg border border-border bg-muted">
                {imagen && a.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.url} alt={a.nombre} className="size-full object-cover" />
                ) : (
                  <span className="flex size-full items-center justify-center gap-1 text-muted-foreground"><FileText className="size-5" /> PDF</span>
                )}
                {a.fachada && <span className="absolute top-1 left-1 rounded-full bg-orange-500 px-2 py-0.5 text-[11px] font-semibold text-white">Foto de Tomás</span>}
              </a>
              <span className="truncate text-muted-foreground" title={a.nombre}>{a.nombre}</span>
              {imagen && (
                <label className="flex min-h-8 cursor-pointer items-center gap-2">
                  <input type="checkbox" className="size-4" checked={elegidos.has(a.path)} onChange={() => alternarPdf(a.path)} /> Usar en el PDF
                </label>
              )}
              <label className="flex min-h-8 cursor-pointer items-center gap-2">
                <input type="checkbox" className="size-4" checked={paraIa.has(a.path)} onChange={(e) => onIa(a.path, e.target.checked)} /> Leer con IA
              </label>
            </div>
          );
        })}
      </div>
    </section>
  );
}
