// Calculador de Equipo (/direccion/equipo): ¿cómo viene la oficina comercial?
//
// Lee de Odoo (sólo lectura) lo que hicieron Agustina, Rocío, Sandra y Tamara en las
// últimas 8 semanas, y toma de Cobranzas y En la calle (cacheadas) lo que tienen atrasado
// hoy, así los números son los mismos que en esas pantallas. Las reglas están en
// ./equipo-reglas.ts (con test). Toda la pantalla es reservada: sólo con direccion-socios
// (decisión de JS del 08/12/2026: la ven los cuatro que hoy ven Dirección).

import { definirCalculador, type CtxCalculo } from "./contrato.ts";
import { read, searchCount, searchRead, searchReadPorId, searchReadTodo, type Dominio } from "../odoo-lectura.ts";
import { feriadosDelRango } from "../../feriados/argentina.ts";
import { sumarDias } from "../formato.ts";
import { aUsd, type SerieDolar } from "../dolar.ts";
import type { DetalleCalle } from "./calle-reglas.ts";
import type { DetalleCobranzas } from "./cobranzas.ts";
import {
  ACTIVIDAD_COBRANZA, DIAS_BORRADOR, DIAS_BORRADOR_HASTA, DIAS_GESTION, DIAS_QUIETA, ETAPA_PROPUESTA, PARTNER_API, PARTNER_BOT, PERSONAS_EQUIPO,
  calcularEquipo, ventanas,
  type ContratoEquipo, type CorrimientoDevolucion, type DetalleEquipo, type EntradaEquipo, type FacturaEmitida, type FacturaVencida,
  type LeadEstado, type LineaRenovacion, type Mensaje, type Pase,
} from "./equipo-reglas.ts";
import { avisosEquipo, cifrasEquipo } from "./equipo-armar.ts";

export type { DetalleEquipo } from "./equipo-reglas.ts";

/** Productos RENOVACIÓN (relevamiento §3; los mismos que esRenovacion() en calle-reglas.ts). */
export const PRODUCTOS_RENOVACION = [158, 159, 162, 163, 166, 182, 193];

type M2o = [number, string] | false;
const id = (m: M2o): number | null => (Array.isArray(m) ? m[0] : null);
const nombre = (m: M2o): string => (Array.isArray(m) ? m[1] : "");
/** El comienzo de un día argentino en UTC, como lo compara Odoo. */
const utc = (dia: string) => `${dia} 03:00:00`;

const PARTNERS = PERSONAS_EQUIPO.map((p) => p.partner);
const UIDS = PERSONAS_EQUIPO.map((p) => p.uid);

/** res_id de muchos mensajes (mail.tracking.value no lo trae). */
async function resIds(ids: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const unicos = [...new Set(ids)];
  for (let i = 0; i < unicos.length; i += 1000) {
    for (const m of await read<{ id: number; res_id: number }>("mail.message", unicos.slice(i, i + 1000), ["res_id"])) out.set(m.id, m.res_id);
  }
  return out;
}

async function leerPases(desde: string): Promise<{ pases: Pase[]; leads: LeadEstado[] }> {
  const tv = await searchReadPorId<{ id: number; create_uid: M2o; create_date: string; mail_message_id: M2o }>(
    "mail.tracking.value",
    [["field_id.name", "=", "stage_id"], ["field_id.model", "=", "crm.lead"], ["new_value_integer", "=", ETAPA_PROPUESTA], ["create_date", ">=", utc(desde)]],
    ["create_uid", "create_date", "mail_message_id"],
  );
  const res = await resIds(tv.map((t) => id(t.mail_message_id)).filter((x): x is number => x != null));
  const pases: Pase[] = [];
  for (const t of tv) {
    const lead = res.get(id(t.mail_message_id) ?? -1);
    const uid = id(t.create_uid);
    if (lead && uid != null) pases.push({ lead, uid, nombre: nombre(t.create_uid), instante: t.create_date });
  }
  const ids = [...new Set(pases.map((p) => p.lead))];
  const leads: LeadEstado[] = [];
  for (let i = 0; i < ids.length; i += 1000) {
    const filas = await searchRead<{ id: number; stage_id: M2o; won_status: string | false; active: boolean }>(
      "crm.lead", [["id", "in", ids.slice(i, i + 1000)]], ["stage_id", "won_status", "active"], { context: { active_test: false } },
    );
    for (const l of filas) leads.push({ id: l.id, etapa: id(l.stage_id), won: l.won_status || null, activa: l.active });
  }
  return { pases, leads };
}

