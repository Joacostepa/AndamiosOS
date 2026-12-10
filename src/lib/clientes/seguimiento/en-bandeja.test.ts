// La pestaña «Seguimientos» de la bandeja (rediseño de Comercial, etapa 1b). Datos inventados.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  accionAgendada, agendadoPorLead, decisionDePersona, decisionVigente, descartarSinHilo, enLaCorrida, deQuePropuesta, EVENTO_SEGUIMIENTO, gruposSeguimiento, lineaSalteo, lineaSeguimiento, obraDelTexto,
  proximoDelAviso, resumenCorrida, seguimientoEnBandeja, ultimaCorreccion, ultimoSalteo,
  type CharlaParaSeguimiento, type FilaDespues, type FilaSeguimientoHilo, type SeguimientoEnBandeja,
} from "./en-bandeja.ts";

// Jueves 10/12/2026, 11:30 de Buenos Aires (después de la corrida de las 10).
const ahora = new Date("2026-12-10T14:30:00Z");
const hace = (dias: number, horas = 0) => new Date(ahora.getTime() - dias * 86_400_000 - horas * 3_600_000).toISOString();
const charla = (x: Partial<CharlaParaSeguimiento> = {}): CharlaParaSeguimiento => ({ estado: "cerrada", ultimoEntranteAt: hace(30), ultimoMensajeAt: hace(2), ...x });
const seg = (momento: string, x: Partial<FilaSeguimientoHilo> = {}): FilaSeguimientoHilo => ({
  momento,
  texto: "Hola Marta, cómo estás? Te escribo de Andamios Buenos Aires por la propuesta de Los Cedros 310. Pudiste verla? Quedamos atentos, saludos.",
  ...x,
});
const cli = (momento: string, texto: string, x: Partial<FilaDespues> = {}): FilaDespues => ({ direccion: "entrante", autor: "cliente", tipo: "text", texto, momento, ...x });
const tomas = (momento: string, texto: string): FilaDespues => ({ direccion: "saliente", autor: "ia", tipo: "text", texto, estado: "enviado", momento });
const evento = (momento: string, texto: string): FilaDespues => ({ direccion: "evento", autor: "sistema", tipo: "evento", texto, momento });

test("esperando: sin respuesta, con el intento, el S0, la obra y el próximo del aviso de la corrida", () => {
  const s1 = seg(hace(9), { fecha: "2026-12-01" });
  const s2 = seg(hace(2), { fecha: "2026-12-08", propuestas: ["S09231"], obra: "Los Ciruelos 77" });
  const r = seguimientoEnBandeja({
    charla: charla(),
    seguimientos: [s2, s1],
    despues: [evento(hace(2, -0.01), "Tomás le hizo el seguimiento de la propuesta (Odoo 9001). Próximo contacto: 15/12.")],
    ahora,
  });
  assert.equal(r?.grupo, "esperando");
  assert.equal(r?.intento, 2);
  assert.deepEqual(r?.propuestas, ["S09231"]);
  assert.equal(r?.obra, "Los Ciruelos 77");
  assert.equal(r?.proximo, "2026-12-15");
  assert.equal(lineaSeguimiento(r!), "intento 2 de 3 + despedida · próximo 15/12");
  assert.equal(deQuePropuesta(r!), "S09231 · Los Ciruelos 77");
});

test("salieron hoy: el seguimiento de la corrida de hoy; la obra sale del texto si no está guardada", () => {
  const r = seguimientoEnBandeja({ charla: charla({ estado: "bot" }), seguimientos: [seg(hace(0, 1.5), { fecha: "2026-12-10" })], despues: [], ahora });
  assert.equal(r?.grupo, "hoy");
  assert.equal(r?.intento, 1);
  assert.equal(r?.obra, "Los Cedros 310");
  assert.equal(r?.proximo, null);
});

