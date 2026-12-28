// La bandeja en cuatro vistas (rediseño de Comercial, etapa 4): quién ve qué, «Te necesitan» y sus
// grupos, «Con Tomás», los filtros de «Todo» y las pastillas de la fila. Nombres inventados.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  armarConTomas, armarNecesitan, armarTodo, clienteEscribioUltimo, cuantasNecesitan, cuentasTodo, duracionCorta, esDe, esUrgente, etapaDe,
  duenoPareja, grupoNecesitan, leDebemosRespuesta, leerQuien, leerVista, lineaNecesitan, montoDeFila, necesita, pastillasNecesitan, unirSeguimientos, type Persona,
} from "./vistas-bandeja.ts";
import type { CharlaListada } from "./vista.ts";

const AHORA = Date.parse("2026-12-10T14:30:00Z");
const hace = (h: number) => new Date(AHORA - h * 3_600_000).toISOString();
const YO: Persona = { id: "00000000-0000-4000-8000-000000000001", nombre: "Rocío" };
const TAMARA: Persona = { id: "00000000-0000-4000-8000-000000000002", nombre: "Tamara" };
let n = 0;
const charla = (x: Partial<CharlaListada>): CharlaListada => ({
  id: `c${++n}`, telefono: "5491155550100", nombre: `Cliente ${n}`, estado: "bot", motivo: null, asistente: null,
  ultimoMensajeAt: hace(1), ultimoEntranteAt: hace(2), ultimoResumen: "Tomás: hola", sinLeer: 0, optOut: false,
  createdAt: hace(48), segmento: null, tarea: null, ...x,
});

test("leerVista y leerQuien: lo de la URL, con «Te necesitan» por defecto", () => {
  assert.equal(leerVista(null), "necesitan");
  assert.equal(leerVista("seguimientos"), "seguimientos");
  assert.equal(leerVista("cualquiera"), "necesitan");
  assert.equal(leerQuien("mias"), "mias");
  assert.equal(leerQuien(`p:${TAMARA.id}`), `p:${TAMARA.id}`);
  assert.equal(leerQuien("p:<script>"), null);
});

test("esDe: «Mías» es lo de mi pareja, lo que tomé y lo que no tiene dueño; una persona, lo suyo", () => {
  const deMiPareja = charla({ pareja: { asistente: "Rocio", tecnico: "Joaquín" } });
  const tomadaPorMi = charla({ estado: "humano", asistente: { id: YO.id, nombre: "Rocío" } });
  const sinDuenio = charla({});
  const deTamara = charla({ pareja: { asistente: "Tamara", tecnico: null } });
  const tomadaPorTamara = charla({ estado: "humano", asistente: { id: TAMARA.id, nombre: "Tamara" } });
  const mias = [deMiPareja, tomadaPorMi, sinDuenio, deTamara, tomadaPorTamara].filter((c) => esDe(c, "mias", YO));
  assert.deepEqual(mias, [deMiPareja, tomadaPorMi, sinDuenio], "sin tildes: «Rocio» es Rocío");
  assert.deepEqual([deMiPareja, sinDuenio, deTamara, tomadaPorTamara].filter((c) => esDe(c, `p:${TAMARA.id}`, YO, [TAMARA])), [deTamara, tomadaPorTamara]);
  assert.equal(esDe(deTamara, "equipo", YO), true);
  assert.equal(esDe(deTamara, "p:00000000-0000-4000-8000-000000000099", YO, [TAMARA]), false, "una persona que no está en la lista no ve nada");
});

test("le debemos respuesta: escribió último, no fue un «ok» y no la atiende Tomás (también archivadas recientes)", () => {
  const pregunto = { ultimoEntranteAt: hace(1), ultimoMensajeAt: hace(1), ultimoResumen: "y para el sábado?" };
  assert.equal(clienteEscribioUltimo(pregunto), true);
  assert.equal(clienteEscribioUltimo({ ultimoEntranteAt: hace(3), ultimoMensajeAt: hace(1) }), false);
  assert.equal(leDebemosRespuesta(charla({ estado: "humano", ...pregunto }), AHORA), true);
  assert.equal(leDebemosRespuesta(charla({ estado: "cerrada", ...pregunto }), AHORA), true, "archivada sin contestar");
  assert.equal(leDebemosRespuesta(charla({ estado: "bot", ...pregunto }), AHORA), false, "la atiende Tomás");
  assert.equal(leDebemosRespuesta(charla({ estado: "humano", ...pregunto, ultimoResumen: "Ok, gracias!" }), AHORA), false);
  assert.equal(leDebemosRespuesta(charla({ estado: "humano", ...pregunto, ultimoResumen: "Reaccionó con 👍" }), AHORA), false);
  assert.equal(leDebemosRespuesta(charla({ estado: "cerrada", ...pregunto, ultimoEntranteAt: hace(24 * 10), ultimoMensajeAt: hace(24 * 10) }), AHORA), false, "archivada hace mucho");
  assert.equal(leDebemosRespuesta(charla({ estado: "cerrada", ...pregunto, cerradaAt: hace(0) }), AHORA), false, "la archivó una persona después de leer lo último del cliente");
  assert.equal(leDebemosRespuesta(charla({ estado: "humano", ...pregunto, ultimoResumen: "A ok gracias" }), AHORA), false, "«A ok gracias» es un acuse");
  const conSeguimiento = charla({ estado: "cerrada", ...pregunto });
  assert.equal(leDebemosRespuesta(conSeguimiento, AHORA, new Set([conSeguimiento.id])), false, "después salió la plantilla de seguimiento");
});

