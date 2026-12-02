import { test } from "node:test";
import assert from "node:assert/strict";
import { coincide, digitosDe, limpiarBusqueda, normalizar, patronFlexible, recorte } from "./busqueda.ts";

test("búsqueda: sin acentos ni mayúsculas («martin» encuentra «Martín Peña»)", () => {
  assert.equal(normalizar("Martín PEÑA"), "martin pena");
  assert.ok(coincide("Martín Peña", "martin pena"));
  assert.ok(coincide("Av. Rivadavia 5400", "RIVADAVIA"));
  assert.ok(!coincide("Martín", "mortan"));
  assert.ok(!coincide(null, "hola"));
});

test("búsqueda: el patrón para la base es flexible y no lleva comodines ni comillas de quien escribe", () => {
  assert.equal(patronFlexible("Martín"), "*m_rt__*");
  assert.equal(limpiarBusqueda(' 50% "off", (hoy)* '), "50 off hoy");
  assert.ok(!/["%(),\\]/.test(patronFlexible('a"b%c(d),e\\f')));
});

test("búsqueda: un teléfono se busca por los dígitos; un texto con números, no", () => {
  assert.equal(digitosDe("11 5555-1234"), "1155551234");
  assert.equal(digitosDe("+54 9 11"), "54911");
  assert.equal(digitosDe("123"), null);
  assert.equal(digitosDe("Gorriti 4500"), null);
});

test("búsqueda: el recorte muestra lo que coincide, con puntos suspensivos", () => {
  const largo = `${"a ".repeat(60)}necesito una bandeja de protección para el frente ${"b ".repeat(60)}`;
  const r = recorte(largo, "proteccion", 40);
  assert.match(r, /^….*protección.*…$/);
  assert.ok(r.length <= 42);
  assert.equal(recorte("Hola, quiero un andamio", "andamio"), "Hola, quiero un andamio");
});