test("contestaron: lo que dijo el cliente y lo que agendó Tomás", () => {
  const s = seg(hace(1), { agendado: { "9001": { resultado: "pidio_tiempo", fecha: "2026-12-17" } } });
  const r = seguimientoEnBandeja({
    charla: charla({ estado: "bot", ultimoEntranteAt: hace(0, 2) }),
    seguimientos: [s],
    despues: [cli(hace(0, 2), "la semana que viene les confirmo"), tomas(hace(0, 1.9), "Perfecto, te escribo el jueves que viene")],
    ahora,
  });
  assert.equal(r?.grupo, "contestaron");
  assert.equal(r?.contesto?.texto, "la semana que viene les confirmo");
  assert.deepEqual(r?.accion, { texto: "Tomás agendó el 17/12", tono: "verde" });
  assert.equal(r?.proximo, "2026-12-17");
});

test("contestaron: sin nada agendado, lo que le contestó Tomás; una reacción o un contestador no son respuesta", () => {
  const s = seg(hace(1));
  const r = seguimientoEnBandeja({ charla: charla({ estado: "bot", ultimoEntranteAt: hace(0, 2) }), seguimientos: [s], despues: [cli(hace(0, 2), "y para el sábado?"), tomas(hace(0, 1.9), "Te consulto y te digo")], ahora });
  assert.equal(r?.accion?.texto, "Tomás contestó: «Te consulto y te digo»");
  const reaccion = seguimientoEnBandeja({ charla: charla({ ultimoEntranteAt: hace(0, 2) }), seguimientos: [s], despues: [cli(hace(0, 2), "👍", { tipo: "reaction" })], ahora });
  assert.equal(reaccion?.grupo, "esperando");
  const automatico = seguimientoEnBandeja({ charla: charla({ ultimoEntranteAt: hace(0, 2) }), seguimientos: [s], despues: [cli(hace(0, 2), "Gracias por comunicarte con nosotros, te responderemos a la brevedad")], ahora });
  assert.equal(automatico?.grupo, "esperando");
});

test("contestaron y la pasó a una persona: va aparte («pasada»), no se saca de las otras vistas", () => {
  const r = seguimientoEnBandeja({ charla: charla({ estado: "derivada", ultimoEntranteAt: hace(0, 2) }), seguimientos: [seg(hace(1))], despues: [cli(hace(0, 2), "me hacen un descuento?")], ahora });
  assert.equal(r?.grupo, "pasada");
  assert.equal(r?.accion, null);
});

test("perdida por Tomás: la pastilla gris con el competidor", () => {
  assert.deepEqual(accionAgendada({ "9001": { resultado: "eligio_a_otro", fecha: null, competidor: "Andamios del Sur" } }), { texto: "Perdida: eligió a Andamios del Sur (lo marcó Tomás)", tono: "gris", fecha: null });
  assert.equal(accionAgendada({ "9001": { resultado: "no_sigue", fecha: null, motivo: "sin_andamios" } })?.texto, "Perdida: lo resolvió sin andamios (lo marcó Tomás)");
  assert.equal(accionAgendada(null), null);
});

test("no va en la pestaña: alguien le escribió después, la tiene una persona, la corrida la cerró o contestó hace mucho", () => {
  const s = seg(hace(3));
  assert.equal(seguimientoEnBandeja({ charla: charla(), seguimientos: [s], despues: [{ direccion: "saliente", autor: "persona", texto: "Hola!", estado: "enviado", momento: hace(1) }], ahora }), null);
  assert.equal(seguimientoEnBandeja({ charla: charla({ estado: "humano" }), seguimientos: [s], despues: [], ahora }), null);
  assert.equal(seguimientoEnBandeja({ charla: charla(), seguimientos: [s], despues: [evento(hace(1), "Tomás cerró el seguimiento: no contestó 4 mensajes.")], ahora }), null);
  assert.equal(seguimientoEnBandeja({ charla: charla({ ultimoEntranteAt: hace(9) }), seguimientos: [seg(hace(10))], despues: [cli(hace(9), "dale, lo veo")], ahora }), null);
  // Un mensaje de Tomás que no salió (error) no cuenta.
  const fallido = seguimientoEnBandeja({ charla: charla(), seguimientos: [s], despues: [{ ...tomas(hace(1), "Hola"), estado: "error" }], ahora });
  assert.equal(fallido?.grupo, "esperando");
});