test("necesita: tarjeta pendiente (de quien sea), sin tomar, espera un OK o le debemos respuesta", () => {
  assert.equal(necesita(charla({ estado: "bot", okDesde: hace(1) }), AHORA), true);
  assert.equal(necesita(charla({ estado: "humano", asistente: TAMARA, okDesde: hace(1), ultimoEntranteAt: hace(5) }), AHORA), true, "la tarjeta queda aunque la haya tomado otra");
  assert.equal(necesita(charla({ estado: "derivada" }), AHORA), true);
  assert.equal(necesita(charla({ estado: "espera_ok" }), AHORA), true);
  assert.equal(necesita(charla({ estado: "bot" }), AHORA), false);
  assert.equal(necesita(charla({ estado: "humano", asistente: YO, ultimoEntranteAt: hace(3), ultimoMensajeAt: hace(1) }), AHORA), false, "contesté yo: espera al cliente");
  assert.equal(necesita(charla({ estado: "cerrada", okDesde: hace(1) }), AHORA), false, "archivar vence las tarjetas");
});

test("grupos: Urgente (atrasada, quiere avanzar, gama alta, arranca ya, ventana < 2 h), Para aprobar y Para contestar", () => {
  assert.equal(grupoNecesitan(charla({ estado: "espera_ok", okDesde: hace(25) }), AHORA), "urgente");
  assert.equal(grupoNecesitan(charla({ estado: "derivada", motivo: "Quiere avanzar" }), AHORA), "urgente");
  assert.equal(grupoNecesitan(charla({ estado: "derivada", segmento: "gama_alta" }), AHORA), "urgente");
  assert.equal(grupoNecesitan(charla({ estado: "derivada", ultimoEntranteAt: hace(23) }), AHORA), "urgente", "le queda 1 h a la ventana");
  assert.equal(grupoNecesitan(charla({ estado: "derivada", inicio: { cuando: "el lunes", plazo: "esta_semana", at: hace(5) } }), AHORA), "urgente");
  assert.equal(grupoNecesitan(charla({ estado: "espera_ok", okDesde: hace(3) }), AHORA), "aprobar");
  assert.equal(grupoNecesitan(charla({ estado: "derivada" }), AHORA), "contestar");
  assert.equal(esUrgente(charla({ estado: "derivada", ultimoEntranteAt: null }), AHORA), false);
});

test("armarNecesitan: la que espera hace más primero, las atrasadas arriba de todo, y las mías esperando al cliente al final", () => {
  const nueva = charla({ estado: "derivada", ultimoEntranteAt: hace(1), ultimoMensajeAt: hace(1) });
  const vieja = charla({ estado: "derivada", ultimoEntranteAt: hace(6), ultimoMensajeAt: hace(6) });
  const atrasada = charla({ estado: "espera_ok", okDesde: hace(26) });
  const quiere = charla({ estado: "derivada", motivo: "Quiere avanzar", ultimoEntranteAt: hace(8), ultimoMensajeAt: hace(8) });
  const aprobar = charla({ estado: "espera_ok", okDesde: hace(2) });
  const mia = charla({ estado: "humano", asistente: { id: YO.id, nombre: "Rocío" }, ultimoEntranteAt: hace(3), ultimoMensajeAt: hace(1) });
  const conTomas = charla({ estado: "bot" });
  const g = armarNecesitan([nueva, vieja, atrasada, quiere, aprobar, mia, conTomas], { quien: "equipo", yo: YO, ahora: AHORA });
  assert.deepEqual(g.urgente, [atrasada, quiere]);
  assert.deepEqual(g.aprobar, [aprobar]);
  assert.deepEqual(g.contestar, [vieja, nueva]);
  assert.deepEqual(g.esperandoCliente, [mia]);
  assert.equal(cuantasNecesitan([nueva, vieja, atrasada, quiere, aprobar, mia, conTomas], { quien: "equipo", yo: YO, ahora: AHORA }), 5, "el título cuenta sólo «Te necesitan»");
  assert.deepEqual(armarNecesitan([mia], { quien: `p:${TAMARA.id}`, yo: YO, personas: [TAMARA], ahora: AHORA }).esperandoCliente, [], "mirando a Tamara no salen las mías");
});

