// La lista única de Presupuestos y la caja de IA del presupuesto (rediseño de Comercial, etapa 5).
// Datos inventados: nombres, direcciones y números de orden no son reales (serie S09xxx).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  coincide, cuentasPorPestana, esElVigente, filtrarPresupuestos, leerPestana, origenDe, pestanaDe, tieneContenido, tituloFila, unaPorConversacion, type FilaPresupuesto,
} from "./presupuestos.ts";
import { destinoDeLaCaja } from "./caja.ts";

const fila = (o: Partial<FilaPresupuesto>): FilaPresupuesto => ({
  id: "c1", estado: "en_curso", venta: null, cliente: null, obra: null, total: null, origen: "mano", charlaId: null, dueno: null,
  actividad: "2026-12-10T12:00:00Z", ...o,
});

test("pestañas: en curso, guardado en Odoo y enviado", () => {
  assert.equal(pestanaDe("en_curso"), "curso");
  assert.equal(pestanaDe("en_odoo"), "guardados");
  assert.equal(pestanaDe("enviado"), "enviados");
  assert.equal(leerPestana("enviados"), "enviados");
  assert.equal(leerPestana("cualquiera"), "curso");
  assert.equal(leerPestana(null), "curso");
});

test("origen: la charla manda sobre el chat; sin mensajes es «a mano»", () => {
  assert.equal(origenDe({ charlaId: "ch1", conMensajes: true }), "charla");
  assert.equal(origenDe({ charlaId: null, conMensajes: true }), "chat");
  assert.equal(origenDe({ charlaId: null, conMensajes: false }), "mano");
});

test("una consulta sin cliente, obra, S0 ni total no es un presupuesto", () => {
  assert.equal(tieneContenido({ cliente: null, obra: null, venta: null, total: null }), false);
  assert.equal(tieneContenido({ cliente: "  ", obra: null, venta: null, total: 0 }), false);
  assert.equal(tieneContenido({ cliente: null, obra: "Los Tilos 455", venta: null, total: null }), true);
  assert.equal(tieneContenido({ cliente: null, obra: null, venta: "S09230", total: null }), true);
  assert.equal(tieneContenido({ cliente: null, obra: null, venta: null, total: 120_000 }), true);
});

test("buscar: un número solo busca en el S0, con o sin la S y los ceros", () => {
  const f = fila({ venta: "S09241", cliente: "Héctor Gómez", obra: "Corrientes 1234" });
  assert.equal(coincide(f, "9241"), true);
  assert.equal(coincide(f, "S9241"), true);
  assert.equal(coincide(f, "s09241"), true);
  assert.equal(coincide(f, "9999"), false);
  // La altura de la dirección también es un número: la encuentra por el texto.
  assert.equal(coincide(f, "1234"), true);
});

test("buscar: cliente y dirección sin tildes ni mayúsculas, todas las palabras", () => {
  const f = fila({ cliente: "Consorcio Los Tilos", obra: "Los Tilos 455" });
  assert.equal(coincide(f, "tilos"), true);
  assert.equal(coincide(f, "consorcio 455"), true);
  assert.equal(coincide(f, "consorcio alamos"), false);
  assert.equal(coincide(fila({ cliente: "Martín Peña" }), "pena martin"), true);
  assert.equal(coincide(f, "   "), true);
});

test("filtrar: sin buscar, la pestaña elegida y lo más nuevo primero", () => {
  const filas = [
    fila({ id: "a", estado: "en_curso", cliente: "Marcela Ruiz", actividad: "2026-12-10T09:00:00Z" }),
    fila({ id: "b", estado: "en_curso", cliente: "Juliana", actividad: "2026-12-10T11:00:00Z" }),
    fila({ id: "c", estado: "en_odoo", venta: "S09242", cliente: "Gonzalo Ferro" }),
    fila({ id: "d", estado: "enviado", venta: "S09230", cliente: "Consorcio Los Tilos" }),
  ];
  assert.deepEqual(filtrarPresupuestos(filas, { pestana: "curso" }).map((f) => f.id), ["b", "a"]);
  assert.deepEqual(filtrarPresupuestos(filas, { pestana: "guardados" }).map((f) => f.id), ["c"]);
  // Buscando, en las tres pestañas.
  assert.deepEqual(filtrarPresupuestos(filas, { pestana: "curso", q: "9230" }).map((f) => f.id), ["d"]);
  assert.deepEqual(cuentasPorPestana(filas), { curso: 2, guardados: 1, enviados: 1 });
});