async function leerMensajes(desde: string): Promise<{ mensajes: Mensaje[]; cobranzaConTexto: number[]; seguimientos: number[] }> {
  const base: Dominio = [["author_id", "in", PARTNERS], ["date", ">=", utc(desde)]];
  const [filas, conTexto, seg] = await Promise.all([
    searchReadPorId<{ id: number; author_id: M2o; date: string; model: string | false; res_id: number; subtype_id: M2o; mail_activity_type_id: M2o }>(
      "mail.message", base, ["author_id", "date", "model", "res_id", "subtype_id", "mail_activity_type_id"],
    ),
    searchReadPorId<{ id: number }>("mail.message", [...base, ["mail_activity_type_id", "=", ACTIVIDAD_COBRANZA], ["body", "ilike", "Retroalimentaci"]], ["id"]),
    searchReadPorId<{ id: number }>(
      "mail.message",
      [...base, ["model", "=", "crm.lead"], ["message_type", "=", "comment"], "|", ["body", "ilike", "Seguimiento registrado"], ["body", "ilike", "Mensaje de seguimiento enviado"]],
      ["id"],
    ),
  ]);
  const mensajes: Mensaje[] = filas
    .filter((m) => id(m.author_id) != null)
    .map((m) => ({ id: m.id, partner: id(m.author_id)!, instante: m.date, modelo: m.model || null, resId: m.res_id || null, subtipo: id(m.subtype_id), actividad: id(m.mail_activity_type_id) }));
  return { mensajes, cobranzaConTexto: conTexto.map((m) => m.id), seguimientos: seg.map((m) => m.id) };
}

async function leerRenovaciones(desde: string): Promise<{ renovaciones: LineaRenovacion[]; corrimientos: CorrimientoDevolucion[] }> {
  const [lineas, tv] = await Promise.all([
    searchReadTodo<{ order_id: M2o; price_subtotal: number; create_uid: M2o; create_date: string }>(
      "sale.order.line", [["product_id", "in", PRODUCTOS_RENOVACION], ["order_id.state", "=", "sale"], ["create_date", ">=", utc(desde)]], ["order_id", "price_subtotal", "create_uid", "create_date"],
    ),
    searchReadPorId<{ id: number; create_date: string; old_value_datetime: string | false; mail_message_id: M2o }>(
      "mail.tracking.value",
      [["field_id.name", "=", "rental_return_date"], ["field_id.model", "=", "sale.order"], ["create_date", ">=", utc(sumarDias(desde, -4))]],
      ["create_date", "old_value_datetime", "mail_message_id"],
    ),
  ]);
  const res = await resIds(tv.map((t) => id(t.mail_message_id)).filter((x): x is number => x != null));
  return {
    renovaciones: lineas
      .filter((l) => id(l.order_id) != null && id(l.create_uid) != null)
      .map((l) => ({ orderId: id(l.order_id)!, orden: nombre(l.order_id), uid: id(l.create_uid)!, instante: l.create_date, subtotal: l.price_subtotal ?? 0 })),
    corrimientos: tv
      .map((t) => ({ orderId: res.get(id(t.mail_message_id) ?? -1) ?? 0, instante: t.create_date, anterior: t.old_value_datetime || null }))
      .filter((c) => c.orderId > 0),
  };
}

