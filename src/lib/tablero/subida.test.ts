// Sistemas #11: la fecha en que se subió la OT, a la vista en el panel.

import { test } from "node:test";
import assert from "node:assert/strict";
import { textoPrioridad, textoSubida } from "./subida.ts";

test("textoSubida: fecha de Buenos Aires y cuánto hace", () => {
  assert.equal(textoSubida("2026-10-21 13:00:00", "2026-10-29"), "mié 21 oct · hace 8 días");
  assert.equal(textoSubida("2026-10-28 13:00:00", "2026-10-29"), "mié 28 oct · ayer");
  assert.equal(textoSubida("2026-10-29 13:00:00", "2026-10-29"), "jue 29 oct · hoy");
});

test("textoSubida: subida a las 22 de acá (01 UTC del día siguiente) cuenta el día de acá", () => {
  assert.equal(textoSubida("2026-10-29 01:00:00", "2026-10-29"), "mié 28 oct · ayer");
});

test("textoSubida: de otro año lleva el año", () => {
  assert.equal(textoSubida("2025-12-20 13:00:00", "2026-01-05"), "sáb 20 dic 2025 · hace 16 días");
});

test("textoPrioridad: vacío se lee como baja, como en el tablero", () => {
  assert.equal(textoPrioridad("media"), "Prioridad media");
  assert.equal(textoPrioridad("alta"), "Prioridad alta");
  assert.equal(textoPrioridad(""), "Prioridad baja");
  assert.equal(textoPrioridad(null), "Prioridad baja");
});
