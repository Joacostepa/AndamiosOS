// «Guardar y mandar con Tomás» en el panel Resumen (rediseño de Comercial, etapa 2) y el pegado
// que se recorta. Datos inventados: nombres, teléfonos y números de orden no son reales.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aQuienSale, comoReintentar, errorDeGuardado, loQueSeCrea, loQueSeCreaCorto, nombreCorto, noSalio, ocupado, textosBotones, vuelveAListo, type DatosParaResumen,
} from "./guardar.ts";
import { avisoRecorte, recortarPegado, TOPE_PEGADO } from "./pegado.ts";

const nuevo: DatosParaResumen = {
  odooVentaNombre: null, odooVentaId: null, origenVentaId: null,
  cliente: { razonSocial: "Marcela Ruiz", esNuevo: true, partnerId: null }, renglones: 3, neto: 1_998_000,
};

test("lo que se crea: cliente nuevo, renglones y base", () => {
  assert.equal(loQueSeCrea(nuevo), "Se crea en Odoo · cliente nuevo Marcela Ruiz · 3 renglones · base $ 1.998.000 + IVA");
});

test("lo que se crea: un cliente que ya está en Odoo no dice «nuevo»", () => {
  assert.equal(loQueSeCrea({ ...nuevo, cliente: { razonSocial: "Consorcio Los Tilos", esNuevo: false, partnerId: 9001 }, renglones: 1 }),
    "Se crea en Odoo · Consorcio Los Tilos · 1 renglón · base $ 1.998.000 + IVA");
});

test("lo que se crea: editar un S0 dice el mismo número", () => {
  assert.equal(loQueSeCrea({ ...nuevo, odooVentaId: 77, odooVentaNombre: "S09230", origenVentaId: 77 }),
    "Edita S09230 en Odoo (mismo número) · Marcela Ruiz · 3 renglones · base $ 1.998.000 + IVA");
});

test("lo que se crea: la re-emisión avisa que cancela la vieja", () => {
  assert.match(loQueSeCrea({ ...nuevo, origenVentaId: 55 }), /^Se crea en Odoo y se cancela la orden vieja \(re-emisión\)/);
});

test("a quién sale: por la charla atada, o al celular", () => {
  assert.equal(aQuienSale({ charla: { nombre: "Marcela Ruiz" }, contacto: "Marcela", celular: "11 5555-0123" }), "Sale por la charla de Marcela Ruiz, con la plantilla de Meta y el PDF.");
  assert.equal(aQuienSale({ charla: null, contacto: "Marcela Ruiz", celular: "11 5555-0123" }), "Sale por el WhatsApp de clientes a Marcela Ruiz, 11 5555-0123, con la plantilla de Meta y el PDF.");
  assert.match(aQuienSale({ charla: null, contacto: null, celular: "" }), /celular que tenga el cliente en Odoo/);
});

test("nombre corto para el botón: el de pila, nunca un teléfono ni un título", () => {
  assert.equal(nombreCorto({ charla: { nombre: "Marcela Ruiz" }, contacto: null }), "Marcela");
  assert.equal(nombreCorto({ charla: null, contacto: "Martín Gómez" }), "Martín");
  assert.equal(nombreCorto({ charla: { nombre: "+54 9 11 5555-0123" }, contacto: null }), null);
  assert.equal(nombreCorto({ charla: null, contacto: "Arq. Pérez" }), null);
  assert.equal(nombreCorto({ charla: null, contacto: null }), null);
});

test("reintentar: la misma acción si se puede; confirmar si sigue propuesta o no se sabe; si no, de nuevo", () => {
  assert.equal(comoReintentar(null), "de_nuevo");
  assert.equal(comoReintentar({ id: "a", estado: "error", reintentable: true, error: "x" }), "reintentar");
  assert.equal(comoReintentar({ id: "a", estado: "incierto", reintentable: true, error: "x" }), "reintentar");
  assert.equal(comoReintentar({ id: "a", estado: "propuesta", reintentable: false, error: null }), "confirmar");
  assert.equal(comoReintentar({ id: "a", estado: "ejecutando", reintentable: false, error: null }), "confirmar");
  assert.equal(comoReintentar({ id: "a", estado: "error", reintentable: false, error: "cambió" }), "de_nuevo");
  assert.equal(comoReintentar({ id: "a", estado: "vencida", reintentable: false, error: null }), "de_nuevo");
});

test("el error: la conexión es «Odoo no respondió», lo demás se muestra tal cual", () => {
  assert.deepEqual(errorDeGuardado({ mensaje: "Failed to fetch" }), { mensaje: "Odoo no respondió. No se perdió nada", detalle: null });
  assert.deepEqual(errorDeGuardado({ mensaje: "Odoo no respondió en 60 s" }), { mensaje: "Odoo no respondió. No se perdió nada", detalle: null });
  assert.equal(errorDeGuardado({ mensaje: "No se pudo guardar en Odoo.", estadoAccion: "ejecutando" }).mensaje, "Todavía se está guardando en Odoo");
  assert.equal(errorDeGuardado({ mensaje: "x", estadoAccion: "incierto" }).mensaje, "Se cortó mientras guardaba en Odoo. No se perdió nada");
  assert.deepEqual(errorDeGuardado({ mensaje: "La línea «Flete» usa un producto que no está en Odoo." }), { mensaje: "No se guardó en Odoo", detalle: "La línea «Flete» usa un producto que no está en Odoo." });
});

