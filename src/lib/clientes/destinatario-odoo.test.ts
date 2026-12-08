import { test } from "node:test";
import assert from "node:assert/strict";
import { destinatarioDeOrden, esPdfDeOdoo } from "./destinatario-odoo.ts";

test("propuesta desde Odoo: primero el celular y el contacto del presupuesto de AndamiosOS", () => {
  const d = destinatarioDeOrden({
    borrador: { contacto: "Lucía Gómez", celular: "11 5555-0123" },
    cliente: { name: "Obras Norte", phone: "+54 9 341 555-0000", is_company: false },
    contactos: [],
  });
  assert.deepEqual(d, { telefono: "5491155550123", nombre: "Lucía", de: "del presupuesto de AndamiosOS" });
});

test("propuesta desde Odoo: sin presupuesto, el teléfono del cliente; la empresa con su nombre", () => {
  assert.deepEqual(
    destinatarioDeOrden({ borrador: null, cliente: { name: "Obras Norte", phone: "+54 9 341 555-0000", is_company: true }, contactos: [] }),
    { telefono: "5493415550000", nombre: "Obras Norte", de: "del cliente de la orden" },
  );
  assert.equal(destinatarioDeOrden({ cliente: { name: "Martín Ferreyra", phone: "011 15 5555-0123" }, contactos: [] })?.nombre, "Martín");
});

test("propuesta desde Odoo: si el cliente no tiene teléfono, el primer contacto que tenga", () => {
  const d = destinatarioDeOrden({
    cliente: { name: "Consorcio Las Lilas 100", phone: false, is_company: true },
    contactos: [{ name: "Pedro Ruiz", phone: false }, { name: "Ana Díaz", phone: "11 4444-5555" }],
  });
  assert.deepEqual(d, { telefono: "5491144445555", nombre: "Ana", de: "de su contacto Ana Díaz" });
});

test("propuesta desde Odoo: sin ningún teléfono que sirva, nada", () => {
  assert.equal(destinatarioDeOrden({ borrador: { celular: "123" }, cliente: { name: "X", phone: "4444" }, contactos: [] }), null);
});

test("propuesta desde Odoo: el PDF propio de Odoo no es la propuesta", () => {
  assert.equal(esPdfDeOdoo("Presupuesto - S03220.pdf", "S03220"), true);
  assert.equal(esPdfDeOdoo("Quotation - S03220.pdf", "S03220"), true);
  assert.equal(esPdfDeOdoo("Pedido - S03220.pdf", "S03220"), true);
  assert.equal(esPdfDeOdoo("Propuesta Técnico-Económica N° S03220 - Obra - Estructura en fachada 561 m².pdf", "S03220"), false);
  assert.equal(esPdfDeOdoo("Presupuesto corregido JS.pdf", "S03220"), false);
});