test("una conversación con varios borradores sale una vez: el vigente, el que abre el formulario", () => {
  // El chat arrancó otro presupuesto en la misma conversación (nuevo_borrador): el viejo queda guardado.
  assert.equal(esElVigente("b2", { borrador_id: "b2" }), true);
  assert.equal(esElVigente("b1", { borrador_id: "b2" }), false);
  // Sin el vínculo (no debería pasar), no se esconde nada.
  assert.equal(esElVigente("b1", { borrador_id: null }), true);
  assert.equal(esElVigente("b1", {}), true);
  const filas = [
    fila({ id: "c1", cliente: "Viejo", actividad: "2026-12-09T10:00:00Z" }),
    fila({ id: "c2", cliente: "Otra", actividad: "2026-12-08T10:00:00Z" }),
    fila({ id: "c1", cliente: "Nuevo", actividad: "2026-12-10T10:00:00Z" }),
  ];
  assert.deepEqual(unaPorConversacion(filas).map((f) => f.cliente), ["Nuevo", "Otra"]);
});

test("título de la fila: S0 y cliente, o la obra", () => {
  assert.equal(tituloFila({ venta: "S09241", cliente: "Héctor Gómez", obra: "Corrientes 1234" }), "S09241 · Héctor Gómez");
  assert.equal(tituloFila({ venta: null, cliente: "Juliana", obra: null }), "Juliana");
  assert.equal(tituloFila({ venta: null, cliente: null, obra: "Los Jazmines 2100" }), "Los Jazmines 2100");
  assert.equal(tituloFila({ venta: null, cliente: null, obra: null }), "Presupuesto sin nombre");
});

test("caja de IA: un dato o una corrección llena los campos", () => {
  const d = destinoDeLaCaja({ completados: 0, cambios: 2, s0: false, nota: null }, { texto: "poné 20 m, sin técnico de SyH", puedeChat: true });
  assert.deepEqual(d, { a: "campos", aviso: null });
});

test("caja de IA: lo que no entra en un campo va escrito al asistente", () => {
  const d = destinoDeLaCaja({ completados: 0, cambios: 0, s0: false, nota: "Pidió una tribuna de 3 escalones." }, { texto: "sumá una tribuna", puedeChat: true });
  assert.equal(d.a, "asistente");
  assert.equal(d.a === "asistente" && d.texto, "sumá una tribuna");
  assert.match(d.aviso ?? "", /más que un dato: te lo dejé escrito en el asistente/);
  // Mezcla: completa lo que es dato y el resto también va al asistente.
  const m = destinoDeLaCaja({ completados: 1, cambios: 0, s0: false, nota: "Etapas con fechas." }, { texto: "20 m y en dos etapas", puedeChat: true });
  assert.equal(m.a, "asistente");
  assert.match(m.aviso ?? "", /^Completé lo que era un dato/);
  // Un texto en el que no encontró nada, también.
  assert.equal(destinoDeLaCaja({ completados: 0, cambios: 0, s0: false, nota: null }, { texto: "armá un plan de pagos en 3 cuotas", puedeChat: true }).a, "asistente");
});

test("caja de IA: sin asistente (sólo la bandeja) o sin texto, no se pasa al chat", () => {
  const sinChat = destinoDeLaCaja({ completados: 0, cambios: 0, s0: false, nota: "Pidió una tribuna." }, { texto: "sumá una tribuna", puedeChat: false });
  assert.deepEqual(sinChat, { a: "nada", aviso: "Pidió una tribuna." });
  const captura = destinoDeLaCaja({ completados: 0, cambios: 0, s0: false, nota: null }, { texto: "", puedeChat: true });
  assert.deepEqual(captura, { a: "nada", aviso: "No encontré datos nuevos en lo que pegaste." });
  const conNota = destinoDeLaCaja({ completados: 2, cambios: 0, s0: false, nota: "Etapas con fechas." }, { texto: "20 m en dos etapas", puedeChat: false });
  assert.deepEqual(conNota, { a: "campos", aviso: "Etapas con fechas." });
  assert.deepEqual(destinoDeLaCaja({ completados: 0, cambios: 0, s0: true, nota: null }, { texto: "S09241", puedeChat: true }), { a: "campos", aviso: null });
});
