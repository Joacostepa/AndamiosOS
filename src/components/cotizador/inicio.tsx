"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { differenceInDays, format, formatDistanceToNowStrict, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { Bot, Loader2, MessageCircle, Paperclip, Search, Sparkles, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BotonAsistente, useCajonAsistente } from "@/components/asistente/cajon";
import { subirAdjunto } from "@/hooks/use-asistente";
import { borrarSiVacio, crearCotizacion, dejarPropuesta, interpretar, llamarHerramienta, usePresupuestos } from "@/hooks/use-cotizador";
import { avisoRecorte } from "@/lib/cotizador-rapido/pegado";
import type { Formulario } from "@/lib/cotizador-rapido/formulario";
import {
  cuentasPorPestana, ETIQUETA_ORIGEN, filtrarPresupuestos, leerPestana, PESTANAS, tituloFila, type FilaPresupuesto, type Origen, type Pestana,
} from "@/lib/cotizador-rapido/presupuestos";
import { cn } from "@/lib/utils";
import { pesos } from "./campos";

// Presupuestos (rediseño de Comercial, etapa 5; propuesta §2.3). Arriba, la entrada de siempre:
// pegar lo que se tenga (y la IA arma el presupuesto), elegir el tipo o abrir un S0. Abajo, UNA
// sola lista con las pestañas En curso · Guardados · Enviados, con buscador por S0, cliente o
// dirección. Abrir un presupuesto siempre lleva al formulario. Reemplaza a «Para seguir» de acá
// y a «Seguir con una reciente» del chat. Lo que no es un presupuesto («Otra cosa») va al cajón
// «Preguntale al asistente».

const TIPOS: { tipo: Formulario["tipo"]; titulo: string; detalle: string }[] = [
  { tipo: "bandeja", titulo: "Bandeja", detalle: "Por metro lineal · 3, 4 o 6 m" },
  { tipo: "desglosado", titulo: "Desglosado", detalle: "Torres, plataformas, escaleras: renglones con tus precios" },
  { tipo: "fachada", titulo: "Fachada", detalle: "Por m² · frentes del catastro" },
];

