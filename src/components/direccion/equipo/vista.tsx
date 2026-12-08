"use client";

// Vista de Equipo (docs/direccion/equipo/propuesta.md §3): fila de cifras, «Para revisar
// hoy», producción por día hábil con la serie de 8 semanas, y cartera y resultado.
// Orden alfabético y sin totales por persona para comparar: sirve para seguir a cada una
// (y ver qué tiene atrasado), no para rankear. Cada número abre su desglose.

import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { fcorta, flarga, nf } from "@/lib/direccion/formato";
import { resumenRevisar } from "@/lib/direccion/calculo/equipo-armar";
import { DIAS_FECHA_VIEJA, DIAS_QUIETA, ETIQUETA_TAREA, TAREAS, porDia, type DetalleEquipo, type FilaPersona } from "@/lib/direccion/calculo/equipo-reglas";
import type { NodoRef, ResultadoPantalla } from "@/lib/direccion/tipos";
import { useDireccion, useFormato } from "../contexto";
import { FilaCifras, TarjetaCifra } from "../tarjetas";
import { AvisoGris, Caja } from "../ventas/secciones";

const TH = "py-1.5 pr-3 text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground align-bottom";
const TD = "py-2 pr-3 align-top tabular-nums";

/** Un número que abre un desglose. */
function Celda({ nodo, children, tono }: { nodo: NodoRef; children: React.ReactNode; tono?: "aten" | "gris" }) {
  const { abrirNodo } = useDireccion();
  return (
    <button
      type="button"
      onClick={() => abrirNodo(nodo)}
      className={cn(
        "min-h-8 text-left font-semibold underline decoration-dotted decoration-[1.5px] underline-offset-[3px] hover:text-primary focus-visible:outline-2 focus-visible:outline-ring",
        tono === "aten" && "text-(--dir-aten)",
        tono === "gris" && "font-medium text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Nombre({ p }: { p: FilaPersona }) {
  const { abrirNodo } = useDireccion();
  return (
    <button type="button" onClick={() => abrirNodo({ tipo: "equipo_persona", v: p.clave })} className="inline-flex min-h-8 items-center gap-0.5 font-semibold hover:text-primary focus-visible:outline-2 focus-visible:outline-ring">
      {p.nombre}
      <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
    </button>
  );
}

const SinDato = () => <span className="text-muted-foreground" title="No se pudo leer">s/d</span>;

/** Barritas de las 8 semanas (la última, en curso, más clara). */
function Serie({ valores, parcial }: { valores: number[]; parcial: boolean }) {
  const max = Math.max(1, ...valores);
  const w = 5;
  const gap = 2;
  const h = 18;
  return (
    <svg width={valores.length * (w + gap)} height={h} className="inline-block align-middle text-muted-foreground" aria-hidden>
      {valores.map((v, i) => {
        const alto = v ? Math.max(2, Math.round((v / max) * h)) : 1;
        return <rect key={i} x={i * (w + gap)} y={h - alto} width={w} height={alto} rx={1} className={cn("fill-current", parcial && i === valores.length - 1 ? "opacity-30" : "opacity-70")} />;
      })}
    </svg>
  );
}

function ParaRevisar({ d }: { d: DetalleEquipo }) {
  const lista = (p: FilaPersona, s: string): NodoRef => ({ tipo: "equipo_lista", v: p.clave, s });
  return (
    <Caja titulo="Para revisar hoy" der={<span>Foto de hoy, {fcorta(d.hoy)} · orden alfabético</span>}>
      {/* Escritorio */}
      <div className="overflow-x-auto max-md:hidden">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b">
              <th className={TH}>Persona</th>
              <th className={TH}>Facturas vencidas<br />sin gestión 7 d</th>
              <th className={TH}>Contratos con<br />devolución vencida</th>
              <th className={TH}>Vencen en<br />7 días</th>
              <th className={TH}>Propuestas quietas<br />+{DIAS_QUIETA} d / abiertas</th>
              <th className={TH}>Borradores<br />de 1 a 3 meses</th>
            </tr>
          </thead>
          <tbody>
            {d.personas.map((p) => {
              const r = p.revisar;
              return (
                <tr key={p.clave} className="border-b last:border-0">
                  <td className={TD}><Nombre p={p} /></td>
                  <td className={TD}>
                    {r.cobranzas == null ? <SinDato /> : <Celda nodo={lista(p, "cobranzas")} tono={r.cobranzas.n ? undefined : "gris"}>{r.cobranzas.n}{r.cobranzas.diasMax ? <span className="font-normal text-muted-foreground"> · la más vieja {r.cobranzas.diasMax} d</span> : null}</Celda>}
                  </td>
                  <td className={TD}>
                    {r.contratosVencidos == null ? <SinDato /> : (
                      <Celda nodo={lista(p, "contratos")} tono={r.contratosVencidos.n ? undefined : "gris"}>
                        {r.contratosVencidos.n}
                        {r.contratosVencidos.medianaDias != null && <span className="font-normal text-muted-foreground"> · mediana {r.contratosVencidos.medianaDias} d</span>}
                        {r.contratosVencidos.viejos > 0 && <span className="font-normal text-(--dir-aten)"> ⚠ {r.contratosVencidos.viejos}</span>}
                      </Celda>
                    )}
                  </td>
                  <td className={TD}>{r.vencen7 == null ? <SinDato /> : <Celda nodo={lista(p, "vencen")} tono={r.vencen7 ? undefined : "gris"}>{r.vencen7}</Celda>}</td>
                  <td className={TD}>
                    {r.propuestas == null ? <SinDato /> : <Celda nodo={lista(p, "propuestas")} tono={r.propuestas.quietas ? undefined : "gris"}>{nf(r.propuestas.quietas)}<span className="font-normal text-muted-foreground"> de {nf(r.propuestas.abiertas)}</span></Celda>}
                  </td>
                  <td className={TD}>{r.borradores == null ? <SinDato /> : <Celda nodo={lista(p, "borradores")} tono={r.borradores ? undefined : "gris"}>{r.borradores}</Celda>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted-foreground">⚠ Más de {DIAS_FECHA_VIEJA} días de devolución vencida suele ser una fecha que nadie corrió: revisar el contrato. Tocá un número para ver los documentos, con su link a Odoo.</p>
      </div>
      {/* Celular */}
      <ul className="divide-y md:hidden">
        {d.personas.map((p) => {
          const items = resumenRevisar(p);
          return (
            <li key={p.clave}>
              <PersonaCelular p={p} texto={items.length ? items.join(" · ") : "Nada atrasado"} />
            </li>
          );
        })}
      </ul>
    </Caja>
  );
}

function PersonaCelular({ p, texto }: { p: FilaPersona; texto: string }) {
  const { abrirNodo } = useDireccion();
  return (
    <button type="button" onClick={() => abrirNodo({ tipo: "equipo_persona", v: p.clave })} className="flex min-h-14 w-full items-center gap-2 py-2 text-left">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{p.nombre}</span>
        <span className="block text-[13px] text-muted-foreground">{texto}</span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
    </button>
  );
}

function Produccion({ d }: { d: DetalleEquipo }) {
  const parcial = d.semanas[d.semanas.length - 1]?.parcial ?? false;
  const kpi: Partial<Record<(typeof TAREAS)[number], string>> = { presupuestos: "eq_presupuestos", renovaciones: "eq_renovaciones", facturas: "eq_facturas", cobranza: "eq_cobranza" };
  const otros = [
    d.otros.presupuestosSistema ? `el sistema ${nf(d.otros.presupuestosSistema)} presupuestos` : null,
    ...d.otros.presupuestosOtros.map((o) => `${o.nombre.split(" ")[0]} ${nf(o.n)}`),
  ].filter(Boolean);
  return (
    <Caja titulo="Producción" der={<span>Por día hábil, {fcorta(d.periodo.desde)} al {fcorta(d.periodo.hasta)} ({d.periodo.habiles} días) · barras: 8 semanas</span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-[13px]">
          <thead>
            <tr className="border-b">
              <th className={cn(TH, "sticky left-0 bg-card")}>Persona</th>
              {TAREAS.map((t) => <th key={t} className={TH}>{ETIQUETA_TAREA[t]}</th>)}
            </tr>
          </thead>
          <tbody>
            {d.personas.map((p) => (
              <tr key={p.clave} className="border-b last:border-0">
                <td className={cn(TD, "sticky left-0 bg-card")}><Nombre p={p} /></td>
                {TAREAS.map((t) => {
                  const v = porDia(p.total[t], d.periodo.habiles);
                  const k = kpi[t];
                  const texto = v == null ? "—" : nf(v, 1);
                  return (
                    <td key={t} className={TD} title={`${nf(p.total[t])} en el período`}>
                      <span className="inline-flex items-center gap-2">
                        {k ? <Celda nodo={{ tipo: k }} tono={p.total[t] ? undefined : "gris"}>{texto}</Celda> : <span className={cn("font-semibold", !p.total[t] && "font-medium text-muted-foreground")}>{texto}</span>}
                        <Serie valores={p.serie[t]} parcial={parcial} />
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
        <span>
          <b className="font-semibold">Presupuestos</b> = oportunidades pasadas a «Propuesta Enviada» (no el envío comprobado). <b className="font-semibold">Cobranza con texto</b> = actividades de cobranza cerradas escribiendo qué pasó. <b className="font-semibold">Confirmadas</b> = órdenes que confirmó (confirmar no es vender). <b className="font-semibold">Seguimientos</b> = «Registrar seguimiento» en el CRM.
        </span>
        {otros.length > 0 && <span>Otros, que no se suman a nadie: {otros.join(" · ")}.</span>}
      </div>
    </Caja>
  );
}

function Cartera({ d }: { d: DetalleEquipo }) {
  const f = useFormato();
  const pesos = (ars: number) => f.valor({ tipo: "monto", monto: { ars } });
  const cobrado = (m: { ars: number; usd: number | null }) => f.valor({ tipo: "monto", monto: m });
  return (
    <Caja titulo="Cartera y resultado" der={<span>Depende de los clientes de cada una: para seguir a cada una, no para comparar</span>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-[13px]">
          <thead>
            <tr className="border-b">
              <th className={cn(TH, "sticky left-0 bg-card")}>Persona</th>
              <th className={TH}>Cobrado<br />4 semanas</th>
              <th className={TH}>Vencido +30<br />hoy</th>
              <th className={TH}>Renovaciones antes<br />del vencimiento ◐</th>
              <th className={TH}>Presupuestos de hace 30–90 d:<br />ganadas / perdidas</th>
            </tr>
          </thead>
          <tbody>
            {d.personas.map((p) => {
              const c = p.cartera;
              return (
                <tr key={p.clave} className="border-b last:border-0">
                  <td className={cn(TD, "sticky left-0 bg-card")}><Nombre p={p} /></td>
                  <td className={TD}>{c.cobrado == null ? <SinDato /> : <Celda nodo={{ tipo: "eq_cobrado" }}>{cobrado(c.cobrado)}</Celda>}</td>
                  <td className={TD}>
                    {c.vencido30 == null ? <SinDato /> : <Celda nodo={{ tipo: "eq_vencido30" }} tono={c.vencido30.ars ? undefined : "gris"}>{pesos(c.vencido30.ars)}<span className="font-normal text-muted-foreground"> · {c.vencido30.facturas} fact.</span></Celda>}
                  </td>
                  <td className={TD}>
                    {c.renovAntes.medibles ? (
                      <span>
                        <b className="font-semibold">{Math.round((c.renovAntes.antes / c.renovAntes.medibles) * 100)} %</b>
                        <span className="text-muted-foreground"> · {c.renovAntes.antes} de {c.renovAntes.medibles}</span>
                      </span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className={TD}>
                    <b className="font-semibold">{c.resultado.ganadas} / {c.resultado.perdidas}</b>
                    <span className="text-muted-foreground"> · {c.resultado.abiertas} abiertas</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Cobrado: lo imputado a sus facturas, con IVA; en USD, cada imputación a su dólar (lo imputa administración: es la cartera, no quién cobró). ◐ Incompleto: algunas obras se renuevan a mes vencido a propósito.
      </p>
    </Caja>
  );
}

export function VistaEquipo({ resultado }: { resultado: ResultadoPantalla<DetalleEquipo> }) {
  const d = resultado.detalle;
  return (
    <>
      <FilaCifras>
        {resultado.cifras.map((c) => <TarjetaCifra key={c.id ?? c.kpi} cifra={c} sinDesglose={c.valor.tipo === "sin_dato"} />)}
      </FilaCifras>
      <ParaRevisar d={d} />
      <Produccion d={d} />
      <Cartera d={d} />
      <div className="flex flex-col gap-1.5 border-t border-dashed pt-2.5">
        <AvisoGris>
          <b className="font-semibold">Qué no se ve acá.</b> El tiempo real de trabajo (mirar Odoo, el WhatsApp y el teléfono no dejan rastro: las horas con rastro de cada una están en su ficha, como piso), cuánto tardan en contestarle al cliente y quién cobró. Cada número es a nombre de quien hizo la acción en Odoo; lo que hace el sistema figura como Joaquín y va aparte.
        </AvisoGris>
        <span className="text-xs text-muted-foreground">Período: {flarga(d.periodo.desde)} al {flarga(d.periodo.hasta)}. Sólo la ven quienes tienen Dirección · Socios.</span>
      </div>
    </>
  );
}