test("descartarSinHilo: seguimientos muy viejos o respuestas de hace más de una semana", () => {
  assert.equal(descartarSinHilo(charla(), { momento: hace(61) }, ahora), true);
  assert.equal(descartarSinHilo(charla({ ultimoEntranteAt: hace(8) }), { momento: hace(10) }, ahora), true);
  assert.equal(descartarSinHilo(charla({ ultimoEntranteAt: hace(1) }), { momento: hace(10) }, ahora), false);
  assert.equal(descartarSinHilo(charla(), { momento: hace(10) }, ahora), false);
});

test("lineaSeguimiento: el 3º avisa la despedida y el 4º es la despedida", () => {
  assert.equal(lineaSeguimiento({ intento: 3, proximo: "2026-12-17" }), "intento 3 de 3 · si no contesta, despedida el 17/12");
  assert.equal(lineaSeguimiento({ intento: 4, proximo: "2026-12-17" }), "despedida enviada · si no contesta, se marca perdida el 17/12");
  assert.equal(lineaSeguimiento({ intento: 1, proximo: null }), "intento 1 de 3 + despedida");
});

test("intento: cuenta los seguimientos desde lo último del cliente; el próximo que ya pasó no se muestra", () => {
  const r = seguimientoEnBandeja({
    charla: charla({ ultimoEntranteAt: hace(20) }),
    seguimientos: [seg(hace(25)), seg(hace(15)), seg(hace(8)), seg(hace(1))],
    despues: [evento(hace(1, -0.01), "Próximo contacto: 09/12.")],
    ahora,
  });
  assert.equal(r?.intento, 3);
  assert.equal(r?.proximo, null);
});

test("proximoDelAviso y obraDelTexto", () => {
  assert.equal(proximoDelAviso("… Próximo contacto: 05/01.", "2026-12-28"), "2027-01-05");
  assert.equal(proximoDelAviso("sin fecha", "2026-12-28"), null);
  assert.equal(obraDelTexto("Hola Ana, cómo estás? Te escribo de Andamios Buenos Aires por la propuesta de Av. Las Heras 1234. Pudiste verla?"), "Av. Las Heras 1234");
  assert.equal(obraDelTexto("… desde nuestro nuevo número … Por la propuesta de Los Fresnos 610: la pudiste ver? Quedamos atentos"), null);
  assert.equal(obraDelTexto("… por la propuesta de tu obra. Pudiste verla?"), null);
});

test("gruposSeguimiento: cada grupo en su orden", () => {
  const c = (id: string, s: Partial<SeguimientoEnBandeja>) => ({
    id,
    seguimiento: { grupo: "esperando", enviadoAt: hace(5), intento: 1, propuestas: [], obra: null, proximo: null, contesto: null, accion: null, ...s } as SeguimientoEnBandeja,
  });
  const g = gruposSeguimiento([
    c("a", { proximo: "2026-12-17" }),
    c("b", { proximo: "2026-12-15" }),
    c("c", { proximo: null, enviadoAt: hace(9) }),
    c("d", { grupo: "contestaron", contesto: { texto: "x", at: hace(0, 3) } }),
    c("e", { grupo: "contestaron", contesto: { texto: "y", at: hace(0, 1) } }),
    c("f", { grupo: "hoy", enviadoAt: hace(0, 1) }),
    c("g", { grupo: "pasada" }),
  ]);
  assert.deepEqual(g.esperando.map((x) => x.id), ["b", "a", "c"]);
  assert.deepEqual(g.contestaron.map((x) => x.id), ["e", "d"]);
  assert.deepEqual(g.hoy.map((x) => x.id), ["f"]);
  assert.deepEqual(g.pasadas.map((x) => x.id), ["g"]);
});

