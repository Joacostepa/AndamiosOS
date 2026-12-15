"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { format, isToday, isYesterday, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { AlarmClock, AlertTriangle, Check, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, FileText, Hand, Info, Loader2, Pencil, RotateCw, Send, Trash2, UserCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { avisoVentana } from "@/lib/clientes/ventana";
import type { Sigue } from "@/lib/clientes/aprobacion";
import {
  MOTIVO_OTRO, MOTIVO_VISTA_PREVIA, MOTIVOS_RAPIDOS, bloqueosDe, cantidadesDeAlquiler, correccionDeCantidades, correccionDeMetros, escribioDespues, estaAtrasada,
  leerNumero, loQueTenesQueMirar, motivoCorreccion, resumenTarjeta, tarjetasDeLaBarra, ultimoDelCliente, ventanaCorta, type MensajeCliente,
} from "@/lib/clientes/barra-aprobacion";
import type { CharlaListada, ItemHilo } from "@/lib/clientes/vista";
import type { CorreccionAlquilerPedida, CorreccionPedida, ResultadoDecision, TarjetaAprobacion, TarjetasCharla, VistaCorreccion } from "@/lib/clientes/vista-aprobacion";
import { urlPdfVistaPrevia, useAprobaciones, useDecidir, useVistaCorreccion, useVistaCorreccionAlquiler, type PedidoTarjeta } from "@/hooks/use-clientes-whatsapp";
import { Pastilla, PastillaGamaAlta } from "./pastillas";
import { AbrirEnCotizador } from "./franja-presupuesto";

// La barra de decisión de la charla (rediseño de Comercial, etapas 3 y 3b; JS, 10/12; la maqueta
// docs/comercial/rediseno/maqueta.html, pantalla E). Lo que Tomás deja esperando el OK de una
// persona ya no va en el medio del hilo: la charla termina en el último mensaje del cliente, como
// en WhatsApp, y la tarjeta queda en una barra fija arriba de la caja de respuesta (en el celular,
// un solo renglón). «Ver detalle» abre el panel al costado (en la compu grande, al lado de la
// charla; en el celular, una hoja desde abajo), con lo último que dijo el cliente arriba y «Lo que
// tenés que mirar» (sólo lo que está en contra). Lo demás queda plegado en «Más datos».
//
//   · Cotización de la bandeja fácil: Aprobar y mandar / Corregir / Abrir en el cotizador / No
//     mandar, lo hago yo. Corregir es en el lugar del número (los metros), con motivos rápidos; el
//     precio por m.l., la concertina, la gestoría y el texto, en el detalle.
//   · Alquiler simple: lo mismo; se corrigen en el lugar los módulos, las torres y los días; el
//     total, la fecha y el texto, en el detalle.
//   · Visita técnica (rutina, en neutro): Confirmar / Elegir otra.
//   · Texto bloqueado por el filtro: Editar y mandar / Descartar.
//   · Pedido sin precio: Abrir en el cotizador / No mandar, lo hago yo.
//
// Si el cliente escribió después de que Tomás armó la tarjeta, la barra lo dice en rojo y
// «Corregir» pasa a ser lo principal («Aprobar igual», secundario). A las 24 h sin OK la tarjeta
// pasa a «Atrasada» (no se vence sola). Quién sigue después es una regla fija, cambiable en el
// detalle. Los resultados quedan en un renglón hasta que se lee, no en un aviso que se va.
//
// Todo lo decide el servidor, una sola vez (aprobar.ts): el candado, el recálculo al aprobar (si
// cambió el monto no sale) y la ventana de 24 h no cambiaron.

const pesos = (n: number) => `$ ${Math.round(n).toLocaleString("es-AR")}`;
const ml = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });

function cuando(iso: string) {
  const d = parseISO(iso);
  const hora = format(d, "HH:mm");
  if (isToday(d)) return `hoy ${hora}`;
  if (isYesterday(d)) return `ayer ${hora}`;
  return `${format(d, "EEEE d/MM", { locale: es })} ${hora}`;
}

// ── Dónde va el detalle: al costado (compu grande) o en una hoja ───────────────────────

export type ModoPanel = "costado" | "derecha" | "abajo";

function useMedia(q: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(q);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(q).matches,
    () => false,
  );
}

/** ≥ 1280 px: el panel al lado de la charla; ≥ 640 px: una hoja a la derecha; en el celular, desde abajo. */
export function useModoPanel(): ModoPanel {
  const grande = useMedia("(min-width: 1280px)");
  const mediana = useMedia("(min-width: 640px)");
  return grande ? "costado" : mediana ? "derecha" : "abajo";
}

type Lugar = { modo: ModoPanel; abierto: boolean; abrir: () => void; cerrar: () => void; destino: HTMLElement | null };
const LugarCtx = createContext<Lugar>({ modo: "abajo", abierto: false, abrir: () => {}, cerrar: () => {}, destino: null });

// ── El resultado, en un renglón que queda ──────────────────────────────────────────────

type Resultado = { tono: "verde" | "ambar" | "gris"; texto: string };

function Confirmacion({ r, onListo }: { r: Resultado; onListo: () => void }) {
  const t = { verde: "bg-hd-verde/10 text-hd-verde", ambar: "bg-hd-ambar-bg text-hd-ambar", gris: "bg-muted/60 text-muted-foreground" }[r.tono];
  return (
    <div role="status" className={cn("flex items-start gap-2 border-t border-border px-3 py-2 text-[13.5px]", t)}>
      {r.tono === "verde" ? <Check className="mt-0.5 size-4 shrink-0" /> : <Info className="mt-0.5 size-4 shrink-0" />}
      <span className="min-w-0 flex-1 text-foreground/90">{r.texto}</span>
      <Button variant="ghost" className="-my-1 h-8 px-2 text-[13px]" onClick={onListo}>Listo</Button>
    </div>
  );
}

// ── La barra ───────────────────────────────────────────────────────────────────────────

type Props = {
  t: TarjetaAprobacion;
  charla: CharlaListada;
  items: ItemHilo[];
  ahora: number;
  puedeEditar: boolean;
  datos: TarjetasCharla;
  paginador: ReactNode;
  onResultado: (r: Resultado | null) => void;
};

/**
 * La barra fija arriba de la caja de respuesta, con las tarjetas de la charla de a una («2 esperan
 * tu OK ‹ 1/2 ›»). `detalle`/`onDetalle`: el panel abierto (lo guarda la página, que pone el lugar
 * del costado en `panelEl`).
 */
export function BarraDecision({ charla, items, ahora, puedeEditar, detalle, onDetalle, panelEl }: {
  charla: CharlaListada;
  items: ItemHilo[];
  ahora: number;
  puedeEditar: boolean;
  detalle: boolean;
  onDetalle: (abierto: boolean) => void;
  panelEl: HTMLElement | null;
}) {
  const q = useAprobaciones(charla.id);
  const modo = useModoPanel();
  const tarjetas = useMemo(() => tarjetasDeLaBarra(q.data?.tarjetas ?? []), [q.data]);
  const [idx, setIdx] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const i = Math.min(idx, Math.max(0, tarjetas.length - 1));
  const t = tarjetas[i];
  const hay = !!t;
  // Sin tarjeta, el panel se cierra solo (la página saca el costado).
  useEffect(() => {
    if (!hay && detalle) onDetalle(false);
  }, [hay, detalle, onDetalle]);

  if (!t && !resultado) return null;
  const lugar: Lugar = { modo, abierto: detalle && hay, abrir: () => onDetalle(true), cerrar: () => onDetalle(false), destino: panelEl };
  const paginador = tarjetas.length > 1 && (
    <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold">
      {tarjetas.length} esperan tu OK
      <Button variant="ghost" className="size-8 p-0" aria-label="La anterior" onClick={() => setIdx((i - 1 + tarjetas.length) % tarjetas.length)}><ChevronLeft /></Button>
      <span className="tabular-nums">{i + 1}/{tarjetas.length}</span>
      <Button variant="ghost" className="size-8 p-0" aria-label="La siguiente" onClick={() => setIdx((i + 1) % tarjetas.length)}><ChevronRight /></Button>
      <span className="text-muted-foreground">·</span>
    </span>
  );
  return (
    <LugarCtx.Provider value={lugar}>
      <div className="shrink-0" id="tarjetas">
        {resultado && <Confirmacion r={resultado} onListo={() => setResultado(null)} />}
        {/* En el celular el renglón no tiene lugar para pasar de una a otra: va arriba. */}
        {paginador && <div className="flex items-center border-t border-border bg-muted/40 px-3 text-[13px] sm:hidden">{paginador}</div>}
        {t && q.data && (
          <Decision key={t.id} t={t} charla={charla} items={items} ahora={ahora} puedeEditar={puedeEditar} datos={q.data} paginador={paginador} onResultado={setResultado} />
        )}
      </div>
    </LugarCtx.Provider>
  );
}

function Decision(p: Props) {
  if (p.t.precio) return <DecisionPrecio {...p} />;
  if (p.t.tecnico) return <DecisionTecnico {...p} />;
  if (p.t.bloqueado) return <DecisionBloqueado {...p} />;
  if (p.t.carril === "alquiler") return <DecisionAlquiler {...p} />;
  return <DecisionSimple {...p} />;
}

// ── Piezas comunes ─────────────────────────────────────────────────────────────────────

type Tono = "ambar" | "rojo" | "neutro" | "gris";

const TONO_BARRA: Record<Tono, string> = {
  ambar: "border-hd-ambar/50 bg-hd-ambar-bg/70",
  rojo: "border-hd-rojo/50 bg-hd-rojo-bg",
  neutro: "border-border bg-muted/50",
  gris: "border-border bg-muted/30 text-muted-foreground",
};

function Barra({ tono, children, etiqueta }: { tono: Tono; children: ReactNode; etiqueta: string }) {
  return (
    <section aria-label={etiqueta} className={cn("flex flex-col gap-1.5 border-t-2 px-3 py-2 text-[13.5px]", TONO_BARRA[tono])}>
      {children}
    </section>
  );
}