async function leerFacturas(desde: string): Promise<FacturaEmitida[]> {
  const filas = await searchReadTodo<{ id: number; create_uid: M2o; invoice_date: string | false; move_type: "out_invoice" | "out_refund" }>(
    "account.move",
    [["move_type", "in", ["out_invoice", "out_refund"]], ["state", "=", "posted"], ["create_uid", "in", UIDS], ["invoice_date", ">=", desde]],
    ["create_uid", "invoice_date", "move_type"],
  );
  return filas.filter((f) => f.invoice_date && id(f.create_uid) != null).map((f) => ({ id: f.id, uid: id(f.create_uid)!, fecha: f.invoice_date as string, tipo: f.move_type }));
}

/**
 * Cobrado de la cartera de cada una: lo imputado a sus facturas (invoice_user_id) por
 * asientos de cobro (move_type = entry: pagos, extractos). Las notas de crédito no cuentan.
 * Con IVA (lo que paga el cliente). El 99 % lo imputa Camila: es la cartera, no quién cobró.
 */
async function leerCobrado(desde: string, dolar: SerieDolar): Promise<Record<number, { dia: string; ars: number; usd: number | null }[]>> {
  const out: Record<number, { dia: string; ars: number; usd: number | null }[]> = {};
  await Promise.all(UIDS.map(async (uid) => {
    const filas = await searchReadTodo<{ amount: number; max_date: string }>(
      "account.partial.reconcile",
      [["debit_move_id.move_id.invoice_user_id", "=", uid], ["debit_move_id.move_id.move_type", "=", "out_invoice"], ["credit_move_id.move_id.move_type", "=", "entry"], ["max_date", ">=", desde]],
      ["amount", "max_date"],
    );
    out[uid] = filas.map((f) => ({ dia: f.max_date, ars: f.amount ?? 0, usd: aUsd(dolar, f.amount ?? 0, f.max_date) }));
  }));
  return out;
}

/** Facturas vencidas de las cuatro, tal como las ve Cobranzas (vencimiento efectivo, neto). */
function vencidasDe(d: DetalleCobranzas): FacturaVencida[] {
  const clientes = new Map(d.clientes.map((c) => [c.partnerId, c.nombre]));
  return d.partidas
    .filter((p) => p.tipo === "factura" && p.dias > 0 && p.neto > 0 && p.vendedora)
    .map((p) => ({ moveId: p.moveId, comprobante: p.comprobante, cliente: clientes.get(p.partnerId) ?? "", dias: p.dias, ars: p.neto, vendedora: p.vendedora! }));
}

/** Facturas con alguna gestión de una persona (nota, actividad cerrada) en los últimos días. */
async function leerGestionadas(moveIds: number[], hoy: string): Promise<number[]> {
  if (!moveIds.length) return [];
  const filas = await searchReadPorId<{ id: number; res_id: number }>(
    "mail.message",
    [
      ["model", "=", "account.move"], ["res_id", "in", moveIds], ["date", ">=", utc(sumarDias(hoy, -DIAS_GESTION))],
      ["author_id", "not in", [PARTNER_API, PARTNER_BOT]], ["author_id", "!=", false],
      "|", ["message_type", "=", "comment"], ["mail_activity_type_id", "!=", false],
    ],
    ["res_id"],
  );
  return [...new Set(filas.map((f) => f.res_id))];
}

function contratosDe(d: DetalleCalle, hoy: string): { vencidos: ContratoEquipo[]; porVencer: ContratoEquipo[] } {
  const fila = (f: DetalleCalle["contratos"][number], dias: number): ContratoEquipo => ({ id: f.id, orden: f.orden, cliente: f.cliente, vendedor: f.vendedor ?? "", devolucion: f.devolucion ?? "", dias });
  const tope = sumarDias(hoy, 7);
  return {
    vencidos: d.devolucion.filas.filter((f) => f.vendedor && f.devolucion).map((f) => fila(f, f.diasVencido ?? 0)),
    porVencer: d.contratos.filter((f) => f.vendedor && f.devolucion && f.devolucion >= hoy && f.devolucion <= tope).map((f) => fila(f, 0)),
  };
}

