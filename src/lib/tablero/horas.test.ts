// El sábado se trabaja de 8 a 15 de corrido (Sistemas #9): sin almuerzo y esa es la
// jornada entera del día.

import { test } from "node:test";
import assert from "node:assert/strict";
import { atajosSalidaDe, esSabado, horaSalidaDe, horasEfectivas, horasJornadaDe } from "./horas.ts";

// Octubre de 2026: el 24 es sábado, el 23 viernes, el 25 domingo y el 26 lunes.
test("esSabado: lee la fecha de calendario, sin correrse de día por la zona horaria", () => {
  assert.equal(esSabado("2026-10-24"), true);
  assert.equal(esSabado("2026-10-24T23:30:00-03:00"), true);
  assert.equal(esSabado("2026-10-23"), false);
  assert.equal(esSabado("2026-10-25"), false);
  assert.equal(esSabado("2026-10-26"), false);
  assert.equal(esSabado(""), false);
  assert.equal(esSabado(null), false);
  assert.equal(esSabado(undefined), false);
});

test("el sábado la jornada termina a las 15 y son 7 horas; el resto, a las 17 y son 8", () => {
  assert.equal(horaSalidaDe("2026-10-24"), 15);
  assert.equal(horasJornadaDe("2026-10-24"), 7);
  assert.equal(horaSalidaDe("2026-10-26"), 17);
  assert.equal(horasJornadaDe("2026-10-26"), 8);
  assert.equal(horaSalidaDe(null), 17);
});

test("horasEfectivas: el sábado no descuenta el almuerzo; los demás días, sí", () => {
  assert.equal(horasEfectivas(8, 15, "2026-10-24"), 7);
  assert.equal(horasEfectivas(8, 15, "2026-10-26"), 6);
  assert.equal(horasEfectivas(8, 17, "2026-10-26"), 8);
  // Sin fecha, como antes: con almuerzo.
  assert.equal(horasEfectivas(8, 17), 8);
  // El turno de noche sigue igual cualquier día.
  assert.equal(horasEfectivas(22, 2, "2026-10-24"), 4);
});

test("la jornada entera del sábado (8 a 15) es 1 de jornada, como el 8 a 17 de la semana", () => {
  const sab = "2026-10-24";
  const lun = "2026-10-26";
  assert.equal(horasEfectivas(8, horaSalidaDe(sab), sab) / horasJornadaDe(sab), 1);
  assert.equal(horasEfectivas(8, horaSalidaDe(lun), lun) / horasJornadaDe(lun), 1);
});

test("atajos: el sábado el 15:00 es la jornada entera y no se ofrece el 17:00", () => {
  const sab = atajosSalidaDe("2026-10-24");
  assert.deepEqual(sab.map((a) => [a.hora, a.fraccion]), [[9.5, "mín"], [10, "¼"], [12, "½"], [15, "1"]]);
  assert.deepEqual(atajosSalidaDe("2026-10-26").map((a) => a.hora), [9.5, 10, 12, 15, 17]);
});