test("Con Tomás: sólo lo que atiende solo, sin seguimientos, tarjetas ni postulantes, lo más nuevo primero", () => {
  const vieja = charla({ estado: "bot", ultimoMensajeAt: hace(5) });
  const nueva = charla({ estado: "bot", ultimoMensajeAt: hace(1) });
  const seguimiento = charla({ estado: "bot" });
  const tarjeta = charla({ estado: "bot", okDesde: hace(1) });
  const persona = charla({ estado: "derivada" });
  // Busca trabajo: su entrevista está en RRHH › Postulantes (JS, 17/12).
  const postulante = charla({ estado: "bot", ultimoMensajeAt: hace(1), postulante: true });
  assert.deepEqual(armarConTomas([vieja, nueva, seguimiento, tarjeta, persona, postulante], { quien: "equipo", yo: YO, enSeguimiento: new Set([seguimiento.id]), ahora: AHORA }), [nueva, vieja]);
});

test("Todo: la etapa de cada charla, el alquiler simple como filtro y los números", () => {
  const nueva = charla({ estado: "bot" });
  const cotizando = charla({ estado: "derivada" });
  const conTarjeta = charla({ estado: "espera_ok", okDesde: hace(1), propuesta: "S09201", tarjeta: { numero: 9102, tipo: "precio", carril: "simple", monto: 612000, resumen: "3 módulos × 20 días", cuantas: 1 } });
  const enviada = charla({ estado: "bot", propuesta: "S09249" });
  const enSeguimiento = charla({ estado: "cerrada", propuesta: "S09233" });
  const archivada = charla({ estado: "cerrada" });
  const alquiler = charla({ estado: "bot", trabajo: "alquiler_simple" });
  const seg = new Set([enSeguimiento.id]);
  assert.equal(etapaDe(nueva, seg), "nueva");
  assert.equal(etapaDe(cotizando, seg), "cotizando");
  assert.equal(etapaDe(conTarjeta, seg), "cotizando", "una tarjeta nueva es cotizar de nuevo");
  assert.equal(etapaDe(enviada, seg), "enviada");
  assert.equal(etapaDe(enSeguimiento, seg), "seguimiento");
  assert.equal(etapaDe(archivada, seg), "archivada");
  const todas = [nueva, cotizando, conTarjeta, enviada, enSeguimiento, archivada, alquiler];
  const o = { quien: "equipo" as const, yo: YO, enSeguimiento: seg };
  assert.deepEqual(cuentasTodo(todas, o), { nueva: 2, cotizando: 2, enviada: 1, seguimiento: 1, archivada: 1, alquiler: 2 });
  assert.deepEqual(armarTodo(todas, { ...o, filtro: "alquiler" }).map((c) => c.id).sort(), [conTarjeta.id, alquiler.id].sort());
  assert.deepEqual(armarTodo(todas, { ...o, filtro: "archivada" }), [archivada]);
});

test("pastillas de la fila: como mucho tres (de quién, el reloj y una más)", () => {
  const atrasada = charla({ estado: "espera_ok", okDesde: hace(26), segmento: "gama_alta" });
  assert.deepEqual(pastillasNecesitan(atrasada, YO.id, AHORA).map((p) => p.texto), ["Sin tomar", "espera hace 1 día", "Atrasada"]);
  assert.equal(pastillasNecesitan(atrasada, YO.id, AHORA)[1].tono, "rojo");
  const mia = charla({ estado: "humano", asistente: { id: YO.id, nombre: "Rocío" }, ultimoEntranteAt: hace(5), ultimoMensajeAt: hace(5) });
  assert.deepEqual(pastillasNecesitan(mia, YO.id, AHORA).map((p) => [p.texto, p.tono]), [["Tuya", "coral"], ["espera hace 5 h", "ambar"], ["quedan 19 h", "suave"]]);
  const deTamara = charla({ estado: "humano", asistente: { id: TAMARA.id, nombre: "Tamara" }, ultimoEntranteAt: hace(0.5), ultimoMensajeAt: hace(0.5) });
  assert.deepEqual(pastillasNecesitan(deTamara, YO.id, AHORA).slice(0, 2).map((p) => [p.texto, p.tono]), [["La tiene Tamara", "coral"], ["espera hace 30 min", "gris"]]);
  const archivada = charla({ estado: "cerrada", ultimoEntranteAt: hace(30), ultimoMensajeAt: hace(30) });
  assert.equal(pastillasNecesitan(archivada, YO.id, AHORA)[2].texto, "Archivada");
});

