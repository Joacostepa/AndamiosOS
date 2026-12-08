// Equipo: las cifras de arriba y los avisos, a partir del detalle (puro, con test).

import { fcorta, nf, sinDato } from "../formato.ts";
import type { Aviso, Cifra } from "../tipos.ts";
import { porDia, type DetalleEquipo, type FilaPersona, type Tarea } from "./equipo-reglas.ts";

const sumaTarea = (d: DetalleEquipo, t: Tarea) => d.personas.reduce((a, p) => a + p.total[t], 0);
const sumaNullable = (xs: (number | null)[]): number | null => (xs.some((x) => x == null) ? null : xs.reduce<number>((a, x) => a + (x ?? 0), 0));

export function cifrasEquipo(d: DetalleEquipo): Cifra[] {
  const periodo = `${fcorta(d.periodo.desde)} al ${fcorta(d.periodo.hasta)}`;
  const diaHabil = (n: number) => `${nf(porDia(n, d.periodo.habiles) ?? 0, 1)} por día hábil`;

  const presupuestos = sumaTarea(d, "presupuestos");
  const renovaciones = sumaTarea(d, "renovaciones");
  const antes = d.personas.reduce((a, p) => a + p.cartera.renovAntes.antes, 0);
  const medibles = d.personas.reduce((a, p) => a + p.cartera.renovAntes.medibles, 0);
  const facturas = sumaTarea(d, "facturas");
  const nc = d.personas.reduce((a, p) => a + p.notasCredito, 0);
  const cobranza = sumaTarea(d, "cobranza");
  const cobOk = d.personas.every((p) => p.cartera.cobrado);
  const cobrado = cobOk ? { ars: d.personas.reduce((a, p) => a + p.cartera.cobrado!.ars, 0), usd: sumaNullable(d.personas.map((p) => p.cartera.cobrado!.usd)) } : null;
  const v30 = d.personas.map((p) => p.cartera.vencido30);
  const v30ok = v30.every(Boolean);

  return [
    {
      kpi: "eq_presupuestos",
      valor: { tipo: "cantidad", n: presupuestos },
      confianza: { nivel: "ok" },
      contexto: [`${periodo} · ${diaHabil(presupuestos)}. Es la etapa movida a «Propuesta Enviada», no el envío comprobado.`],
    },
    {
      kpi: "eq_renovaciones",
      valor: { tipo: "cantidad", n: renovaciones },
      confianza: { nivel: "ok" },
      contexto: medibles ? [`${periodo} · ${Math.round((antes / medibles) * 100)} % antes del vencimiento (${antes} de ${medibles} medibles)`] : [periodo],
    },
    {
      kpi: "eq_facturas",
      valor: { tipo: "cantidad", n: facturas },
      confianza: { nivel: "ok" },
      contexto: [`${periodo} · ${diaHabil(facturas)} · además ${nf(nc)} notas de crédito`],
    },
    {
      kpi: "eq_cobranza",
      valor: { tipo: "cantidad", n: cobranza },
      confianza: { nivel: "inc", motivo: "Sólo lo que queda escrito en Odoo" },
      contexto: [`${periodo} · actividades de cobranza cerradas con texto. Un reclamo por WhatsApp sin anotar no cuenta.`],
    },
    {
      kpi: "eq_cobrado",
      valor: cobrado == null ? sinDato("No se pudo leer lo imputado") : { tipo: "monto", monto: cobrado },
      confianza: { nivel: "ok" },
      contexto: [`${periodo} · con IVA · imputado a facturas de sus carteras. Lo imputa administración: es la cartera, no quién cobró.`],
    },
    {
      kpi: "eq_vencido30",
      valor: v30ok ? { tipo: "monto", monto: { ars: v30.reduce((a, x) => a + (x?.ars ?? 0), 0) } } : sinDato("Cobranzas no respondió"),
      regla: "saldo",
      confianza: { nivel: "ok" },
      contexto: v30ok ? [`Hoy · ${nf(v30.reduce((a, x) => a + (x?.facturas ?? 0), 0))} facturas de sus carteras`] : undefined,
    },
  ];
}

export function avisosEquipo(d: DetalleEquipo): Aviso[] {
  const out: Aviso[] = [];
  if (d.faltan.length) {
    out.push({
      id: "equipo_faltan",
      nivel: "inc",
      aviso: [`No se pudo leer: ${d.faltan.join(", ")}. Esa parte queda sin dato.`],
      afecta: ["eq_cobrado", "eq_vencido30"],
      quien: "Sistemas",
      que: "Probar «Actualizar ahora» en unos minutos.",
      origen: "auto",
    });
  }
  return out;
}

/** Cuántas cosas tiene para revisar hoy (para el celular). */
export function resumenRevisar(p: FilaPersona): string[] {
  const r = p.revisar;
  const out: string[] = [];
  if (r.cobranzas?.n) out.push(`${r.cobranzas.n} ${r.cobranzas.n === 1 ? "cobranza" : "cobranzas"} sin gestión`);
  if (r.contratosVencidos?.n) out.push(`${r.contratosVencidos.n} ${r.contratosVencidos.n === 1 ? "contrato vencido" : "contratos vencidos"}`);
  if (r.vencen7) out.push(`${r.vencen7} vencen en 7 días`);
  if (r.propuestas?.quietas) out.push(`${r.propuestas.quietas} propuestas quietas`);
  if (r.borradores) out.push(`${r.borradores} borradores viejos`);
  return out;
}
