import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIVIDAD_COBRANZA, SUBTIPO_CONFIRMADA, UID_API,
  agruparRenovaciones, atrasoRenovacion, calcularEquipo, diaAr, diasHabiles, horasConRastro, idsEnLote, personaPorNombre, primerosPases, ventanas,
  type EntradaEquipo, type Mensaje,
} from "./equipo-reglas.ts";
import { cifrasEquipo } from "./equipo-armar.ts";

test("día argentino de un instante de Odoo (UTC−3)", () => {
  assert.equal(diaAr("2026-12-08 02:59:00"), "2026-12-07");
  assert.equal(diaAr("2026-12-08 03:00:00"), "2026-12-08");
});

test("días hábiles: sin fines de semana ni feriados", () => {
  assert.deepEqual(diasHabiles("2026-12-04", "2026-12-09", ["2026-12-07", "2026-12-08"]), ["2026-12-04", "2026-12-09"]);
});

test("ventanas: 4 semanas hasta hoy y 8 semanas desde el lunes", () => {
  const v = ventanas("2026-12-09");
  assert.deepEqual(v.periodo, { desde: "2026-11-12", hasta: "2026-12-09" });
  assert.equal(v.semanas.length, 8);
  assert.equal(v.semanas[7], "2026-12-07");
  assert.equal(v.semanas[0], "2026-10-19");
  assert.equal(v.lectura, "2026-10-19");
});

test("personas: el nombre de Odoo, sin importar tildes ni espacios", () => {
  assert.equal(personaPorNombre("Rocío  Riveros")?.clave, "rocio");
  assert.equal(personaPorNombre("Jorge Riveros"), null);
});

test("presupuestos: cada oportunidad una vez, a nombre del primer pase", () => {
  const p = primerosPases([
    { lead: 1, uid: 73, nombre: "T", instante: "2026-12-02 12:00:00" },
    { lead: 1, uid: 71, nombre: "S", instante: "2026-12-01 12:00:00" },
    { lead: 2, uid: 73, nombre: "T", instante: "2026-12-03 12:00:00" },
  ]);
  assert.deepEqual(p.map((x) => [x.lead, x.uid]), [[1, 71], [2, 73]]);
});

test("renovaciones: renglones de la misma orden a menos de 3 días son una; quien cargó más", () => {
  const r = agruparRenovaciones([
    { orderId: 9, orden: "S1", uid: 63, instante: "2026-12-01 13:00:00", subtotal: 100 },
    { orderId: 9, orden: "S1", uid: 63, instante: "2026-12-01 13:05:00", subtotal: 50 },
    { orderId: 9, orden: "S1", uid: 2, instante: "2026-12-02 10:00:00", subtotal: -20 },
    { orderId: 9, orden: "S1", uid: 70, instante: "2026-12-30 13:00:00", subtotal: 80 },
  ]);
  assert.deepEqual(r.map((x) => [x.uid, x.dia, x.ars]), [[63, "2026-12-01", 150], [70, "2026-12-30", 80]]);
});

test("renovación antes o después del vencimiento: el valor anterior de la fecha corrida", () => {
  const r = { orderId: 9, orden: "S1", uid: 63, dia: "2026-12-03", ars: 1 };
  assert.equal(atrasoRenovacion(r, [{ orderId: 9, instante: "2026-12-03 15:00:00", anterior: "2026-12-05 15:00:00" }]), -2);
  assert.equal(atrasoRenovacion(r, [{ orderId: 9, instante: "2026-12-04 15:00:00", anterior: "2026-11-30" }]), 3);
  assert.equal(atrasoRenovacion(r, [{ orderId: 9, instante: "2026-12-20 15:00:00", anterior: "2026-11-30" }]), null, "un corrimiento lejano no es esta renovación");
  assert.equal(atrasoRenovacion(r, []), null);
});

test("en lote: 3 o más actividades sin texto en el mismo minuto", () => {
  const m = (id: number, instante: string, actividad: number | null = ACTIVIDAD_COBRANZA): Mensaje => ({ id, partner: 77, instante, modelo: "account.move", resId: 1, subtipo: 3, actividad });
  const ms = [m(1, "2026-12-04 20:24:26"), m(2, "2026-12-04 20:24:28"), m(3, "2026-12-04 20:24:59"), m(4, "2026-12-04 20:25:01"), m(5, "2026-12-04 20:24:30", null)];
  assert.deepEqual([...idsEnLote(ms, new Set())].sort(), [1, 2, 3]);
  assert.deepEqual([...idsEnLote(ms, new Set([2]))], [], "con texto no es lote");
});

test("horas con rastro: tramos cortados a 15 min, +2 min cada uno", () => {
  const t = (hm: string) => Date.parse(`2026-12-03T${hm}:00Z`);
  assert.equal(horasConRastro([t("10:00"), t("10:10"), t("10:20")]), 0.4); // 20 + 2 min
  assert.equal(horasConRastro([t("10:00"), t("11:00")]), 0.1); // 2 + 2 min
  assert.equal(horasConRastro([]), 0);
});

