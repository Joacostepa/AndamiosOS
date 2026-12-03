import { test } from "node:test";
import assert from "node:assert/strict";
import { esUltimaDeLaOt } from "./ultima.ts";

test("Sistemas #20: Comercial estimó 4 jornadas, Operaciones la dejó en ½ y se asignó una: es la última", () => {
  // La OT 1304 (Las Heras 2670): una sola jornada de ½ el 3/11.
  assert.equal(esUltimaDeLaOt({ asignadas: 1, hechas: 0, jornadasEstimadas: 4, jornadasPlan: 0.5 }), true);
  // Sin la corrección de Operaciones, como antes: faltan jornadas por planificar.
  assert.equal(esUltimaDeLaOt({ asignadas: 1, hechas: 0, jornadasEstimadas: 4 }), false);
});

test("la corrección también puede subir la duración: con más jornadas por planificar, no es la última", () => {
  assert.equal(esUltimaDeLaOt({ asignadas: 2, hechas: 1, jornadasEstimadas: 2, jornadasPlan: 3 }), false);
  assert.equal(esUltimaDeLaOt({ asignadas: 3, hechas: 2, jornadasEstimadas: 2, jornadasPlan: 3 }), true);
});

test("si quedan dos por cargar, ninguna es la última todavía", () => {
  assert.equal(esUltimaDeLaOt({ asignadas: 2, hechas: 0, jornadasEstimadas: 2, jornadasPlan: 2 }), false);
});

test("una corrección en cero o negativa no vale: se usa el estimado", () => {
  assert.equal(esUltimaDeLaOt({ asignadas: 1, hechas: 0, jornadasEstimadas: 1, jornadasPlan: 0 }), true);
});
