"use client";

// La ficha de un postulante (panel lateral): lo que juntó Tomás, lo que maneja RRHH (estado y
// nota, sólo con «editar») y la charla entera con sus archivos (el CV en foto o PDF). Las URLs de
// los archivos vienen firmadas por 1 h.

import { useState } from "react";
import { FileText, Loader2, MessageCircle, Paperclip, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { usePuedeEditar } from "@/components/providers/acceso-provider";
import { cn } from "@/lib/utils";
import { ESTADOS_POSTULANTE, renglonesPostulante, type EstadoPostulante } from "@/lib/rrhh/postulantes";
import { EstadoBadge, enlaceWhatsapp, fechaCorta, fechaHora, hora, nombreDe } from "./comun";
import { useCambiarPostulante, usePostulante, type MensajeCharla, type Postulante } from "./use-postulantes";

export function FichaPostulante({ id, onCerrar }: { id: string | null; onCerrar: () => void }) {
  // El último abierto sigue cargado mientras el panel se cierra (que no parpadee vacío).
  const [ultimo, setUltimo] = useState(id);
  if (id && id !== ultimo) setUltimo(id);
  const { data, isLoading, error } = usePostulante(ultimo);
  const p = data?.postulante;

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onCerrar()}>
      <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="pr-12">
          <SheetTitle className="text-lg">{p ? nombreDe(p) : "Postulante"}</SheetTitle>
          {p && (
            <SheetDescription>
              +{p.telefono} · llegó el {fechaHora(p.createdAt)}
            </SheetDescription>
          )}
        </SheetHeader>

        <div className="flex flex-col gap-6 px-4 pb-8">
          {isLoading && (
            <div className="space-y-3">
              <Skeleton className="h-8 w-48" />
              <Skeleton className="h-40 w-full" />
              <Skeleton className="h-64 w-full" />
            </div>
          )}

          {error && (
            <div className="flex items-start gap-3 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-2.5 text-[13.5px]">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-600" />
              <span>{error.message}</span>
            </div>
          )}

          {p && data && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <EstadoBadge estado={p.estado} />
                {!p.completoAt && (
                  <span className="text-[12.5px] font-medium text-amber-700 dark:text-amber-400">
                    Entrevista en curso: Tomás todavía le está preguntando.
                  </span>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="ml-auto max-sm:h-10"
                  nativeButton={false}
                  render={<a href={enlaceWhatsapp(p.telefono)} target="_blank" rel="noreferrer" />}
                >
                  <MessageCircle />
                  Escribir por WhatsApp
                </Button>
              </div>

              <Datos p={p} />
              <SeccionRrhh key={`${p.id}:${p.estado}:${p.notaRrhh ?? ""}`} p={p} />
              <Charla charla={data.charla} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Titulo({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 text-[13px] font-semibold text-muted-foreground">{children}</h3>;
}

function Datos({ p }: { p: Postulante }) {
  // «Puesto: Oficial de andamios» → etiqueta y valor (las etiquetas no llevan «: »).
  const renglones = renglonesPostulante(p).map((r) => {
    const i = r.indexOf(": ");
    return [r.slice(0, i), r.slice(i + 2)] as const;
  });
  return (
    <section>
      <Titulo>Lo que contó</Titulo>
      {renglones.length === 0 ? (
        <p className="text-[13.5px] text-muted-foreground">Todavía no contó nada.</p>
      ) : (
        <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-1.5 rounded-lg border px-3 py-2.5 text-[13.5px]">
          {renglones.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="whitespace-pre-wrap break-words">{v}</dd>
            </div>
          ))}
          <dt className="text-muted-foreground">Teléfono</dt>
          <dd>+{p.telefono}</dd>
        </dl>
      )}
    </section>
  );
}

function SeccionRrhh({ p }: { p: Postulante }) {
  const puedeEditar = usePuedeEditar("postulantes");
  const cambiar = useCambiarPostulante();
  const [estado, setEstado] = useState<EstadoPostulante>(p.estado);
  const [nota, setNota] = useState(p.notaRrhh ?? "");

  const notaNueva = nota.trim() || null;
  const cambioEstado = estado !== p.estado;
  const cambioNota = notaNueva !== (p.notaRrhh ?? null);

  function guardar() {
    cambiar.mutate(
      { id: p.id, ...(cambioEstado ? { estado } : {}), ...(cambioNota ? { notaRrhh: notaNueva } : {}) },
      {
        onSuccess: () => toast.success("Guardado"),
        onError: (e) => toast.error(e.message),
      },
    );
  }

  const ultimoCambio = p.estadoAt && (
    <p className="text-[12px] text-muted-foreground">
      Último cambio de estado: {p.estadoPor ?? "alguien"}, el {fechaHora(p.estadoAt)}.
    </p>
  );

  if (!puedeEditar) {
    return (
      <section>
        <Titulo>RRHH</Titulo>
        <div className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 text-[13.5px]">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Estado:</span>
            <EstadoBadge estado={p.estado} />
          </div>
          <div>
            <span className="text-muted-foreground">Nota de RRHH: </span>
            <span className="whitespace-pre-wrap">{p.notaRrhh || "—"}</span>
          </div>
          {ultimoCambio}
        </div>
      </section>
    );
  }

  return (
    <section>
      <Titulo>RRHH</Titulo>
      <div className="flex flex-col gap-3 rounded-lg border px-3 py-3">
        <div className="flex flex-col gap-1.5">
          <Label>Estado</Label>
          <Select items={ESTADOS_POSTULANTE} value={estado} onValueChange={(v) => v && setEstado(v as EstadoPostulante)}>
            <SelectTrigger className="h-10 w-full sm:h-8 sm:w-56" aria-label="Estado">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(ESTADOS_POSTULANTE).map(([v, l]) => (
                <SelectItem key={v} value={v}>{l}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="nota-rrhh">Nota de RRHH</Label>
          <Textarea
            id="nota-rrhh"
            value={nota}
            maxLength={2000}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Ej.: Lo llamé el lunes, viene a entrevista el jueves."
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {ultimoCambio || <span />}
          <Button className="max-sm:h-10" onClick={guardar} disabled={cambiar.isPending || (!cambioEstado && !cambioNota)}>
            {cambiar.isPending && <Loader2 className="animate-spin" />}
            Guardar
          </Button>
        </div>
      </div>
    </section>
  );
}

const QUIEN: Record<MensajeCharla["de"], string> = { postulante: "", tomas: "Tomás", aba: "ABA" };

function Charla({ charla }: { charla: MensajeCharla[] }) {
  return (
    <section>
      <Titulo>La charla con Tomás</Titulo>
      {charla.length === 0 ? (
        <p className="text-[13.5px] text-muted-foreground">No hay mensajes para mostrar.</p>
      ) : (
        <div className="flex flex-col gap-1.5 rounded-lg bg-muted/40 p-3">
          {charla.map((m, i) => {
            const dia = fechaCorta(m.momento);
            const nuevoDia = i === 0 || fechaCorta(charla[i - 1].momento) !== dia;
            const propio = m.de !== "postulante";
            return (
              <div key={m.id} className="flex flex-col">
                {nuevoDia && <div className="my-1.5 text-center text-[11.5px] text-muted-foreground">{dia}</div>}
                <div
                  className={cn(
                    "max-w-[85%] rounded-xl px-3 py-2 text-[13.5px] shadow-xs",
                    propio ? "self-end bg-primary/10" : "self-start border bg-card",
                  )}
                >
                  {propio && <div className="mb-0.5 text-[11px] font-semibold text-muted-foreground">{QUIEN[m.de]}</div>}
                  {m.archivo && <Archivo archivo={m.archivo} />}
                  {m.texto && <p className="whitespace-pre-wrap break-words">{m.texto}</p>}
                  <div className="mt-0.5 text-right text-[10.5px] text-muted-foreground tabular-nums">{hora(m.momento)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Archivo({ archivo }: { archivo: NonNullable<MensajeCharla["archivo"]> }) {
  const mime = archivo.mime ?? "";
  if (mime.startsWith("image/")) {
    return (
      <a href={archivo.url} target="_blank" rel="noreferrer" className="mb-1 block" title="Ver en grande">
        {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada de Storage que vence */}
        <img src={archivo.url} alt={archivo.nombre} className="max-h-48 rounded-lg object-contain" />
      </a>
    );
  }
  if (mime.startsWith("audio/")) {
    return <audio controls preload="none" src={archivo.url} className="mb-1 h-9 w-56 max-w-full" />;
  }
  const esPdf = mime === "application/pdf" || archivo.nombre.toLowerCase().endsWith(".pdf");
  return (
    <a
      href={archivo.url}
      target="_blank"
      rel="noreferrer"
      className="mb-1 inline-flex items-center gap-1.5 font-medium text-primary underline-offset-4 hover:underline"
    >
      {esPdf ? <FileText className="size-4" /> : <Paperclip className="size-4" />}
      {esPdf ? "Ver PDF" : `Ver ${archivo.nombre}`}
    </a>
  );
}
