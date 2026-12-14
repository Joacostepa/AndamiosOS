// WhatsApp de clientes: pastillas, filtros y teléfonos de la bandeja (crm-propuesta.md §7).

import { test } from "node:test";
import assert from "node:assert/strict";
import { conTarjetaAtrasada, esPrioritaria, filtrar, gamaAltaEsperando, inicioCercano, leerInicio, mezclarDuracion, mezclarInicio, momentoDeOrden, pastilla, plazoDeFecha, tarjetaAtrasada, telefonoLegible, tituloCharla, type CharlaListada } from "./vista.ts";
import type { SeguimientoEnBandeja } from "./seguimiento/en-bandeja.ts";

const YO = "u-joaquin";
const SANDRA = { id: "u-sandra", nombre: "Sandra" };
let n = 0;
const charla = (x: Partial<CharlaListada>): CharlaListada => ({
  id: `c${++n}`, telefono: "5491155551234", nombre: null, estado: "derivada", motivo: null, asistente: null,
  ultimoMensajeAt: null, ultimoEntranteAt: null, ultimoResumen: null, sinLeer: 0, optOut: false, createdAt: "2026-10-15T12:00:00Z", segmento: null, tarea: null, ...x,
});

test("pastilla: los cinco estados, y «sin tomar» en la etapa 0", () => {
  assert.deepEqual(pastilla(charla({ estado: "derivada" }), YO), { texto: "Para una persona · sin tomar", tono: "ambar" });
  assert.deepEqual(pastilla(charla({ estado: "derivada", motivo: "regateo" }), YO), { texto: "Sin tomar · regateo", tono: "ambar" });
  assert.deepEqual(pastilla(charla({ estado: "humano", asistente: { id: YO, nombre: "Joaquín" } }), YO), { texto: "La tenés vos", tono: "coral" });
  assert.deepEqual(pastilla(charla({ estado: "humano", asistente: SANDRA }), YO), { texto: "La tiene Sandra", tono: "coral" });
  assert.equal(pastilla(charla({ estado: "bot" }), YO).texto, "Con Tomás");
  assert.equal(pastilla(charla({ estado: "espera_ok" }), YO).tono, "ambar");
  assert.equal(pastilla(charla({ estado: "espera_ok", motivo: "cotización #1042" }), YO).texto, "Espera tu OK · cotización #1042");
  assert.equal(pastilla(charla({ estado: "espera_ok", motivo: "texto bloqueado: monto en letras" }), YO).texto, "Espera tu OK · texto bloqueado: monto en letras");
  assert.deepEqual(pastilla(charla({ estado: "cerrada" }), YO), { texto: "Archivada", tono: "gris" });
});

test("filtrar: «Para vos» son las mías y las sin tomar; todos ven todas", () => {
  const mia = charla({ estado: "humano", asistente: { id: YO, nombre: "Joaquín" } });
  const deSandra = charla({ estado: "humano", asistente: SANDRA });
  const sinTomar = charla({ estado: "derivada" });
  const cerrada = charla({ estado: "cerrada" });
  const todas = [mia, deSandra, sinTomar, cerrada];
  assert.deepEqual(filtrar(todas, "vos", YO).map((c) => c.id), [mia.id, sinTomar.id]);
  assert.deepEqual(filtrar(todas, "todas", YO).map((c) => c.id), [mia.id, deSandra.id, sinTomar.id]);
  assert.deepEqual(filtrar(todas, "cerradas", YO).map((c) => c.id), [cerrada.id]);
});

test("telefonoLegible: celulares argentinos y el resto", () => {
  assert.equal(telefonoLegible("5491155551234"), "+54 9 11 5555-1234");
  assert.equal(telefonoLegible("14155550000"), "+14155550000");
});

