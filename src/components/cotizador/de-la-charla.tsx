"use client";

import { AlertTriangle, ArrowLeft, FileText, Info, Loader2, MessageCircle, RotateCw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { DetalleConversacion } from "@/hooks/use-asistente";
import { alternarRender, rendersElegidos, type Formulario } from "@/lib/cotizador-rapido/formulario";
import { MAX_PARA_IA, legiblePorIa, sirveParaPdf } from "@/lib/cotizador-rapido/leer-charla";
import type { Cambio } from "@/lib/cotizador-rapido/propuesta";
import { cn } from "@/lib/utils";
import { Chip } from "./campos";

// Lo del cotizador que viene de la charla (rediseño de Comercial, etapa 1; JS, 10/12):
//   · la banda «← Charla de Marcela · WhatsApp» (vuelve en la misma pestaña, decisión 20);
//   · los avisos arriba del formulario (lo que marcó Tomás, la esquina, la foto de la fachada),
//     los metros para elegir (decisión 16) y «Conviene pedir»;
//   · la tira «De la charla»: las fotos y los planos copiados, con «Usar en el PDF» y «Leer con IA»
//     (decisión 19: la fachada de Tomás primero; con tilde las que lee la IA, 6 como mucho);
//   · lo que leyó la IA (etapa 6, decisión 14): el renglón «Leyó la charla…», «La IA propone
//     cambiar» con Aplicar o Descartar y «Traer lo nuevo».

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
  /** Los paths con tilde para «Leer con IA» (6 como mucho, la fachada primero). */
  paraIa: readonly string[];
  onIa: (path: string, si: boolean) => void;
}) {
  const archivos = precarga.archivos;
  if (!archivos.length) return null;
  const elegidos = new Set(rendersElegidos(f.render).map((r) => r.path).filter(Boolean));
  const alternarPdf = (path: string) => cambiar((x) => ({ ...x, render: alternarRender(x.render, { renderId: null, path }) }));
  const fotos = archivos.filter((a) => a.mime.startsWith("image/")).length;
  const planos = archivos.length - fotos;
  const lleno = paraIa.length >= MAX_PARA_IA;
  return (
    <section className="rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border bg-muted/40 px-4 py-2.5 text-[14px]">
        <span><b>De la charla</b> <span className="text-muted-foreground">· {[fotos ? `${fotos} foto${fotos === 1 ? "" : "s"}` : null, planos ? `${planos} plano${planos === 1 ? "" : "s"}` : null].filter(Boolean).join(" y ")}, ya copiados</span></span>
        <span className="text-[13px] text-muted-foreground">La IA lee las que tienen tilde: {paraIa.length} de {MAX_PARA_IA}</span>
      </div>
      <div className="flex gap-3 overflow-x-auto p-3">
        {archivos.map((a) => {
          const imagen = a.mime.startsWith("image/");
          const conTilde = paraIa.includes(a.path);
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
                {a.nuevo && <span className="absolute top-1 left-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Nueva</span>}
              </a>
              <span className="truncate text-muted-foreground" title={a.nombre}>{a.fachada ? "Fachada marcada" : a.nombre}</span>
              {imagen && sirveParaPdf(a.mime) && (
                <label className="flex min-h-8 cursor-pointer items-center gap-2">
                  <input type="checkbox" className="size-4" checked={elegidos.has(a.path)} onChange={() => alternarPdf(a.path)} /> Usar en el PDF
                </label>
              )}
              {legiblePorIa(a.mime) && (
                <label className={cn("flex min-h-8 items-center gap-2", lleno && !conTilde ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer")}
                  title={lleno && !conTilde ? `La IA lee ${MAX_PARA_IA} como mucho: sacale el tilde a otra` : undefined}>
                  <input type="checkbox" className="size-4" checked={conTilde} disabled={lleno && !conTilde} onChange={(e) => onIa(a.path, e.target.checked)} /> Leer con IA
                </label>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ── Lo que leyó la IA de la charla (etapa 6) ────────────────────────────────────────────

export type EstadoLectura =
  | { estado: "nada" }
  | { estado: "leyendo"; archivos: number; que: "inicial" | "de_nuevo" | "traer" }
  | { estado: "listo"; texto: string; nota: string | null }
  | { estado: "error"; mensaje: string };

/** El renglón de arriba: «Leyendo la charla y 3 fotos…» y después lo que hizo, con «Volver a leer». */
export function LineaLectura({ lectura, cambiaronFotos, onDeNuevo, ocupado, puedeLeer, fotos }: {
  lectura: EstadoLectura;
  /** Las fotos con tilde no son las que leyó: «Volver a leer» se destaca. */
  cambiaronFotos: boolean;
  onDeNuevo: () => void;
  ocupado: boolean;
  /** Salió de una charla: aunque la IA no la lea sola (un S0, un alquiler simple), se puede pedir. */
  puedeLeer: boolean;
  /** Cuántas fotos de la tira tienen tilde. */
  fotos: number;
}) {
  if (lectura.estado === "nada") {
    // Sin esto, en un S0 o un alquiler simple los tildes «Leer con IA» de la tira no hacían nada.
    if (!puedeLeer) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2 text-[14px]">
        <Sparkles className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-[200px] flex-1 text-muted-foreground">La IA no leyó la charla sola: este presupuesto ya vino armado.</span>
        <Button variant="outline" className="h-10 gap-1.5" onClick={onDeNuevo} disabled={ocupado}
          title="Lee la charla y las fotos con tilde. Sólo propone: lo cargado no se pisa.">
          <Sparkles className="size-4" /> Leer la charla{fotos ? ` y ${fotos} foto${fotos === 1 ? "" : "s"}` : ""}
        </Button>
      </div>
    );
  }
  if (lectura.estado === "leyendo") {
    const que = lectura.que === "traer" ? "lo nuevo de la charla" : `la charla${lectura.archivos ? ` y ${lectura.archivos} foto${lectura.archivos === 1 ? "" : "s"}` : ""}`;
    return (
      <div role="status" className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-[14px]">
        <Loader2 className="size-4 shrink-0 animate-spin text-primary" /> Leyendo {que}… <span className="text-muted-foreground">Podés ir completando: no pisa nada.</span>
      </div>
    );
  }
  if (lectura.estado === "error") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/5 px-3 py-2 text-[14px]">
        <AlertTriangle className="size-4 shrink-0 text-destructive" /> <span className="min-w-[200px] flex-1">No se pudo leer la charla: {lectura.mensaje}</span>
        <Button variant="outline" className="h-10 gap-1.5" onClick={onDeNuevo} disabled={ocupado}><RotateCw className="size-4" /> Reintentar</Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-primary/5 px-3 py-2 text-[14px]">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-4 shrink-0 text-primary" /> <span className="min-w-[200px] flex-1">{lectura.texto}</span>
        <Button variant={cambiaronFotos ? "default" : "ghost"} className="h-10 gap-1.5" onClick={onDeNuevo} disabled={ocupado}
          title="Vuelve a leer la charla con las fotos que tienen tilde. Lo cargado no se pisa.">
          <RotateCw className="size-4" /> {cambiaronFotos ? "Leer con estas fotos" : "Volver a leer"}
        </Button>
      </div>
      {lectura.nota && <p className="pl-6 text-[13.5px] text-muted-foreground">Además: {lectura.nota}</p>}
    </div>
  );
}

/** «La IA propone cambiar»: lo que choca con lo cargado, de a uno, con Aplicar o Descartar. */
export function PropuestasIa({ cambios, onAplicar, onDescartar, onTodo }: {
  cambios: readonly Cambio[];
  onAplicar: (c: Cambio) => void;
  onDescartar: (c: Cambio) => void;
  onTodo: () => void;
}) {
  if (!cambios.length) return null;
  return (
    <section className="overflow-hidden rounded-xl border border-primary/60 bg-card" aria-label="La IA propone cambiar">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2 text-[14px]">
        <b className="flex items-center gap-1.5"><Sparkles className="size-4 text-primary" /> La IA propone cambiar</b>
        {cambios.length > 1 && <Button variant="ghost" className="h-9" onClick={onTodo}>Aplicar todo</Button>}
      </div>
      <div className="flex flex-col">
        {cambios.map((c) => (
          <div key={c.clave} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-4 py-2 text-[14px] last:border-0">
            <span className="min-w-[200px] flex-1">
              <b>{c.campo}:</b> <span className="text-muted-foreground line-through">{c.de}</span> → <b className="text-primary">{c.a}</b>
              {c.cita && <span className="block text-[13px] text-muted-foreground">«{c.cita}»</span>}
            </span>
            <span className="flex gap-1.5">
              <Button className="h-10 bg-hd-boton text-white hover:bg-hd-boton-hover" onClick={() => onAplicar(c)}>Aplicar</Button>
              <Button variant="outline" className="h-10" onClick={() => onDescartar(c)}>Descartar</Button>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** «2 mensajes nuevos de Marcela · Traer»: lo que dijo el cliente después de abrir el presupuesto. */
export function NuevosCharla({ texto, onTraer, trayendo }: { texto: string; onTraer: () => void; trayendo: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/50 bg-primary/5 px-3 py-2 text-[14px]">
      <MessageCircle className="size-4 shrink-0 text-primary" />
      <span className="min-w-[180px] flex-1"><b>{texto}</b> <span className="text-muted-foreground">· entra como propuesta de cambio</span></span>
      <Button className="h-10 gap-1.5 bg-hd-boton text-white hover:bg-hd-boton-hover" onClick={onTraer} disabled={trayendo}>
        {trayendo ? <Loader2 className="size-4 animate-spin" /> : null} Traer
      </Button>
    </div>
  );
}
