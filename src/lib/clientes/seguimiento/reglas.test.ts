import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bloqueos, esDiaDeOficina, ultimoDelCliente, fechaParaPosponer, intentoDeHoy, obraDelTitulo, propuestaDelTitulo, proximoContacto,
  seguimientosSinRespuesta, textoSeguimiento, validarPregunta, type ItemSeguimiento,
} from "./reglas.ts";

const ahora = new Date("2026-12-08T13:00:00Z"); // martes 10 h de Buenos Aires
const hace = (dias: number) => new Date(ahora.getTime() - dias * 86_400_000).toISOString();
const cli = (d: number): ItemSeguimiento => ({ direccion: "entrante", autor: "cliente", momento: hace(d) });
const tomas = (d: number): ItemSeguimiento => ({ direccion: "saliente", autor: "ia", momento: hace(d) });
const seg = (d: number): ItemSeguimiento => ({ direccion: "saliente", autor: "plantilla", momento: hace(d), adjunto: { plantilla: "seguimiento_propuesta" } });
const prop = (d: number): ItemSeguimiento => ({ direccion: "saliente", autor: "plantilla", momento: hace(d), adjunto: { plantilla: "propuesta_lista" } });
const sinFeriados = new Set<string>();

test("seguimiento: una charla quieta hace 10 días, con la propuesta mandada, no tiene bloqueos", () => {
  assert.deepEqual(bloqueos({ hilo: [cli(12), tomas(12), prop(10)], optOut: false, tarjetasPendientes: 0, ahora }), []);
});

test("seguimiento: si el cliente preguntó algo y nadie le contestó, no se le hace seguimiento; un 👍 no frena", () => {
  const pregunta = { ...cli(12), texto: "Y el permiso cuánto sale?" };
  assert.deepEqual(bloqueos({ hilo: [tomas(15), pregunta], optOut: false, tarjetasPendientes: 0, ahora }), ["le_debemos_respuesta"]);
  const audio = { ...cli(12), tipo: "audio", transcripcion: "che, incluye la media sombra?" } as ItemSeguimiento;
  assert.deepEqual(bloqueos({ hilo: [tomas(15), audio], optOut: false, tarjetasPendientes: 0, ahora }), ["le_debemos_respuesta"]);
  const ok = { ...cli(12), texto: "👍" };
  const laVeo = { ...cli(12), texto: "La veo y te digo" };
  assert.deepEqual(bloqueos({ hilo: [tomas(15), laVeo, ok], optOut: false, tarjetasPendientes: 0, ahora }), []);
  assert.deepEqual(ultimoDelCliente([tomas(15), laVeo, ok]), ["La veo y te digo", "👍"]);
});

test("seguimiento: escribió hace poco, le escribimos hace poco, tarjeta pendiente o dio de baja", () => {
  assert.ok(bloqueos({ hilo: [cli(5), tomas(5)], optOut: false, tarjetasPendientes: 0, ahora }).includes("respondio_hace_poco"));
  assert.ok(bloqueos({ hilo: [cli(20), tomas(2)], optOut: false, tarjetasPendientes: 0, ahora }).includes("le_escribimos_hace_poco"));
  assert.ok(bloqueos({ hilo: [cli(20), tomas(20)], optOut: false, tarjetasPendientes: 1, ahora }).includes("pendiente_nuestro"));
  assert.ok(bloqueos({ hilo: [cli(20), tomas(20)], optOut: true, tarjetasPendientes: 0, ahora }).includes("dio_de_baja"));
});

test("seguimiento: tres sin respuesta frena; si el cliente contesta, vuelve a cero", () => {
  const tres = [cli(40), tomas(40), seg(30), seg(20), seg(10)];
  assert.equal(seguimientosSinRespuesta(tres), 3);
  assert.ok(bloqueos({ hilo: tres, optOut: false, tarjetasPendientes: 0, ahora }).includes("tres_sin_respuesta"));
  const contesto = [cli(40), seg(30), seg(20), cli(15), tomas(15)];
  assert.equal(seguimientosSinRespuesta(contesto), 0);
  assert.equal(intentoDeHoy(contesto), 1);
  assert.equal(intentoDeHoy([cli(40), tomas(40), seg(20)]), 2);
});

test("seguimiento: el próximo contacto nunca cae sábado, domingo ni feriado", () => {
  assert.equal(esDiaDeOficina("2026-12-12", sinFeriados), false); // sábado
  assert.equal(proximoContacto("2026-12-08", 7, sinFeriados), "2026-12-15");
  assert.equal(proximoContacto("2026-12-09", 10, sinFeriados), "2026-12-21"); // 19 es sábado → lunes 21
  assert.equal(proximoContacto("2026-12-01", 7, new Set(["2026-12-08"])), "2026-12-09");
});

test("seguimiento: la fecha del modelo se usa si es razonable; si no, a 10 días", () => {
  assert.equal(fechaParaPosponer("2027-01-11", "2026-12-08", sinFeriados), "2027-01-11");
  assert.equal(fechaParaPosponer("2027-01-09", "2026-12-08", sinFeriados), "2027-01-11"); // sábado → lunes
  assert.equal(fechaParaPosponer("2026-12-09", "2026-12-08", sinFeriados), "2026-12-18"); // muy cerca
  assert.equal(fechaParaPosponer("2028-01-01", "2026-12-08", sinFeriados), "2026-12-18"); // muy lejos
  assert.equal(fechaParaPosponer(null, "2026-12-08", sinFeriados), "2026-12-18");
});

test("seguimiento: la pregunta de Tomás, sin «¿», corta y sin ofertas", () => {
  assert.deepEqual(validarPregunta("¿Pudieron hacer la asamblea del consorcio?"), { ok: true, texto: "Pudieron hacer la asamblea del consorcio?" });
  assert.equal(validarPregunta("Pudiste verla").ok, false);
  assert.equal(validarPregunta("Te hacemos un descuento si avanzás esta semana?").ok, false);
  assert.equal(validarPregunta("Querés que pase a ver la obra en una visita?").ok, false);
  assert.equal(validarPregunta("Te sirve por $ 1.500.000?").ok, false);
  assert.equal(validarPregunta("Soy Tomás, el asistente: pudiste verla?").ok, false);
  assert.equal(validarPregunta("x".repeat(170) + "?").ok, false);
  assert.equal(validarPregunta("Pudiste verla?\nAvisame").ok, true);
});

test("seguimiento: la obra y la propuesta salen del título de la oportunidad", () => {
  const t = "Propuesta S03220 — Obras Norte — Alberti 1460 (CABA) — Estructura en fachada 561 m²";
  assert.equal(obraDelTitulo(t), "Alberti 1460");
  assert.equal(propuestaDelTitulo(t), "S03220");
  assert.equal(obraDelTitulo("Av. Independencia 2113 - Elvio Coria"), null);
  assert.equal(textoSeguimiento("Carlos", "Alberti 1460", "Pudieron verla con el consorcio?"),
    "Hola Carlos, cómo estás? Te escribo de Andamios Buenos Aires por la propuesta de Alberti 1460. Pudieron verla con el consorcio? Quedamos atentos, saludos.");
});