test("la fila: la tarjeta (con el monto), por qué la pasó Tomás o lo que preguntó", () => {
  const tarjeta = charla({ estado: "espera_ok", okDesde: hace(1), tarjeta: { numero: 9072, tipo: "precio", carril: "facil", monto: 1380000, resumen: "Bandeja peatonal 12 m.l.", cuantas: 2 } });
  assert.equal(lineaNecesitan(tarjeta, AHORA), "Cotización #9072 · Bandeja peatonal 12 m.l. (y 1 más)");
  assert.equal(montoDeFila(tarjeta), 1380000);
  assert.equal(montoDeFila(charla({ okDesde: hace(1), tarjeta: { numero: 9105, tipo: "precio", carril: "simple", monto: null, resumen: null, cuantas: 1 } })), "sin_precio");
  assert.equal(montoDeFila(charla({ okDesde: hace(1), tarjeta: { numero: 9106, tipo: "tecnico", carril: "tecnico", monto: null, resumen: null, cuantas: 1 } })), null);
  assert.equal(lineaNecesitan(charla({ estado: "derivada", motivo: "Regateo", ultimoResumen: "está alto" }), AHORA), "Sin tomar · Regateo · «está alto»");
  assert.equal(lineaNecesitan(charla({ estado: "cerrada", ultimoResumen: "y para el sábado?", ultimoEntranteAt: hace(2), ultimoMensajeAt: hace(2) }), AHORA), "Sin contestar: «y para el sábado?» · archivada");
});

test("duracionCorta", () => {
  assert.equal(duracionCorta(10_000), "1 min");
  assert.equal(duracionCorta(3 * 3_600_000 + 5), "3 h");
  assert.equal(duracionCorta(50 * 3_600_000), "2 días");
});

test("revisión: una tarjeta en una charla de Tomás dice «Con Tomás», no «Sin tomar»", () => {
  const deTomas = charla({ estado: "bot", okDesde: hace(1), tarjeta: { numero: 9110, tipo: "precio", carril: "simple", monto: 85000, resumen: null, cuantas: 1 } });
  assert.deepEqual(pastillasNecesitan(deTomas, YO.id, AHORA)[0], { texto: "Con Tomás", tono: "gris" });
});

test("revisión: unirSeguimientos suma las archivadas que sólo vienen en «Seguimientos» (la lista y el título cuentan lo mismo)", () => {
  const abierta = charla({ estado: "humano", asistente: { id: YO.id, nombre: "Rocío" }, ultimoEntranteAt: hace(1), ultimoMensajeAt: hace(1), ultimoResumen: "Y para el sábado?" });
  const enLaLista = charla({ estado: "bot" });
  const soloEnSeguimientos = charla({ estado: "cerrada", ultimoEntranteAt: hace(3), ultimoMensajeAt: hace(3), ultimoResumen: "Cuánto sale con la lona?" });
  const conSeg = (c: CharlaListada, grupo: "esperando" | "pasada") => ({ ...c, seguimiento: { grupo } as CharlaListada["seguimiento"] });
  const { todas, enSeguimiento } = unirSeguimientos([abierta, enLaLista], [conSeg(enLaLista, "esperando"), conSeg(soloEnSeguimientos, "pasada")], (c) => c.seguimiento?.grupo !== "pasada");
  assert.deepEqual(todas.map((c) => c.id), [abierta.id, enLaLista.id, soloEnSeguimientos.id]);
  assert.equal(todas[1].seguimiento?.grupo, "esperando", "la de la lista se queda con su seguimiento");
  assert.deepEqual([...enSeguimiento], [enLaLista.id]);
  assert.equal(cuantasNecesitan(todas, { quien: "equipo", yo: YO, enSeguimiento, ahora: AHORA }), 2, "la mía y la archivada sin contestar");
});

test("duenoPareja: la mía en verde, la de otra pareja en rojo (JS, 28/12)", () => {
  assert.equal(duenoPareja({ asistente: "Sandra", tecnico: "Gabriel" }, "Joaquín Stepansky"), "otra");
  assert.equal(duenoPareja({ asistente: "Agustina", tecnico: "Joaquín" }, "Joaquin Stepansky"), "mia", "el técnico, sin tilde");
  assert.equal(duenoPareja({ asistente: "Rocío", tecnico: "Jorge" }, "rocio"), "mia", "la vendedora");
  assert.equal(duenoPareja({ asistente: "Tamara", tecnico: null }, "Sandra"), "otra", "sin técnico");
  assert.equal(duenoPareja(null, "Sandra"), null, "sin pareja");
  assert.equal(duenoPareja({ asistente: null, tecnico: "  " }, "Sandra"), null, "vacía");
  assert.equal(duenoPareja({ asistente: "Sandra", tecnico: "Gabriel" }, ""), null, "sin mi nombre no se sabe");
});
