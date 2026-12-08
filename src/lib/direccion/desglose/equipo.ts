// Nodos de desglose de Equipo. Todo es reservado (pantalla reservada: desglose/index.ts).
//
// Nivel 1 (los abre cada tarjeta, tipo = id del diccionario): eq_presupuestos,
// eq_renovaciones, eq_facturas, eq_cobranza, eq_cobrado, eq_vencido30 → una fila por persona.
// Nivel 2: equipo_persona (?v=clave): la ficha (para revisar hoy, semanas, tiempo, registro).
// Nivel 3: equipo_lista (?v=clave&s=cobranzas|contratos|vencen|propuestas|borradores): los
// documentos con su link a Odoo. Propuestas y borradores se leen en vivo (son muchos).
//
// Orden alfabético de las personas, sin barras de ranking: la pantalla no compara (§3.6).

import { definirNodo, paginar, type DefNodo } from "./contrato.ts";
import { searchRead } from "../odoo-lectura.ts";
import { fcorta, flarga, nf, nombreLindo, sumarDias } from "../formato.ts";
import type { FilaDesglose, NodoDesglose, NodoRef, Valor } from "../tipos.ts";
import {
  DIAS_BORRADOR, DIAS_BORRADOR_HASTA, DIAS_FECHA_VIEJA, DIAS_GESTION, DIAS_QUIETA, ETAPA_PROPUESTA, ETIQUETA_TAREA, TAREAS,
  personaPorClave, porDia, type DetalleEquipo, type FilaPersona, type Tarea,
} from "../calculo/equipo-reglas.ts";

type Ctx = Parameters<DefNodo["resolver"]>[1];

async function detalle(ctx: Ctx): Promise<DetalleEquipo> {
  const r = await ctx.pantalla<DetalleEquipo | null>("equipo");
  if (!r.detalle) throw new Error("Equipo todavía no tiene datos.");
  return r.detalle;
}

const cant = (n: number, unidad?: string): Valor => ({ tipo: "cantidad", n, ...(unidad ? { unidad } : {}) });
const ars = (n: number): Valor => ({ tipo: "monto", monto: { ars: n } });
const aPersona = (p: FilaPersona): NodoRef => ({ tipo: "equipo_persona", v: p.clave });
const utc = (dia: string) => `${dia} 03:00:00`;
const sumaTexto = (ns: number[], total: number) => `${nf(total)} = ${ns.map((n) => nf(n)).join(" + ")} ✓`;

// ─── Nivel 1: una fila por persona ────────────────────────────────────────────────────

function nodoTarea(kpi: string, tarea: Tarea, titulo: string, unidad: string) {
  return definirNodo({
    tipo: kpi,
    pantalla: "equipo",
    async resolver(_ref, ctx) {
      const d = await detalle(ctx);
      const ns = d.personas.map((p) => p.total[tarea]);
      const total = ns.reduce((a, n) => a + n, 0);
      const filas: FilaDesglose[] = d.personas.map((p) => ({
        id: p.clave,
        titulo: p.nombre,
        sub: `${nf(porDia(p.total[tarea], d.periodo.habiles) ?? 0, 1)} por día hábil · por semana: ${p.serie[tarea].map((n) => nf(n)).join(" · ")}`,
        valor: cant(p.total[tarea]),
        hijo: aPersona(p),
      }));
      const secciones: NodoDesglose["secciones"] = [{ titulo: "Por persona (orden alfabético)", filas, cierre: { nota: sumaTexto(ns, total) } }];
      if (tarea === "presupuestos" && (d.otros.presupuestosSistema || d.otros.presupuestosOtros.length)) {
        secciones.push({
          titulo: "Otros (no se suman a nadie)",
          filas: [
            ...(d.otros.presupuestosSistema ? [{ id: "sistema", titulo: "El sistema", sub: "Asistente de los técnicos y Tomás (figuran a nombre de Joaquín)", valor: cant(d.otros.presupuestosSistema), atenuada: true }] : []),
            ...d.otros.presupuestosOtros.map((o) => ({ id: o.nombre, titulo: nombreLindo(o.nombre), valor: cant(o.n), atenuada: true })),
          ],
        });
      }
      return {
        titulo,
        cifra: cant(total, unidad),
        sub: `${flarga(d.periodo.desde)} al ${flarga(d.periodo.hasta)} · ${d.periodo.habiles} días hábiles`,
        secciones,
      };
    },
  });
}

