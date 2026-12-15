// Un WhatsApp nuevo que es de una consulta por mail sin celular (JS, 15/12). Los datos del primer
// caso son los del 15/12 (CRIBA); los demás, inventados.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mailDeEsteWhatsapp, type MailPendiente } from "./vincular.ts";

const AHORA = new Date("2026-12-15T15:00:00Z");
const criba: MailPendiente = { id: "m-criba", recibido: "2026-12-15T14:55:00Z", de: "ezequiel.secchi@criba.com.ar", nombre: "Ezequiel", empresa: "CRIBA", mailCliente: "ezequiel.secchi@criba.com.ar" };
const otra: MailPendiente = { id: "m-otra", recibido: "2026-12-14T12:00:00Z", de: "martina.lopez@gmail.com", nombre: "Martina", empresa: null, mailCliente: "martina.lopez@gmail.com" };

test("CRIBA (15/12): el nombre y la empresa, aunque diga «Compras» y el perfil «Subcontratos»", () => {
  const r = mailDeEsteWhatsapp({ perfil: "Subcontratos CRIBA", textos: ["Hola Tomas, soy Ezequiel de Compras de Criba"], pendientes: [criba, otra], ahora: AHORA });
  assert.equal(r?.id, "m-criba");
});

test("el mail escrito, el nombre y el apellido, o la empresa y que hable del mail", () => {
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: ["te escribo, mi correo es Martina.Lopez@gmail.com"], pendientes: [criba, otra], ahora: AHORA })?.id, "m-otra");
  assert.equal(mailDeEsteWhatsapp({ perfil: "Martina López", textos: ["Hola"], pendientes: [criba, otra], ahora: AHORA })?.id, "m-otra");
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: ["Les mandé un mail desde Criba por la obra"], pendientes: [criba, otra], ahora: AHORA })?.id, "m-criba");
});

test("sólo «me llegó un mail de ustedes»: si hay una sola consulta esperando del último día", () => {
  const texto = ["Recién me llegó un mail de ustedes con este número"];
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: texto, pendientes: [criba], ahora: AHORA })?.id, "m-criba");
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: texto, pendientes: [criba, otra], ahora: AHORA }), null, "con dos esperando, no se adivina");
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: texto, pendientes: [otra], ahora: AHORA }), null, "una de ayer: no");
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: texto, pendientes: [criba], ahora: AHORA, charlaNueva: false }), null, "un cliente de antes puede hablar de otro mail");
  assert.equal(mailDeEsteWhatsapp({ perfil: "Subcontratos CRIBA", textos: ["soy Ezequiel"], pendientes: [criba], ahora: AHORA, charlaNueva: false })?.id, "m-criba", "con nombre y empresa, aunque la charla sea vieja");
});

test("lo que no alcanza: el nombre de pila solo, una palabra genérica, dos consultas que encajan", () => {
  assert.equal(mailDeEsteWhatsapp({ perfil: "Ezequiel", textos: ["Hola, necesito un andamio"], pendientes: [criba], ahora: AHORA }), null, "un Ezequiel cualquiera");
  assert.equal(mailDeEsteWhatsapp({ perfil: "Compras", textos: ["Hola, quería saber el precio"], pendientes: [{ ...criba, empresa: null, de: "compras@gmail.com", mailCliente: null }], ahora: AHORA }), null);
  const otraCriba: MailPendiente = { ...criba, id: "m-criba-2", de: "ezequiel.paz@criba.com.ar", mailCliente: "ezequiel.paz@criba.com.ar" };
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: ["Soy Ezequiel de Criba"], pendientes: [criba, otraCriba], ahora: AHORA }), null);
  assert.equal(mailDeEsteWhatsapp({ perfil: null, textos: [], pendientes: [criba], ahora: AHORA }), null);
});
