// «Cerrar» una charla: qué se pregunta antes y el aviso del hilo. Datos inventados.

import { test } from "node:test";
import assert from "node:assert/strict";
import { AVISO_PROGRAMADO, ESTADOS_QUE_VENCEN_AL_CERRAR, avisoSinContestar, avisosAlCerrar, eventoAlCerrar, tarjetasQueVencen } from "./cerrar.ts";
import type { ItemSeguimiento } from "./seguimiento/reglas.ts";

const m = (min: number) => new Date(Date.UTC(2026, 11, 10, 13, min)).toISOString();
const cli = (min: number, texto: string, x: Partial<ItemSeguimiento> = {}): ItemSeguimiento => ({ direccion: "entrante", autor: "cliente", momento: m(min), texto, tipo: "text", ...x });
const tomas = (min: number, texto: string): ItemSeguimiento => ({ direccion: "saliente", autor: "ia", momento: m(min), texto });

test("avisoSinContestar: una pregunta sin contestar sí; un gracias, un 👍 o algo ya contestado no", () => {
  assert.equal(avisoSinContestar([tomas(1, "Te paso la propuesta"), cli(2, "y para el sábado?")]), "Preguntó “y para el sábado?” y nadie le contestó.");
  assert.equal(avisoSinContestar([tomas(1, "Te paso la propuesta"), cli(2, "gracias!"), cli(3, "👍")]), null);
  assert.equal(avisoSinContestar([cli(1, "y para el sábado?"), tomas(2, "Sí, el sábado también")]), null);
  assert.equal(avisoSinContestar([tomas(1, "Hola"), cli(2, "", { tipo: "image", texto: null })]), "Mandó una foto y nadie le contestó.");
  assert.equal(avisoSinContestar([]), null);
});

test("avisoSinContestar: lo largo se recorta", () => {
  const largo = `necesito saber ${"si incluye la media sombra ".repeat(6)}?`;
  const r = avisoSinContestar([cli(1, largo)])!;
  assert.ok(r.length < 120);
  assert.ok(r.includes("…"));
});

test("avisosAlCerrar: el WhatsApp de las 8, la pregunta y las tarjetas que se vencen", () => {
  const avisos = avisosAlCerrar({
    hilo: [tomas(1, "Hola"), cli(2, "cuánto sale el permiso?")],
    tarjetas: [{ numero: 9072, estado: "pendiente" }, { numero: 9070, estado: "error" }],
    mailProgramado: true,
  });
  assert.deepEqual(avisos, [
    AVISO_PROGRAMADO,
    "Preguntó “cuánto sale el permiso?” y nadie le contestó.",
    "Tiene la #9072 esperando el OK: si la cerrás, se vence.",
    "La #9070 no salió (falló al mandar): si la cerrás, se vence.",
  ]);
  assert.deepEqual(avisosAlCerrar({ hilo: [cli(1, "hola"), tomas(2, "Hola, en qué te ayudo?")], tarjetas: [], mailProgramado: false }), []);
  assert.equal(avisosAlCerrar({ hilo: [], tarjetas: [{ numero: 9072, estado: "pendiente" }, { numero: 9075, estado: "pendiente" }], mailProgramado: false })[0], "Tiene las #9072 y #9075 esperando el OK: si la cerrás, se vencen.");
});

test("cerrar vence sólo las pendientes y las que fallaron: no las «falta_plantilla» ni las «ejecutando»", () => {
  assert.deepEqual(ESTADOS_QUE_VENCEN_AL_CERRAR, ["pendiente", "error"]);
});

test("eventoAlCerrar: dice qué tarjetas se vencieron", () => {
  assert.equal(eventoAlCerrar("Joaquín", []), "Joaquín cerró la charla.");
  assert.equal(eventoAlCerrar("Joaquín", [9072]), "Joaquín cerró la charla. Se venció la #9072.");
  assert.equal(eventoAlCerrar("Sandra", [9070, 9072]), "Sandra cerró la charla. Se vencieron las #9070 y #9072.");
});

test("revisión 1b: una «error» que salió a medias no se vence (Reintentar manda lo que falta)", () => {
  const tarjetas = [
    { numero: 9070, estado: "error", pasos: { guardado: { venta: "S09999" } } },
    { numero: 9071, estado: "error", pasos: { textoEnviado: "2026-12-10T13:00:00Z" } },
    { numero: 9073, estado: "error", pasos: { partesEnviadas: 1 } },
    { numero: 9072, estado: "pendiente", pasos: null },
  ];
  assert.deepEqual(tarjetasQueVencen(tarjetas).map((t) => t.numero), [9070, 9072]);
  assert.deepEqual(avisosAlCerrar({ hilo: [], tarjetas, mailProgramado: false }), [
    "Tiene la #9072 esperando el OK: si la cerrás, se vence.",
    "La #9070 no salió (falló al mandar): si la cerrás, se vence.",
  ]);
});
