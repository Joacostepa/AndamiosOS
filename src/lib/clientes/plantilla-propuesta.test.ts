import { test } from "node:test";
import assert from "node:assert/strict";
import { archivoPropuesta, limpiarParametro, nombreParaPlantilla, pareceNombreDePersona, parametrosPropuesta, textoPropuesta } from "./plantilla-propuesta.ts";

test("plantilla de la propuesta: el texto que eligió JS (08/12)", () => {
  assert.equal(
    textoPropuesta("Carlos", "S03220"),
    "Hola Carlos, te comparto la propuesta S03220 para tu obra. Cualquier duda o consulta, o si decidís avanzar con los trabajos, quedamos a tu disposición por este medio.",
  );
  assert.doesNotMatch(textoPropuesta("Carlos", "S03220"), /¿/);
});

test("plantilla de la propuesta: el nombre de pila, la empresa entera, o «cómo estás»", () => {
  assert.equal(nombreParaPlantilla(["Martín Ferreyra"]), "Martín");
  assert.equal(nombreParaPlantilla(["PÉREZ, ANA"]), "Ana");
  assert.equal(nombreParaPlantilla(["juan"]), "Juan");
  assert.equal(nombreParaPlantilla([null, "", "Lucía"]), "Lucía");
  assert.equal(nombreParaPlantilla(["Consorcio Av. Siempreviva 742"]), "Consorcio Av. Siempreviva 742");
  assert.equal(nombreParaPlantilla(["Obras del Sur S.R.L."]), "Obras del Sur S.R.L.");
  assert.equal(nombreParaPlantilla(["Grupo Norte"], { esEmpresa: true }), "Grupo Norte");
  assert.equal(nombreParaPlantilla(["Cliente WhatsApp +5491155550123", "+54 9 11 5555-0123"]), "cómo estás");
  assert.equal(nombreParaPlantilla([]), "cómo estás");
  assert.equal(textoPropuesta(nombreParaPlantilla([]), "S00001").slice(0, 29), "Hola cómo estás, te comparto ");
});

test("plantilla de la propuesta: los parámetros en un renglón, como pide Meta", () => {
  assert.equal(limpiarParametro("  Ana\n\tMaría     López "), "Ana María López");
  assert.deepEqual(parametrosPropuesta("", " S03220\n"), ["cómo estás", "S03220"]);
  assert.equal(archivoPropuesta("S03220"), "Propuesta S03220.pdf");
});

test("nombreParaPlantilla con soloPersonas: saluda a la persona, nunca a la empresa (JS, 09/12)", () => {
  const p = { soloPersonas: true };
  assert.equal(nombreParaPlantilla(["Consorcio Calle Falsa 123", "Elvio"], p), "Elvio");
  assert.equal(nombreParaPlantilla([null, "EMPRESA FALSA SA", "Laura Gómez"], p), "Laura");
  assert.equal(nombreParaPlantilla(["Pinturas Integral Falsa", "MARCALARGA"], p), "cómo estás");
  assert.equal(nombreParaPlantilla(["🤓🥸😎", "PÉREZ, Ana"], p), "Ana");
  assert.equal(nombreParaPlantilla(["Grupo Falso Obras y Servicios"], p), "cómo estás");
  // Sin la opción, como antes: la empresa entera.
  assert.equal(nombreParaPlantilla(["Consorcio Calle Falsa 123"]), "Consorcio Calle Falsa 123");
});

test("pareceNombreDePersona", () => {
  for (const si of ["Juan", "María José Pérez", "martin", "PÉREZ, Ana"]) assert.equal(pareceNombreDePersona(si), true, si);
  for (const no of ["Consorcio Calle Falsa 123", "EMPRESA SRL", "MARCALARGA", "🤓🥸😎", "Administración Falsa"]) assert.equal(pareceNombreDePersona(no), false, no);
});
