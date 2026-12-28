"use client";

import { useEffect, useMemo, useState } from "react";
import { AlarmClock, ArrowRight, Bot, CalendarClock, CheckCircle2, Clock, Gem, Hand, Info, Loader2, RefreshCw, Search, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { formatDistanceToNowStrict, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { pesos } from "@/components/cotizador/campos";
import { Button } from "@/components/ui/button";
import { conTarjetaAtrasada, momentoDeOrden, telefonoLegible, type CharlaListada } from "@/lib/clientes/vista";
import {
  armarConTomas, armarNecesitan, armarTodo, cuantasNecesitan, cuentasTodo, esAlquilerSimple, esDe, esperaDesde, etapaDe, ETAPAS, lineaNecesitan, montoDeFila,
  pastillasNecesitan, unirSeguimientos, VISTAS, type FiltroTodo, type Persona, type PastillaFila, type Quien, type Vista,
} from "@/lib/clientes/vistas-bandeja";
import {
  deQuePropuesta, diaBA, diaCorto, enPestanaSeguimientos, gruposSeguimiento, lineaSalteo, lineaSeguimiento, resumenCorrida, type SeguimientoEnBandeja,
} from "@/lib/clientes/seguimiento/en-bandeja";
import { Pastilla, PastillaCanal, PastillaPareja } from "./pastillas";
import { useAccionSeguimiento, useBuscarCharlas, useCambiarEstado, useCambioAlInstante } from "@/hooks/use-clientes-whatsapp";

// La lista de charlas, en cuatro vistas por quién tiene que mover (rediseño de Comercial, etapa 4;
// docs/comercial/rediseno/propuesta.md §2.1 y maqueta A a D):
//   · «Te necesitan» (la de entrada): Urgente / Para aprobar / Para contestar y, al final en gris,
//     «Tuyas, esperando al cliente». Cada fila con como mucho tres pastillas y el reloj «espera
//     hace…»; el monto si es una tarjeta. Sólo acá van las negritas de lo sin leer;
//   · «Con Tomás»: en gris, sin negritas, con un punto si hay algo nuevo;
//   · «Seguimientos» (etapa 1b, con las acciones de la 4b: «No es así» en «Contestaron»);
//   · «Todo»: filtros por etapa y alquiler simple (decisión 4), con «Ver más».
// Arriba, la búsqueda en todas las charlas (JS, 02/12) y el selector «Mías / Todo el equipo / por
// persona» (decisión 1). La lógica está en src/lib/clientes/vistas-bandeja.ts (con tests).

function iniciales(t: string) {
  const p = t.replace(/[^\p{L}\s]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] ?? "") + (p[1]?.[0] ?? "")).toUpperCase() || "#";
}

function hace(fecha: string | null): string {
  if (!fecha) return "";
  const d = formatDistanceToNowStrict(parseISO(fecha), { locale: es });
  return d.startsWith("0 ") || /segundo/.test(d) ? "recién" : `hace ${d}`;
}

/** Lo que escribe en la búsqueda, con una pausa corta para no buscar con cada letra. */
function useDemorado(valor: string, ms = 250): string {
  const [v, setV] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return v;
}

const NINGUNA: CharlaListada[] = [];
const NADIE: Persona[] = [];
/** De a cuántas filas muestra «Todo» (después, «Ver más»). */
const DE_A = 60;

export type Elegir = (id: string, o?: { detalle?: boolean }) => void;