test("revisión 1b: si después de la respuesta la atendió una persona o salió otra propuesta, vuelve a las vistas de siempre", () => {
  const s = seg(hace(2));
  const respondio = cli(hace(1, 3), "y si lo hacemos en enero?");
  const persona: FilaDespues = { direccion: "saliente", autor: "persona", tipo: "text", texto: "Te paso los precios de enero", estado: "enviado", momento: hace(1, 2) };
  // Sandra le contestó y la cerró: no queda en «Contestaron» con «Nadie le contestó».
  assert.equal(seguimientoEnBandeja({ charla: charla({ ultimoEntranteAt: hace(1, 3) }), seguimientos: [s], despues: [respondio, persona], ahora }), null);
  // La devolvió a Tomás después de contestarle: sigue en «Todas».
  assert.equal(seguimientoEnBandeja({ charla: charla({ estado: "bot", ultimoEntranteAt: hace(1, 3) }), seguimientos: [s], despues: [respondio, persona], ahora }), null);
  // Salió otra propuesta con la plantilla.
  const propuesta: FilaDespues = { direccion: "saliente", autor: "plantilla", tipo: "document", texto: null, estado: "enviado", plantilla: "propuesta_lista", momento: hace(1, 1) };
  assert.equal(seguimientoEnBandeja({ charla: charla({ estado: "bot", ultimoEntranteAt: hace(1, 3) }), seguimientos: [s], despues: [respondio, propuesta], ahora }), null);
  // Un mensaje de una persona que no salió no cuenta: sigue en «Contestaron».
  const fallo = seguimientoEnBandeja({ charla: charla({ ultimoEntranteAt: hace(1, 3) }), seguimientos: [s], despues: [respondio, { ...persona, estado: "error" }], ahora });
  assert.equal(fallo?.grupo, "contestaron");
  assert.equal(fallo?.accion?.texto, "Nadie le contestó");
});

test("revisión 1b: el intento que guardó la corrida manda sobre la estimación (una reacción no lo baja)", () => {
  const r = seguimientoEnBandeja({
    // Reaccionó con un 👍 después del último: la estimación daría 1.
    charla: charla({ ultimoEntranteAt: hace(0, 20) }),
    seguimientos: [seg(hace(15), { intento: "2" }), seg(hace(1), { intento: "3" })],
    despues: [cli(hace(0, 20), "👍", { tipo: "reaction" })],
    ahora,
  });
  assert.equal(r?.grupo, "esperando");
  assert.equal(r?.intento, 3);
  const sinGuardar = seguimientoEnBandeja({ charla: charla({ ultimoEntranteAt: hace(0, 20) }), seguimientos: [seg(hace(15)), seg(hace(1))], despues: [cli(hace(0, 20), "👍", { tipo: "reaction" })], ahora });
  assert.equal(sinGuardar?.intento, 1);
});

// ── Etapa 4b: lo que guarda la charla (avisos del hilo) ──────────────────────────────────

test("4b: los avisos de una persona se leen de vuelta (pausa, reanudar, no seguir, retomar, fecha, mandar ya)", () => {
  const e = (h: number, texto: string) => ({ momento: hace(0, h), texto });
  assert.deepEqual(decisionDePersona([e(3, EVENTO_SEGUIMIENTO.pausa("Rocío"))]).pausa?.nombre, "Rocío");
  assert.equal(decisionDePersona([e(3, EVENTO_SEGUIMIENTO.pausa("Rocío")), e(2, EVENTO_SEGUIMIENTO.reanudar("Rocío"))]).pausa, null);
  assert.equal(decisionDePersona([e(3, EVENTO_SEGUIMIENTO.pausa("Rocío")), e(2, EVENTO_SEGUIMIENTO.fecha("Tamara", "2026-12-22"))]).pausa, null, "cambiar la fecha la saca de la pausa");
  assert.equal(decisionDePersona([e(3, EVENTO_SEGUIMIENTO.noSeguir("Sandra"))]).noSeguir?.nombre, "Sandra");
  assert.equal(decisionDePersona([e(3, EVENTO_SEGUIMIENTO.noSeguir("Sandra")), e(1, EVENTO_SEGUIMIENTO.retomar("Sandra"))]).noSeguir, null);
  assert.equal(decisionDePersona([e(1, EVENTO_SEGUIMIENTO.reanudar("Rocío")), e(3, EVENTO_SEGUIMIENTO.pausa("Rocío"))]).pausa, null, "se leen en orden, aunque vengan desordenados");
  assert.equal(decisionDePersona([e(3, EVENTO_SEGUIMIENTO.pausa("Rocío")), e(1, EVENTO_SEGUIMIENTO.mandarYa("Rocío"))]).pausa, null);
});