test("los botones: guardar y mandar primero; con un S0, «Sólo guardar los cambios»", () => {
  assert.deepEqual(textosBotones({ odooVentaNombre: null, faltan: 0 }), { principal: "Guardar y mandar con Tomás", secundario: "Sólo guardar en Odoo" });
  assert.equal(textosBotones({ odooVentaNombre: "S09230", faltan: 0 }).secundario, "Sólo guardar los cambios en S09230");
  assert.equal(textosBotones({ odooVentaNombre: null, faltan: 2 }).principal, "Faltan 2 para guardar");
});

test("el panel: un cambio vuelve a «listo» desde un resultado; mientras guarda o manda está ocupado", () => {
  assert.equal(vuelveAListo({ paso: "guardado", numero: "S09251" }), true);
  assert.equal(vuelveAListo({ paso: "enviado", numero: "S09251", detalle: null, charlaId: null }), true);
  assert.equal(vuelveAListo({ paso: "guardando", mandar: true }), false);
  assert.equal(vuelveAListo({ paso: "listo" }), false);
  assert.equal(ocupado({ paso: "guardando", mandar: false }), true);
  assert.equal(ocupado({ paso: "mandando", numero: "S09251" }), true);
  assert.equal(ocupado({ paso: "no_salio", numero: "S09251", mensaje: "x" }), false);
});

test("pegado: lo que entra va igual", () => {
  const r = recortarPegado("Hola, necesito una bandeja para Av. Siempreviva 742");
  assert.equal(r.recortado, false);
  assert.equal(r.texto, "Hola, necesito una bandeja para Av. Siempreviva 742");
});

test("pegado: una charla larga se recorta al tope, con el principio, el final y la marca", () => {
  const renglones = Array.from({ length: 3000 }, (_, i) => `[10/12 11:${String(i % 60).padStart(2, "0")}] Marcela: mensaje número ${i}`);
  const texto = ["ALTA DE CLIENTE: Marcela Ruiz", ...renglones, "Marcela: al final son 12 metros"].join("\n");
  assert.ok(texto.length > TOPE_PEGADO);
  const r = recortarPegado(texto);
  assert.equal(r.recortado, true);
  assert.equal(r.original, texto.length);
  assert.ok(r.texto.length <= TOPE_PEGADO, `quedó de ${r.texto.length}`);
  assert.ok(r.texto.startsWith("ALTA DE CLIENTE: Marcela Ruiz"));
  assert.ok(r.texto.endsWith("Marcela: al final son 12 metros"));
  assert.match(r.texto, /se recortó el medio/);
  // Corta en un fin de renglón: no queda un mensaje partido pegado a la marca.
  assert.match(r.texto, /mensaje número \d+\n\n\[… se recortó/);
});

test("pegado: un texto sin renglones también se recorta sin pasarse", () => {
  const r = recortarPegado("x".repeat(50_000));
  assert.equal(r.recortado, true);
  assert.ok(r.texto.length <= TOPE_PEGADO);
});

test("pegado: el aviso dice cuánto era", () => {
  assert.equal(avisoRecorte(54210), "Era muy largo (54.210 caracteres): leí el principio y el final. Si falta algo del medio, pegalo aparte.");
});

test("reintentar: una propuesta vencida (30 minutos) se propone de nuevo, no se confirma para siempre", () => {
  const ahora = Date.parse("2026-12-10T15:00:00Z");
  const vencida = { id: "a", estado: "propuesta", reintentable: false, error: null, venceAt: "2026-12-10T14:59:00Z" };
  const vigente = { ...vencida, venceAt: "2026-12-10T15:20:00Z" };
  assert.equal(comoReintentar(vencida, ahora), "de_nuevo");
  assert.equal(comoReintentar({ ...vencida, estado: "presentada" }, ahora), "de_nuevo");
  assert.equal(comoReintentar(vigente, ahora), "confirmar");
  // Ya ejecutada: confirmar devuelve cómo quedó aunque haya pasado la vigencia.
  assert.equal(comoReintentar({ ...vencida, estado: "ok" }, ahora), "confirmar");
});

test("lo que se crea, corto (la barra del celular)", () => {
  assert.equal(loQueSeCreaCorto(nuevo), "Cliente nuevo · 3 renglones · base $ 1.998.000 + IVA");
  assert.equal(loQueSeCreaCorto({ ...nuevo, cliente: { razonSocial: "Consorcio Los Tilos", esNuevo: false, partnerId: 9001 } }), "3 renglones · base $ 1.998.000 + IVA");
  assert.equal(loQueSeCreaCorto({ ...nuevo, odooVentaId: 77, odooVentaNombre: "S09230", origenVentaId: 77 }), "Edita S09230 · 3 renglones · base $ 1.998.000 + IVA");
  assert.equal(loQueSeCreaCorto({ ...nuevo, origenVentaId: 55 }), "Re-emisión · 3 renglones · base $ 1.998.000 + IVA");
});

test("no salió: si ya había salido no dice «no salió»; si se cortó, que mire la charla", () => {
  assert.equal(noSalio("No se volvió a mandar: esta misma propuesta ya salió (o estaba saliendo) a 11 5555-0123 hace menos de 10 minutos.").titulo, "Ya había salido por WhatsApp");
  const cortada = noSalio("Failed to fetch");
  assert.equal(cortada.titulo, "No sé si salió por WhatsApp");
  assert.match(cortada.detalle, /Mirá la charla/);
  assert.deepEqual(noSalio("No se mandó: la orden no tiene cliente."), { titulo: "No salió por WhatsApp", detalle: "No se mandó: la orden no tiene cliente." });
});