async function leerCola(hoy: string): Promise<Record<number, { abiertas: number; quietas: number }>> {
  const out: Record<number, { abiertas: number; quietas: number }> = {};
  await Promise.all(UIDS.map(async (uid) => {
    const dom: Dominio = [["active", "=", true], ["stage_id", "=", ETAPA_PROPUESTA], ["user_id", "=", uid]];
    const [abiertas, quietas] = await Promise.all([
      searchCount("crm.lead", dom),
      searchCount("crm.lead", [...dom, ["date_last_stage_update", "<", utc(sumarDias(hoy, -DIAS_QUIETA))]]),
    ]);
    out[uid] = { abiertas, quietas };
  }));
  return out;
}

async function leerBorradores(hoy: string): Promise<Record<number, number>> {
  const out: Record<number, number> = {};
  await Promise.all(UIDS.map(async (uid) => {
    out[uid] = await searchCount("sale.order", [
      ["state", "=", "draft"], ["create_uid", "=", uid],
      ["create_date", "<", utc(sumarDias(hoy, -DIAS_BORRADOR))], ["create_date", ">=", utc(sumarDias(hoy, -DIAS_BORRADOR_HASTA))],
    ]);
  }));
  return out;
}

/** Una lectura opcional: si falla, esa parte queda sin dato y el resto se muestra. */
async function opcional<T>(que: string, f: () => Promise<T>): Promise<T | null> {
  try {
    return await f();
  } catch (e) {
    console.warn(`[direccion] equipo: ${que}:`, e instanceof Error ? e.message : e);
    return null;
  }
}

export async function leerEntradaEquipo(ctx: Pick<CtxCalculo, "hoy" | "pantalla" | "dolar">): Promise<EntradaEquipo> {
  const hoy = ctx.hoy;
  const v = ventanas(hoy);
  const [feriados, pl, msj, ren, facturas, cobrado, cob, calle, cola, borradores] = await Promise.all([
    feriadosDelRango(v.lectura, hoy).then((f) => f.map((x) => x.fecha)).catch(() => [] as string[]),
    leerPases(v.resultado.desde),
    leerMensajes(v.lectura),
    leerRenovaciones(v.lectura),
    leerFacturas(v.lectura),
    opcional("cobrado", () => leerCobrado(v.lectura, ctx.dolar)),
    opcional("cobranzas", async () => (await ctx.pantalla<DetalleCobranzas>("cobranzas")).detalle),
    opcional("en la calle", async () => (await ctx.pantalla<DetalleCalle>("calle")).detalle),
    opcional("cola de propuestas", () => leerCola(hoy)),
    opcional("borradores", () => leerBorradores(hoy)),
  ]);
  const vencidas = cob?.partidas ? vencidasDe(cob) : null;
  const gestionadas = vencidas ? ((await opcional("gestiones", () => leerGestionadas([...new Set(vencidas.map((x) => x.moveId))], hoy))) ?? []) : [];
  const contratos = calle?.devolucion ? contratosDe(calle, hoy) : null;
  return {
    hoy,
    feriados,
    ...pl,
    ...msj,
    ...ren,
    facturas,
    cobrado,
    vencidas,
    gestionadas,
    contratosVencidos: contratos?.vencidos ?? null,
    contratosPorVencer: contratos?.porVencer ?? null,
    cola,
    borradores,
  };
}

export const calculador = definirCalculador<DetalleEquipo>({
  pantalla: "equipo",
  async calcular(ctx) {
    const detalle = calcularEquipo(await leerEntradaEquipo(ctx));
    return { cifras: cifrasEquipo(detalle), detalle, avisos: avisosEquipo(detalle) };
  },
});
