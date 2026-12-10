"use client";

import { useEffect, useMemo, useState } from "react";
import { Info, Loader2, Search, X } from "lucide-react";
import { formatDistanceToNowStrict, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { conTarjetaAtrasada, filtrar, momentoDeOrden, telefonoLegible, type CharlaListada, type Filtro } from "@/lib/clientes/vista";
import { deQuePropuesta, diaBA, diaCorto, enPestanaSeguimientos, gruposSeguimiento, lineaSeguimiento, type SeguimientoEnBandeja } from "@/lib/clientes/seguimiento/en-bandeja";
import { Pastilla, PastillaAtrasada, PastillaCanal, PastillaEstado, PastillaGamaAlta, PastillaInicio, PastillaVentana } from "./pastillas";
import { useBuscarCharlas } from "@/hooks/use-clientes-whatsapp";

// La lista de charlas (docs/sofia/crm-propuesta.md §7): filtros «Para vos», «Todas» y
// «Cerradas». Todos ven todas: es una familia, no hay paredes, sólo filtros. Cada fila: quién,
// la pastilla del estado, la última línea, hace cuánto y lo que le queda a la ventana de 24 h.
// Las de gama alta (multidireccional, Layher, instituciones…) llevan su pastilla y, si esperan a una persona, van
// arriba (filtrar en vista.ts).
//
// Arriba de los filtros, la búsqueda (JS, 02/12): en todas las charlas, abiertas y cerradas, por
// nombre, teléfono, la ficha y lo que se escribió. Las cerradas muestran el total y «Ver más».
//
// «Seguimientos» (rediseño de Comercial, etapa 1b): las charlas cuyo último movimiento es un
// seguimiento de propuesta de Tomás, en Contestaron / Salieron hoy / Esperando respuesta. No se
// mezclan en «Todas» ni en «Cerradas».

// `corto`: en el celular las cuatro no entran con el nombre entero (como en la maqueta).
const FILTROS: { id: Filtro; texto: string; corto?: string }[] = [
  { id: "vos", texto: "Para vos" },
  { id: "todas", texto: "Todas" },
  { id: "seguimientos", texto: "Seguimientos", corto: "Seguim." },
  { id: "cerradas", texto: "Cerradas" },
];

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

export function ListaCharlas({
  charlas,
  seguimientos = NINGUNA,
  yo,
  filtro,
  onFiltro,
  actual,
  onElegir,
  onAsomar,
  ahora,
  totalCerradas,
  onMasCerradas,
  cargandoMas,
}: {
  charlas: CharlaListada[];
  /** Las de la pestaña «Seguimientos» (con `seguimiento`). */
  seguimientos?: CharlaListada[];
  yo: string;
  filtro: Filtro;
  onFiltro: (f: Filtro) => void;
  actual: string | null;
  onElegir: (id: string) => void;
  /** El mouse pasó por la charla: se pide de antemano para que abra al toque. */
  onAsomar?: (id: string) => void;
  ahora: number;
  /** Cuántas cerradas hay en total (en `charlas` vienen sólo las últimas). */
  totalCerradas: number;
  onMasCerradas: () => void;
  cargandoMas: boolean;
}) {
  const [texto, setTexto] = useState("");
  const q = useDemorado(texto);
  const buscando = texto.trim().length >= 2;
  const busqueda = useBuscarCharlas(buscando ? q : "");
  // Las que viven en «Seguimientos»: no se mezclan en «Todas» ni en «Cerradas».
  const enSeguimiento = useMemo(() => new Set(seguimientos.filter((c) => enPestanaSeguimientos(c.seguimiento)).map((c) => c.id)), [seguimientos]);
  const grupos = useMemo(() => gruposSeguimiento(seguimientos), [seguimientos]);
  const cerradasCargadas = useMemo(() => charlas.filter((c) => c.estado === "cerrada").length, [charlas]);
  const cuentas = useMemo(() => {
    const c = Object.fromEntries(FILTROS.map((f) => [f.id, filtrar(charlas, f.id, yo, enSeguimiento).length])) as Record<Filtro, number>;
    c.seguimientos = enSeguimiento.size;
    const cerradasEnSeguimiento = seguimientos.filter((x) => x.estado === "cerrada" && enSeguimiento.has(x.id)).length;
    c.cerradas = Math.max(totalCerradas - cerradasEnSeguimiento, c.cerradas);
    return c;
  }, [charlas, seguimientos, yo, totalCerradas, enSeguimiento]);
  const filas = useMemo(() => (filtro === "seguimientos" ? [] : filtrar(charlas, filtro, yo, enSeguimiento)), [charlas, filtro, yo, enSeguimiento]);
  const resultados = busqueda.data?.charlas ?? [];
  const hayMas = filtro === "cerradas" && cerradasCargadas < totalCerradas;

  const fila = (c: CharlaListada) => (
    <FilaLista key={c.id} c={c} yo={yo} actual={actual} onElegir={onElegir} onAsomar={onAsomar} ahora={ahora} />
  );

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
                ? `${resultados.length === 50 ? "Las 50 más recientes" : resultados.length === 1 ? "1 charla" : `${resultados.length} charlas`} en todas, abiertas y cerradas`
                : "Buscando…"}
          </p>
        ) : (
        <div role="group" aria-label="Filtro de charlas" className="flex gap-1 rounded-lg bg-muted p-1">
          {FILTROS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => onFiltro(f.id)}
              className={cn(
                "flex h-9 min-w-0 flex-auto items-center justify-center gap-1 rounded-md px-1 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-colors",
                filtro === f.id && "bg-background text-foreground shadow-sm",
              )}
            >
              {f.corto ? (
                <>
                  <span className="sm:hidden" aria-hidden>{f.corto}</span>
                  <span className="max-sm:sr-only">{f.texto}</span>
                </>
              ) : (
                f.texto
              )}
              <span className="text-[12px] tabular-nums opacity-70">{cuentas[f.id]}</span>
            </button>
          ))}
        </div>
        )}
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {buscando ? (
          <>
            {busqueda.data && resultados.length === 0 && (
              <li className="px-4 py-10 text-center text-[14px] text-muted-foreground">No hay charlas con «{q.trim()}».</li>
            )}
            {resultados.map(fila)}
          </>
        ) : filtro === "seguimientos" ? (
          <VistaSeguimientos grupos={grupos} yo={yo} actual={actual} onElegir={onElegir} onAsomar={onAsomar} />
        ) : (
          <>
            {filas.length === 0 && (
              <li className="px-4 py-10 text-center text-[14px] text-muted-foreground">
                {filtro === "vos" ? "Nada para vos por ahora." : filtro === "cerradas" ? "No hay charlas cerradas." : "Todavía no escribió nadie."}
              </li>
            )}
            {filas.map(fila)}
            {hayMas && (
              <li className="p-3">
                <button
                  type="button"
                  onClick={onMasCerradas}
                  disabled={cargandoMas}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-border text-[14px] font-medium hover:bg-muted disabled:opacity-60"
                >
                  {cargandoMas && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  Ver más ({totalCerradas - cerradasCargadas} anteriores)
                </button>
              </li>
            )}
          </>
        )}
      </ul>
    </div>
  );
}

