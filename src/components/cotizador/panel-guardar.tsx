"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, Check, ExternalLink, FileText, Info, Loader2, MessageCircle, RefreshCw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TarjetaMandar } from "@/components/asistente/tarjetas";
import type { PdfVista } from "@/lib/asistente/eventos";
import { noSalio, type PasoPanel } from "@/lib/cotizador-rapido/guardar";
import { cn } from "@/lib/utils";

// «Guardar y mandar con Tomás» en el panel Resumen (rediseño de Comercial, etapa 2; decisión 15
// de JS, 10/12). Sin ventanas encima: lo que se va a crear queda a la vista arriba del botón y
// el resultado de cada paso aparece en el mismo lugar (guardando, quedó como S0, mandando, salió,
// o el error con «Reintentar»). Un clic afuera no descarta nada. Los textos y las reglas están en
// src/lib/cotizador-rapido/guardar.ts.

export type AccionesPanel = {
  onGuardar: (mandar: boolean) => void;
  onMandar: () => void;
  onReintentar: () => void;
  onCharla: ((id: string) => void) | null;
  onOtro: () => void;
  onFaltan: () => void;
};

export type DatosPanel = {
  paso: PasoPanel;
  /** «Se crea en Odoo · cliente nuevo … · 3 renglones · base … + IVA». */
  seCrea: string;
  /** «Sale por la charla de Marcela…». */
  destino: string;
  /** El nombre de pila para «Mandar con Tomás a Marcela», si hay. */
  nombre: string | null;
  principal: string;
  secundario: string;
  faltan: number;
  total: string;
  odooUrl: string | null;
  /** El PDF final y el texto para mandarlo desde el WhatsApp propio, si se guardó en esta pantalla. */
  final: { pdf: PdfVista | null; whatsapp: string | null } | null;
  telefono: string | null;
  contacto: string | null;
  /** El asistente está trabajando: no se guarda hasta que termine. */
  bloqueado: boolean;
};

const Caja = ({ tono, children }: { tono: "gris" | "ok" | "rojo"; children: ReactNode }) => (
  <div
    role="status"
    className={cn(
      "flex flex-col gap-2 rounded-lg border px-3 py-2.5 text-[14px]",
      tono === "gris" && "border-border bg-muted/40",
      tono === "ok" && "border-emerald-600/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100",
      tono === "rojo" && "border-destructive/50 bg-destructive/5",
    )}
  >
    {children}
  </div>
);

/** Los secundarios de un presupuesto ya guardado: desde mi WhatsApp, el PDF y Odoo. */
function Secundarias({ d, a, otro }: { d: DatosPanel; a: AccionesPanel; otro?: boolean }) {
  const [propio, setPropio] = useState(false);
  const mandarPropio = !!(d.final?.pdf && d.final.whatsapp);
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {mandarPropio && (
          <Button variant="outline" className="h-10 gap-1.5 text-[13px]" onClick={() => setPropio((x) => !x)} aria-expanded={propio}>
            <MessageCircle className="size-3.5" /> Desde mi WhatsApp
          </Button>
        )}
        {d.final?.pdf && (
          <Button variant="outline" className="h-10 gap-1.5 text-[13px]" nativeButton={false} render={<a href={d.final.pdf.url} target="_blank" rel="noreferrer" />}>
            <FileText className="size-3.5" /> Ver PDF
          </Button>
        )}
        {d.odooUrl && (
          <Button variant="outline" className="h-10 gap-1.5 text-[13px]" nativeButton={false} render={<a href={d.odooUrl} target="_blank" rel="noreferrer" />}>
            <ExternalLink className="size-3.5" /> Ver en Odoo
          </Button>
        )}
        {otro && (
          <Button variant="ghost" className="h-10 text-[13px]" onClick={a.onOtro}>Cotizar otro</Button>
        )}
      </div>
      {propio && mandarPropio && <TarjetaMandar pdf={d.final!.pdf!} texto={d.final!.whatsapp!} telefono={d.telefono} nombre={d.contacto} />}
    </>
  );
}