export function ListaCharlas({
  charlas,
  seguimientos = NINGUNA,
  yo,
  personas = NADIE,
  vista,
  onVista,
  quien,
  onQuien,
  actual,
  onElegir,
  onAsomar,
  ahora,
  totalCerradas,
  onMasCerradas,
  cargandoMas,
  puedeEditar,
}: {
  charlas: CharlaListada[];
  /** Las de la pestaña «Seguimientos» (con `seguimiento`); pueden ser archivadas que no están en `charlas`. */
  seguimientos?: CharlaListada[];
  yo: Persona;
  /** Las personas del selector («por persona»). */
  personas?: Persona[];
  vista: Vista;
  onVista: (v: Vista) => void;
  quien: Quien;
  onQuien: (q: Quien) => void;
  actual: string | null;
  onElegir: Elegir;
  /** El mouse pasó por la charla: se pide de antemano para que abra al toque. */
  onAsomar?: (id: string) => void;
  ahora: number;
  /** Cuántas archivadas hay en total (en `charlas` vienen sólo las últimas). */
  totalCerradas: number;
  onMasCerradas: () => void;
  cargandoMas: boolean;
  puedeEditar: boolean;
}) {
  const [texto, setTexto] = useState("");
  const q = useDemorado(texto);
  const buscando = texto.trim().length >= 2;
  const busqueda = useBuscarCharlas(buscando ? q : "");
  const [filtroTodo, setFiltroTodo] = useState<FiltroTodo | null>(null);
  const [cuantasTodo, setCuantasTodo] = useState(DE_A);

  // Las charlas con su seguimiento (las archivadas que sólo vienen en `seguimientos` también).
  const { todas, enSeguimiento } = useMemo(() => unirSeguimientos(charlas, seguimientos, (c) => enPestanaSeguimientos(c.seguimiento)), [charlas, seguimientos]);
  const o = useMemo(() => ({ quien, yo, personas, enSeguimiento, ahora }), [quien, yo, personas, enSeguimiento, ahora]);

  const necesitan = useMemo(() => armarNecesitan(todas, o), [todas, o]);
  const conTomas = useMemo(() => armarConTomas(todas, o), [todas, o]);
  const segDeQuien = useMemo(() => seguimientos.filter((c) => esDe(c, quien, yo, personas)), [seguimientos, quien, yo, personas]);
  const grupos = useMemo(() => gruposSeguimiento(segDeQuien), [segDeQuien]);
  const cuentasEtapa = useMemo(() => cuentasTodo(todas, o), [todas, o]);
  const filasTodo = useMemo(() => armarTodo(todas, { ...o, filtro: filtroTodo }), [todas, o, filtroTodo]);
  const cuentas: Record<Vista, number | null> = {
    necesitan: cuantasNecesitan(todas, o),
    tomas: conTomas.length,
    seguimientos: segDeQuien.filter((c) => enPestanaSeguimientos(c.seguimiento)).length,
    todo: null,
  };
  const cerradasCargadas = charlas.filter((c) => c.estado === "cerrada").length;
  // La búsqueda trae la charla sola: si está en la lista, con lo que se sabe de ella (tarjeta,
  // propuesta, seguimiento) para la pastilla de etapa.
  const resultados = useMemo(() => {
    const porId = new Map(todas.map((c) => [c.id, c]));
    return (busqueda.data?.charlas ?? []).map((r) => {
      const c = porId.get(r.id);
      return c ? { ...c, coincidencia: r.coincidencia } : r;
    });
  }, [busqueda.data, todas]);

  const props = { yo: yo.id, miNombre: yo.nombre, actual, onElegir, onAsomar, ahora, puedeEditar, enSeguimiento };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-2 border-b border-border p-2">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setTexto("")}
            placeholder="Buscar nombre, teléfono, dirección o mensaje"
            aria-label="Buscar en todas las charlas"
            className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-9 text-[14px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-hd-boton/40 [&::-webkit-search-cancel-button]:hidden"
          />
          {texto && (
            <button type="button" onClick={() => setTexto("")} aria-label="Borrar la búsqueda" className="absolute right-1 flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
              <X className="size-4" />
            </button>
          )}
        </label>
        {buscando ? (
          <p className="flex h-6 items-center gap-2 px-1 text-[13px] text-muted-foreground" aria-live="polite">
            {busqueda.isFetching && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            {busqueda.error
              ? busqueda.error.message
              : busqueda.data
                ? `${resultados.length === 50 ? "Las 50 más recientes" : resultados.length === 1 ? "1 charla" : `${resultados.length} charlas`} en todas, abiertas y archivadas`
                : "Buscando…"}
          </p>
        ) : (
          <>
            <div role="tablist" aria-label="Vistas de la bandeja" className="flex gap-1 rounded-lg bg-muted p-1">
              {VISTAS.map((v) => {
                const n = cuentas[v.id];
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="tab"
                    aria-selected={vista === v.id}
                    onClick={() => onVista(v.id)}
                    title={v.texto}
                    className={cn(
                      "flex h-9 min-w-0 flex-auto items-center justify-center gap-1 rounded-md px-1 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors",
                      vista === v.id && "bg-background text-foreground shadow-sm",
                    )}
                  >
                    <span className="sm:hidden" aria-hidden>{v.corto}</span>
                    <span className="max-sm:sr-only">{v.texto}</span>
                    {n !== null && (
                      <span className={cn("text-[12px] tabular-nums", v.id === "necesitan" && n > 0 ? "rounded-full bg-hd-rojo px-1.5 font-semibold text-white" : "opacity-70")}>{n}</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={quien}
                onChange={(e) => onQuien(e.target.value as Quien)}
                aria-label="Qué charlas ver"
                className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-[13.5px] sm:flex-none"
              >
                <option value="mias">Mías</option>
                <option value="equipo">Todo el equipo</option>
                {personas.length > 0 && (
                  <optgroup label="Por persona">
                    {personas.map((p) => (
                      <option key={p.id} value={`p:${p.id}`}>{p.id === yo.id ? `${p.nombre} (vos)` : p.nombre}</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </>
        )}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {buscando ? (
          <>
            {busqueda.data && resultados.length === 0 && <Vacio>No hay charlas con «{q.trim()}».</Vacio>}
            {resultados.map((c) => <FilaTodo key={c.id} c={c} {...props} />)}
          </>
        ) : vista === "necesitan" ? (
          <VistaNecesitan g={necesitan} conTomas={conTomas.length} siguiendo={cuentas.seguimientos ?? 0} props={props} />
        ) : vista === "tomas" ? (
          <VistaConTomas filas={conTomas} todas={todas} o={o} props={props} />
        ) : vista === "seguimientos" ? (
          <VistaSeguimientos grupos={grupos} hoy={diaBA(new Date(ahora))} onVista={onVista} props={props} />
        ) : (
          <>
            <li className="flex flex-wrap gap-1.5 border-b border-border px-2 py-2">
              {[...ETAPAS.map((e) => ({ id: e.id as FiltroTodo, texto: e.plural })), { id: "alquiler" as FiltroTodo, texto: "Alquiler simple" }].map((f) => {
                // Las archivadas que no se cargaron todavía sólo se pueden contar con «Todo el equipo».
                const n = f.id === "archivada" && quien === "equipo" ? Math.max(cuentasEtapa.archivada, totalCerradas - seguimientos.filter((s) => s.estado === "cerrada" && enSeguimiento.has(s.id)).length) : cuentasEtapa[f.id];
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filtroTodo === f.id}
                    onClick={() => {
                      setFiltroTodo((x) => (x === f.id ? null : f.id));
                      setCuantasTodo(DE_A);
                    }}
                    className={cn(
                      "inline-flex h-8 items-center gap-1 rounded-full border border-border px-2.5 text-[12.5px] font-medium text-muted-foreground hover:bg-muted",
                      filtroTodo === f.id && "border-foreground bg-foreground text-background hover:bg-foreground",
                    )}
                  >
                    {f.texto} <span className="tabular-nums opacity-70">{n}</span>
                  </button>
                );
              })}
            </li>
            {filasTodo.length === 0 && <Vacio>{filtroTodo ? "No hay charlas en esta etapa." : "Todavía no escribió nadie."}</Vacio>}
            {filasTodo.slice(0, cuantasTodo).map((c) => <FilaTodo key={c.id} c={c} {...props} />)}
            {filasTodo.length > cuantasTodo ? (
              <VerMas onClick={() => setCuantasTodo((n) => n + DE_A)}>Ver más (quedan {filasTodo.length - cuantasTodo})</VerMas>
            ) : (filtroTodo === null || filtroTodo === "archivada") && cerradasCargadas < totalCerradas ? (
              <VerMas onClick={onMasCerradas} cargando={cargandoMas}>Ver más ({totalCerradas - cerradasCargadas} archivadas anteriores)</VerMas>
            ) : null}
          </>
        )}
      </ul>
    </div>
  );
}

function Vacio({ children }: { children: React.ReactNode }) {
  return <li className="px-4 py-10 text-center text-[14px] text-muted-foreground">{children}</li>;
}

function VerMas({ onClick, cargando, children }: { onClick: () => void; cargando?: boolean; children: React.ReactNode }) {
  return (
    <li className="p-3">
      <button type="button" onClick={onClick} disabled={cargando} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border text-[14px] font-medium hover:bg-muted disabled:opacity-60">
        {cargando && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {children}
      </button>
    </li>
  );
}

function TituloGrupo({ texto, n, tono }: { texto: string; n: number; tono?: "rojo" | "ambar" | "gris" }) {
  return (
    <li
      className={cn(
        "sticky top-0 z-[1] flex items-center gap-1.5 border-b border-border bg-muted/90 px-3 py-1.5 text-[12.5px] font-semibold backdrop-blur",
        tono === "rojo" ? "text-hd-rojo" : tono === "ambar" ? "text-hd-ambar" : tono === "gris" ? "text-muted-foreground" : "text-foreground",
      )}
    >
      {texto} <span className="font-normal tabular-nums opacity-70">({n})</span>
    </li>
  );
}

function Franja({ icono, children, tono }: { icono: React.ReactNode; children: React.ReactNode; tono?: "verde" }) {
  return (
    <li className={cn("flex items-start gap-2 border-b border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground", tono === "verde" && "bg-hd-verde/10 text-hd-verde")}>
      <span className="mt-0.5 shrink-0">{icono}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </li>
  );
}

type PropsFila = {
  yo: string;
  /** Mi nombre de pila: la pastilla de la pareja (JS, 28/12). */
  miNombre: string;
  actual: string | null;
  onElegir: Elegir;
  onAsomar?: (id: string) => void;
  ahora: number;
  puedeEditar: boolean;
  enSeguimiento: ReadonlySet<string>;
};

const ICONOS: Record<NonNullable<PastillaFila["icono"]>, React.ReactNode> = {
  reloj: <Clock className="size-3" aria-hidden />,
  alarma: <AlarmClock className="size-3" aria-hidden />,
  gema: <Gem className="size-3" aria-hidden />,
  calendario: <CalendarClock className="size-3" aria-hidden />,
};

function PastillaDeFila({ p }: { p: PastillaFila }) {
  return (
    <Pastilla tono={p.tono} className={cn(p.fuerte && "font-semibold", p.icono === "reloj" && "tabular-nums")}>
      {p.icono && ICONOS[p.icono]} {p.texto}
    </Pastilla>
  );
}

function Avatar({ c, chico }: { c: CharlaListada; chico?: boolean }) {
  return (
    <span className={cn("mt-0.5 flex shrink-0 items-center justify-center rounded-full bg-muted font-semibold text-muted-foreground", chico ? "size-8 text-[12px]" : "size-10 text-[14px]")} aria-hidden>
      {c.nombre ? iniciales(c.nombre) : "#"}
    </span>
  );
}

const nombreDe = (c: CharlaListada) => c.nombre || telefonoLegible(c.telefono);

/**
 * El botón de la fila (toda la fila abre la charla). Con `extra`, algo al costado, y con `pie`,
 * algo abajo, que no son parte del botón (un botón no puede tener otro adentro).
 */
function Fila({ c, p, gris, detalle, children, extra, pie, className }: { c: CharlaListada; p: PropsFila; gris?: boolean; detalle?: boolean; children: React.ReactNode; extra?: React.ReactNode; pie?: React.ReactNode; className?: string }) {
  const actual = p.actual === c.id;
  return (
    <li className={cn("border-b border-border", actual && "bg-hd-boton/10 shadow-[inset_3px_0_0_var(--hd-boton)]", className)}>
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={() => p.onElegir(c.id, detalle ? { detalle: true } : undefined)}
          onPointerEnter={(e) => e.pointerType === "mouse" && !actual && p.onAsomar?.(c.id)}
          aria-current={actual ? "true" : undefined}
          className={cn("flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5 text-left hover:bg-muted/60", gris && "text-muted-foreground", pie && "pb-1")}
        >
          {children}
        </button>
        {extra && <span className="flex shrink-0 items-center pr-2">{extra}</span>}
      </div>
      {pie && <div className="flex flex-wrap items-center gap-1.5 pr-3 pb-2 pl-16">{pie}</div>}
    </li>
  );
}

// ── «Te necesitan» ─────────────────────────────────────────────────────────────────────

type GruposNecesitan = ReturnType<typeof armarNecesitan<CharlaListada>>;

function VistaNecesitan({ g, conTomas, siguiendo, props }: { g: GruposNecesitan; conTomas: number; siguiendo: number; props: PropsFila }) {
  const vacia = !g.urgente.length && !g.aprobar.length && !g.contestar.length;
  return (
    <>
      {vacia && (
        <li className="flex flex-col items-center gap-1 px-4 py-10 text-center text-[14px] text-muted-foreground">
          <CheckCircle2 className="size-7 text-hd-verde" aria-hidden />
          <b className="text-[15px] text-foreground">Nadie te necesita.</b>
          <span>Tomás atiende {conTomas === 1 ? "1 charla" : `${conTomas} charlas`} y sigue {siguiendo === 1 ? "1 propuesta" : `${siguiendo} propuestas`}.</span>
        </li>
      )}
      {g.urgente.length > 0 && <TituloGrupo texto="Urgente" n={g.urgente.length} tono="rojo" />}
      {g.urgente.map((c) => <FilaNecesitan key={c.id} c={c} p={props} />)}
      {g.aprobar.length > 0 && <TituloGrupo texto="Para aprobar" n={g.aprobar.length} tono="ambar" />}
      {g.aprobar.map((c) => <FilaNecesitan key={c.id} c={c} p={props} />)}
      {g.contestar.length > 0 && <TituloGrupo texto="Para contestar" n={g.contestar.length} />}
      {g.contestar.map((c) => <FilaNecesitan key={c.id} c={c} p={props} />)}
      {g.esperandoCliente.length > 0 && <TituloGrupo texto="Tuyas, esperando al cliente" n={g.esperandoCliente.length} tono="gris" />}
      {g.esperandoCliente.map((c) => (
        <Fila key={c.id} c={c} p={props} gris>
          <Avatar c={c} chico />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium">{nombreDe(c)}</span>
              <span className="shrink-0 text-[12px] tabular-nums">{hace(momentoDeOrden(c))}</span>
            </span>
            <span className="truncate text-[13px]">Contestaste: esperando al cliente{c.ultimoResumen ? ` · ${c.ultimoResumen}` : ""}</span>
          </span>
        </Fila>
      ))}
    </>
  );
}

function FilaNecesitan({ c, p }: { c: CharlaListada; p: PropsFila }) {
  const monto = montoDeFila(c);
  const atrasada = conTarjetaAtrasada(c, p.ahora);
  const sinTomar = p.puedeEditar && c.estado === "derivada";
  return (
    <Fila
      c={c}
      p={p}
      detalle={!!c.okDesde}
      className={cn(p.actual !== c.id && atrasada && "bg-hd-rojo-bg/50 shadow-[inset_3px_0_0_var(--hd-rojo)]")}
      extra={sinTomar ? <BotonTomar id={c.id} /> : undefined}
    >
      <Avatar c={c} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline gap-2">
          <b className={cn("min-w-0 flex-1 truncate text-[15px]", c.sinLeer > 0 ? "font-semibold" : "font-medium")}>{nombreDe(c)}</b>
          {monto === "sin_precio" ? (
            <span className="shrink-0 text-[12.5px] text-muted-foreground">sin precio</span>
          ) : monto !== null ? (
            <span className="shrink-0 font-mono text-[13px] font-semibold tabular-nums">{pesos(monto)}</span>
          ) : (
            <span className={cn("shrink-0 text-[12px] tabular-nums", c.sinLeer > 0 ? "font-semibold text-hd-verde" : "text-muted-foreground")}>{hace(esperaDesde(c))}</span>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", c.sinLeer > 0 ? "text-foreground" : "text-muted-foreground")}>{lineaNecesitan(c, p.ahora)}</span>
          {c.sinLeer > 0 && (
            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-hd-verde px-1.5 text-[11px] font-bold text-white" aria-label={`${c.sinLeer} sin leer`}>
              {c.sinLeer}
            </span>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          {pastillasNecesitan(c, p.yo, p.ahora).map((x) => <PastillaDeFila key={x.texto} p={x} />)}
          <PastillaPareja pareja={c.pareja} miNombre={p.miNombre} />
        </span>
      </span>
    </Fila>
  );
}

/** «Tomar» en la fila de una sin tomar: te hace dueño (la caja se abre en la charla). */
function BotonTomar({ id }: { id: string }) {
  const cambiar = useCambiarEstado(id);
  const cambioAlInstante = useCambioAlInstante(id);
  return (
    <Button
      variant="outline"
      className="h-9 gap-1 px-2.5 text-[13px]"
      disabled={cambiar.isPending}
      onClick={() => {
        // Es una sin tomar: se ve tuya al instante.
        toast.success("La tomaste: ahora es tuya.");
        // Si no sale, avisa useCambiarEstado (este botón ya no está: la fila pasó a ser tuya).
        const alInstante = cambioAlInstante({ accion: "tomar" });
        cambiar.mutate({ accion: "tomar", alInstante }, { onError: (e) => !alInstante && toast.error(e.message) });
      }}
    >
      {cambiar.isPending ? <Loader2 className="animate-spin" /> : <Hand />} Tomar
    </Button>
  );
}

// ── «Con Tomás» ────────────────────────────────────────────────────────────────────────

function VistaConTomas({ filas, todas, o, props }: { filas: CharlaListada[]; todas: CharlaListada[]; o: { quien: Quien; yo: Persona; personas: Persona[] }; props: PropsFila }) {
  const hoy = diaBA(new Date(props.ahora));
  const nuevas = todas.filter((c) => diaBA(new Date(c.createdAt)) === hoy && esDe(c, o.quien, o.yo, o.personas)).length;
  return (
    <>
      {nuevas > 0 && <Franja icono={<Bot className="size-3.5" />}>Hoy: {nuevas === 1 ? "1 consulta nueva" : `${nuevas} consultas nuevas`}.</Franja>}
      {filas.length === 0 && <Vacio>Tomás no está atendiendo nada{o.quien === "mias" ? " tuyo" : ""}.</Vacio>}
      {filas.map((c) => (
        <Fila key={c.id} c={c} p={props} gris>
          <span className="relative">
            <Avatar c={c} />
            {c.sinLeer > 0 && <span className="absolute -top-0.5 -left-0.5 size-2.5 rounded-full border-2 border-background bg-muted-foreground" title="Algo nuevo" />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{nombreDe(c)}</span>
              <span className="shrink-0 text-[12px] tabular-nums">{hace(c.ultimoMensajeAt ?? c.createdAt)}</span>
            </span>
            <span className="truncate text-[13.5px]">{c.tarea ? `${c.tarea} · ` : ""}{c.ultimoResumen ?? "—"}</span>
            {(c.canal || c.programado || esAlquilerSimple(c) || c.pareja) && (
              <span className="flex flex-wrap items-center gap-1.5">
                <PastillaPareja pareja={c.pareja} miNombre={props.miNombre} />
                <PastillaCanal canal={c.canal} />
                {c.programado && <Pastilla tono="gris"><Clock className="size-3" aria-hidden /> WhatsApp a las 8:00</Pastilla>}
                {esAlquilerSimple(c) && <Pastilla tono="suave">Alquiler simple</Pastilla>}
              </span>
            )}
          </span>
        </Fila>
      ))}
    </>
  );
}

// ── «Seguimientos» ─────────────────────────────────────────────────────────────────────

type Grupos = ReturnType<typeof gruposSeguimiento<CharlaListada>>;

/**
 * La pestaña «Seguimientos» (propuesta §2.1, maqueta C): la franja de la corrida de hoy,
 * Contestaron (qué dijo el cliente, qué hizo Tomás y «No es así»), Salieron hoy y Esperando
 * respuesta en gris. Al final, las que contestaron y ya están en «Te necesitan».
 */
function VistaSeguimientos({ grupos, hoy, onVista, props }: { grupos: Grupos; hoy: string; onVista: (v: Vista) => void; props: PropsFila }) {
  const vacia = !grupos.contestaron.length && !grupos.hoy.length && !grupos.esperando.length;
  const corrida = resumenCorrida([...grupos.contestaron, ...grupos.hoy, ...grupos.esperando], hoy);
  const fila = (c: CharlaListada) => <FilaSeguimiento key={c.id} c={c} p={props} hoy={hoy} />;
  return (
    <>
      {corrida && (
        <Franja icono={<RefreshCw className="size-3.5" />}>
          Hoy, corrida de las 10: {corrida.mandados === 1 ? "1 mandado" : `${corrida.mandados} mandados`} · {corrida.salteados === 1 ? "1 salteado" : `${corrida.salteados} salteados`}
        </Franja>
      )}
      <Franja icono={<Info className="size-3.5" />}>Tomás sigue las propuestas de Joaquín. Las demás siguen a mano.</Franja>
      {vacia && <Vacio>Tomás no está siguiendo ninguna propuesta ahora.</Vacio>}
      {grupos.contestaron.length > 0 && <TituloGrupo texto="Contestaron" n={grupos.contestaron.length} />}
      {grupos.contestaron.map(fila)}
      {grupos.hoy.length > 0 && <TituloGrupo texto="Salieron hoy" n={grupos.hoy.length} />}
      {grupos.hoy.map(fila)}
      {grupos.esperando.length > 0 && <TituloGrupo texto="Esperando respuesta" n={grupos.esperando.length} tono="gris" />}
      {grupos.esperando.map(fila)}
      {grupos.pasadas.length > 0 && (
        <>
          <TituloGrupo texto="Necesitan algo" n={grupos.pasadas.length} tono="gris" />
          <li className="border-b border-border">
            <button type="button" onClick={() => onVista("necesitan")} className="flex w-full items-start gap-2 px-3 py-2 text-left text-[13px] text-muted-foreground hover:bg-muted/60">
              <ArrowRight className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>
                <span className="font-medium text-foreground">{grupos.pasadas.map(nombreDe).join(", ").replace(/, ([^,]*)$/, " y $1")}</span>{" "}
                {grupos.pasadas.length > 1 ? "están" : "está"} en «Te necesitan».
              </span>
            </button>
          </li>
        </>
      )}
    </>
  );
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit" });

const TONO_ACCION: Record<NonNullable<SeguimientoEnBandeja["accion"]>["tono"], string> = {
  verde: "bg-hd-verde/15 text-hd-verde",
  gris: "bg-muted text-muted-foreground",
  ambar: "bg-hd-ambar-bg text-hd-ambar",
};

function FilaSeguimiento({ c, p, hoy }: { c: CharlaListada; p: PropsFila; hoy: string }) {
  const s = c.seguimiento!;
  const deQue = deQuePropuesta(s);
  const esperando = s.grupo === "esperando";
  const derecha = s.grupo === "contestaron" ? hace(s.contesto?.at ?? null) : s.grupo === "hoy" ? `salió ${hora(s.enviadoAt)}` : null;
  const salteo = lineaSalteo(s, hoy);
  return (
    <Fila c={c} p={p} gris={esperando} pie={s.grupo === "contestaron" && s.puedeDeshacer && p.puedeEditar ? <NoEsAsi id={c.id} /> : undefined}>
      <Avatar c={c} chico={esperando} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[15px]">
            <span className={cn("font-medium", esperando && "font-normal")}>{nombreDe(c)}</span>
            {deQue && <small className="text-[12.5px] font-normal text-muted-foreground"> · {deQue}</small>}
          </span>
          {derecha && <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{derecha}</span>}
        </span>
        {s.grupo === "contestaron" ? (
          <>
            <span className="line-clamp-2 text-[13.5px] text-foreground">«{s.contesto?.texto}»</span>
            <span className="flex flex-wrap items-center gap-1.5">
              {s.accion && <Pastilla tono="gris" className={TONO_ACCION[s.accion.tono]}>{s.accion.texto}</Pastilla>}
            </span>
          </>
        ) : (
          <>
            <span className="truncate text-[13px] tabular-nums text-muted-foreground">
              {lineaSeguimiento(s)}
              {esperando && !s.pausa && !s.noSeguir && ` · último ${diaCorto(diaBA(new Date(s.enviadoAt)))}`}
            </span>
            {salteo && !s.pausa && !s.noSeguir && <span className="truncate text-[12.5px] text-muted-foreground">{salteo}</span>}
          </>
        )}
      </span>
    </Fila>
  );
}

/**
 * «No es así» (etapa 4b): deshace lo que marcó Tomás (una perdida o una fecha). Reabre la
 * oportunidad en Odoo, así que pide confirmar en el mismo renglón.
 */
function NoEsAsi({ id }: { id: string }) {
  const [confirmar, setConfirmar] = useState(false);
  const accion = useAccionSeguimiento(id);
  if (!confirmar) {
    return (
      <Button variant="ghost" className="h-8 gap-1 px-2 text-[13px] text-primary" onClick={() => setConfirmar(true)}>
        <Undo2 className="size-3.5" aria-hidden /> No es así
      </Button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-[13px]" role="group" aria-label="Deshacer lo que marcó Tomás">
      <span>Deshacer lo que marcó Tomás?</span>
      <Button
        className="h-8 px-2.5 text-[13px]"
        disabled={accion.isPending}
        onClick={() => accion.mutate({ accion: "no_es_asi" }, { onSuccess: (r) => toast.success(r.texto), onError: (err) => toast.error(err.message), onSettled: () => setConfirmar(false) })}
      >
        {accion.isPending && <Loader2 className="animate-spin" aria-hidden />} Sí, deshacer
      </Button>
      <Button variant="ghost" className="h-8 px-2 text-[13px]" onClick={() => setConfirmar(false)}>No</Button>
    </span>
  );
}

// ── «Todo» (y la búsqueda) ─────────────────────────────────────────────────────────────

const TEXTO_ETAPA = Object.fromEntries(ETAPAS.map((e) => [e.id, e.texto]));

function FilaTodo({ c, ...p }: { c: CharlaListada } & PropsFila) {
  const etapa = etapaDe(c, p.enSeguimiento);
  const duenio = c.estado === "humano" && c.asistente ? (c.asistente.id === p.yo ? "Vos" : c.asistente.nombre) : c.estado === "bot" ? "Con Tomás" : c.estado === "cerrada" ? "Nadie" : "Sin tomar";
  const linea = [c.propuesta, c.coincidencia ?? c.ultimoResumen].filter(Boolean).join(" · ") || "—";
  return (
    <Fila c={c} p={p} gris={etapa === "archivada"}>
      <Avatar c={c} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{nombreDe(c)}</span>
          <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">{hace(momentoDeOrden(c))}</span>
        </span>
        <span className={cn("truncate text-[13.5px]", c.coincidencia ? "text-foreground" : "text-muted-foreground")}>{linea}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          <Pastilla tono={etapa === "archivada" ? "gris" : "suave"}>{TEXTO_ETAPA[etapa]}</Pastilla>
          <Pastilla tono={duenio === "Con Tomás" || duenio === "Nadie" ? "gris" : duenio === "Sin tomar" ? "ambar" : "coral"}>{duenio}</Pastilla>
          {esAlquilerSimple(c) ? <Pastilla tono="suave">Alquiler simple</Pastilla> : <PastillaCanal canal={c.canal} />}
          <PastillaPareja pareja={c.pareja} miNombre={p.miNombre} />
        </span>
      </span>
    </Fila>
  );
}