test("filtrar: las de gama alta que esperan a una persona van arriba en «Para vos» y «Todas»", () => {
  const comun = charla({ estado: "derivada" });
  const mia = charla({ estado: "humano", asistente: { id: YO, nombre: "Joaquín" } });
  const altaSinTomar = charla({ estado: "derivada", segmento: "gama_alta" });
  const altaEsperaOk = charla({ estado: "espera_ok", segmento: "gama_alta" });
  const altaConSofia = charla({ estado: "bot", segmento: "gama_alta" });
  const altaDeSandra = charla({ estado: "humano", asistente: SANDRA, segmento: "gama_alta" });
  const altaCerrada = charla({ estado: "cerrada", segmento: "gama_alta" });
  const todas = [comun, mia, altaConSofia, altaSinTomar, altaDeSandra, altaEsperaOk, altaCerrada];
  assert.deepEqual(filtrar(todas, "vos", YO).map((c) => c.id), [altaSinTomar.id, altaEsperaOk.id, comun.id, mia.id]);
  assert.deepEqual(filtrar(todas, "todas", YO).map((c) => c.id), [altaSinTomar.id, altaEsperaOk.id, comun.id, mia.id, altaConSofia.id, altaDeSandra.id]);
  assert.deepEqual(filtrar(todas, "cerradas", YO).map((c) => c.id), [altaCerrada.id]);
  assert.equal(gamaAltaEsperando(altaConSofia), false, "con Tomás no espera a nadie");
  assert.equal(gamaAltaEsperando(comun), false);
});

test("filtrar: los urgentes y los que quieren avanzar también van arriba mientras esperan a una persona (análisis de chats, D3)", () => {
  const comun = charla({ estado: "derivada", motivo: "Pide hablar con una persona" });
  const avanza = charla({ estado: "derivada", motivo: "Quiere avanzar" });
  const cae = charla({ estado: "derivada", motivo: "Urgente · se desprende algo del edificio" });
  const avanzaGama = charla({ estado: "derivada", motivo: "Gama alta · Quiere avanzar" });
  const tomada = charla({ estado: "humano", asistente: { id: YO, nombre: "Joaquín" }, motivo: "Quiere avanzar" });
  assert.deepEqual(filtrar([comun, avanza, tomada, cae, avanzaGama], "todas", YO).map((c) => c.id), [avanza.id, cae.id, avanzaGama.id, comun.id, tomada.id]);
  assert.equal(esPrioritaria(tomada), false, "si ya la tiene alguien, no espera");
  assert.equal(esPrioritaria(comun), false);
});

test("para cuándo arrancan: «en los próximos días» vale 14 días y «este mes» 35; arriba si espera a una persona (JS, 02/12)", () => {
  const ahora = Date.parse("2026-12-02T13:00:00Z");
  const i = (plazo: "esta_semana" | "este_mes" | "mas_adelante" | "no_sabe", at: string) => ({ cuando: "x", plazo, at });
  assert.equal(inicioCercano(i("esta_semana", "2026-11-28T13:00:00Z"), ahora), "esta_semana");
  assert.equal(inicioCercano(i("esta_semana", "2026-11-10T13:00:00Z"), ahora), null);
  assert.equal(inicioCercano(i("este_mes", "2026-11-10T13:00:00Z"), ahora), "este_mes");
  assert.equal(inicioCercano(i("mas_adelante", "2026-12-02T13:00:00Z"), ahora), null);
  assert.equal(leerInicio({ cuando: "x", plazo: "cualquiera", at: "2026" }), null);
  assert.equal(leerInicio(null), null);
  const urgente = { estado: "espera_ok" as const, segmento: null, motivo: "cotización #1", inicio: i("esta_semana", new Date().toISOString()) };
  assert.equal(esPrioritaria(urgente), true);
  assert.equal(esPrioritaria({ ...urgente, estado: "bot" as const }), false);
  // Trae la oferta de otra empresa (JS, 14/12): va arriba, como «Quiere avanzar».
  assert.equal(esPrioritaria({ estado: "derivada" as const, segmento: null, motivo: "Otra oferta para comparar · dirección comercial", inicio: null }), true);
});