test("4b: el salteo de la corrida queda en la charla, con el motivo y el próximo contacto", () => {
  const texto = EVENTO_SEGUIMIENTO.salteo("el cliente pidió que le escriban después del 20.", "2026-12-21");
  assert.equal(texto, "Tomás no le escribió hoy el seguimiento: el cliente pidió que le escriban después del 20. Próximo contacto: 21/12.");
  assert.deepEqual(ultimoSalteo([{ momento: hace(0, 1), texto }]), { fecha: "2026-12-10", motivo: "el cliente pidió que le escriban después del 20" });
  assert.equal(proximoDelAviso(texto, "2026-12-10"), "2026-12-21");
  const s = seg(hace(7), { fecha: "2026-12-03" });
  const r = seguimientoEnBandeja({ charla: charla({ estado: "bot" }), seguimientos: [s], despues: [evento(hace(0, 1), texto)], ahora });
  assert.equal(r?.grupo, "esperando");
  assert.equal(r?.proximo, "2026-12-21");
  assert.equal(lineaSalteo(r!, "2026-12-10"), "hoy no se le escribió: el cliente pidió que le escriban después del 20");
  assert.deepEqual(resumenCorrida([{ seguimiento: r }, { seguimiento: { ...r!, grupo: "hoy", salteo: null } }], "2026-12-10"), { mandados: 1, salteados: 1 });
  assert.equal(resumenCorrida([], "2026-12-10"), null);
});

test("4b: pausado o «no seguir» se ve en la fila; cambiar la fecha mueve el próximo", () => {
  const s = seg(hace(3), { fecha: "2026-12-07", leads: [9001] });
  const pausado = seguimientoEnBandeja({ charla: charla({ estado: "bot" }), seguimientos: [s], despues: [evento(hace(1), EVENTO_SEGUIMIENTO.pausa("Rocío"))], ahora });
  assert.equal(pausado?.pausa?.nombre, "Rocío");
  assert.deepEqual(pausado?.leads, [9001]);
  assert.equal(lineaSeguimiento(pausado!), "en pausa (la pausó Rocío)");
  const noSigue = seguimientoEnBandeja({ charla: charla({ estado: "bot" }), seguimientos: [s], despues: [evento(hace(1), EVENTO_SEGUIMIENTO.noSeguir("Sandra"))], ahora });
  assert.equal(lineaSeguimiento(noSigue!), "Tomás ya no la sigue (lo decidió Sandra)");
  const otraFecha = seguimientoEnBandeja({
    charla: charla({ estado: "bot" }),
    seguimientos: [s],
    despues: [evento(hace(3, -0.01), "Tomás le hizo el seguimiento de la propuesta (Odoo 9001). Próximo contacto: 14/12."), evento(hace(1), EVENTO_SEGUIMIENTO.fecha("Rocío", "2026-12-22"))],
    ahora,
  });
  assert.equal(otraFecha?.proximo, "2026-12-22");
});