export function Inicio({ pestana }: { pestana?: string | null }) {
  const router = useRouter();
  const cajon = useCajonAsistente();
  const [texto, setTexto] = useState("");
  const [archivos, setArchivos] = useState<File[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [s0, setS0] = useState("");
  const [verS0, setVerS0] = useState(false);

  const abrir = (id: string) => router.push(`/comercial/presupuestos?c=${id}`);

  const nuevo = async (tipo?: Formulario["tipo"]) => {
    setOcupado(tipo ?? "nuevo");
    try {
      const { conversacion } = await crearCotizacion(tipo);
      abrir(conversacion.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo crear el presupuesto");
      setOcupado(null);
    }
  };

  const abrirS0 = async (venta: string, modo: "editar" | "reemitir") => {
    const numero = venta.trim().toUpperCase().replace(/^S?0?(\d+)$/, (_, n) => `S${String(n).padStart(5, "0")}`);
    if (!/^S\d{4,6}$/.test(numero)) return void toast.error("Escribí el número del presupuesto: S01917.");
    setOcupado(`s0-${modo}`);
    // Si no se pudo abrir, el presupuesto que se creó para esto se borra (quedó vacío).
    let creado: string | null = null;
    try {
      const { conversacion } = await crearCotizacion("bandeja");
      creado = conversacion.id;
      const r = await llamarHerramienta(conversacion.id, modo === "editar" ? "editar_presupuesto" : "nuevo_borrador", modo === "editar" ? { venta: numero } : { desdeVenta: numero });
      if (r.esError) {
        void borrarSiVacio(conversacion.id);
        toast.error(typeof r.contenido === "string" ? r.contenido : `No pude abrir ${numero}.`);
        setOcupado(null);
        return;
      }
      abrir(conversacion.id);
    } catch (e) {
      if (creado) void borrarSiVacio(creado);
      toast.error(e instanceof Error ? e.message : `No pude abrir ${numero}.`);
      setOcupado(null);
    }
  };

  const completar = async () => {
    const t = texto.trim();
    if (!t && !archivos.length) return void toast.info("Pegá algo, adjuntá una captura o elegí el tipo.");
    if (/^S?0?\d{4,5}$/i.test(t) && !archivos.length) return void abrirS0(t, "editar");
    setOcupado("leer");
    // Si la IA no puede leer, el presupuesto que se creó para esto se borra (estaba vacío) y lo
    // pegado sigue en la caja para probar de nuevo: antes quedaba un presupuesto vacío tirado
    // (rediseño de Comercial, etapa 2). Un texto largo ya no falla: se recorta (pegado.ts).
    let creado: string | null = null;
    try {
      const { conversacion } = await crearCotizacion();
      creado = conversacion.id;
      const adjuntos = await Promise.all(archivos.slice(0, 6).map((a) => subirAdjunto(conversacion.id, a)));
      const r = await interpretar(conversacion.id, t, adjuntos.map(({ path, tipo, nombre }) => ({ path, tipo, nombre })));
      if (r.recortado) toast.info(avisoRecorte(r.original), { duration: 10_000 });
      dejarPropuesta(conversacion.id, r.propuesta);
      abrir(conversacion.id);
    } catch (e) {
      if (creado) void borrarSiVacio(creado);
      toast.error(`${(e instanceof Error ? e.message : "No se pudo leer").replace(/\.$/, "")}. Lo que pegaste sigue acá: probá de nuevo o elegí el tipo.`);
      setOcupado(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 pb-10">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold">Presupuestos</h1>
          <p className="text-[14px] text-muted-foreground">Pegá lo que tengas o elegí qué vas a cotizar. El precio sale del motor, como siempre.</p>
        </div>
        <BotonAsistente className="border border-border" />
      </header>

      <section className="rounded-xl border border-border bg-card p-4">
        <label htmlFor="pegar-inicio" className="mb-2 flex items-center gap-2 text-[17px] font-semibold"><Sparkles className="size-4 text-primary" /> Pegá, soltá o adjuntá lo que tengas</label>
        <textarea id="pegar-inicio" value={texto} onChange={(e) => setTexto(e.target.value)}
          onPaste={(e) => { const fs = Array.from(e.clipboardData.files ?? []); if (fs.length) { e.preventDefault(); setArchivos((xs) => [...xs, ...fs].slice(0, 6)); } }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { const fs = Array.from(e.dataTransfer.files ?? []); if (fs.length) { e.preventDefault(); setArchivos((xs) => [...xs, ...fs].slice(0, 6)); } }}
          placeholder="El formulario de alta, la captura del WhatsApp con el cliente, tu lista de precios, una foto de la fachada o un número de presupuesto (S01917)…"
          className="min-h-36 w-full resize-y rounded-lg border border-input bg-background p-3 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        {archivos.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {archivos.map((a, i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[13px]">
                {a.name || "captura.png"}
                <button type="button" aria-label="Quitar adjunto" onClick={() => setArchivos((xs) => xs.filter((_, j) => j !== i))}><X className="size-3.5" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-[14px] hover:bg-muted">
            <Paperclip className="size-4" /> Adjuntar
            <input type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { const fs = Array.from(e.target.files ?? []); setArchivos((xs) => [...xs, ...fs].slice(0, 6)); e.target.value = ""; }} />
          </label>
          <Button className="h-11 bg-hd-boton px-6 text-[15px] text-white hover:bg-hd-boton-hover" disabled={!!ocupado} onClick={completar}>
            {ocupado === "leer" ? <><Loader2 className="animate-spin" /> Leyendo…</> : "Completar"}
          </Button>
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">Captura con Cmd+V. La IA llena sólo lo que encuentra y te marca de dónde lo sacó; lo demás lo completás con botones.</p>
      </section>

      <div className="flex flex-col gap-2.5">
        <p className="text-[14px] font-medium text-muted-foreground">O elegí qué vas a cotizar</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {TIPOS.map((t) => (
            <button key={t.tipo} type="button" disabled={!!ocupado} onClick={() => nuevo(t.tipo)}
              className="flex min-h-24 flex-col items-start gap-1 rounded-xl border border-border bg-card p-4 text-left hover:border-primary disabled:opacity-60">
              <span className="flex items-center gap-2 text-[16px] font-semibold">{t.titulo}{ocupado === t.tipo && <Loader2 className="size-4 animate-spin" />}</span>
              <span className="text-[13px] text-muted-foreground">{t.detalle}</span>
            </button>
          ))}
          <button type="button" disabled={!!ocupado} onClick={() => setVerS0(!verS0)}
            className="flex min-h-24 flex-col items-start gap-1 rounded-xl border border-border bg-card p-4 text-left hover:border-primary disabled:opacity-60">
            <span className="text-[16px] font-semibold">Abrir un S0</span>
            <span className="text-[13px] text-muted-foreground">Editar con el mismo número o re-emitir</span>
          </button>
          {cajon.disponible && (
            <>
              {/* En la compu abre el cajón; en el celular, el asistente en pantalla completa (decisión 9). */}
              <Link href="/comercial/asistente" className="flex min-h-24 flex-col items-start gap-1 rounded-xl border border-border bg-card p-4 text-left hover:border-primary md:hidden">
                <span className="flex items-center gap-2 text-[16px] font-semibold"><Bot className="size-4" /> Otra cosa</span>
                <span className="text-[13px] text-muted-foreground">Tribunas, etapas, consultas: preguntale al asistente</span>
              </Link>
              <button type="button" onClick={() => cajon.abrir()} className="hidden min-h-24 flex-col items-start gap-1 rounded-xl border border-border bg-card p-4 text-left hover:border-primary md:flex">
                <span className="flex items-center gap-2 text-[16px] font-semibold"><Bot className="size-4" /> Otra cosa</span>
                <span className="text-[13px] text-muted-foreground">Tribunas, etapas, consultas: preguntale al asistente</span>
              </button>
            </>
          )}
        </div>
        {verS0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
            <input value={s0} onChange={(e) => setS0(e.target.value)} placeholder="S01917" autoFocus aria-label="Número de presupuesto"
              className="h-11 w-36 rounded-lg border border-input bg-background px-3 font-mono text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <Button variant="outline" className="h-11" disabled={!!ocupado || !s0.trim()} onClick={() => abrirS0(s0, "editar")}>
              {ocupado === "s0-editar" && <Loader2 className="animate-spin" />} Editar (mismo número)
            </Button>
            <Button variant="outline" className="h-11" disabled={!!ocupado || !s0.trim()} onClick={() => abrirS0(s0, "reemitir")}>
              {ocupado === "s0-reemitir" && <Loader2 className="animate-spin" />} Re-emitir a valor de hoy
            </Button>
          </div>
        )}
      </div>

      <ListaPresupuestos inicial={leerPestana(pestana)} onAbrir={abrir} />
    </div>
  );
}

const ICONO_ORIGEN: Record<Origen, typeof Bot> = { charla: MessageCircle, chat: Bot, mano: User };
const POR_TANDA = 30;

function cuando(iso: string): string {
  const d = parseISO(iso);
  return differenceInDays(new Date(), d) >= 7 ? format(d, "dd/MM") : `hace ${formatDistanceToNowStrict(d, { locale: es })}`;
}

function PastillaOrigen({ origen }: { origen: Origen }) {
  const Icono = ICONO_ORIGEN[origen];
  return <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[12px] text-muted-foreground"><Icono className="size-3" /> {ETIQUETA_ORIGEN[origen]}</span>;
}

/**
 * La lista única. Las filas propias abren el formulario; las del equipo (salieron de una charla
 * y las tiene otra persona, decisión 12) no se abren acá: llevan a la charla, donde se toman
 * con «Seguir yo».
 */
function ListaPresupuestos({ inicial, onAbrir }: { inicial: Pestana; onAbrir: (id: string) => void }) {
  const router = useRouter();
  const lista = usePresupuestos();
  const [pestana, setPestana] = useState<Pestana>(inicial);
  const [q, setQ] = useState("");
  const [cuantas, setCuantas] = useState(POR_TANDA);
  const filas = lista.data?.presupuestos ?? [];
  const bandeja = !!lista.data?.bandeja;
  const n = cuentasPorPestana(filas);
  const todas = filtrarPresupuestos(filas, { pestana, q });
  const visibles = todas.slice(0, cuantas);

  const elegir = (p: Pestana) => {
    setPestana(p);
    setQ("");
    setCuantas(POR_TANDA);
    // La pestaña queda en la dirección (para volver con «atrás»), sin pedirle la página al servidor.
    window.history.replaceState(null, "", p === "curso" ? "/comercial/presupuestos" : `/comercial/presupuestos?tab=${p}`);
  };
  const abrirFila = (f: FilaPresupuesto) => {
    if (!f.dueno) return onAbrir(f.id);
    if (bandeja && f.charlaId) router.push(`/comercial/clientes?c=${f.charlaId}`);
  };
  const charla = (f: FilaPresupuesto) =>
    f.charlaId && bandeja ? (
      <Link href={`/comercial/clientes?c=${f.charlaId}`} onClick={(e) => e.stopPropagation()} className="text-[13px] text-primary underline-offset-2 hover:underline">ver charla</Link>
    ) : null;
  const quien = (f: FilaPresupuesto) => f.dueno ?? "Vos";
  const tituloOtro = (f: FilaPresupuesto) => `Lo tiene ${f.dueno}. Se sigue desde la charla con «Seguir yo».`;

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-border">
        <div className="flex gap-1" role="tablist" aria-label="Presupuestos">
          {PESTANAS.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={pestana === p.id && !q.trim()} onClick={() => elegir(p.id)}
              className={cn("-mb-px min-h-11 border-b-2 px-3 text-[14px]", pestana === p.id && !q.trim() ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {p.titulo} <span className="tabular-nums">({n[p.id]})</span>
            </button>
          ))}
        </div>
        <label className="ml-auto flex min-h-10 w-full items-center gap-2 rounded-lg border border-input bg-background px-2.5 sm:mb-1 sm:w-72">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setCuantas(POR_TANDA); }} placeholder="Buscar por S0, cliente o dirección" aria-label="Buscar presupuestos"
            className="h-9 min-w-0 flex-1 bg-transparent text-[16px] outline-none sm:text-[14px]" />
          {q && <button type="button" onClick={() => setQ("")} aria-label="Borrar la búsqueda"><X className="size-4 text-muted-foreground" /></button>}
        </label>
      </div>

      {lista.isLoading ? (
        <div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : lista.error ? (
        <p className="py-4 text-[14px] text-destructive">{lista.error.message}</p>
      ) : !visibles.length ? (
        <p className="py-6 text-center text-[14px] text-muted-foreground">
          {q.trim() ? "Nada coincide con lo que buscás." : pestana === "curso" ? "No tenés presupuestos en curso." : pestana === "guardados" ? "No hay presupuestos guardados sin mandar." : "Todavía no salió ninguno."}
        </p>
      ) : (
        <>
          {/* Compu: tabla. */}
          <div className="hidden overflow-hidden rounded-xl border border-border md:block">
            <table className="w-full text-[14px]">
              <thead className="bg-muted/40 text-left text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
                <tr><th className="px-3 py-2">Cliente y obra</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2">Origen</th><th className="px-3 py-2">Quién</th><th className="px-3 py-2">Hace cuánto</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibles.map((f) => (
                  <tr key={f.id} onClick={() => abrirFila(f)} title={f.dueno ? tituloOtro(f) : undefined}
                    className={cn(f.dueno ? (bandeja && f.charlaId ? "cursor-pointer text-muted-foreground hover:bg-muted/40" : "text-muted-foreground") : "cursor-pointer hover:bg-muted/60")}>
                    <td className="max-w-0 px-3 py-2">
                      <button type="button" onClick={(e) => { e.stopPropagation(); abrirFila(f); }} disabled={!!f.dueno && !(bandeja && f.charlaId)} className="block w-full truncate text-left font-medium text-foreground disabled:text-muted-foreground">{tituloFila(f)}</button>
                      {f.obra && f.cliente && <span className="block truncate text-[13px] text-muted-foreground">{f.obra}</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono whitespace-nowrap tabular-nums">{f.total ? pesos(f.total) : "—"}</td>
                    <td className="px-3 py-2"><PastillaOrigen origen={f.origen} /></td>
                    <td className="px-3 py-2 whitespace-nowrap">{quien(f)}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{cuando(f.actividad)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{charla(f)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Celular: tarjetas. */}
          <ul className="flex flex-col gap-2 md:hidden">
            {visibles.map((f) => (
              <li key={f.id}>
                <div role="button" tabIndex={0} onClick={() => abrirFila(f)} onKeyDown={(e) => { if (e.key === "Enter") abrirFila(f); }}
                  className={cn("flex min-h-12 flex-col gap-1 rounded-xl border border-border bg-card p-3", f.dueno && "opacity-80")}>
                  <span className="truncate text-[15px] font-medium">{tituloFila(f)}</span>
                  {f.obra && f.cliente && <span className="truncate text-[13px] text-muted-foreground">{f.obra}</span>}
                  <span className="flex flex-wrap items-center gap-2 text-[13px]">
                    <b className="font-mono tabular-nums">{f.total ? pesos(f.total) : "—"}</b>
                    <PastillaOrigen origen={f.origen} />
                    <span className="text-muted-foreground">{quien(f)} · {cuando(f.actividad)}</span>
                    {charla(f)}
                  </span>
                  {f.dueno && <span className="text-[12.5px] text-muted-foreground">{tituloOtro(f)}</span>}
                </div>
              </li>
            ))}
          </ul>
          {todas.length > visibles.length && (
            <p className="text-[13px] text-muted-foreground">
              y {todas.length - visibles.length} más · <button type="button" onClick={() => setCuantas((x) => x + POR_TANDA)} className="text-primary underline-offset-2 hover:underline">Ver más</button>
            </p>
          )}
        </>
      )}
    </section>
  );
}
