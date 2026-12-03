import { test } from "node:test";
import assert from "node:assert/strict";
import { desborda } from "./desborda.ts";

test("Sistemas #5: hay 'ver más' cuando el texto no entra en lo que se ve, sin contar caracteres", () => {
  // Los 180 caracteres de la OT 1258 en el panel angosto: 4 renglones de 18 px, se ven 3.
  assert.equal(desborda(72, 54), true);
  // El texto entra entero: no hay botón.
  assert.equal(desborda(54, 54), false);
  // Redondeo de un píxel por el zoom: no es un renglón que falte.
  assert.equal(desborda(55, 54), false);
});