const presupuestos = nodoTarea("eq_presupuestos", "presupuestos", "Presupuestos enviados", "oportunidades");
const renovaciones = nodoTarea("eq_renovaciones", "renovaciones", "Renovaciones gestionadas", "renovaciones");
const facturas = nodoTarea("eq_facturas", "facturas", "Facturas emitidas", "facturas");
const cobranza = nodoTarea("eq_cobranza", "cobranza", "Gestiones de cobranza con texto", "gestiones");

const cobrado = definirNodo({
  tipo: "eq_cobrado",
  pantalla: "equipo",
  async resolver(_ref, ctx) {
    const d = await detalle(ctx);
    const ok = d.personas.every((p) => p.cartera.cobrado != null);
    const total = d.personas.reduce((a, p) => a + (p.cartera.cobrado?.ars ?? 0), 0);
    const usd = d.personas.every((p) => p.cartera.cobrado?.usd != null) ? d.personas.reduce((a, p) => a + (p.cartera.cobrado?.usd ?? 0), 0) : null;
    return {
      titulo: "Cobrado de sus carteras",
      cifra: ok ? { tipo: "monto", monto: { ars: total, usd } } : { tipo: "sin_dato", motivo: "No se pudo leer lo imputado" },
      sub: `${flarga(d.periodo.desde)} al ${flarga(d.periodo.hasta)} · con IVA · imputado a sus facturas · en USD, cada imputación a su dólar`,
      avisos: [{ texto: "Lo imputa administración: es lo que pagaron sus clientes, no quién cobró. Depende de la cartera de cada una: no sirve para comparar.", tono: "gris" }],
      secciones: [{
        titulo: "Por persona (orden alfabético)",
        filas: d.personas.map((p) => ({ id: p.clave, titulo: p.nombre, valor: p.cartera.cobrado == null ? { tipo: "sin_dato", motivo: "No se pudo leer" } : { tipo: "monto", monto: p.cartera.cobrado }, hijo: aPersona(p) })),
        cierre: ok ? { suma: { ars: total, usd }, cifra: { ars: total, usd }, texto: "lo cobrado de las cuatro carteras" } : undefined,
      }],
    };
  },
});

const vencido30 = definirNodo({
  tipo: "eq_vencido30",
  pantalla: "equipo",
  async resolver(_ref, ctx) {
    const d = await detalle(ctx);
    const ok = d.personas.every((p) => p.cartera.vencido30);
    const total = d.personas.reduce((a, p) => a + (p.cartera.vencido30?.ars ?? 0), 0);
    return {
      titulo: "Vencido +30 de sus carteras",
      cifra: ok ? ars(total) : { tipo: "sin_dato", motivo: "Cobranzas no respondió" },
      sub: `Hoy, ${flarga(d.hoy)} · con IVA · las mismas partidas que Cobranzas`,
      secciones: [{
        titulo: "Por persona (orden alfabético)",
        filas: d.personas.map((p) => ({
          id: p.clave,
          titulo: p.nombre,
          sub: p.cartera.vencido30 ? `${p.cartera.vencido30.facturas} ${p.cartera.vencido30.facturas === 1 ? "factura" : "facturas"}` : undefined,
          valor: p.cartera.vencido30 ? ars(p.cartera.vencido30.ars) : { tipo: "sin_dato", motivo: "Cobranzas no respondió" },
          hijo: aPersona(p),
        })),
        cierre: ok ? { suma: { ars: total }, cifra: { ars: total }, texto: "el vencido +30 de las cuatro carteras" } : undefined,
      }],
    };
  },
});

// ─── Nivel 2: la ficha de una persona ─────────────────────────────────────────────────

const sinDatoSi = <T,>(x: T | null, f: (x: T) => Valor): Valor => (x == null ? { tipo: "sin_dato", motivo: "No se pudo leer" } : f(x));