function FilaLista({
  c,
  yo,
  actual,
  onElegir,
  onAsomar,
  ahora,
}: {
  c: CharlaListada;
  yo: string;
  actual: string | null;
  onElegir: (id: string) => void;
  onAsomar?: (id: string) => void;
  ahora: number;
}) {
  const nombre = c.nombre || telefonoLegible(c.telefono);
  return (
    <li className="border-b border-border">
      <button
        type="button"
        onClick={() => onElegir(c.id)}
        onPointerEnter={(e) => e.pointerType === "mouse" && actual !== c.id && onAsomar?.(c.id)}
        aria-current={actual === c.id ? "true" : undefined}
        className={cn(
          "flex min-h-[4.5rem] w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-muted/60",
          actual === c.id && "bg-hd-boton/10 shadow-[inset_3px_0_0_var(--hd-boton)]",
          actual !== c.id && conTarjetaAtrasada(c, ahora) && "bg-hd-rojo-bg/50 shadow-[inset_3px_0_0_var(--hd-rojo)]",
        )}
      >
        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-[14px] font-semibold text-muted-foreground" aria-hidden>
          {c.nombre ? iniciales(c.nombre) : "#"}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <b className={cn("min-w-0 flex-1 truncate text-[15px]", c.sinLeer > 0 ? "font-semibold" : "font-medium")}>{nombre}</b>
            <span className={cn("shrink-0 text-[12px] tabular-nums", c.sinLeer > 0 ? "font-semibold text-hd-verde" : "text-muted-foreground")}>{hace(momentoDeOrden(c))}</span>
          </span>
          <span className="flex items-center gap-2">
            <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", c.sinLeer > 0 || c.coincidencia ? "text-foreground" : "text-muted-foreground")}>{c.coincidencia ?? c.ultimoResumen ?? "—"}</span>
            {c.sinLeer > 0 && (
              <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-hd-verde px-1.5 text-[11px] font-bold text-white" aria-label={`${c.sinLeer} sin leer`}>
                {c.sinLeer}
              </span>
            )}
          </span>
          <span className="flex flex-wrap items-center gap-1.5">
            <PastillaGamaAlta segmento={c.segmento} />
            <PastillaAtrasada charla={c} ahora={ahora} />
            <PastillaEstado charla={c} yo={yo} />
            <PastillaCanal canal={c.canal} />
            {c.estado !== "cerrada" && <PastillaInicio inicio={c.inicio} ahora={ahora} />}
            {c.estado !== "cerrada" && <PastillaVentana ultimoEntranteAt={c.ultimoEntranteAt} ahora={ahora} corta />}
          </span>
        </span>
      </button>
    </li>
  );
}