function entrada(): EntradaEquipo {
  return {
    hoy: "2026-12-09",
    feriados: [],
    pases: [
      { lead: 1, uid: 73, nombre: "Tamara Aime Miguez", instante: "2026-12-02 15:00:00" },
      { lead: 2, uid: UID_API, nombre: "Joaquin Stepansky", instante: "2026-12-02 15:00:00" },
      { lead: 3, uid: 89, nombre: "Jorge Riveros", instante: "2026-12-02 15:00:00" },
      { lead: 4, uid: 71, nombre: "Sandra Soledad Riveros", instante: "2026-10-15 15:00:00" },
    ],
    leads: [{ id: 4, etapa: 22, won: "won", activa: true }],
    mensajes: [
      { id: 10, partner: 67, instante: "2026-12-02 14:00:00", modelo: "account.move", resId: 5, subtipo: 3, actividad: ACTIVIDAD_COBRANZA },
      { id: 11, partner: 67, instante: "2026-12-02 14:10:00", modelo: "sale.order", resId: 6, subtipo: SUBTIPO_CONFIRMADA, actividad: null },
      { id: 12, partner: 75, instante: "2026-12-02 14:20:00", modelo: "crm.lead", resId: 4, subtipo: 1, actividad: null },
    ],
    cobranzaConTexto: [10],
    seguimientos: [12],
    renovaciones: [{ orderId: 9, orden: "S1", uid: 70, instante: "2026-12-01 13:00:00", subtotal: 1000 }],
    corrimientos: [{ orderId: 9, instante: "2026-12-01 13:01:00", anterior: "2026-12-02" }],
    facturas: [
      { id: 1, uid: 73, fecha: "2026-12-01", tipo: "out_invoice" },
      { id: 2, uid: 73, fecha: "2026-12-01", tipo: "out_refund" },
    ],
    cobrado: { 63: [{ dia: "2026-12-01", ars: 500, usd: 0.5 }, { dia: "2026-10-01", ars: 9999, usd: 9 }], 70: [], 71: [], 73: [] },
    vencidas: [
      { moveId: 5, comprobante: "FA 1", cliente: "X", dias: 40, ars: 300, vendedora: "Agustina Munaretti" },
      { moveId: 6, comprobante: "FA 2", cliente: "Y", dias: 5, ars: 100, vendedora: "Agustina Munaretti" },
      { moveId: 5, comprobante: "FA 1", cliente: "X", dias: 10, ars: 50, vendedora: "Agustina Munaretti" },
    ],
    gestionadas: [5],
    contratosVencidos: [{ id: 1, orden: "S9", cliente: "Z", vendedor: "Rocio Riveros", devolucion: "2026-08-01", dias: 130 }],
    contratosPorVencer: [],
    cola: { 73: { abiertas: 10, quietas: 7 } },
    borradores: {},
  };
}

test("calcularEquipo: atribución por quien hizo la acción y «Otros» aparte", () => {
  const d = calcularEquipo(entrada());
  const de = (c: string) => d.personas.find((p) => p.clave === c)!;
  assert.deepEqual(d.personas.map((p) => p.clave), ["agustina", "rocio", "sandra", "tamara"], "orden alfabético");
  assert.equal(de("tamara").total.presupuestos, 1);
  assert.equal(d.otros.presupuestosSistema, 1);
  assert.deepEqual(d.otros.presupuestosOtros, [{ nombre: "Jorge Riveros", n: 1 }]);
  assert.equal(de("agustina").total.cobranza, 1);
  assert.equal(de("agustina").total.confirmadas, 1);
  assert.equal(de("sandra").total.seguimientos, 1);
  assert.equal(de("rocio").total.renovaciones, 1);
  assert.deepEqual(de("rocio").cartera.renovAntes, { antes: 1, medibles: 1 });
  assert.equal(de("tamara").total.facturas, 1);
  assert.equal(de("tamara").notasCredito, 1);
  assert.deepEqual(de("agustina").cartera.cobrado, { ars: 500, usd: 0.5 }, "sólo lo imputado en el período");
  assert.deepEqual(de("agustina").cartera.vencido30, { ars: 350, facturas: 1 }, "dos vencimientos de una factura son una factura");
  assert.deepEqual(de("agustina").revisar.cobranzas, { n: 1, diasMax: 5 }, "la gestionada no cuenta");
  assert.deepEqual(de("rocio").revisar.contratosVencidos, { n: 1, medianaDias: 130, viejos: 1 });
  assert.deepEqual(de("tamara").revisar.propuestas, { abiertas: 10, quietas: 7 });
  assert.deepEqual(de("agustina").revisar.propuestas, { abiertas: 0, quietas: 0 });
  assert.deepEqual(de("sandra").cartera.resultado, { ganadas: 1, perdidas: 0, abiertas: 0 });
});

test("calcularEquipo: lo que no se pudo leer queda sin dato, nunca 0", () => {
  const d = calcularEquipo({ ...entrada(), vencidas: null, cobrado: null, cola: null });
  const p = d.personas[0];
  assert.equal(p.revisar.cobranzas, null);
  assert.equal(p.cartera.cobrado, null);
  assert.equal(p.revisar.propuestas, null);
  assert.equal(d.faltan.length, 3);
  const c = cifrasEquipo(d);
  assert.equal(c.find((x) => x.kpi === "eq_cobrado")?.valor.tipo, "sin_dato");
  assert.equal(c.find((x) => x.kpi === "eq_vencido30")?.valor.tipo, "sin_dato");
});
