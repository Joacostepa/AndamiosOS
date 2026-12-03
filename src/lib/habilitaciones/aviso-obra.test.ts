// Sistemas #15: qué cuenta como "se sumó una obra a hoy" y el conteo de avisos.

import { test } from "node:test";
import assert from "node:assert/strict";
import { obrasAgregadasHoy, resumenAvisos } from "./aviso-obra.ts";

const HOY = "2026-12-03";

test("una jornada creada para hoy, o movida desde otro día, suma la obra", () => {
  assert.deepEqual(obrasAgregadasHoy([{ asignacionId: 1, otId: 10, fechaAntes: null, fechaNueva: HOY }], HOY, new Set()), [10]);
  assert.deepEqual(obrasAgregadasHoy([{ asignacionId: 2, otId: 11, fechaAntes: "2026-12-04", fechaNueva: HOY }], HOY, new Set()), [11]);
});

test("cambiar de cuadrilla dentro de hoy, o crear para mañana, no avisa", () => {
  assert.deepEqual(obrasAgregadasHoy([{ asignacionId: 3, otId: 12, fechaAntes: HOY, fechaNueva: HOY }], HOY, new Set()), []);
  assert.deepEqual(obrasAgregadasHoy([{ asignacionId: 4, otId: 13, fechaAntes: null, fechaNueva: "2026-12-04" }], HOY, new Set()), []);
});

test("una obra que ya tenía otra jornada hoy (un apoyo, otra cuadrilla) no es nueva", () => {
  assert.deepEqual(obrasAgregadasHoy([{ asignacionId: 5, otId: 14, fechaAntes: null, fechaNueva: HOY }], HOY, new Set([14])), []);
});

test("dos jornadas de la misma obra son un solo aviso", () => {
  const c = [
    { asignacionId: 6, otId: 15, fechaAntes: null, fechaNueva: HOY },
    { asignacionId: 7, otId: 15, fechaAntes: null, fechaNueva: HOY },
  ];
  assert.deepEqual(obrasAgregadasHoy(c, HOY, new Set()), [15]);
});

test("resumenAvisos cuenta obras, no jornadas", () => {
  assert.deepEqual(resumenAvisos([1, 2, 2, 3], new Set([2])), { enviados: 1, total: 3 });
  assert.deepEqual(resumenAvisos([], new Set()), { enviados: 0, total: 0 });
});