type Grupos = ReturnType<typeof gruposSeguimiento<CharlaListada>>;

function TituloGrupo({ texto, n, gris }: { texto: string; n: number; gris?: boolean }) {
  return (
    <li className={cn("sticky top-0 z-[1] flex items-center gap-1.5 border-b border-border bg-muted/90 px-3 py-1.5 text-[12.5px] font-semibold backdrop-blur", gris ? "text-muted-foreground" : "text-foreground")}>
      {texto} <span className="font-normal tabular-nums opacity-70">({n})</span>
    </li>
  );
}

/**
 * La pestaña «Seguimientos» (propuesta §2.1, maqueta C): Contestaron (qué dijo el cliente y qué
 * hizo Tomás), Salieron hoy y Esperando respuesta en gris. Al final, las que contestaron y ya
 * las tiene una persona (están en «Para vos» o «Todas»).
 */
function VistaSeguimientos({
  grupos,
  yo,
  actual,
  onElegir,
  onAsomar,
}: {
  grupos: Grupos;
  yo: string;
  actual: string | null;
  onElegir: (id: string) => void;
  onAsomar?: (id: string) => void;
}) {
  const fila = (c: CharlaListada) => <FilaSeguimiento key={c.id} c={c} yo={yo} actual={actual} onElegir={onElegir} onAsomar={onAsomar} />;
  const vacia = !grupos.contestaron.length && !grupos.hoy.length && !grupos.esperando.length;
  return (
    <>
      <li className="flex items-start gap-2 border-b border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Tomás sigue las propuestas de Joaquín. Las demás siguen a mano.
      </li>
      {vacia && <li className="px-4 py-10 text-center text-[14px] text-muted-foreground">Tomás no está siguiendo ninguna propuesta ahora.</li>}
      {grupos.contestaron.length > 0 && <TituloGrupo texto="Contestaron" n={grupos.contestaron.length} />}
      {grupos.contestaron.map(fila)}
      {grupos.hoy.length > 0 && <TituloGrupo texto="Salieron hoy" n={grupos.hoy.length} />}
      {grupos.hoy.map(fila)}
      {grupos.esperando.length > 0 && <TituloGrupo texto="Esperando respuesta" n={grupos.esperando.length} gris />}
      {grupos.esperando.map(fila)}
      {grupos.pasadas.length > 0 && (
        <>
          <TituloGrupo texto="Contestaron y las tiene una persona" n={grupos.pasadas.length} gris />
          <li className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-border px-3 py-2 text-[13px] text-muted-foreground">
            {grupos.pasadas.map((c, i) => (
              <span key={c.id}>
                <button type="button" onClick={() => onElegir(c.id)} className="font-medium text-foreground underline-offset-2 hover:underline">
                  {c.nombre || telefonoLegible(c.telefono)}
                </button>
                {i < grupos.pasadas.length - 1 ? "," : ""}
              </span>
            ))}
            <span>{grupos.pasadas.length > 1 ? "están" : "está"} en «Para vos» o «Todas».</span>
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

function FilaSeguimiento({
  c,
  yo,
  actual,
  onElegir,
  onAsomar,
}: {
  c: CharlaListada;
  yo: string;
  actual: string | null;
  onElegir: (id: string) => void;
  onAsomar?: (id: string) => void;
}) {
  const s = c.seguimiento!;
  const nombre = c.nombre || telefonoLegible(c.telefono);
  const deQue = deQuePropuesta(s);
  const esperando = s.grupo === "esperando";
  const derecha = s.grupo === "contestaron" ? hace(s.contesto?.at ?? null) : s.grupo === "hoy" ? `salió ${hora(s.enviadoAt)}` : null;
  return (
    <li className="border-b border-border">
      <button
        type="button"
        onClick={() => onElegir(c.id)}
        onPointerEnter={(e) => e.pointerType === "mouse" && actual !== c.id && onAsomar?.(c.id)}
        aria-current={actual === c.id ? "true" : undefined}
        className={cn(
          "flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-muted/60",
          actual === c.id && "bg-hd-boton/10 shadow-[inset_3px_0_0_var(--hd-boton)]",
          esperando && "text-muted-foreground",
        )}
      >
        <span className={cn("mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-[14px] font-semibold text-muted-foreground", esperando && "opacity-70")} aria-hidden>
          {c.nombre ? iniciales(c.nombre) : "#"}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[15px]">
              <b className={cn(c.sinLeer > 0 ? "font-semibold" : "font-medium", esperando && "font-normal")}>{nombre}</b>
              {deQue && <small className="text-[12.5px] font-normal text-muted-foreground"> · {deQue}</small>}
            </span>
            {derecha && <span className={cn("shrink-0 text-[12px] tabular-nums", c.sinLeer > 0 ? "font-semibold text-hd-verde" : "text-muted-foreground")}>{derecha}</span>}
          </span>
          {s.grupo === "contestaron" ? (
            <>
              <span className="line-clamp-2 text-[13.5px] text-foreground">«{s.contesto?.texto}»</span>
              <span className="flex flex-wrap items-center gap-1.5">
                {s.accion && <Pastilla tono="gris" className={TONO_ACCION[s.accion.tono]}>{s.accion.texto}</Pastilla>}
                {c.estado !== "bot" && <PastillaEstado charla={c} yo={yo} />}
              </span>
            </>
          ) : (
            <span className="truncate text-[13px] tabular-nums text-muted-foreground">
              {lineaSeguimiento(s)}
              {esperando && ` · último ${diaCorto(diaBA(new Date(s.enviadoAt)))}`}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}
