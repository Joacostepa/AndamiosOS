// Sistemas #6: el desglose de los papeles y el contacto que no desaparece al habilitar.

import { test } from "node:test";
import assert from "node:assert/strict";
import { agruparRequisitos, etiquetaContacto, grupoDe, grupoSugerido } from "./grupos.ts";

test("grupoSugerido: los ocho papeles de los paquetes caen cada uno en su grupo", () => {
  for (const n of ["Nómina ART", "SVO", "E.P.P", "Capacitaciones", "F931", "931"]) assert.equal(grupoSugerido(n), "operarios", n);
  for (const n of ["Cláusula de no repetición", "Aviso de obra", "P.S 319/99", "Documentación de técnico de SyH", "RC"]) {
    assert.equal(grupoSugerido(n), "empresa", n);
  }
  // Sistemas #12: el papel que se sumó a los cuatro paquetes.
  assert.equal(grupoSugerido("Documentación de técnico de SyH (Básica)"), "empresa");
});

test("grupoSugerido: lo de vehículos y choferes, escrito a mano como venga", () => {
  for (const n of ["Seguro automotor", "SEGURO VEHICULAR", "documentacion vehiculos", "docu clark"]) assert.equal(grupoSugerido(n), "vehiculos", n);
  // El chofer es una persona: va con los operarios aunque maneje.
  assert.equal(grupoSugerido("Documentacion choferes"), "operarios");
  // "HEPPER" tiene "epp" adentro y no es el E.P.P: es un seguro, de la empresa.
  assert.equal(grupoSugerido("SEGURO HEPPER"), "empresa");
  // Lo que no se reconoce no se adivina.
  assert.equal(grupoSugerido("NOTA PESE"), null);
});

test("grupoDe: lo elegido a mano gana sobre lo sugerido", () => {
  assert.equal(grupoDe({ nombre: "Nómina ART", grupo: null }), "operarios");
  assert.equal(grupoDe({ nombre: "Nómina ART", grupo: "empresa" }), "empresa");
  assert.equal(grupoDe({ nombre: "NOTA PESE", grupo: "vehiculos" }), "vehiculos");
});

test("agruparRequisitos: Operarios, Empresa, Vehículos y al final Sin grupo; sin grupos vacíos", () => {
  const g = agruparRequisitos([
    { nombre: "Aviso de obra" }, { nombre: "NOTA PESE" }, { nombre: "Nómina ART" }, { nombre: "SVO" },
  ]);
  assert.deepEqual(g.map((x) => [x.label, x.requisitos.map((r) => r.nombre)]), [
    ["Operarios", ["Nómina ART", "SVO"]],
    ["Empresa", ["Aviso de obra"]],
    ["Sin grupo", ["NOTA PESE"]],
  ]);
});

test("el contacto sigue a la vista con la obra habilitada: cambia cómo se presenta, no si se ve", () => {
  assert.equal(etiquetaContacto({ triage: "aplica", habilitadaEl: null }), "Mandárselos a");
  assert.equal(etiquetaContacto({ triage: "aplica", habilitadaEl: "2026-10-20" }), "Contacto de SyH");
  assert.equal(etiquetaContacto({ triage: "no_aplica", habilitadaEl: null }), "Contacto de SyH");
});
