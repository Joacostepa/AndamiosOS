"use client";

import { useEffect, useState } from "react";
import { AlarmClock, CalendarClock, Gem, Globe, Mail } from "lucide-react";
import { cn } from "@/lib/utils";
import { conTarjetaAtrasada, inicioCercano, pastilla, type CharlaListada, type Tono } from "@/lib/clientes/vista";
import { textoVentana, ventana } from "@/lib/clientes/ventana";

// Las pastillas de la bandeja (docs/sofia/crm-propuesta.md §7): el estado de la charla y
// lo que le queda a la ventana de 24 h.

const TONOS: Record<Tono | "suave" | "gama", string> = {
  gris: "bg-muted text-muted-foreground",
  ambar: "bg-hd-ambar-bg text-hd-ambar",
  coral: "bg-hd-boton/15 text-hd-boton",
  rojo: "bg-hd-rojo-bg text-hd-rojo",
  suave: "border border-border text-muted-foreground",
  gama: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

export function Pastilla({ tono, children, className }: { tono: Tono | "suave" | "gama"; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 max-w-full shrink-0 items-center gap-1 truncate rounded-full px-2 text-[12px] font-medium whitespace-nowrap", TONOS[tono], className)}>
      {children}
    </span>
  );
}

export function PastillaEstado({ charla, yo, className }: { charla: Pick<CharlaListada, "estado" | "motivo" | "asistente">; yo: string; className?: string }) {
  const p = pastilla(charla, yo);
  return <Pastilla tono={p.tono} className={className}>{p.texto}</Pastilla>;
}

/** Una tarjeta lleva 24 h o más sin OK (decisión 6 de JS, 10/12): «Atrasada», en rojo. */
export function PastillaAtrasada({ charla, ahora }: { charla: Pick<CharlaListada, "estado" | "okDesde">; ahora: number }) {
  if (!conTarjetaAtrasada(charla, ahora)) return null;
  return (
    <Pastilla tono="rojo" className="font-semibold">
      <AlarmClock className="size-3" aria-hidden /> Atrasada
    </Pastilla>
  );
}

/** Pidió multidireccional: cliente de gama alta (lo marca el código). */
export function PastillaGamaAlta({ segmento }: { segmento: CharlaListada["segmento"] }) {
  if (segmento !== "gama_alta") return null;
  return (
    <Pastilla tono="gama" className="font-semibold">
      <Gem className="size-3" aria-hidden /> Gama alta
    </Pastilla>
  );
}

/** Empezó por una consulta por mail o por el formulario de la web (JS, 08/12). */
export function PastillaCanal({ canal }: { canal: CharlaListada["canal"] }) {
  if (!canal) return null;
  return (
    <Pastilla tono="suave">
      {canal === "web" ? <Globe className="size-3" aria-hidden /> : <Mail className="size-3" aria-hidden />} {canal === "web" ? "Web" : "Mail"}
    </Pastilla>
  );
}

/** Arrancan pronto (JS, 02/12): la urgencia del presupuesto. Sólo si es esta semana o este mes. */
export function PastillaInicio({ inicio, ahora }: { inicio: CharlaListada["inicio"]; ahora: number }) {
  const cerca = inicioCercano(inicio, ahora);
  if (!cerca) return null;
  return (
    <Pastilla tono={cerca === "esta_semana" ? "rojo" : "ambar"} className="font-semibold">
      <CalendarClock className="size-3" aria-hidden /> {cerca === "esta_semana" ? "Arranca pronto" : "Arranca este mes"}
    </Pastilla>
  );
}

/** «ahora» que se mueve solo (la ventana baja aunque no llegue nada nuevo). */
export function useAhora(cadaMs = 30_000): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), cadaMs);
    return () => clearInterval(t);
  }, [cadaMs]);
  return ahora;
}

export function PastillaVentana({ ultimoEntranteAt, ahora, corta }: { ultimoEntranteAt: string | null; ahora: number; corta?: boolean }) {
  const v = ventana(ultimoEntranteAt, ahora);
  if (v.sinMensajes) return null;
  if (!v.abierta) return <Pastilla tono={corta ? "suave" : "rojo"}>{corta ? "24 h vencida" : textoVentana(ultimoEntranteAt, ahora)}</Pastilla>;
  const min = Math.max(1, Math.floor(v.restanteMs / 60_000));
  const corto = min < 60 ? `quedan ${min} min` : `quedan ${Math.floor(min / 60)} h`;
  return (
    <Pastilla tono={v.porVencer ? "ambar" : "suave"} className="tabular-nums">
      {corta ? corto : textoVentana(ultimoEntranteAt, ahora)}
    </Pastilla>
  );
}
