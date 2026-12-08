import { test } from "node:test";
import assert from "node:assert/strict";
import { SISTEMA_MEJORAR, limpiarPropuesta, pedidoMejora } from "./mejorar-texto.ts";
import type { ItemHilo } from "./vista.ts";

const item = (p: Partial<ItemHilo>): ItemHilo => ({
  id: Math.random().toString(36).slice(2),
  direccion: "entrante",
  autor: "cliente",
  autorNombre: null,
  tipo: "text",
  texto: null,
  adjunto: null,
  transcripcion: null,
  estado: "recibido",
  errorCodigo: null,
  errorDetalle: null,
  momento: "2026-11-30T12:00:00Z",
  ...p,
});

test("mejorar con IA: la charla va de contexto, sin eventos, y el borrador aparte (JS, 30/11)", () => {
  const p = pedidoMejora(
    [
      item({ texto: "Necesito una escalera\npara Agronomía" }),
      item({ direccion: "saliente", autor: "ia", texto: "Por cuántos días?" }),
      item({ direccion: "evento", autor: "persona", texto: "Joaquin tomó la charla." }),
      item({ tipo: "audio", transcripcion: "un día nomás" }),
      item({ direccion: "saliente", autor: "persona", autorNombre: "Joaquin", texto: "Dale" }),
    ],
    "  carlos como estas, tenemos la escalera  ",
  );
  assert.match(p, /Cliente: Necesito una escalera \/ para Agronomía/);
  assert.match(p, /Tomás \(asistente de ABA\): Por cuántos días\?/);
  assert.match(p, /Cliente: \[audio\] un día nomás/);
  assert.match(p, /Joaquin \(equipo de ABA\): Dale/);
  assert.doesNotMatch(p, /tomó la charla/);
  assert.match(p, /<borrador>\ncarlos como estas, tenemos la escalera\n<\/borrador>/);
});

test("mejorar con IA: sólo los últimos 20 mensajes", () => {
  const items = Array.from({ length: 30 }, (_, i) => item({ texto: `mensaje ${i}` }));
  const p = pedidoMejora(items, "hola");
  assert.doesNotMatch(p, /mensaje 9\n/);
  assert.match(p, /mensaje 10\n/);
  assert.match(p, /mensaje 29\n/);
});

test("mejorar con IA: no agrega datos ni firma como Tomás, y el tono es el de Tomás", () => {
  assert.match(SISTEMA_MEJORAR, /No agregás datos que el borrador no tiene: ni precios/);
  assert.match(SISTEMA_MEJORAR, /No firmás ni te presentás: escribe una persona del equipo, no Tomás/);
  assert.match(SISTEMA_MEJORAR, /Si el borrador quedó cortado a la mitad, no lo completás inventando/);
  assert.match(SISTEMA_MEJORAR, /Las preguntas y las exclamaciones sin el signo de apertura/);
  assert.doesNotMatch(SISTEMA_MEJORAR.replace("«¿Dónde es la obra?»", "").replace("«¡Gracias!»", ""), /[¿¡]/);
});

test("mejorar con IA: la propuesta sale sin «¿» ni renglones de más", () => {
  assert.equal(limpiarPropuesta("  Carlos, ¿cómo estás?\n\n\n\nTenemos la escalera.  "), "Carlos, cómo estás?\n\nTenemos la escalera.");
  assert.equal(limpiarPropuesta("¡Gracias, Carlos! ¿Te lo paso?"), "Gracias, Carlos! Te lo paso?");
});