const persona = definirNodo({
  tipo: "equipo_persona",
  pantalla: "equipo",
  async resolver(ref, ctx) {
    const d = await detalle(ctx);
    const p = d.personas.find((x) => x.clave === ref.v);
    if (!p) throw new Error("Esa persona no está en Equipo.");
    const r = p.revisar;
    const lista = (s: string): NodoRef => ({ tipo: "equipo_lista", v: p.clave, s });
    const revisar: FilaDesglose[] = [
      { id: "cobranzas", titulo: "Facturas vencidas sin gestión", sub: `De su cartera, sin nota ni actividad cerrada en ${DIAS_GESTION} días${r.cobranzas?.diasMax ? ` · la más vieja, ${r.cobranzas.diasMax} días` : ""}`, valor: sinDatoSi(r.cobranzas, (x) => cant(x.n)), hijo: lista("cobranzas") },
      { id: "contratos", titulo: "Contratos con la devolución vencida", sub: r.contratosVencidos ? `Mediana ${r.contratosVencidos.medianaDias ?? "—"} días${r.contratosVencidos.viejos ? ` · ${r.contratosVencidos.viejos} con más de ${DIAS_FECHA_VIEJA} días (suele ser una fecha sin correr)` : ""}` : undefined, valor: sinDatoSi(r.contratosVencidos, (x) => cant(x.n)), hijo: lista("contratos") },
      { id: "vencen", titulo: "Contratos que vencen en 7 días", valor: sinDatoSi(r.vencen7, (x) => cant(x)), hijo: lista("vencen") },
      { id: "propuestas", titulo: `Propuestas quietas hace más de ${DIAS_QUIETA} días`, sub: r.propuestas ? `De ${nf(r.propuestas.abiertas)} abiertas en «Propuesta Enviada» a su nombre` : undefined, valor: sinDatoSi(r.propuestas, (x) => cant(x.quietas)), hijo: lista("propuestas") },
      { id: "borradores", titulo: "Presupuestos en borrador de 1 a 3 meses", sub: "Nunca se confirmaron ni se cancelaron", valor: sinDatoSi(r.borradores, (x) => cant(x)), hijo: lista("borradores") },
    ];
    const semanas: FilaDesglose[] = d.semanas.map((s, i): FilaDesglose => ({
      id: s.lunes,
      titulo: `Semana del ${fcorta(s.lunes)}${s.parcial ? " (en curso)" : ""}`,
      sub: TAREAS.map((t) => `${ETIQUETA_TAREA[t].toLowerCase()} ${nf(p.serie[t][i])}`).join(" · ") + ` · ${s.habiles} días hábiles`,
      valor: p.horas[i] == null ? { tipo: "texto", texto: "—" } : { tipo: "texto", texto: `${nf(p.horas[i]!, 1)} h` },
      valorSub: "con rastro por día",
    })).reverse();
    const c = p.cartera;
    const loteP = p.calidad.cobranzasCerradas ? Math.round((p.calidad.cobranzasEnLote / p.calidad.cobranzasCerradas) * 100) : null;
    const registro: FilaDesglose[] = [
      { id: "lote", titulo: "Cobranzas cerradas en lote y sin texto", sub: `${nf(p.calidad.cobranzasEnLote)} de ${nf(p.calidad.cobranzasCerradas)} actividades «Cobranzas» cerradas (3 o más en el mismo minuto, sin escribir nada)`, valor: loteP == null ? { tipo: "texto", texto: "—" } : { tipo: "pct", n: loteP } },
      { id: "renov", titulo: "Renovaciones antes del vencimiento", sub: `${c.renovAntes.antes} de ${c.renovAntes.medibles} medibles · incompleto: algunas obras se renuevan a mes vencido a propósito`, valor: c.renovAntes.medibles ? { tipo: "pct", n: Math.round((c.renovAntes.antes / c.renovAntes.medibles) * 100) } : { tipo: "texto", texto: "—" } },
      { id: "resultado", titulo: "Lo que mandó hace 30 a 90 días", sub: `${c.resultado.ganadas} ganadas · ${c.resultado.perdidas} perdidas · ${c.resultado.abiertas} siguen abiertas`, valor: c.resultado.ganadas + c.resultado.perdidas ? { tipo: "pct", n: Math.round((c.resultado.ganadas / (c.resultado.ganadas + c.resultado.perdidas)) * 100) } : { tipo: "texto", texto: "—" }, valorSub: "ganadas / (ganadas + perdidas)" },
      { id: "renovado", titulo: "Monto renovado", sub: "Últimas 4 semanas · sin IVA", valor: ars(c.renovadoArs) },
      { id: "nc", titulo: "Notas de crédito emitidas", sub: "Últimas 4 semanas", valor: cant(p.notasCredito) },
    ];
    return {
      titulo: p.nombre,
      cifra: sinDatoSi(r.cobranzas && r.contratosVencidos ? (r.cobranzas.n + r.contratosVencidos.n + (r.vencen7 ?? 0)) : null, (x) => cant(x, "para revisar hoy")),
      sub: `Para revisar: foto de hoy, ${flarga(d.hoy)}. Semanas: lunes a domingo.`,
      avisos: [{ texto: "Las horas son un piso: sólo cuentan las acciones que dejan rastro en Odoo (mirar, el WhatsApp y el teléfono no). Sirven para comparar a cada una con sus propias semanas, no entre ellas.", tono: "gris" }],
      secciones: [
        { titulo: "Para revisar hoy", filas: revisar },
        { titulo: "Semana por semana", filas: semanas, nota: "Presupuestos = oportunidades pasadas a «Propuesta Enviada». Cobranza con texto = actividades «Cobranzas» cerradas escribiendo qué pasó." },
        { titulo: "Cómo queda registrado", filas: registro },
      ],
    };
  },
});