// ── La fecha y la duración para la oportunidad de Odoo (JS, 09/12) ──────────────────────
{
  const ahora = new Date("2026-12-09T13:00:00Z");

  test("plazoDeFecha: cuenta desde hoy", () => {
    assert.equal(plazoDeFecha("2026-12-14", "2026-12-09"), "esta_semana");
    assert.equal(plazoDeFecha("2027-01-05", "2026-12-09"), "este_mes");
    assert.equal(plazoDeFecha("2027-03-01", "2026-12-09"), "mas_adelante");
  });

  test("mezclarInicio: una fecha sola calcula el plazo (no queda «no sabe»)", () => {
    const r = mezclarInicio(null, { fecha: "2027-03-01" }, ahora);
    assert.equal(r.plazo, "mas_adelante");
    assert.equal(r.fecha, "2027-03-01");
  });

  test("mezclarInicio: cuándo, plazo y fecha juntos", () => {
    const r = mezclarInicio(null, { cuando: "la semana que viene", plazo: "esta_semana", fecha: "2026-12-14" }, ahora);
    assert.deepEqual(r, { cuando: "la semana que viene", plazo: "esta_semana", at: ahora.toISOString(), fecha: "2026-12-14" });
  });

  test("mezclarInicio: otro plazo sin fecha deja la de antes sin efecto", () => {
    const previo = { cuando: "en marzo", plazo: "mas_adelante" as const, at: "2026-12-01T12:00:00Z", fecha: "2027-03-01" };
    const r = mezclarInicio(previo, { plazo: "esta_semana" }, ahora);
    assert.equal(r.plazo, "esta_semana");
    assert.equal(r.fecha, undefined);
  });

  test("mezclarInicio: «no sabe» no tiene fecha", () => {
    const r = mezclarInicio(null, { cuando: "cuando apruebe el consorcio", plazo: "no_sabe", fecha: "2027-01-01" }, ahora);
    assert.equal(r.fecha, undefined);
  });

  test("mezclarDuracion: los días solos no se mezclan con el texto viejo", () => {
    assert.deepEqual(mezclarDuracion({ dias: 90 }), { cuando: "90 días", dias: 90 });
    assert.deepEqual(mezclarDuracion({ cuando: "unos dos meses", dias: 60 }), { cuando: "unos dos meses", dias: 60 });
    assert.deepEqual(mezclarDuracion({ cuando: "no sé, depende" }), { cuando: "no sé, depende", dias: null });
  });
}

test("tituloCharla: el nombre que dio el cliente antes que el del perfil (09/12)", () => {
  assert.equal(tituloCharla({ contacto: "Juan", aNombreDe: "Juan Pérez", perfil: "LA EMPRESA SRL" }), "Juan Pérez");
  assert.equal(tituloCharla({ contacto: "Laura Gómez", aNombreDe: "Consorcio Calle Falsa 123", perfil: "Lau" }), "Laura Gómez");
  assert.equal(tituloCharla({ contacto: null, aNombreDe: null, perfil: "Pedro" }), "Pedro");
  assert.equal(tituloCharla({ contacto: null, aNombreDe: "Ana Ruiz", perfil: null }), "Ana Ruiz");
  assert.equal(tituloCharla({}), null);
});

test("orden (etapa 1b): lo que espera a una persona va por el último mensaje del cliente, no por lo que escribió Tomás o una plantilla", () => {
  const esperaVieja = charla({ estado: "derivada", ultimoEntranteAt: "2026-12-10T10:00:00Z", ultimoMensajeAt: "2026-12-10T13:00:00Z" });
  const esperaNueva = charla({ estado: "derivada", ultimoEntranteAt: "2026-12-10T12:00:00Z", ultimoMensajeAt: "2026-12-10T12:00:00Z" });
  const conTomas = charla({ estado: "bot", ultimoEntranteAt: "2026-12-10T09:00:00Z", ultimoMensajeAt: "2026-12-10T12:30:00Z" });
  assert.equal(momentoDeOrden(esperaVieja), "2026-12-10T10:00:00Z");
  assert.equal(momentoDeOrden(conTomas), "2026-12-10T12:30:00Z");
  assert.deepEqual(filtrar([esperaVieja, conTomas, esperaNueva], "todas", YO).map((c) => c.id), [conTomas.id, esperaNueva.id, esperaVieja.id]);
  assert.deepEqual(filtrar([esperaVieja, esperaNueva], "vos", YO).map((c) => c.id), [esperaNueva.id, esperaVieja.id]);
  // Sin mensajes del cliente (llegó por mail), la del último mensaje.
  assert.equal(momentoDeOrden(charla({ estado: "derivada", ultimoMensajeAt: "2026-12-10T08:00:00Z" })), "2026-12-10T08:00:00Z");
});