test("4b: «No es así» deshace lo que marcó Tomás y la charla vuelve a «Esperando respuesta»", () => {
  const s = seg(hace(2), { leads: [9001], agendado: { "9001": { resultado: "eligio_a_otro", competidor: "Andamios Sur" } } });
  const despues = [cli(hace(1), "lo hicimos con otra empresa")];
  const antes = seguimientoEnBandeja({ charla: charla({ estado: "bot", ultimoEntranteAt: hace(1) }), seguimientos: [s], despues, ahora });
  assert.equal(antes?.grupo, "contestaron");
  assert.equal(antes?.puedeDeshacer, true);
  const texto = EVENTO_SEGUIMIENTO.noEsAsi("Rocío", "Perdida: eligió a Andamios Sur (lo marcó Tomás)", "2026-12-17");
  assert.deepEqual(ultimaCorreccion([{ momento: hace(0, 1), texto }])?.que, "Perdida: eligió a Andamios Sur lo marcó Tomás");
  const despuesDe = seguimientoEnBandeja({ charla: charla({ estado: "bot", ultimoEntranteAt: hace(1) }), seguimientos: [s], despues: [...despues, evento(hace(0, 1), texto)], ahora });
  assert.equal(despuesDe?.grupo, "esperando");
  assert.equal(despuesDe?.corregido?.nombre, "Rocío");
  assert.equal(despuesDe?.proximo, "2026-12-17");
  assert.equal(lineaSeguimiento(despuesDe!), "corregido por Rocío: sigue el seguimiento · próximo 17/12");
  assert.deepEqual(agendadoPorLead(s.agendado), [{ leadId: 9001, resultado: "eligio_a_otro", fecha: null }]);
  assert.deepEqual(agendadoPorLead({ x: { resultado: "no_sigue" } }), []);
});

test("4b: si Tomás sólo contestó, no hay nada que deshacer", () => {
  const r = seguimientoEnBandeja({
    charla: charla({ estado: "bot", ultimoEntranteAt: hace(0, 2) }),
    seguimientos: [seg(hace(1))],
    despues: [cli(hace(0, 2), "cuánto sale la gestoría?"), tomas(hace(0, 1.9), "Te lo confirma una persona del equipo")],
    ahora,
  });
  assert.equal(r?.puedeDeshacer, false);
});

test("revisión 4b: la corrida sólo mira lo que decidió una persona después de la última propuesta", () => {
  const ev = (h: number, texto: string) => ({ direccion: "evento", texto, momento: hace(0, h) });
  const noSeguir = ev(30, EVENTO_SEGUIMIENTO.noSeguir("Sandra"));
  assert.equal(decisionVigente([noSeguir]).noSeguir?.nombre, "Sandra");
  const pdf = { direccion: "saliente", tipo: "document", estado: "enviado", adjunto: { nombre: "Propuesta S09312.pdf" }, momento: hace(0, 5) };
  assert.equal(decisionVigente([noSeguir, pdf]).noSeguir, null, "una propuesta nueva arranca de cero");
  const plantilla = { direccion: "saliente", tipo: "template", adjunto: { plantilla: "propuesta_lista" }, momento: hace(0, 5) };
  assert.equal(decisionVigente([ev(30, EVENTO_SEGUIMIENTO.pausa("Rocío")), plantilla]).pausa, null);
  assert.equal(decisionVigente([{ ...pdf, estado: "error" }, noSeguir]).noSeguir?.nombre, "Sandra", "la que no salió no cuenta");
  assert.equal(decisionVigente([pdf, ev(2, EVENTO_SEGUIMIENTO.pausa("Rocío"))]).pausa?.nombre, "Rocío", "lo de después de la propuesta vale");
});

test("revisión 4b: «Mandar ya» no corre mientras anda la corrida de las 10", () => {
  assert.equal(enLaCorrida(new Date("2026-12-10T12:57:00Z")), false, "9:57");
  assert.equal(enLaCorrida(new Date("2026-12-10T12:58:00Z")), true, "9:58");
  assert.equal(enLaCorrida(new Date("2026-12-10T13:30:00Z")), true, "10:30");
  assert.equal(enLaCorrida(new Date("2026-12-10T13:55:00Z")), false, "10:55");
  assert.equal(enLaCorrida(ahora), false, "11:30");
});
