"use client";

import Link from "next/link";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useGastoTomas } from "@/hooks/use-parametros-cotizacion";
import { ORIGENES, type DiaGasto, type Origen } from "@/lib/ia/gasto-resumen";

// Gasto de Tomás (JS, 17/12/2026): lo que cuesta la IA de Comercial por día, en dólares. Lo ven
// sólo los socios (la ruta lo exige). Sale de cli_api_mensajes (las respuestas de Tomás) y de
// ia_gasto (lo demás, desde el 17/12). El asistente comercial tiene lo suyo en «Uso».

const usd = (n: number | null) => (n === null ? "—" : `US$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const fechaCorta = (f: string) => new Date(`${f}T12:00:00Z`).toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "numeric", timeZone: "UTC" });
const diaMes = (f: string) => `${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}`;

/** Un tope «redondo» para el eje: 1, 2, 5, 10, 20… por encima del máximo. */
function topeEje(max: number): number {
  if (max <= 0) return 1;
  const paso = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 5, 10].map((m) => m * paso).find((t) => t >= max) ?? 10 * paso;
}

function Dato({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-lg border border-border px-3 py-2.5">
      <p className="text-[12px] text-muted-foreground">{titulo}</p>
      <p className="text-[20px] font-semibold tabular-nums leading-tight">{valor}</p>
      {nota && <p className="text-[12px] text-muted-foreground">{nota}</p>}
    </div>
  );
}

function Grafico({ dias, hoy }: { dias: DiaGasto[]; hoy: string }) {
  const [activo, setActivo] = useState<number | null>(null);
  const tope = topeEje(Math.max(...dias.map((d) => d.usd)));
  const marcas = [tope, tope / 2, 0];
  const total = dias.reduce((s, d) => s + d.usd, 0);
  const sel = activo === null ? null : dias[activo];
  // Etiquetas del eje: cada 7 días contando desde hoy hacia atrás, así hoy siempre tiene la suya.
  const conEtiqueta = (i: number) => (dias.length - 1 - i) % 7 === 0;

  return (
    <div className="rounded-lg border border-border p-3">
      <div className="grid grid-cols-[auto_1fr] gap-x-2">
        <div className="relative h-48 w-14 text-right text-[11px] text-muted-foreground tabular-nums" aria-hidden>
          {marcas.map((m) => (
            <span key={m} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - m / tope) * 100}%` }}>
              {usd(m).replace(",00", "")}
            </span>
          ))}
        </div>
        <div
          className="relative h-48"
          role="img"
          aria-label={`Gasto por día de los últimos ${dias.length} días: en total ${usd(total)}. El detalle está en la tabla «Ver día por día».`}
          onMouseLeave={() => setActivo(null)}
        >
          {marcas.map((m) => (
            <div key={m} className="absolute inset-x-0 border-t border-border/60" style={{ top: `${(1 - m / tope) * 100}%` }} aria-hidden />
          ))}
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {dias.map((d, i) => (
              <button
                key={d.dia}
                type="button"
                className="group flex h-full min-w-0 flex-1 items-end focus:outline-none"
                onMouseEnter={() => setActivo(i)}
                onFocus={() => setActivo(i)}
                onBlur={() => setActivo(null)}
                aria-label={`${fechaCorta(d.dia)}: ${usd(d.usd)}`}
              >
                <span
                  className={`block w-full rounded-t-[4px] ${d.dia === hoy ? "bg-primary/60" : "bg-primary"} ${activo === i ? "opacity-100 ring-2 ring-foreground/30" : activo === null ? "" : "opacity-60"}`}
                  style={{ height: d.usd > 0 ? `max(2px, ${(d.usd / tope) * 100}%)` : 0 }}
                />
              </button>
            ))}
          </div>
          {sel && activo !== null && (
            <div
              // Del lado contrario a la barra, pegado al borde: no la tapa y no se sale (en el celular el
              // gráfico mide menos que el cartel: max-w-full).
              className="pointer-events-none absolute top-1 z-10 w-56 max-w-full rounded-md border border-border bg-popover px-3 py-2 text-[12px] shadow-md"
              style={activo < dias.length / 2 ? { right: 0 } : { left: 0 }}
            >
              <p className="font-medium capitalize">
                {fechaCorta(sel.dia)}
                {sel.dia === hoy && " (hasta ahora)"}
              </p>
              <p className="text-[14px] font-semibold tabular-nums">{usd(sel.usd)}</p>
              {(Object.entries(sel.porOrigen) as [Origen, number][])
                .sort((a, b) => b[1] - a[1])
                .map(([o, v]) => (
                  <p key={o} className="flex justify-between gap-2 text-muted-foreground">
                    <span className="truncate">{ORIGENES[o].etiqueta}</span>
                    <span className="tabular-nums">{usd(v)}</span>
                  </p>
                ))}
            </div>
          )}
        </div>
        <div />
        <div className="relative mt-1 flex h-4 gap-[2px] text-[11px] text-muted-foreground" aria-hidden>
          {dias.map((d, i) => (
            <span key={d.dia} className="relative min-w-0 flex-1">
              {conEtiqueta(i) && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{d.dia === hoy ? "hoy" : diaMes(d.dia)}</span>}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GastoTomas() {
  const [dias, setDias] = useState(30);
  const { data, isLoading, error } = useGastoTomas(dias, true);
  if (isLoading) return <Skeleton className="h-72 w-full" />;
  if (error || !data) return <p className="text-sm text-destructive">{error instanceof Error ? error.message : "No se pudo leer el gasto"}</p>;

  const totalPeriodo = data.porOrigen.reduce((s, o) => s + o.usd, 0);

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <Dato titulo="Hoy" valor={usd(data.hoy)} nota="hasta ahora" />
        <Dato titulo="Ayer" valor={usd(data.ayer)} />
        <Dato titulo="Promedio por día hábil" valor={usd(data.promedioDiaHabil)} nota={`lunes a viernes, últimos ${dias} días`} />
        <Dato titulo="Este mes" valor={usd(data.esteMes)} nota={data.proyeccionMes === null ? undefined : `a este ritmo cierra en ${usd(data.proyeccionMes)}`} />
        <Dato titulo="Mes pasado" valor={usd(data.mesPasado)} />
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[14px] font-medium">Por día</h3>
          <select
            value={dias}
            onChange={(e) => setDias(Number(e.target.value))}
            className="h-9 rounded-md border border-border bg-background px-2 text-[13px]"
            aria-label="Cuántos días mostrar"
          >
            {[30, 60, 90].map((n) => <option key={n} value={n}>Últimos {n} días</option>)}
          </select>
        </div>
        <Grafico dias={data.dias} hoy={data.hoyFecha} />
        <details className="text-[13px]">
          <summary className="cursor-pointer text-muted-foreground">Ver día por día</summary>
          <div className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-border">
            <table className="w-full text-[13px]">
              <thead className="sticky top-0 bg-muted text-left text-[12px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Día</th>
                  <th className="px-3 py-1.5 text-right font-medium">US$</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {[...data.dias].reverse().map((d) => (
                  <tr key={d.dia}>
                    <td className="px-3 py-1.5 capitalize">{fechaCorta(d.dia)}</td>
                    <td className="px-3 py-1.5 text-right">{usd(d.usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>

      <section className="space-y-2">
        <h3 className="text-[14px] font-medium">De qué se fue, últimos {dias} días</h3>
        {!data.porOrigen.length ? (
          <p className="text-[13px] text-muted-foreground">Sin gasto en estos días.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full min-w-[30rem] text-[13px]">
              <thead className="bg-muted/40 text-left text-[12px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Qué</th>
                  <th className="px-3 py-2 text-right font-medium">Pedidos</th>
                  <th className="px-3 py-2 text-right font-medium">US$</th>
                  <th className="px-3 py-2 text-right font-medium">Del total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {data.porOrigen.map((o) => (
                  <tr key={o.origen}>
                    <td className="px-3 py-2">
                      {o.etiqueta}
                      {o.delEquipo && <span className="text-muted-foreground"> · lo usa el equipo</span>}
                    </td>
                    <td className="px-3 py-2 text-right">{o.pedidos.toLocaleString("es-AR")}</td>
                    <td className="px-3 py-2 text-right">{usd(o.usd)}</td>
                    <td className="px-3 py-2 text-right">{totalPeriodo > 0 ? `${Math.round((o.usd / totalPeriodo) * 100)} %` : "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-border font-medium tabular-nums">
                <tr>
                  <td className="px-3 py-2">Total</td>
                  <td />
                  <td className="px-3 py-2 text-right">{usd(Math.round(totalPeriodo * 100) / 100)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-[14px] font-medium">Las charlas que más gastaron, últimos {dias} días</h3>
        {!data.charlas.length ? (
          <p className="text-[13px] text-muted-foreground">Ninguna todavía.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {data.charlas.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2 text-[13px]">
                <Link href={`/comercial/clientes?c=${c.id}`} className="truncate underline underline-offset-2">{c.nombre}</Link>
                <span className="tabular-nums text-muted-foreground">
                  {c.turnos > 0 && `${c.turnos} ${c.turnos === 1 ? "respuesta" : "respuestas"} · `}última {new Date(c.ultimo).toLocaleDateString("es-AR", { day: "numeric", month: "numeric" })} · <span className="text-foreground">{usd(c.usd)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-[12px] text-muted-foreground">
        Es una estimación: sale de los tokens que informa la API en cada pedido, con la lista de precios de Anthropic. La factura real está en la consola de Anthropic.
        Las respuestas de Tomás en las charlas se cuentan desde que arrancó; los documentos, los seguimientos, los mails, la foto de la fachada, «Mejorar con IA» y el cotizador, desde el 17/12/2026.
        El asistente comercial tiene su gasto en «Uso».
      </p>
    </div>
  );
}