test("filtrar (etapa 1b): las de «Seguimientos» no se mezclan en «Todas» ni en «Cerradas»", () => {
  const s = (grupo: SeguimientoEnBandeja["grupo"]): SeguimientoEnBandeja => ({ grupo, enviadoAt: "2026-12-10T13:00:00Z", intento: 1, propuestas: [], obra: null, proximo: null, contesto: null, accion: null });
  const enSeguimiento = charla({ estado: "bot", seguimiento: s("hoy") });
  const cerradaEnSeguimiento = charla({ estado: "cerrada", seguimiento: s("esperando") });
  const conTomas = charla({ estado: "bot" });
  const cerrada = charla({ estado: "cerrada" });
  const pasada = charla({ estado: "derivada", seguimiento: s("pasada") });
  const ids = new Set([enSeguimiento.id, cerradaEnSeguimiento.id]);
  const todas = [enSeguimiento, cerradaEnSeguimiento, conTomas, cerrada, pasada];
  assert.deepEqual(filtrar(todas, "todas", YO, ids).map((c) => c.id), [conTomas.id, pasada.id]);
  assert.deepEqual(filtrar(todas, "cerradas", YO, ids).map((c) => c.id), [cerrada.id]);
  assert.deepEqual(filtrar(todas, "seguimientos", YO, ids).map((c) => c.id), [enSeguimiento.id, cerradaEnSeguimiento.id]);
  assert.deepEqual(filtrar(todas, "vos", YO, ids).map((c) => c.id), [pasada.id]);
});

test("tarjeta atrasada: a las 24 h sin OK cambia de color y sube primero de todo (decisión 6)", () => {
  const ahora = Date.parse("2026-12-10T14:30:00Z");
  const hace = (h: number) => new Date(ahora - h * 3_600_000).toISOString();
  assert.equal(tarjetaAtrasada(hace(23.9), ahora), false);
  assert.equal(tarjetaAtrasada(hace(24), ahora), true);
  assert.equal(tarjetaAtrasada(null, ahora), false);
  assert.equal(tarjetaAtrasada("cualquier cosa", ahora), false);
  const atrasada = charla({ estado: "espera_ok", okDesde: hace(30) });
  assert.equal(conTarjetaAtrasada(atrasada, ahora), true);
  assert.equal(conTarjetaAtrasada({ ...atrasada, estado: "cerrada" }, ahora), false, "cerrada ya no espera");
  assert.equal(esPrioritaria(charla({ estado: "humano", asistente: SANDRA, okDesde: hace(30) }), ahora), true, "aunque la tenga alguien, la tarjeta sigue esperando");
});

test("filtrar: las atrasadas van arriba de las prioritarias", () => {
  const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const avanza = charla({ estado: "derivada", motivo: "Quiere avanzar", ultimoEntranteAt: hace(1) });
  const fresca = charla({ estado: "espera_ok", okDesde: hace(2), ultimoEntranteAt: hace(2) });
  const vieja = charla({ estado: "espera_ok", okDesde: hace(26), ultimoEntranteAt: hace(26) });
  assert.deepEqual(filtrar([avanza, fresca, vieja], "vos", YO).map((c) => c.id), [vieja.id, avanza.id, fresca.id]);
});
