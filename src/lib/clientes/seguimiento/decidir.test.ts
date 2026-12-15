import { test } from "node:test";
import assert from "node:assert/strict";
import { pedidoSeguimiento, SISTEMA_SEGUIMIENTO } from "./decidir.ts";

test("seguimiento: el pedido lleva la charla entera, las notas de Odoo y los bloqueos", () => {
  const p = pedidoSeguimiento({
    hoy: "2026-12-14", titulos: ["Propuesta S03220 — Obras Norte — Alberti 1460 — Fachada"], obra: "Alberti 1460", intento: 2,
    bloqueos: ["le_escribimos_hace_poco"],
    notasOdoo: [{ fecha: "2026-12-07 10:00", texto: "Joaquin: Mensaje de seguimiento enviado.\nEsperando respuesta" }],
    mensajes: [{ momento: "04/12/26 10:00", quien: "Cliente", texto: "Lo presento\na la administración" }],
  });
  assert.match(p, /Oportunidad: «Propuesta S03220/);
  assert.match(p, /Sería el seguimiento número 2/);
  assert.match(p, /Bloqueos del sistema \(hoy NO se envía\): le escribimos en los últimos 4 días/);
  assert.match(p, /\[2026-12-07 10:00\] Joaquin: Mensaje de seguimiento enviado. \/ Esperando respuesta/);
  assert.match(p, /\[04\/12\/26 10:00\] Cliente: Lo presento \/ a la administración/);
});

test("seguimiento: las reglas de JS están en las instrucciones (leer todo, sin ofertas, sin «¿»)", () => {
  assert.match(SISTEMA_SEGUIMIENTO, /Leé todos los mensajes/);
  assert.match(SISTEMA_SEGUIMIENTO, /Si no se puede saber de qué propuesta se trata, no le escribimos/);
  assert.match(SISTEMA_SEGUIMIENTO, /Nunca precios, montos, descuentos, plazos, visitas ni promesas/);
  assert.match(SISTEMA_SEGUIMIENTO, /Sin el signo de apertura «¿»/);
  assert.match(SISTEMA_SEGUIMIENTO, /pyme familiar/);
});

test("«Mandar ya»: el pedido dice quién lo pidió y el sistema le dice a Tomás que escriba salvo un motivo fuerte (JS, 15/12)", () => {
  const p = pedidoSeguimiento({
    hoy: "2026-12-15", titulos: ["Propuesta S03252 — Consorcio Bustamante — Bustamante 1989 — Bandeja"], obra: "Bustamante 1989", intento: 1,
    bloqueos: [], notasOdoo: [], mensajes: [{ momento: "11/12/26 14:43", quien: "Cliente", texto: "ahí ya lo pasé, ni bien me lo definen te aviso" }], pedidoPor: "Joaquin",
  });
  assert.match(p, /Joaquin pidió mandarlo hoy desde la bandeja \(«Mandar ya»\)/);
  assert.doesNotMatch(pedidoSeguimiento({ hoy: "2026-12-15", titulos: ["x"], obra: "x", intento: 1, bloqueos: [], notasOdoo: [], mensajes: [] }), /Mandar ya/);
  assert.match(SISTEMA_SEGUIMIENTO, /# Si una persona del equipo pidió mandarlo ya/);
});