/** La fila de la compu: el resumen a la izquierda y las acciones a la derecha. */
function Fila({ resumen, acciones }: { resumen: ReactNode; acciones?: ReactNode }) {
  return (
    <div className="hidden flex-wrap items-center gap-x-3 gap-y-1.5 sm:flex">
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1">{resumen}</span>
      {acciones && <span className="flex shrink-0 flex-wrap items-center gap-1.5">{acciones}</span>}
    </div>
  );
}

/** El renglón del celular: tocarlo abre la hoja con todo lo demás. */
function Renglon({ texto, accion }: { texto: ReactNode; accion?: ReactNode }) {
  const l = useContext(LugarCtx);
  return (
    <div className="flex items-center gap-2 sm:hidden">
      <button type="button" onClick={l.abrir} className="flex min-h-10 min-w-0 flex-1 items-center gap-1 truncate text-left">{texto}</button>
      {accion}
      <Button variant="ghost" className="size-10 shrink-0 p-0" aria-label="Ver el detalle" onClick={l.abrir}><ChevronUp className="size-5" /></Button>
    </div>
  );
}

function LineaRoja({ children }: { children: ReactNode }) {
  return <p className="flex items-start gap-1.5 font-medium text-hd-rojo" role="alert"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span className="min-w-0">{children}</span></p>;
}

function VerDetalle() {
  const l = useContext(LugarCtx);
  return <button type="button" onClick={l.abrir} className="h-10 px-1 text-[13.5px] text-hd-boton underline-offset-2 hover:underline">Ver detalle</button>;
}

const B = {
  pri: "h-10 bg-hd-boton text-white hover:bg-hd-boton-hover",
  sec: "h-10",
};

function PastillaAtrasadaT({ si }: { si: boolean }) {
  if (!si) return null;
  return <Pastilla tono="rojo" className="font-semibold"><AlarmClock className="size-3" aria-hidden /> Atrasada</Pastilla>;
}