/** El pie del panel Resumen, en cada paso. */
export function PanelGuardar({ d, a }: { d: DatosPanel; a: AccionesPanel }) {
  const p = d.paso;
  switch (p.paso) {
    case "listo":
      if (d.faltan) {
        return (
          <Button variant="secondary" className="h-12 w-full text-[16px]" onClick={a.onFaltan}>{d.principal}</Button>
        );
      }
      return (
        <div className="flex flex-col gap-2">
          <p className="flex gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[13px] leading-snug"><Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /> {d.seCrea}</p>
          <Button className="h-12 w-full gap-2 bg-hd-boton text-[16px] text-white hover:bg-hd-boton-hover" onClick={() => a.onGuardar(true)} disabled={d.bloqueado}>
            <Send className="size-4" /> {d.principal}
          </Button>
          <Button variant="outline" className="h-11 w-full text-[15px]" onClick={() => a.onGuardar(false)} disabled={d.bloqueado}>{d.secundario}</Button>
          <p className="text-[12.5px] text-muted-foreground">{d.destino}</p>
        </div>
      );
    case "guardando":
      return (
        <Caja tono="gris">
          <span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> {p.mandar ? "Guardando en Odoo y preparando el envío…" : "Guardando en Odoo…"}</span>
        </Caja>
      );
    case "error":
      return (
        <Caja tono="rojo">
          <span className="flex items-start gap-2 font-semibold text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {p.mensaje}</span>
          {p.detalle && <span className="text-[13px]">{p.detalle}</span>}
          <div>
            <Button variant="outline" className="h-10 gap-1.5 border-destructive/50 text-destructive" onClick={a.onReintentar}><RefreshCw className="size-3.5" /> Reintentar</Button>
          </div>
        </Caja>
      );
    case "guardado":
      return (
        <Caja tono="ok">
          <span className="flex items-center gap-2"><Check className="size-4 shrink-0" /> Quedó como <b>{p.numero ?? "presupuesto en Odoo"}</b> · <b className="font-mono tabular-nums">{d.total}</b></span>
          <Button className="h-auto min-h-11 w-full gap-2 bg-hd-boton py-2 text-[15px] whitespace-normal text-white hover:bg-hd-boton-hover" onClick={a.onMandar} disabled={d.bloqueado}>
            <Send className="size-4 shrink-0" /> Mandar con Tomás{d.nombre ? ` a ${d.nombre}` : ""}
          </Button>
          <span className="text-[12.5px] text-muted-foreground">{d.destino}</span>
          <Secundarias d={d} a={a} otro />
        </Caja>
      );
    case "mandando":
      return (
        <Caja tono="gris">
          <span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> {p.numero ? `Quedó como ${p.numero}. ` : ""}Mandando con Tomás…</span>
        </Caja>
      );
    case "no_salio": {
      const ns = noSalio(p.mensaje);
      return (
        <Caja tono="rojo">
          <span className="flex items-center gap-2"><Check className="size-4 shrink-0 text-emerald-600" /> Quedó como <b>{p.numero ?? "presupuesto en Odoo"}</b></span>
          <span className="flex items-start gap-2 font-semibold text-destructive"><AlertTriangle className="mt-0.5 size-4 shrink-0" /> {ns.titulo}</span>
          <span className="text-[13px]">{ns.detalle}</span>
          <div>
            <Button variant="outline" className="h-10 gap-1.5" onClick={a.onMandar}><RefreshCw className="size-3.5" /> Reintentar el envío</Button>
          </div>
          <Secundarias d={d} a={a} />
        </Caja>
      );
    }
    case "enviado":
      return (
        <Caja tono="ok">
          <span className="flex items-center gap-2 font-semibold"><Check className="size-4 shrink-0" /> {p.numero ?? "La propuesta"} salió por WhatsApp</span>
          {p.detalle && <span className="text-[13px]">{p.detalle}</span>}
          <div className="flex flex-wrap gap-2">
            {p.charlaId && a.onCharla && (
              <Button className="h-10 gap-1.5" onClick={() => a.onCharla!(p.charlaId!)}><MessageCircle className="size-3.5" /> Ver la charla</Button>
            )}
            <Button variant="outline" className="h-10" onClick={a.onOtro}>Cotizar otro</Button>
          </div>
        </Caja>
      );
  }
}

/** La barra de abajo en el celular: el paso en un renglón y la acción que corresponde. */
export function PieGuardar({ d, a }: { d: DatosPanel; a: AccionesPanel }) {
  const p = d.paso;
  const boton = "h-12 w-full text-[15px]";
  switch (p.paso) {
    case "listo":
      if (d.faltan) return <Button variant="secondary" className={boton} onClick={a.onFaltan}>{d.principal}</Button>;
      return (
        <div className="flex flex-col items-stretch gap-0.5">
          <Button className={cn(boton, "gap-2 bg-hd-boton text-white hover:bg-hd-boton-hover")} onClick={() => a.onGuardar(true)} disabled={d.bloqueado}><Send className="size-4" /> Guardar y mandar</Button>
          <button type="button" className="min-h-8 text-[13px] text-muted-foreground underline underline-offset-2" onClick={() => a.onGuardar(false)} disabled={d.bloqueado}>Sólo guardar</button>
        </div>
      );
    case "guardando":
    case "mandando":
      return <Button className={boton} disabled><Loader2 className="animate-spin" /> {p.paso === "guardando" ? "Guardando…" : "Mandando…"}</Button>;
    case "error":
      return <Button variant="outline" className={cn(boton, "gap-1.5 border-destructive/50 text-destructive")} onClick={a.onReintentar}><RefreshCw className="size-4" /> Reintentar</Button>;
    case "guardado":
      return <Button className={cn(boton, "gap-2 bg-hd-boton text-white hover:bg-hd-boton-hover")} onClick={a.onMandar} disabled={d.bloqueado}><Send className="size-4" /> Mandar con Tomás</Button>;
    case "no_salio":
      return <Button variant="outline" className={cn(boton, "gap-1.5")} onClick={a.onMandar}><RefreshCw className="size-4" /> Reintentar el envío</Button>;
    case "enviado":
      return p.charlaId && a.onCharla
        ? <Button className={cn(boton, "gap-2")} onClick={() => a.onCharla!(p.charlaId!)}><Check className="size-4" /> Salió · Ver la charla</Button>
        : <Button variant="outline" className={cn(boton, "gap-2")} onClick={a.onOtro}><Check className="size-4" /> Salió · Cotizar otro</Button>;
  }
}

/** El renglón de estado arriba del total en el celular (lo que no entra en el botón). */
export function EstadoCorto({ paso }: { paso: PasoPanel }) {
  const t =
    paso.paso === "error" ? paso.mensaje
    : paso.paso === "guardado" ? `Quedó como ${paso.numero ?? "presupuesto en Odoo"}`
    : paso.paso === "no_salio" ? `${paso.numero ?? "Guardado"}: ${noSalio(paso.mensaje).titulo.replace(/^./, (c) => c.toLowerCase())}`
    : paso.paso === "enviado" ? `${paso.numero ?? "La propuesta"} salió por WhatsApp`
    : null;
  if (!t) return null;
  const rojo = paso.paso === "error" || paso.paso === "no_salio";
  return <p className={cn("truncate text-[12.5px] font-medium", rojo ? "text-destructive" : "text-emerald-700 dark:text-emerald-300")}>{t}</p>;
}