// ─── Nivel 3: los documentos ──────────────────────────────────────────────────────────

type M2o = [number, string] | false;
const nom = (m: M2o) => (Array.isArray(m) ? m[1] : "");

const lista = definirNodo({
  tipo: "equipo_lista",
  pantalla: "equipo",
  async resolver(ref, ctx) {
    const per = personaPorClave(ref.v);
    if (!per) throw new Error("Esa persona no está en Equipo.");
    const s = ref.s;
    const base = { csv: true } as const;

    if (s === "propuestas") {
      const leads = await searchRead<{ id: number; name: string; partner_id: M2o; date_last_stage_update: string | false; x_aba_seg_estado: string | false }>(
        "crm.lead",
        [["active", "=", true], ["stage_id", "=", ETAPA_PROPUESTA], ["user_id", "=", per.uid], ["date_last_stage_update", "<", utc(sumarDias(ctx.hoy, -DIAS_QUIETA))]],
        ["name", "partner_id", "date_last_stage_update", "x_aba_seg_estado"],
        { order: "date_last_stage_update asc", limit: 2000 },
      );
      const pg = paginar(leads, ctx.pagina);
      return {
        ...base,
        titulo: `Propuestas quietas · ${per.nombre}`,
        cifra: cant(leads.length, "oportunidades"),
        sub: `En «Propuesta Enviada», a su nombre, sin cambiar de etapa hace más de ${DIAS_QUIETA} días. Las más viejas primero.`,
        avisos: [{ texto: "Muchas pueden ser de Tomás o históricas: antes de atribuírselas, hay que limpiar la cola (frizar o marcar perdidas).", tono: "aten" }],
        pagina: pg.pagina,
        secciones: [{
          filas: pg.filas.map((l) => ({
            id: String(l.id),
            titulo: l.name,
            sub: `${nombreLindo(nom(l.partner_id)) || "Sin cliente"} · sin moverse desde ${l.date_last_stage_update ? flarga(String(l.date_last_stage_update).slice(0, 10)) : "—"}${l.x_aba_seg_estado ? ` · seguimiento ${String(l.x_aba_seg_estado).replace("_", " ")}` : " · sin seguimiento"}`,
            odoo: { modelo: "crm.lead", id: l.id },
          })),
        }],
      };
    }

    if (s === "borradores") {
      const ords = await searchRead<{ id: number; name: string; partner_id: M2o; create_date: string; amount_untaxed: number }>(
        "sale.order",
        [["state", "=", "draft"], ["create_uid", "=", per.uid], ["create_date", "<", utc(sumarDias(ctx.hoy, -DIAS_BORRADOR))], ["create_date", ">=", utc(sumarDias(ctx.hoy, -DIAS_BORRADOR_HASTA))]],
        ["name", "partner_id", "create_date", "amount_untaxed"],
        { order: "create_date asc", limit: 2000 },
      );
      const pg = paginar(ords, ctx.pagina);
      return {
        ...base,
        titulo: `Borradores viejos · ${per.nombre}`,
        cifra: cant(ords.length, "presupuestos"),
        sub: "Creados por ella hace 30 a 90 días y nunca confirmados ni cancelados.",
        pagina: pg.pagina,
        secciones: [{
          filas: pg.filas.map((o) => ({
            id: String(o.id),
            titulo: `${o.name} · ${nombreLindo(nom(o.partner_id)) || "Sin cliente"}`,
            sub: `Creado el ${flarga(o.create_date.slice(0, 10))}`,
            valor: ars(Math.round(o.amount_untaxed ?? 0)),
            valorSub: "sin IVA",
            odoo: { modelo: "sale.order", id: o.id },
          })),
        }],
      };
    }

    const d = await detalle(ctx);
    const p = d.personas.find((x) => x.clave === per.clave)!;
    if (s === "cobranzas") {
      const fs = p.listas.cobranzas;
      const pg = paginar(fs, ctx.pagina);
      const total = fs.reduce((a, f) => a + f.ars, 0);
      return {
        ...base,
        titulo: `Facturas vencidas sin gestión · ${per.nombre}`,
        cifra: ars(total),
        sub: `${fs.length} facturas de su cartera, vencidas (plazo o emisión + 30 días) y sin nota ni actividad cerrada en ${DIAS_GESTION} días. Con IVA, neto de cobros sin imputar.`,
        pagina: pg.pagina,
        secciones: [{
          filas: pg.filas.map((f) => ({ id: String(f.moveId), titulo: `${f.comprobante} · ${nombreLindo(f.cliente)}`, sub: `Vencida hace ${f.dias} días`, valor: ars(f.ars), odoo: { modelo: "account.move", id: f.moveId } })),
          cierre: { suma: { ars: total }, cifra: { ars: total }, texto: "las facturas de la lista" },
        }],
      };
    }
    if (s === "contratos" || s === "vencen") {
      const fs = s === "contratos" ? p.listas.contratos : p.listas.vencen;
      const pg = paginar(fs, ctx.pagina);
      return {
        ...base,
        titulo: `${s === "contratos" ? "Devolución vencida" : "Vencen en 7 días"} · ${per.nombre}`,
        cifra: cant(fs.length, "contratos"),
        sub: s === "contratos" ? `Contratos en la calle con la fecha de devolución pasada, a su nombre (los mismos que En la calle). Más de ${DIAS_FECHA_VIEJA} días suele ser una fecha que nadie corrió.` : "Contratos en la calle cuya devolución pactada cae en los próximos 7 días.",
        pagina: pg.pagina,
        secciones: [{
          filas: pg.filas.map((c) => ({
            id: String(c.id),
            titulo: `${c.orden} · ${nombreLindo(c.cliente)}`,
            sub: `Devolución ${flarga(c.devolucion)}`,
            valor: s === "contratos" ? { tipo: "dias", n: c.dias } : { tipo: "fecha", iso: c.devolucion },
            etiqueta: s === "contratos" && c.dias > DIAS_FECHA_VIEJA ? { texto: "revisar la fecha", tono: "aten" } : undefined,
            odoo: { modelo: "sale.order", id: c.id },
          })),
        }],
      };
    }
    throw new Error("Esa lista no existe.");
  },
});

export const nodos: DefNodo[] = [presupuestos, renovaciones, facturas, cobranza, cobrado, vencido30, persona, lista];