/** El panel de detalle: al costado (por portal) o en una hoja. `pie`: las acciones, siempre a la vista. */
function Ubicar({ titulo, barra, panel, pie }: { titulo: string; barra: ReactNode; panel: ReactNode; pie?: ReactNode }) {
  const l = useContext(LugarCtx);
  const cuerpo = (hoja: boolean) => (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3 pr-12">
        {hoja ? <SheetTitle className="min-w-0 flex-1 truncate text-[15px] font-semibold">{titulo}</SheetTitle> : <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{titulo}</h2>}
        {!hoja && (
          <Button variant="ghost" className="absolute top-2 right-2 size-10 p-0" aria-label="Cerrar el detalle" onClick={l.cerrar}><X /></Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <div className="flex flex-col gap-4 text-[14px]">{panel}</div>
      </div>
      {pie && <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{pie}</div>}
    </div>
  );
  return (
    <>
      {barra}
      {l.abierto && l.modo === "costado" && l.destino && createPortal(<div className="relative flex h-full flex-col">{cuerpo(false)}</div>, l.destino)}
      {l.modo !== "costado" && (
        <Sheet open={l.abierto} onOpenChange={(o) => { if (!o) l.cerrar(); }}>
          <SheetContent side={l.modo === "abajo" ? "bottom" : "right"} className={cn("gap-0 p-0", l.modo === "abajo" ? "max-h-[90dvh] rounded-t-2xl" : "w-full sm:max-w-md")}>
            {cuerpo(true)}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

function Seccion({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">{titulo}</h3>
      {children}
    </div>
  );
}

function Burbuja({ texto }: { texto: string }) {
  return <div className="max-w-full rounded-xl rounded-tl-sm bg-background px-3 py-2 text-[14px] leading-relaxed whitespace-pre-wrap shadow-sm">{texto}</div>;
}

function Aviso({ tono, children, className }: { tono: "ambar" | "rojo" | "neutro"; children: ReactNode; className?: string }) {
  const t = { ambar: "border-hd-ambar/40 bg-hd-ambar-bg text-hd-ambar", rojo: "border-hd-rojo/40 bg-hd-rojo-bg text-hd-rojo", neutro: "border-border bg-muted/50 text-muted-foreground" }[tono];
  return <div className={cn("rounded-lg border px-3 py-2 text-[13.5px] leading-snug", t, className)}>{children}</div>;
}

/** «Lo último que dijo Marcela», con la hora; en rojo si escribió después de la tarjeta. */
function UltimoDelCliente({ pila, u, despues }: { pila: string; u: MensajeCliente | null; despues: boolean }) {
  if (!u) return null;
  return (
    <Seccion titulo={despues ? `${pila} escribió después de la tarjeta` : `Lo último que dijo ${pila}`}>
      <div className={cn("rounded-lg border px-3 py-2", despues ? "border-hd-rojo/50 bg-hd-rojo-bg" : "border-border bg-card")}>
        <p className="whitespace-pre-wrap">«{u.texto}»</p>
        <p className="mt-0.5 text-[12px] text-muted-foreground">{cuando(u.momento)}</p>
      </div>
    </Seccion>
  );
}

function Mirar({ cosas }: { cosas: string[] }) {
  return (
    <Seccion titulo="Lo que tenés que mirar">
      {cosas.length ? (
        <ul className="flex flex-col gap-1">
          {cosas.map((m) => <li key={m} className="flex gap-1.5 text-hd-ambar"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span className="text-foreground">{m}</span></li>)}
        </ul>
      ) : (
        <p className="text-muted-foreground">Nada en contra.</p>
      )}
    </Seccion>
  );
}

function Total({ neto, antes, sub }: { neto: number | null; antes?: number | null; sub?: ReactNode }) {
  return (
    <Seccion titulo="Total">
      <p className="text-[24px] leading-tight font-semibold tabular-nums">{neto !== null ? <>{pesos(neto)} <small className="text-[14px] font-normal text-muted-foreground">+ IVA</small></> : "—"}</p>
      {antes != null && neto !== null && antes !== neto && <p className="text-[12.5px] text-muted-foreground tabular-nums">antes <s>{pesos(antes)}</s></p>}
      {sub && <p className="text-[12.5px] text-muted-foreground tabular-nums">{sub}</p>}
    </Seccion>
  );
}

/** «Después de aprobar: …» con «Cambiar» (la regla fija, decisión 7). */
function QuienSigue({ t, valor, onCambio, puedeEditar }: { t: TarjetaAprobacion; valor: Sigue; onCambio: (s: Sigue) => void; puedeEditar: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const o = t.sigue?.opciones ?? [];
  const actual = o.find((x) => x.valor === valor);
  if (!actual) return null;
  return (
    <div className="text-[13px] text-muted-foreground">
      <span>Después de aprobar: {actual.detalle}</span>{" "}
      {puedeEditar && o.length > 1 && (
        <button type="button" className="text-hd-boton underline-offset-2 hover:underline" onClick={() => setAbierto((x) => !x)}>{abierto ? "Listo" : "Cambiar"}</button>
      )}
      {abierto && (
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Quién sigue después">
          {o.map((x) => (
            <button key={x.valor} type="button" role="radio" aria-checked={valor === x.valor} onClick={() => onCambio(x.valor)}
              className={cn("h-9 rounded-full border px-3 text-[13px]", valor === x.valor ? "border-hd-boton bg-hd-boton/10 text-hd-boton" : "border-border text-foreground")}>
              {x.texto}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Los motivos rápidos al corregir (decisión 8): tres fijos y «Otro: …». */
function Motivos({ elegido, otro, onElegir, onOtro }: { elegido: string | null; otro: string; onElegir: (m: string) => void; onOtro: (s: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Por qué cambia">
      <span className="text-[13px] text-muted-foreground">Por qué?</span>
      {[...MOTIVOS_RAPIDOS, MOTIVO_OTRO].map((m) => (
        <button key={m} type="button" role="radio" aria-checked={elegido === m} onClick={() => onElegir(m)}
          className={cn("h-9 rounded-full border px-3 text-[13px]", elegido === m ? "border-hd-boton bg-hd-boton/10 text-hd-boton" : "border-border bg-background")}>
          {m === MOTIVO_OTRO ? "Otro: …" : m}
        </button>
      ))}
      {elegido === MOTIVO_OTRO && (
        <input autoFocus value={otro} onChange={(e) => onOtro(e.target.value)} maxLength={200} placeholder="Contá en dos palabras" aria-label="El motivo"
          className="h-9 min-w-40 flex-1 rounded-md border border-input bg-background px-2.5 text-[16px] sm:text-[14px]" />
      )}
    </div>
  );
}

function useMotivo() {
  const [elegido, setElegido] = useState<string | null>(null);
  const [otro, setOtro] = useState("");
  return { elegido, otro, setElegido, setOtro, motivo: motivoCorreccion(elegido, otro), reset: () => { setElegido(null); setOtro(""); } };
}

/** Un número que se corrige en el lugar (los metros, los módulos, los días). */
function NumeroEnLugar({ valor, onCambio, etiqueta, ancho = "w-16", decimal }: { valor: string; onCambio: (v: string) => void; etiqueta: string; ancho?: string; decimal?: boolean }) {
  return (
    <input value={valor} onChange={(e) => onCambio(e.target.value)} inputMode={decimal ? "decimal" : "numeric"} aria-label={etiqueta}
      className={cn("h-9 rounded-md border border-hd-boton/60 bg-background px-2 text-center text-[16px] font-semibold tabular-nums sm:text-[14px]", ancho)} />
  );
}

/** «$ 1.380.000 → $ 1.265.000 + IVA», recalculando o con lo que no deja. */
function Recalculo({ antes, r, sinCambio }: { antes: number | null; r: { vista: VistaCorreccion | null; cargando: boolean; error: string | null }; sinCambio: boolean }) {
  if (sinCambio) return <span className="text-muted-foreground">{antes !== null ? <b className="tabular-nums">{pesos(antes)} + IVA</b> : null} · cambiá el número</span>;
  if (r.cargando) return <span className="inline-flex items-center gap-1 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> recalculando…</span>;
  if (r.error) return <span className="text-hd-rojo">{r.error}</span>;
  if (!r.vista) return null;
  return (
    <span className="tabular-nums">
      {r.vista.netoAntes !== r.vista.neto && <><s className="text-muted-foreground">{pesos(r.vista.netoAntes)}</s> → </>}
      <b>{pesos(r.vista.neto)} + IVA</b>
    </span>
  );
}

/**
 * Recalcula la corrección sola, un ratito después del último cambio (no guarda nada: es la vista
 * previa del servidor). Devuelve lo de la corrección actual; lo viejo no se muestra.
 */
function useRecalculo<C>(correccion: C | null, pedir: (c: C) => Promise<VistaCorreccion>) {
  const clave = correccion ? JSON.stringify(correccion) : "";
  const [r, setR] = useState<{ clave: string; v?: VistaCorreccion; error?: string } | null>(null);
  const pedirRef = useRef(pedir);
  useEffect(() => {
    pedirRef.current = pedir;
  });
  useEffect(() => {
    if (!clave) return;
    let vivo = true;
    const id = setTimeout(() => {
      pedirRef.current(JSON.parse(clave) as C).then(
        (v) => vivo && setR({ clave, v }),
        (e: Error) => vivo && setR({ clave, error: e.message }),
      );
    }, 450);
    return () => {
      vivo = false;
      clearTimeout(id);
    };
  }, [clave]);
  const actual = r && r.clave === clave ? r : null;
  return { vista: actual?.v ?? null, error: actual?.error ?? null, cargando: !!clave && !actual };
}

/**
 * Lo que manda cada botón. El error queda en la barra (no en un aviso que se va); lo que ya
 * decidió otro («Ya lo aprobó Sandra») y lo que salió, en el renglón de arriba. Si la ventana
 * entró en las últimas 2 h entre que se vio y se tocó, se manda igual: quien tocó ya decidió.
 */
function useAccion(charlaId: string, aprobacionId: string, onResultado: (r: Resultado | null) => void) {
  const decidir = useDecidir(charlaId);
  const [error, setError] = useState<string | null>(null);
  const correr = (pedido: PedidoTarjeta, exito: (r: Extract<ResultadoDecision, { ok: true }>) => Resultado) => {
    setError(null);
    onResultado(null);
    decidir.mutate(
      { aprobacionId, pedido },
      {
        onSuccess: (r) => onResultado(exito(r)),
        onError: (e) => {
          if (e.codigo === "ventana_por_vencer" && pedido.accion === "aprobar" && !pedido.confirmarVentana) return correr({ ...pedido, confirmarVentana: true }, exito);
          if (e.codigo === "ya_decidida") return onResultado({ tono: "gris", texto: e.message });
          if (e.codigo === "cambio_monto") return setError(`Cambió el monto: no se mandó nada. ${e.message}`);
          setError(e.message);
        },
      },
    );
  };
  return { correr, pendiente: decidir.isPending, error, limpiar: () => setError(null) };
}

const juntar = (...partes: (string | null | undefined | false)[]) => partes.filter(Boolean).join(" ");

function resultadoAprobado(que: string, r: Extract<ResultadoDecision, { ok: true }>): Resultado {
  if (r.estado === "falta_plantilla") return { tono: "ambar", texto: juntar(`${que} quedó en Odoo${r.venta ? ` (${r.venta})` : ""}, pero falta mandarla.`, r.avisos.join(" · ")) };
  return { tono: "verde", texto: juntar(`Salió ${que}${r.venta ? ` · ${r.venta}` : ""}.`, r.sigue, r.avisos.join(" · ")) };
}

// ── Lo que quedó a medio camino (guardando, falló, falta la plantilla) ─────────────────

function Intermedio({ t, charla, ahora, puedeEditar, onResultado, paginador, titulo, panel }: Props & { titulo: string; panel: ReactNode }) {
  const acc = useAccion(charla.id, t.id, onResultado);
  const abierta = avisoVentana(charla.ultimoEntranteAt, ahora).nivel !== "cerrada";
  const reintentar = () => acc.correr({ accion: "reintentar" }, (r) => resultadoAprobado(`la #${t.numero}`, r));
  let tono: Tono = "neutro";
  let texto: ReactNode;
  let accion: ReactNode = null;
  if (t.estado === "ejecutando" && !t.colgada) {
    texto = <span className="inline-flex items-center gap-1.5"><Loader2 className="size-4 animate-spin" /> {t.decididoPor ? `Aprobado por ${t.decididoPor}` : t.carril === "alquiler" ? "Sale solo, sin aprobación" : "Aprobado"}, guardando en Odoo y mandando…</span>;
  } else if (t.estado === "error" || t.colgada) {
    tono = "rojo";
    texto = <span className="text-hd-rojo"><b>No salió la #{t.numero}.</b> {t.colgada ? "Se cortó mientras se guardaba: revisá Odoo; reintentar no duplica la orden." : t.error ?? "Algo falló."} {t.odooVenta ? `Ya está en Odoo (${t.odooVenta.nombre}).` : "Al cliente no le llegó nada."}</span>;
    if (puedeEditar) accion = <Button variant="outline" className="h-10 border-hd-rojo/50 text-hd-rojo" onClick={reintentar} disabled={acc.pendiente}>{acc.pendiente ? <Loader2 className="animate-spin" /> : <RotateCw />} Reintentar</Button>;
  } else if (t.estado === "falta_plantilla") {
    tono = "ambar";
    const alquiler = t.carril === "alquiler";
    texto = (
      <span>
        <b>Aprobada por {t.decididoPor ?? "alguien"}, falta mandarla.</b> Está en Odoo{t.odooVenta ? ` (${t.odooVenta.nombre})` : ""}
        {abierta ? ". El cliente volvió a escribir: ya se puede mandar." : alquiler ? ". Sale cuando el cliente vuelva a escribir." : " y Meta no aceptó la plantilla: se puede volver a probar."}
      </span>
    );
    if (puedeEditar && (abierta || !alquiler)) {
      accion = <Button className={B.pri} onClick={reintentar} disabled={acc.pendiente}>{acc.pendiente ? <Loader2 className="animate-spin" /> : <Send />} {abierta ? "Mandar ahora" : "Mandar con la plantilla"}</Button>;
    }
  }
  const barra = (
    <Barra tono={tono} etiqueta={titulo}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5"><span className="hidden sm:contents">{paginador}</span>{texto}</span>
        <span className="flex shrink-0 items-center gap-1.5">{accion}<VerDetalle /></span>
      </div>
      {acc.error && <LineaRoja>{acc.error}</LineaRoja>}
    </Barra>
  );
  return <Ubicar titulo={titulo} barra={barra} panel={panel} pie={accion} />;
}

// ── Cotización de la bandeja fácil ─────────────────────────────────────────────────────

type ClasePrecio = "metros" | "precio" | "piezas" | "texto";
const CLASES_PRECIO: { id: ClasePrecio; etiqueta: string }[] = [
  { id: "metros", etiqueta: "Metros" },
  { id: "precio", etiqueta: "Precio por m.l." },
  { id: "piezas", etiqueta: "Concertina o gestoría" },
  { id: "texto", etiqueta: "Texto" },
];

function DecisionPrecio(props: Props) {
  const { t, charla, items, ahora, puedeEditar, datos, paginador, onResultado } = props;
  const p = t.precio!;
  const l = useContext(LugarCtx);
  const acc = useAccion(charla.id, t.id, onResultado);
  const vistaCorr = useVistaCorreccion(charla.id);
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [clase, setClase] = useState<ClasePrecio>("metros");
  const [metrosTxt, setMetrosTxt] = useState(p.metros !== null ? ml(p.metros) : "");
  const [precioMlTxt, setPrecioMlTxt] = useState("");
  const [piezas, setPiezas] = useState<Pick<CorreccionPedida, "concertina" | "gestoria">>({});
  const [texto, setTexto] = useState(p.mensaje);
  const mot = useMotivo();
  const [sigue, setSigue] = useState<Sigue>(t.sigue?.porDefecto ?? t.despuesPorDefecto);

  const pila = (charla.nombre ?? "").split(" ")[0] || "el cliente";
  const v = avisoVentana(charla.ultimoEntranteAt, ahora);
  const vc = ventanaCorta(charla.ultimoEntranteAt, ahora);
  const escribio = escribioDespues(items, t.creada);
  const atrasada = estaAtrasada(t, ahora);

  const corr: CorreccionPedida | null = !corrigiendo ? null
    : clase === "metros" ? correccionDeMetros(leerNumero(metrosTxt), p.metros, MOTIVO_VISTA_PREVIA)
    : clase === "precio" ? (() => { const n = leerNumero(precioMlTxt); return n && Math.round(n) !== p.precioMl ? { tipo: "precio" as const, motivo: MOTIVO_VISTA_PREVIA, precioMl: Math.round(n) } : null; })()
    : clase === "piezas" ? (piezas.concertina || piezas.gestoria ? { tipo: "piezas" as const, motivo: MOTIVO_VISTA_PREVIA, ...piezas } : null)
    : texto.trim() && texto.trim() !== p.mensaje.trim() ? { tipo: "texto" as const, motivo: MOTIVO_VISTA_PREVIA, texto: texto.trim() } : null;
  const re = useRecalculo(corr, (c) => vistaCorr.mutateAsync({ aprobacionId: t.id, correccion: c }));
  const vista = re.vista;
  // «Aprobar» (sin corrección) manda lo que armó Tomás: lo apagan los bloqueos de la tarjeta, no
  // los de la vista previa de una corrección a medio escribir.
  const bloqueos = bloqueosDe(t);
  const listaCorr = !!corr && !!vista && !!mot.motivo && vista.bloqueos.length === 0;

  const despuesDe = (r: Extract<ResultadoDecision, { ok: true }>) => resultadoAprobado(`la cotización #${t.numero}`, r);
  const aprobar = (conCorreccion: boolean) => {
    const correccion = conCorreccion && corr && vista && mot.motivo ? { ...corr, motivo: mot.motivo } : null;
    acc.correr({ accion: "aprobar", montoVisto: correccion ? vista!.neto : p.neto, correccion, confirmarVentana: v.nivel === "por_vencer", despues: sigue }, despuesDe);
  };
  const tomar = () => acc.correr({ accion: "tomar" }, (r) => ({ tono: "gris", texto: juntar(`No se mandó la cotización #${t.numero}.`, r.sigue) }));
  const empezar = (c: ClasePrecio = "metros") => {
    acc.limpiar();
    setClase(c);
    setCorrigiendo(true);
    if (l.modo === "abajo") l.abrir();
  };
  const cancelar = () => {
    setCorrigiendo(false);
    setMetrosTxt(p.metros !== null ? ml(p.metros) : "");
    setPrecioMlTxt("");
    setPiezas({});
    setTexto(p.mensaje);
    mot.reset();
  };

  const etiquetaAprobar = v.nivel === "cerrada" ? "Aprobar (sale con plantilla)" : v.nivel === "por_vencer" ? `Mandar ya · ${vc.texto}` : "Aprobar y mandar";
  const deshabilitado = !puedeEditar || acc.pendiente;
  const botonAprobar = (pri: boolean, igual = false) => (
    <Button className={pri ? B.pri : B.sec} variant={pri ? "default" : "outline"} onClick={() => aprobar(false)} disabled={deshabilitado || bloqueos.length > 0}>
      {acc.pendiente ? <Loader2 className="animate-spin" /> : v.nivel === "por_vencer" ? <Send /> : <Check />} {igual ? "Aprobar igual" : etiquetaAprobar}
    </Button>
  );
  const botonCorregir = (pri: boolean) => (
    <Button className={pri ? B.pri : B.sec} variant={pri ? "default" : "outline"} onClick={() => empezar()} disabled={deshabilitado}><Pencil /> Corregir</Button>
  );
  const botonTomar = <Button variant="ghost" className="h-10" onClick={tomar} disabled={deshabilitado}><Hand /> No mandar, lo hago yo</Button>;
  const principales = escribio ? <>{botonCorregir(true)}{botonAprobar(false, true)}</> : <>{botonAprobar(true)}{botonCorregir(false)}</>;
  const enCorreccion = <><span className="text-[13px] text-muted-foreground">Corrigiendo en el detalle</span><VerDetalle /></>;

  const metrosBoton = p.metros !== null && (
    puedeEditar
      ? <button type="button" onClick={() => empezar()} title="Tocá para corregir" className="rounded-md border border-dashed border-foreground/40 px-1.5 font-semibold tabular-nums hover:bg-background">{ml(p.metros)} m.l.</button>
      : <b className="tabular-nums">{ml(p.metros)} m.l.</b>
  );

  // La corrección: en la barra (compu, sin el panel) o en el detalle.
  const camposCorreccion = (enPanel: boolean) => (
    <div className="flex flex-col gap-2">
      {enPanel && (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Qué cambia">
          {CLASES_PRECIO.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={clase === c.id} onClick={() => setClase(c.id)}
              className={cn("h-9 rounded-full border px-3 text-[13px]", clase === c.id ? "border-hd-boton bg-hd-boton/10 text-hd-boton" : "border-border")}>
              {c.etiqueta}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {clase === "metros" && <>Bandeja peatonal <NumeroEnLugar valor={metrosTxt} onCambio={setMetrosTxt} etiqueta="Metros lineales" decimal /> m.l. ·</>}
        {clase === "precio" && <>Precio por m.l. <NumeroEnLugar valor={precioMlTxt} onCambio={setPrecioMlTxt} etiqueta="Precio por metro lineal, sin IVA" ancho="w-28" /> <span className="text-muted-foreground">(tarifa {pesos(p.tarifaMl)})</span> ·</>}
        {clase === "piezas" && (["concertina", "gestoria"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1.5">{k === "concertina" ? "Concertina" : "Gestoría"}
            <select className="h-9 rounded-md border border-input bg-background px-2 text-[14px]" value={piezas[k] ?? ""} onChange={(e) => setPiezas({ ...piezas, [k]: (e.target.value || undefined) as CorreccionPedida["concertina"] })}>
              <option value="">Sin cambios</option>
              <option value="opcional">Opcional (aparte)</option>
              <option value="base">Incluida en el precio</option>
              <option value="no">No va</option>
            </select>
          </label>
        ))}
        {clase !== "texto" && <Recalculo antes={p.neto} r={re} sinCambio={!corr} />}
      </div>
      {clase === "texto" && (
        <textarea rows={7} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="El texto que le llega" className="rounded-md border border-input bg-background px-3 py-2 text-[16px] sm:text-[14.5px]" />
      )}
      {vista && vista.bloqueos.length > 0 && <LineaRoja>No se puede mandar así: {vista.bloqueos.join(" · ")}</LineaRoja>}
      <Motivos elegido={mot.elegido} otro={mot.otro} onElegir={mot.setElegido} onOtro={mot.setOtro} />
      <div className="flex flex-wrap items-center gap-2">
        <Button className={B.pri} onClick={() => aprobar(true)} disabled={deshabilitado || !listaCorr} title={!mot.motivo ? "Elegí un motivo" : undefined}>
          {acc.pendiente ? <Loader2 className="animate-spin" /> : <Check />} {v.nivel === "cerrada" ? "Aprobar la corrección (sale con plantilla)" : "Aprobar la corrección y mandar"}
        </Button>
        <Button variant="ghost" className="h-10" onClick={cancelar}>Cancelar</Button>
        <span className="text-[12.5px] text-muted-foreground">
          <Info className="mr-1 inline size-3.5" />
          {clase === "texto" ? "El texto no corta la racha." : `Corta la racha (vuelve a 0 de ${datos.racha.meta}).`} Para un descuento o la duración: «Abrir en el cotizador».
        </span>
      </div>
    </div>
  );

  const resumen = (
    <>
      {paginador}
      <b>Cotización #{t.numero}</b>
      {p.metros !== null ? <span>· Bandeja peatonal {metrosBoton}</span> : t.resumen && <span>· {t.resumen}</span>}
      <span>· <b className="tabular-nums">{pesos(p.neto)} + IVA</b></span>
      <span className={cn(vc.nivel === "por_vencer" && "font-semibold text-hd-rojo", vc.nivel === "cerrada" && "text-muted-foreground")}>· {vc.texto}</span>
      <PastillaAtrasadaT si={atrasada} />
      <PastillaGamaAlta segmento={charla.segmento} />
    </>
  );
  const corrigiendoEnBarra = corrigiendo && !l.abierto;
  const barra = (
    <Barra tono={escribio || atrasada || bloqueos.length ? "rojo" : "ambar"} etiqueta={`Cotización #${t.numero}: espera tu OK`}>
      {corrigiendoEnBarra ? (
        <div className="hidden sm:block">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-1.5">{paginador}<b>Corregir la cotización #{t.numero}</b></div>
          {camposCorreccion(false)}
        </div>
      ) : (
        <Fila
          resumen={resumen}
          acciones={puedeEditar ? (corrigiendo ? enCorreccion : <>{principales}<AbrirEnCotizador charlaId={charla.id} aprobacionId={t.id} className="h-10" />{botonTomar}<VerDetalle /></>) : <VerDetalle />}
        />
      )}
      <Renglon
        texto={<><b>#{t.numero}</b> · <span className="tabular-nums">{pesos(p.neto)}</span> · {vc.nivel === "cerrada" ? "cerrada" : vc.texto.replace("quedan ", "")}{escribio ? <span className="text-hd-rojo"> · escribió después</span> : atrasada ? <span className="text-hd-rojo"> · atrasada</span> : null}</>}
        accion={puedeEditar ? (escribio || corrigiendo ? <Button variant="outline" className="h-10" onClick={l.abrir}>{corrigiendo ? "Corregir" : "Ver"}</Button> : <Button className={B.pri} onClick={() => aprobar(false)} disabled={deshabilitado || bloqueos.length > 0}>{acc.pendiente ? <Loader2 className="animate-spin" /> : null}{v.nivel === "por_vencer" ? "Mandar ya" : "Aprobar"}</Button>) : undefined}
      />
      {escribio && !corrigiendoEnBarra && <p className="hidden items-start gap-1.5 font-medium text-hd-rojo sm:flex"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Escribió después de que Tomás armó la tarjeta: «{escribio.texto}» · {cuando(escribio.momento)}</p>}
      {!corrigiendo && bloqueos.length > 0 && <LineaRoja>No se puede mandar así: {bloqueos.join(" · ")}</LineaRoja>}
      {acc.error && <LineaRoja>{acc.error}</LineaRoja>}
    </Barra>
  );

  const mensaje = vista?.mensaje ?? p.mensaje;
  const renglones = vista?.renglones ?? p.renglones;
  const panel = (
    <>
      <UltimoDelCliente pila={pila} u={escribio ?? ultimoDelCliente(items)} despues={!!escribio} />
      <Seccion titulo={v.nivel === "cerrada" ? `Le va a llegar a ${pila}, con plantilla` : `Le va a llegar a ${pila}`}>
        <div className="flex flex-col gap-2 rounded-xl bg-[#e6ddd4] p-2.5 dark:bg-muted">
          <Burbuja texto={mensaje} />
          <a href={urlPdfVistaPrevia(charla.id, t.id, corr && vista ? corr : null)} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 rounded-xl bg-background px-3 py-2 text-[14px] shadow-sm hover:underline">
            <FileText className="size-5 shrink-0 text-hd-rojo" />
            <span className="min-w-0 flex-1"><span className="block truncate">Presupuesto (PDF)</span><span className="block text-[12px] text-muted-foreground">Vista previa · el número lo pone Odoo al aprobar</span></span>
            <ExternalLink className="size-4 shrink-0 text-muted-foreground" />
          </a>
        </div>
        {v.nivel === "cerrada" && <p className="mt-1 text-[12.5px] text-muted-foreground">La ventana de 24 h se cerró: sale con la plantilla «propuesta_lista» y el PDF.</p>}
      </Seccion>
      <Total neto={vista?.neto ?? p.neto} antes={vista ? vista.netoAntes : null} sub={`Con IVA ${pesos(vista?.total ?? p.total)}`} />
      <Mirar cosas={loQueTenesQueMirar(t, { escribio })} />
      {corrigiendo && puedeEditar && t.estado === "pendiente" && <Seccion titulo="Corregir">{camposCorreccion(true)}</Seccion>}
      <details className="group rounded-lg border border-border">
        <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 px-3 text-[13.5px] font-medium"><ChevronRight className="size-4 transition-transform group-open:rotate-90" /> Más datos</summary>
        <div className="flex flex-col gap-3 px-3 pb-3">
          <Seccion titulo={`Renglones (${renglones.length})`}>
            <table className="w-full text-[13.5px] tabular-nums"><tbody>
              {renglones.map((r) => (
                <tr key={r.id} className={cn("border-b border-border/60", r.seccion !== "base" && "text-muted-foreground")}>
                  <td className="py-1 pr-2">{r.seccion !== "base" ? `${r.descripcion.split(" — ")[0]} (aparte)` : r.descripcion}</td>
                  <td className="py-1 text-right whitespace-nowrap">{pesos(r.importe)}</td>
                </tr>
              ))}
              {p.renovacion && !vista && <tr className="text-muted-foreground"><td className="py-1 pr-2">Renovación mensual ({p.renovacion.pct} %)</td><td className="py-1 text-right whitespace-nowrap">{pesos(p.renovacion.monto)} + IVA</td></tr>}
            </tbody></table>
          </Seccion>
          <Seccion titulo={p.facil ? "Por qué es fácil" : "Fácil el trabajo, no el cliente"}>
            <ul className="flex flex-col gap-0.5 text-[13.5px]">
              {p.motivos.map((m, i) => <li key={i} className={cn("flex gap-1.5", !m.ok && "text-hd-rojo")}>{m.ok ? <Check className="mt-0.5 size-4 shrink-0 text-hd-verde" /> : <X className="mt-0.5 size-4 shrink-0" />} {m.texto}</li>)}
            </ul>
          </Seccion>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13.5px]">
            <dt className="text-muted-foreground">Pareja</dt><dd>{p.pareja?.asistente || p.pareja?.tecnico ? `${[p.pareja.asistente, p.pareja.tecnico].filter(Boolean).join(" con ")} (${p.pareja.motivo}); se confirma con el mismo botón` : "sin pareja propuesta"}</dd>
            <dt className="text-muted-foreground">Sale por</dt><dd>esta charla de WhatsApp</dd>
            <dt className="text-muted-foreground">Racha</dt><dd>{datos.racha.actual} de {datos.racha.meta} sin corregir</dd>
            {charla.tarea && <><dt className="text-muted-foreground">Trabajo</dt><dd>{charla.tarea}</dd></>}
          </dl>
          <QuienSigue t={t} valor={sigue} onCambio={setSigue} puedeEditar={puedeEditar} />
        </div>
      </details>
    </>
  );

  if (t.estado !== "pendiente") return <Intermedio {...props} titulo={`Cotización #${t.numero}`} panel={panel} />;
  const pie = puedeEditar && !corrigiendo ? (
    <>
      {principales}
      <AbrirEnCotizador charlaId={charla.id} aprobacionId={t.id} variant="outline" className="h-10" />
      {botonTomar}
      {acc.error && <span className="basis-full text-[13px] text-hd-rojo">{acc.error}</span>}
    </>
  ) : acc.error ? <span className="text-[13px] text-hd-rojo">{acc.error}</span> : undefined;
  return <Ubicar titulo={`Cotización #${t.numero} · espera tu OK`} barra={barra} panel={panel} pie={pie} />;
}

// ── Alquiler simple que cotizó Tomás ───────────────────────────────────────────────────

type ClaseAlquiler = "cantidades" | "precio" | "fecha" | "texto";
const CLASES_ALQUILER: { id: ClaseAlquiler; etiqueta: string }[] = [
  { id: "cantidades", etiqueta: "Módulos, torres y días" },
  { id: "precio", etiqueta: "Total" },
  { id: "fecha", etiqueta: "Fecha" },
  { id: "texto", etiqueta: "Texto" },
];

/** Las horas para una franja de una hora: adentro de 8 a 12 y de 13 a 16 (§6). En el depósito no hay. */
const HORAS_FRANJA = [8, 8.5, 9, 9.5, 10, 10.5, 11, 13, 13.5, 14, 14.5, 15];
const textoHora = (h: number) => `${Math.floor(h)}:${h % 1 ? "30" : "00"}`;
const franjaClave = (f: CorreccionAlquilerPedida["franja"] | undefined) => (!f ? "" : f.tipo === "hora" ? `hora-${f.desde}` : f.tipo);
function franjaDeClave(v: string): CorreccionAlquilerPedida["franja"] | undefined {
  if (v === "manana" || v === "tarde") return { tipo: v };
  if (v.startsWith("hora-")) return { tipo: "hora", desde: Number(v.slice(5)) };
  return undefined;
}

function DecisionAlquiler(props: Props) {
  const { t, charla, items, ahora, puedeEditar, datos, paginador, onResultado } = props;
  const base = t.alquiler ?? null;
  const l = useContext(LugarCtx);
  const acc = useAccion(charla.id, t.id, onResultado);
  const vistaCorr = useVistaCorreccionAlquiler(charla.id);
  const antes = cantidadesDeAlquiler(t);
  const txt = (n: number | null) => (n !== null ? String(n) : "");
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [clase, setClase] = useState<ClaseAlquiler>("cantidades");
  const [modulos, setModulos] = useState(txt(antes.modulosPorTorre));
  const [torres, setTorres] = useState(txt(antes.torres));
  const [dias, setDias] = useState(txt(antes.dias));
  const [totalTxt, setTotalTxt] = useState("");
  const [fecha, setFecha] = useState<Pick<CorreccionAlquilerPedida, "fecha" | "franja">>({});
  const [texto, setTexto] = useState(base?.mensaje ?? "");
  const mot = useMotivo();
  const [sigue, setSigue] = useState<Sigue>(t.sigue?.porDefecto ?? t.despuesPorDefecto);

  const pila = (charla.nombre ?? "").split(" ")[0] || "el cliente";
  const v = avisoVentana(charla.ultimoEntranteAt, ahora);
  const vc = ventanaCorta(charla.ultimoEntranteAt, ahora);
  const escribio = escribioDespues(items, t.creada);
  const atrasada = estaAtrasada(t, ahora);
  const entero = (s: string) => { const n = leerNumero(s); return n !== null && Number.isInteger(n) ? n : null; };

  const corr: CorreccionAlquilerPedida | null = !corrigiendo || !base ? null
    : clase === "cantidades" ? correccionDeCantidades({ modulosPorTorre: entero(modulos), torres: entero(torres), dias: entero(dias) }, antes, MOTIVO_VISTA_PREVIA)
    : clase === "precio" ? (() => { const n = leerNumero(totalTxt); return n && Math.round(n) !== base.base ? { tipo: "precio" as const, motivo: MOTIVO_VISTA_PREVIA, total: Math.round(n) } : null; })()
    : clase === "fecha" ? (fecha.fecha || fecha.franja ? { tipo: "fecha" as const, motivo: MOTIVO_VISTA_PREVIA, ...fecha } : null)
    : texto.trim() && texto.trim() !== (base.mensaje ?? "").trim() ? { tipo: "texto" as const, motivo: MOTIVO_VISTA_PREVIA, texto: texto.trim() } : null;
  const re = useRecalculo(corr, (c) => vistaCorr.mutateAsync({ aprobacionId: t.id, correccion: c }));
  const vista = re.vista;
  const k = vista?.alquiler ?? base;
  // «Aprobar» (sin corrección) manda lo que armó Tomás: lo apagan los bloqueos de la tarjeta.
  const bloqueos = bloqueosDe(t);
  const listaCorr = !!corr && !!vista && !!mot.motivo && vista.bloqueos.length === 0;
  const neto = k?.neto ?? null;

  const despuesDe = (r: Extract<ResultadoDecision, { ok: true }>) => resultadoAprobado(`el presupuesto del alquiler #${t.numero}`, r);
  const aprobar = (conCorreccion: boolean) => {
    const correccionAlquiler = conCorreccion && corr && vista && mot.motivo ? { ...corr, motivo: mot.motivo } : null;
    const monto = correccionAlquiler ? vista!.neto : base?.neto;
    if (monto == null) return;
    acc.correr({ accion: "aprobar", montoVisto: monto, correccionAlquiler, confirmarVentana: v.nivel === "por_vencer", despues: sigue }, despuesDe);
  };
  const tomar = () => acc.correr({ accion: "tomar" }, (r) => ({ tono: "gris", texto: juntar(`No se mandó el alquiler #${t.numero}.`, r.sigue) }));
  const empezar = (c: ClaseAlquiler = "cantidades") => {
    acc.limpiar();
    setClase(c);
    setCorrigiendo(true);
    if (l.modo === "abajo") l.abrir();
  };
  const cancelar = () => {
    setCorrigiendo(false);
    setModulos(txt(antes.modulosPorTorre));
    setTorres(txt(antes.torres));
    setDias(txt(antes.dias));
    setTotalTxt("");
    setFecha({});
    setTexto(base?.mensaje ?? "");
    mot.reset();
  };

  const etiquetaAprobar = v.nivel === "cerrada" ? "Aprobar: sale cuando el cliente escriba" : v.nivel === "por_vencer" ? `Mandar ya · ${vc.texto}` : "Aprobar y mandar";
  const deshabilitado = !puedeEditar || acc.pendiente;
  const sinAprobar = !base || base.neto === null || bloqueos.length > 0;
  const botonAprobar = (pri: boolean, igual = false) => (
    <Button className={pri ? B.pri : B.sec} variant={pri ? "default" : "outline"} onClick={() => aprobar(false)} disabled={deshabilitado || sinAprobar}>
      {acc.pendiente ? <Loader2 className="animate-spin" /> : v.nivel === "por_vencer" ? <Send /> : <Check />} {igual ? "Aprobar igual" : etiquetaAprobar}
    </Button>
  );
  const botonCorregir = (pri: boolean) => <Button className={pri ? B.pri : B.sec} variant={pri ? "default" : "outline"} onClick={() => empezar()} disabled={deshabilitado || !base}><Pencil /> Corregir</Button>;
  const botonTomar = <Button variant="ghost" className="h-10" onClick={tomar} disabled={deshabilitado}><Hand /> No mandar, lo hago yo</Button>;
  const principales = escribio ? <>{botonCorregir(true)}{botonAprobar(false, true)}</> : <>{botonAprobar(true)}{botonCorregir(false)}</>;
  const enCorreccion = <><span className="text-[13px] text-muted-foreground">Corrigiendo en el detalle</span><VerDetalle /></>;

  const a = base?.armado;
  const tocable = (s: string) => (puedeEditar && base
    ? <button type="button" onClick={() => empezar()} title="Tocá para corregir" className="rounded-md border border-dashed border-foreground/40 px-1.5 font-semibold tabular-nums hover:bg-background">{s}</button>
    : <b className="tabular-nums">{s}</b>);
  const resumenArmado = a && (
    <span className="inline-flex flex-wrap items-center gap-1">
      · {tocable(`${a.torres} ${a.torres === 1 ? "torre" : "torres"}`)} de {tocable(`${a.modulosPorTorre} ${a.modulosPorTorre === 1 ? "módulo" : "módulos"}`)}
      {typeof base?.dias === "number" && <> × {tocable(`${base.dias} ${base.dias === 1 ? "día" : "días"}`)}</>}
    </span>
  );

  const camposCorreccion = (enPanel: boolean) => (
    <div className="flex flex-col gap-2">
      {enPanel && (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Qué cambia">
          {CLASES_ALQUILER.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={clase === c.id} onClick={() => setClase(c.id)}
              className={cn("h-9 rounded-full border px-3 text-[13px]", clase === c.id ? "border-hd-boton bg-hd-boton/10 text-hd-boton" : "border-border")}>
              {c.etiqueta}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {clase === "cantidades" && (
          <>
            <NumeroEnLugar valor={torres} onCambio={setTorres} etiqueta="Torres" ancho="w-12" /> {entero(torres) === 1 ? "torre" : "torres"} de
            <NumeroEnLugar valor={modulos} onCambio={setModulos} etiqueta="Módulos de alto por torre" ancho="w-12" /> módulos ×
            <NumeroEnLugar valor={dias} onCambio={setDias} etiqueta="Días" ancho="w-14" /> días ·
          </>
        )}
        {clase === "precio" && <>Total por 30 días, sin IVA <NumeroEnLugar valor={totalTxt} onCambio={setTotalTxt} etiqueta="Total del servicio por 30 días, sin IVA" ancho="w-28" /> <span className="text-muted-foreground">(ahora {base?.base != null ? pesos(base.base) : "—"})</span> ·</>}
        {clase === "fecha" && base && (
          <>
            <input type="date" aria-label={base.deposito ? "Día en que retira" : "Día de entrega"} value={fecha.fecha ?? ""} onChange={(e) => setFecha({ ...fecha, fecha: e.target.value || undefined })} className="h-9 rounded-md border border-input bg-background px-2 text-[14px]" />
            <select aria-label="Franja" value={franjaClave(fecha.franja)} onChange={(e) => setFecha({ ...fecha, franja: franjaDeClave(e.target.value) })} className="h-9 rounded-md border border-input bg-background px-2 text-[14px]">
              <option value="">Franja sin cambios</option>
              <option value="manana">{base.deposito ? "De 10 a 12 (en el depósito)" : "De 8 a 12"}</option>
              <option value="tarde">{base.deposito ? "De 13 a 16 (en el depósito)" : "De 13 a 16 (no los sábados)"}</option>
              {!base.deposito && HORAS_FRANJA.map((h) => <option key={h} value={`hora-${h}`}>Una hora: de {textoHora(h)} a {textoHora(h + 1)} (con recargo)</option>)}
            </select>
          </>
        )}
        {clase !== "texto" && <Recalculo antes={base?.neto ?? null} r={re} sinCambio={!corr} />}
      </div>
      {clase === "texto" && <textarea rows={9} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="El texto que le llega" className="rounded-md border border-input bg-background px-3 py-2 text-[16px] sm:text-[14.5px]" />}
      {vista && vista.bloqueos.length > 0 && <LineaRoja>No se puede mandar así: {vista.bloqueos.join(" · ")}</LineaRoja>}
      <Motivos elegido={mot.elegido} otro={mot.otro} onElegir={mot.setElegido} onOtro={mot.setOtro} />
      <div className="flex flex-wrap items-center gap-2">
        <Button className={B.pri} onClick={() => aprobar(true)} disabled={deshabilitado || !listaCorr} title={!mot.motivo ? "Elegí un motivo" : undefined}>
          {acc.pendiente ? <Loader2 className="animate-spin" /> : <Check />} {v.nivel === "cerrada" ? "Aprobar la corrección" : "Aprobar la corrección y mandar"}
        </Button>
        <Button variant="ghost" className="h-10" onClick={cancelar}>Cancelar</Button>
        <span className="text-[12.5px] text-muted-foreground">
          <Info className="mr-1 inline size-3.5" />
          {corr?.tipo === "piezas" || corr?.tipo === "precio" ? "Corta la racha del alquiler." : "No corta la racha del alquiler."} Las cantidades vuelven a pasar por las reglas (altura, cabeza, tope).
        </span>
      </div>
    </div>
  );

  const entregaTxt = k?.entrega ? `${k.deposito ? "retira" : "entrega"} ${k.entrega.texto}, ${k.entrega.franja}` : null;
  const resumen = (
    <>
      {paginador}
      <b>Alquiler simple #{t.numero}</b>
      {resumenArmado}
      <span>· <b className="tabular-nums">{neto !== null ? `${pesos(neto)} + IVA` : "sin total"}</b></span>
      <span className={cn(vc.nivel === "por_vencer" && "font-semibold text-hd-rojo", vc.nivel === "cerrada" && "text-muted-foreground")}>· {vc.texto}</span>
      {entregaTxt && <span className="text-muted-foreground">· {entregaTxt}</span>}
      <PastillaAtrasadaT si={atrasada} />
    </>
  );
  const corrigiendoEnBarra = corrigiendo && !l.abierto;
  const barra = (
    <Barra tono={escribio || atrasada || bloqueos.length ? "rojo" : "ambar"} etiqueta={`Alquiler simple #${t.numero}: espera tu OK`}>
      {corrigiendoEnBarra ? (
        <div className="hidden sm:block">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-1.5">{paginador}<b>Corregir el alquiler #{t.numero}</b></div>
          {camposCorreccion(false)}
        </div>
      ) : (
        <Fila resumen={resumen} acciones={puedeEditar ? (corrigiendo ? enCorreccion : <>{principales}<AbrirEnCotizador charlaId={charla.id} aprobacionId={t.id} className="h-10" />{botonTomar}<VerDetalle /></>) : <VerDetalle />} />
      )}
      <Renglon
        texto={<><b>#{t.numero}</b> · <span className="tabular-nums">{neto !== null ? pesos(neto) : "sin total"}</span> · {vc.nivel === "cerrada" ? "cerrada" : vc.texto.replace("quedan ", "")}{escribio ? <span className="text-hd-rojo"> · escribió después</span> : atrasada ? <span className="text-hd-rojo"> · atrasada</span> : null}</>}
        accion={puedeEditar ? (escribio || corrigiendo ? <Button variant="outline" className="h-10" onClick={l.abrir}>{corrigiendo ? "Corregir" : "Ver"}</Button> : <Button className={B.pri} onClick={() => aprobar(false)} disabled={deshabilitado || sinAprobar}>{acc.pendiente ? <Loader2 className="animate-spin" /> : null}{v.nivel === "por_vencer" ? "Mandar ya" : "Aprobar"}</Button>) : undefined}
      />
      {escribio && !corrigiendoEnBarra && <p className="hidden items-start gap-1.5 font-medium text-hd-rojo sm:flex"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Escribió después de que Tomás armó la tarjeta: «{escribio.texto}» · {cuando(escribio.momento)}</p>}
      {!corrigiendo && bloqueos.length > 0 && <LineaRoja>No se puede mandar así: {bloqueos.join(" · ")}</LineaRoja>}
      {acc.error && <LineaRoja>{acc.error}</LineaRoja>}
    </Barra>
  );

  const panel = !k ? (
    <Aviso tono="rojo">{t.error ?? "No se pudo recalcular el alquiler."} Si no se arregla, «No mandar, lo hago yo».</Aviso>
  ) : (
    <>
      <UltimoDelCliente pila={pila} u={escribio ?? ultimoDelCliente(items)} despues={!!escribio} />
      <Seccion titulo={v.nivel === "cerrada" ? "No sale todavía" : `Le va a llegar a ${pila}`}>
        {v.nivel === "cerrada" && <p className="mb-1.5 text-[13px] text-muted-foreground">La ventana de 24 h está cerrada. Al aprobar queda en Odoo y le sale a {pila} cuando vuelva a escribir.</p>}
        <div className="flex flex-col gap-2 rounded-xl bg-[#e6ddd4] p-2.5 dark:bg-muted">
          {/* Sale en dos mensajes, como en aprobar.ts (partesDelPresupuesto): el precio y las condiciones. */}
          {k.mensaje ? k.mensaje.split(/\n\n(?=Te cuento cómo funciona\.)/).map((parte, i) => <Burbuja key={i} texto={parte} />) : <Aviso tono="rojo">No se puede armar el mensaje: mirá lo que bloquea.</Aviso>}
        </div>
        <p className="mt-1 text-[12.5px] text-muted-foreground">Sale sólo el texto, sin PDF. La orden queda en Odoo en borrador.</p>
      </Seccion>
      <Total neto={k.neto} antes={vista ? vista.netoAntes : null} sub={[k.totalConIva !== null ? `Con IVA ${pesos(k.totalConIva)}` : null, k.porDia !== null ? `cada día de más ${pesos(k.porDia)} + IVA` : null].filter(Boolean).join(" · ")} />
      <Mirar cosas={loQueTenesQueMirar({ ...t, alquiler: k }, { escribio })} />
      {corrigiendo && puedeEditar && t.estado === "pendiente" && <Seccion titulo="Corregir">{camposCorreccion(true)}</Seccion>}
      <details className="group rounded-lg border border-border">
        <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 px-3 text-[13.5px] font-medium"><ChevronRight className="size-4 transition-transform group-open:rotate-90" /> Más datos</summary>
        <div className="flex flex-col gap-3 px-3 pb-3 text-[13.5px]">
          {k.entrega && <p><span className="text-muted-foreground">{k.deposito ? "Retira en el depósito:" : "Entrega:"}</span> {k.entrega.texto}, {k.entrega.franja}{k.direccion ? ` · ${k.deposito ? `obra: ${k.direccion}` : k.direccion}` : ""}</p>}
          {k.armado && <p><span className="text-muted-foreground">Armado:</span> {k.armado.texto}. {k.armado.plataforma}.</p>}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            {k.pedido.map((d) => <div key={d.etiqueta} className="contents"><dt className="text-muted-foreground">{d.etiqueta}</dt><dd>{d.valor}</dd></div>)}
          </dl>
          {k.lineas.length > 0 && (
            <Seccion titulo="Las líneas de la orden (al cliente le llega sólo el total)">
              <table className="w-full tabular-nums"><tbody>
                {k.lineas.map((x, i) => (
                  <tr key={i} className={cn("border-b border-border/60", (x.tipo === "minimo" || x.tipo === "recargo") && "text-hd-ambar")}>
                    <td className="py-1 pr-2 text-right whitespace-nowrap">{x.cantidad}</td><td className="py-1 pr-2">{x.descripcion}</td><td className="py-1 text-right whitespace-nowrap">{pesos(x.importe)}</td>
                  </tr>
                ))}
              </tbody></table>
              {k.flete?.metodo && <p className="mt-1 text-[12.5px] text-muted-foreground">Método de envío de Odoo: {k.flete.metodo}.</p>}
            </Seccion>
          )}
          {k.motivos.some((m) => m.ok) && (
            <Seccion titulo="Por qué es fácil">
              <ul className="flex flex-col gap-0.5">{k.motivos.filter((m) => m.ok).map((m, i) => <li key={i} className="flex gap-1.5"><Check className="mt-0.5 size-4 shrink-0 text-hd-verde" /> {m.texto}</li>)}</ul>
            </Seccion>
          )}
          <p><span className="text-muted-foreground">Vendedora en Odoo:</span> <b>{k.vendedora}</b> (siempre, en los alquileres de Tomás).</p>
          {datos.rachaAlquiler && <p className="text-muted-foreground">Racha del alquiler: {datos.rachaAlquiler.actual} de {datos.rachaAlquiler.meta} sin corregir el total o las cantidades.</p>}
          <QuienSigue t={t} valor={sigue} onCambio={setSigue} puedeEditar={puedeEditar} />
        </div>
      </details>
    </>
  );

  if (t.estado !== "pendiente") return <Intermedio {...props} titulo={`Alquiler simple #${t.numero}`} panel={panel} />;
  const pie = puedeEditar && !corrigiendo ? (
    <>
      {principales}
      <AbrirEnCotizador charlaId={charla.id} aprobacionId={t.id} variant="outline" className="h-10" />
      {botonTomar}
      {acc.error && <span className="basis-full text-[13px] text-hd-rojo">{acc.error}</span>}
    </>
  ) : acc.error ? <span className="text-[13px] text-hd-rojo">{acc.error}</span> : undefined;
  return <Ubicar titulo={`Alquiler simple #${t.numero} · espera tu OK`} barra={barra} panel={panel} pie={pie} />;
}

// ── Visita técnica (rutina: en neutro, no en rojo) ─────────────────────────────────────

function DecisionTecnico(props: Props) {
  const { t, charla, puedeEditar, paginador, onResultado } = props;
  const k = t.tecnico!;
  const l = useContext(LugarCtx);
  const acc = useAccion(charla.id, t.id, onResultado);
  const propuestaClave = `${k.propuesta?.tecnico ?? ""}|${k.propuesta?.asistente ?? ""}`;
  const [sel, setSel] = useState(propuestaClave);
  const [eligiendo, setEligiendo] = useState(!k.propuesta);
  const [avisar, setAvisar] = useState(k.avisarPorDefecto);
  const [sigue, setSigue] = useState<Sigue>(t.sigue?.porDefecto ?? t.despuesPorDefecto);
  const fija = !!k.propuesta && !k.propuesta.requiereConfirmacion && (k.propuesta.regla === "ya_es_cliente" || k.propuesta.regla === "cuenta_socio");
  const elegida = k.opciones.find((o) => `${o.tecnico ?? ""}|${o.asistente ?? ""}` === sel) ?? null;
  const quien = (o: { tecnico: string | null; asistente: string | null }) => [o.asistente, o.tecnico].filter(Boolean).join(" con ");
  const texto = elegida?.textoCliente ?? k.textoCliente;
  const deshabilitado = !puedeEditar || acc.pendiente;
  // «La sigue …» es la vendedora de la pareja que se confirma: si se eligió otra, la de esa
  // (el servidor hace lo mismo: aprobar.ts → confirmarTecnico).
  const otraPareja = !!elegida && sel !== propuestaClave;
  const tSigue: TarjetaAprobacion = otraPareja && t.sigue
    ? {
        ...t,
        sigue: {
          ...t.sigue,
          opciones: t.sigue.opciones.flatMap((o) => (o.valor !== "vendedora" ? [o] : elegida.asistente ? [{ ...o, texto: `La sigue ${elegida.asistente}`, detalle: `la sigue ${elegida.asistente} a mano.` }] : [])),
        },
      }
    : t;

  const confirmar = () =>
    acc.correr(
      { accion: "confirmar", elegida: sel !== propuestaClave && elegida ? { tecnico: elegida.tecnico, asistente: elegida.asistente } : null, avisar, despues: sigue },
      (r) => ({ tono: "verde", texto: juntar(`Asignación confirmada${elegida ? `: ${quien(elegida)}` : ""}.`, r.sigue, r.avisos.join(" · ")) }),
    );
  const elegirOtra = () => {
    setEligiendo(true);
    l.abrir();
  };
  const botonConfirmar = <Button className={B.pri} onClick={confirmar} disabled={deshabilitado || !elegida}>{acc.pendiente ? <Loader2 className="animate-spin" /> : <UserCheck />} {sel === propuestaClave ? "Confirmar" : "Confirmar la elegida"}</Button>;
  const botonOtra = !fija && <Button variant="outline" className={B.sec} onClick={elegirOtra} disabled={deshabilitado}>Elegir otra</Button>;
  const barra = (
    <Barra tono="neutro" etiqueta={`Visita técnica #${t.numero}`}>
      <Fila
        resumen={<>{paginador}<b>Visita técnica #{t.numero}</b>{k.propuesta ? <span>· propone <b>{quien(k.propuesta)}</b> <span className="text-muted-foreground">({k.propuesta.motivo})</span></span> : <span className="text-muted-foreground">· elegí la pareja</span>}</>}
        acciones={puedeEditar ? <>{botonConfirmar}{botonOtra}<VerDetalle /></> : <VerDetalle />}
      />
      <Renglon texto={<><b>#{t.numero}</b> · visita técnica{k.propuesta ? ` · ${quien(k.propuesta)}` : ""}</>} accion={puedeEditar && elegida ? <Button className={B.pri} onClick={confirmar} disabled={deshabilitado}>Confirmar</Button> : undefined} />
      {acc.error && <LineaRoja>{acc.error}</LineaRoja>}
    </Barra>
  );
  const panel = (
    <>
      <p className="whitespace-pre-wrap">{k.resumen}</p>
      {k.disponibilidad && <p className="text-muted-foreground">Visita: {k.disponibilidad}</p>}
      {k.porQueNoFacil && k.porQueNoFacil.length > 0 && (
        <Seccion titulo="Por qué no salió como bandeja fácil">
          <ul className="list-disc pl-5 text-[13.5px]">{k.porQueNoFacil.map((m) => <li key={m}>{m}</li>)}</ul>
          <p className="mt-1 text-[12.5px] text-muted-foreground">Si te parece que era fácil, contámelo: así se ajusta la regla.</p>
        </Seccion>
      )}
      {k.propuesta ? (
        <Aviso tono="neutro">
          <b className="text-foreground">{quien(k.propuesta) || "Sin pareja"}</b>: {k.propuesta.motivo}
          {k.propuesta.tambienTrabajoCon.length > 0 && <span className="block">También trabajó con {k.propuesta.tambienTrabajoCon.join(", ")}.</span>}
          {fija && <span className="block">Ya es de esta pareja: nunca se pasa un cliente de una pareja a otra.</span>}
        </Aviso>
      ) : <Aviso tono="ambar">El servidor no propuso pareja: elegí una.</Aviso>}
      {(eligiendo || !k.propuesta) && !fija && t.estado === "pendiente" && (
        <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="Pareja">
          {k.opciones.map((o) => {
            const clave = `${o.tecnico ?? ""}|${o.asistente ?? ""}`;
            return (
              <button key={clave} type="button" role="radio" aria-checked={sel === clave} onClick={() => setSel(clave)}
                className={cn("flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2 text-left", sel === clave ? "border-hd-boton bg-hd-boton/10" : "border-border")}>
                <span className={cn("size-4 shrink-0 rounded-full border-2", sel === clave ? "border-hd-boton bg-hd-boton" : "border-muted-foreground")} aria-hidden />
                <span className="flex-1">{o.tecnico ? `${o.tecnico} con ${o.asistente}` : `${o.asistente} sola (alquiler simple)`}</span>
                {o.siguienteEnTurno && <Pastilla tono="coral">Siguiente en el turno</Pastilla>}
                {clave === propuestaClave && <Pastilla tono="suave">Propuesta</Pastilla>}
              </button>
            );
          })}
          <p className="text-[12.5px] text-muted-foreground">El turno avanza sólo si se confirma la propuesta del turno.</p>
        </div>
      )}
      {puedeEditar && texto && t.estado === "pendiente" && (
        <label className="flex items-start gap-2 text-[13.5px]">
          <input type="checkbox" className="mt-1 size-4" checked={avisar} onChange={(e) => setAvisar(e.target.checked)} />
          <span>Avisarle al cliente: «{texto}»</span>
        </label>
      )}
      <QuienSigue t={tSigue} valor={sigue} onCambio={setSigue} puedeEditar={puedeEditar} />
      <p className="text-[12.5px] text-muted-foreground">Mientras no confirmes, el cliente sólo leyó «ya se lo paso al equipo».</p>
    </>
  );
  if (t.estado !== "pendiente") return <Intermedio {...props} titulo={`Visita técnica #${t.numero}`} panel={panel} />;
  return <Ubicar titulo={`Visita técnica #${t.numero}`} barra={barra} panel={panel} pie={puedeEditar ? <>{botonConfirmar}{acc.error && <span className="basis-full text-[13px] text-hd-rojo">{acc.error}</span>}</> : undefined} />;
}

// ── Texto bloqueado por el filtro ──────────────────────────────────────────────────────

function DecisionBloqueado(props: Props) {
  const { t, charla, ahora, puedeEditar, paginador, onResultado } = props;
  const k = t.bloqueado!;
  const l = useContext(LugarCtx);
  const acc = useAccion(charla.id, t.id, onResultado);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(k.texto);
  const [sigue, setSigue] = useState<Sigue>(t.sigue?.porDefecto ?? t.despuesPorDefecto);
  const v = avisoVentana(charla.ultimoEntranteAt, ahora);
  const deshabilitado = !puedeEditar || acc.pendiente;
  const editar = () => {
    setEditando(true);
    l.abrir();
  };
  const mandar = () => acc.correr({ accion: "mandar", texto, despues: sigue }, (r) => ({ tono: "verde", texto: juntar("Mandado.", r.sigue) }));
  const descartar = () => acc.correr({ accion: "tomar" }, (r) => ({ tono: "gris", texto: juntar("Descartado: al cliente no le llegó.", r.sigue) }));
  const botonDescartar = <Button variant="ghost" className="h-10 text-hd-rojo" onClick={descartar} disabled={deshabilitado}><Trash2 /> Descartar</Button>;
  const barra = (
    <Barra tono="ambar" etiqueta={`Texto bloqueado #${t.numero}`}>
      <Fila
        resumen={<>{paginador}<AlertTriangle className="size-4 text-hd-ambar" /><b>Tomás quiso decir:</b> <span className="min-w-0 truncate">«{k.texto}»</span> <span className="text-muted-foreground">· lo frenó el filtro{k.motivo ? `: ${k.motivo}` : ""}</span></>}
        acciones={puedeEditar ? <><Button className={B.pri} onClick={editar} disabled={deshabilitado}><Pencil /> Editar y mandar</Button>{botonDescartar}<VerDetalle /></> : <VerDetalle />}
      />
      <Renglon texto={<><b>#{t.numero}</b> · texto bloqueado{k.motivo ? `: ${k.motivo}` : ""}</>} accion={puedeEditar ? <Button className={B.pri} onClick={editar} disabled={deshabilitado}>Editar</Button> : undefined} />
      {acc.error && <LineaRoja>{acc.error}</LineaRoja>}
    </Barra>
  );
  const panel = (
    <>
      <Aviso tono="ambar"><AlertTriangle className="mr-1 inline size-4" /> {k.motivo ?? "El filtro lo frenó"}. Al cliente no le llegó nada.</Aviso>
      <Seccion titulo="Lo que quiso decir Tomás">
        <div className="rounded-xl bg-sky-50 px-3 py-2 whitespace-pre-wrap dark:bg-sky-950/40">{k.texto}</div>
      </Seccion>
      {k.hallazgos.length > 0 && <ul className="flex flex-col gap-0.5 text-[13px] text-muted-foreground">{k.hallazgos.map((h, i) => <li key={i}>· {h.motivo}: «{h.fragmento}»</li>)}</ul>}
      {editando && t.estado === "pendiente" && (
        <label className="flex flex-col gap-1 text-[13px]">Lo que le llega (sale con tu nombre)
          <textarea rows={6} value={texto} onChange={(e) => setTexto(e.target.value)} className="rounded-md border border-input bg-background px-3 py-2 text-[16px] sm:text-[14.5px]" />
        </label>
      )}
      {v.nivel !== "ok" && <Aviso tono={v.nivel === "cerrada" ? "rojo" : "ambar"}>{v.texto}</Aviso>}
      <QuienSigue t={t} valor={sigue} onCambio={setSigue} puedeEditar={puedeEditar} />
    </>
  );
  if (t.estado !== "pendiente") return <Intermedio {...props} titulo={`Texto bloqueado #${t.numero}`} panel={panel} />;
  const pie = puedeEditar ? (
    <>
      {editando
        ? <Button className={B.pri} onClick={mandar} disabled={deshabilitado || !texto.trim() || v.nivel === "cerrada"}>{acc.pendiente ? <Loader2 className="animate-spin" /> : <Send />} Mandar</Button>
        : <Button className={B.pri} onClick={() => setEditando(true)} disabled={deshabilitado}><Pencil /> Editar y mandar</Button>}
      {botonDescartar}
      {acc.error && <span className="basis-full text-[13px] text-hd-rojo">{acc.error}</span>}
    </>
  ) : undefined;
  return <Ubicar titulo={`Texto bloqueado #${t.numero}`} barra={barra} panel={panel} pie={pie} />;
}

// ── Pedido sin precio (alquiler simple que no cotizó el motor, y lo demás) ─────────────

function DecisionSimple(props: Props) {
  const { t, charla, items, ahora, puedeEditar, paginador, onResultado } = props;
  const s = t.simple;
  const acc = useAccion(charla.id, t.id, onResultado);
  const pila = (charla.nombre ?? "").split(" ")[0] || "el cliente";
  const vc = ventanaCorta(charla.ultimoEntranteAt, ahora);
  const r = resumenTarjeta(t);
  const atrasada = estaAtrasada(t, ahora);
  const escribio = escribioDespues(items, t.creada);
  const tomar = () => acc.correr({ accion: "tomar" }, (x) => ({ tono: "gris", texto: juntar(`No se mandó la #${t.numero}.`, x.sigue) }));
  const botonTomar = <Button variant="ghost" className="h-10" onClick={tomar} disabled={!puedeEditar || acc.pendiente}><Hand /> No mandar, lo hago yo</Button>;
  const barra = (
    <Barra tono={atrasada || escribio ? "rojo" : "ambar"} etiqueta={`${r.titulo}: espera tu OK`}>
      <Fila
        resumen={<>{paginador}<b>{r.titulo}</b>{r.detalle && <span className="min-w-0 truncate">· {r.detalle}</span>}<span>· <b>sin precio: lo ponés vos</b></span><span className="text-muted-foreground">· {vc.texto}</span><PastillaAtrasadaT si={atrasada} /></>}
        acciones={puedeEditar ? <><AbrirEnCotizador charlaId={charla.id} aprobacionId={t.id} variant="default" className={B.pri} />{botonTomar}<VerDetalle /></> : <VerDetalle />}
      />
      <Renglon texto={<><b>#{t.numero}</b> · sin precio · {vc.nivel === "cerrada" ? "cerrada" : vc.texto.replace("quedan ", "")}</>} accion={puedeEditar ? <AbrirEnCotizador charlaId={charla.id} aprobacionId={t.id} variant="default" className={B.pri} etiqueta="Cotizar" /> : undefined} />
      {escribio && <p className="hidden items-start gap-1.5 font-medium text-hd-rojo sm:flex"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Escribió después: «{escribio.texto}» · {cuando(escribio.momento)}</p>}
      {t.error && <LineaRoja>{t.error}</LineaRoja>}
      {acc.error && <LineaRoja>{acc.error}</LineaRoja>}
    </Barra>
  );
  const panel = (
    <>
      <UltimoDelCliente pila={pila} u={escribio ?? ultimoDelCliente(items)} despues={!!escribio} />
      <Seccion titulo="Lo que juntó Tomás">
        <p>{t.resumen}</p>
        {s && (
          <>
            {s.piezas.length > 0 && <ul className="mt-1 text-[13.5px]">{s.piezas.map((x, i) => <li key={i}>· {x.cantidad} × {x.descripcion}</li>)}</ul>}
            <p className="mt-1 text-[13.5px] text-muted-foreground">{[s.dias ? `${s.dias} días` : null, s.entrega === "retira" ? "lo retira" : s.barrio ? `envío a ${s.barrio}` : null, s.notas].filter(Boolean).join(" · ")}</p>
          </>
        )}
      </Seccion>
      <Mirar cosas={loQueTenesQueMirar(t, { escribio })} />
      <Aviso tono="neutro">Sin precio: lo ponés vos en el cotizador y sale por esta charla.</Aviso>
    </>
  );
  if (t.estado !== "pendiente") return <Intermedio {...props} titulo={r.titulo} panel={panel} />;
  return <Ubicar titulo={r.titulo} barra={barra} panel={panel} pie={puedeEditar ? <><AbrirEnCotizador charlaId={charla.id} aprobacionId={t.id} variant="default" className={B.pri} />{botonTomar}</> : undefined} />;
}
