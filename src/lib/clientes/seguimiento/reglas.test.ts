import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bloqueosParaMandarYa,
  bloqueos, esAcuse, queHacerAlMandar, primerSeguimiento, DIAS_PRIMER_SEGUIMIENTO, DIAS_NUESTRO_RECIENTE, esDiaDeOficina, ultimoDelCliente, fechaParaPosponer, intentoDeHoy, obraDelTitulo, propuestaDelTitulo, proximoContacto,
  seguimientosSinRespuesta, textoSeguimiento, validarPregunta, type ItemSeguimiento, type LeadAlMandar, motivoPerdidaOdoo, esAlquilerSimple,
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
  assert.ok(bloqueos({ hilo: [cli(20), tomas(3)], optOut: false, tarjetasPendientes: 0, ahora }).includes("le_escribimos_hace_poco"));
  assert.ok(bloqueos({ hilo: [cli(20), tomas(20)], optOut: false, tarjetasPendientes: 1, ahora }).includes("pendiente_nuestro"));
  assert.ok(bloqueos({ hilo: [cli(20), tomas(20)], optOut: true, tarjetasPendientes: 0, ahora }).includes("dio_de_baja"));
});

test("seguimiento: a los 3 sin respuesta va la despedida (4º); después de la despedida, se cierra (JS, 08/12)", () => {
  const tres = [cli(40), tomas(40), seg(30), seg(20), seg(10)];
  assert.equal(seguimientosSinRespuesta(tres), 3);
  assert.deepEqual(bloqueos({ hilo: tres, optOut: false, tarjetasPendientes: 0, ahora }), []);
  assert.equal(intentoDeHoy(tres), 4);
  const cuatro = [...tres.slice(0, 2), seg(37), seg(30), seg(20), seg(10)];
  assert.ok(bloqueos({ hilo: cuatro, optOut: false, tarjetasPendientes: 0, ahora }).includes("sin_respuesta_tras_despedida"));
  assert.deepEqual(validarPregunta("Como no tuvimos novedades, por ahora cerramos el seguimiento; si más adelante lo retoman, escribinos por acá y lo vemos.", { despedida: true }).ok, true);
  assert.equal(validarPregunta("Como no tuvimos novedades, por ahora cerramos el seguimiento.").ok, false);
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
  assert.deepEqual(validarPregunta("¡Hola! ¿Pudieron verla?"), { ok: true, texto: "Hola! Pudieron verla?" });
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

test("seguimiento (revisión): un pedido sin «?» frena; un acuse no", () => {
  assert.equal(esAcuse("👍👍"), true);
  assert.equal(esAcuse("ok gracias lo veo y hablamos"), true);
  assert.equal(esAcuse("La veo y te digo"), true);
  assert.equal(esAcuse("mandame la cotización con 20 m"), false);
  assert.equal(esAcuse("Necesito que incluya la media sombra"), false);
  assert.equal(esAcuse("Y el permiso cuánto sale"), false);
  assert.equal(esAcuse("No recuerdo, pedimos un segundo presupuesto que no nos llegó"), false);
  // Casos reales de la simulación del 08/12: no piden nada.
  assert.equal(esAcuse("Te aviso cuando tenga la fecha"), true);
  assert.equal(esAcuse("Feliz noche"), true);
  assert.equal(esAcuse("Me dio un Conocido"), true);
  const pedido = { ...cli(9), texto: "mandame la cotización con 20 m" };
  assert.deepEqual(bloqueos({ hilo: [tomas(10), pedido], optOut: false, tarjetasPendientes: 0, ahora }), ["le_debemos_respuesta"]);
});

test("seguimiento (revisión): lo que Meta rechazó no cuenta como escrito ni como seguimiento", () => {
  const rechazado = (d: number): ItemSeguimiento => ({ ...seg(d), estado: "error" });
  const hilo = [cli(40), tomas(40), rechazado(30), rechazado(20), rechazado(2)];
  assert.equal(seguimientosSinRespuesta(hilo), 0);
  assert.deepEqual(bloqueos({ hilo, optOut: false, tarjetasPendientes: 0, ahora }), []);
});

test("seguimiento (revisión): la respuesta automática del cliente no reinicia la cuenta", () => {
  const auto = { ...cli(25), texto: "Gracias por comunicarte con Pinturas Sur. Te responderemos a la brevedad." };
  assert.equal(seguimientosSinRespuesta([cli(40), seg(30), auto, seg(20), seg(10)]), 3);
});

test("seguimiento (revisión): la charla con una persona y el seguimiento manual reciente frenan", () => {
  assert.ok(bloqueos({ hilo: [cli(20), tomas(20)], optOut: false, tarjetasPendientes: 0, ahora, estadoCharla: "derivada" }).includes("charla_con_persona"));
  assert.deepEqual(bloqueos({ hilo: [cli(20), tomas(20)], optOut: false, tarjetasPendientes: 0, ahora, estadoCharla: "cerrada" }), []);
  assert.ok(bloqueos({ hilo: [cli(20), tomas(20)], optOut: false, tarjetasPendientes: 0, ahora, seguimientosOdoo: [hace(2)] }).includes("seguimiento_manual_reciente"));
});

test("seguimiento (revisión): una reacción del cliente no es una respuesta ni un pendiente", () => {
  const reaccion = { ...cli(9), tipo: "reaction", texto: "Reaccionó con 👍" } as ItemSeguimiento;
  assert.deepEqual(bloqueos({ hilo: [tomas(10), reaccion], optOut: false, tarjetasPendientes: 0, ahora }), []);
  assert.equal(seguimientosSinRespuesta([cli(40), seg(30), reaccion, seg(5)]), 2);
});

test("seguimiento (revisión 2): la fecha que acordó Tomás no se saltea por «escribió hace poco»", () => {
  const hilo = [cli(4), tomas(4)];
  assert.ok(bloqueos({ hilo, optOut: false, tarjetasPendientes: 0, ahora }).includes("respondio_hace_poco"));
  assert.deepEqual(bloqueos({ hilo, optOut: false, tarjetasPendientes: 0, ahora, fechaAcordada: true }), []);
});

test("seguimiento (revisión 2): una foto o un PDF del cliente sin respuesta frena; «decime», «enviame» también", () => {
  const plano = { ...cli(9), tipo: "document", texto: null } as ItemSeguimiento;
  assert.deepEqual(bloqueos({ hilo: [tomas(10), plano], optOut: false, tarjetasPendientes: 0, ahora }), ["le_debemos_respuesta"]);
  const audio = { ...cli(9), tipo: "audio", texto: null, transcripcion: null } as ItemSeguimiento;
  assert.deepEqual(bloqueos({ hilo: [tomas(10), audio], optOut: false, tarjetasPendientes: 0, ahora }), ["le_debemos_respuesta"]);
  assert.equal(esAcuse("enviame el detalle por mail"), false);
  assert.equal(esAcuse("decime si llegan para el lunes"), false);
  assert.equal(esAcuse("me confirmás la fecha"), false);
});

test("seguimiento: la presentación del número nuevo (JS, 08/12) cuenta como seguimiento", () => {
  assert.equal(textoSeguimiento("Carlos", "Alberti 1460", "Pudieron verla con el consorcio?", true),
    "Hola Carlos, cómo estás? Te escribo de Andamios Buenos Aires desde nuestro nuevo número para el seguimiento de las propuestas (agendalo así nos encontrás por acá). Por la propuesta de Alberti 1460: Pudieron verla con el consorcio? Quedamos atentos, saludos.");
  const nuevo = { ...seg(20), adjunto: { plantilla: "seguimiento_numero_nuevo" } } as ItemSeguimiento;
  assert.equal(seguimientosSinRespuesta([nuevo, seg(10)]), 2);
});

// ── La propuesta salió por WhatsApp → «Propuesta Enviada» (JS, 08/12) ──

const lead = (o: Partial<LeadAlMandar> = {}): LeadAlMandar =>
  ({ active: true, type: "opportunity", stageId: 19, segEstado: false, proximo: false, simple: false, ...o });

test("al mandar la propuesta: antes de Propuesta Enviada, se mueve y el primer contacto va a la fecha", () => {
  for (const stageId of [1, 16, 17, 18, 19]) assert.deepEqual(queHacerAlMandar(lead({ stageId }), "2026-12-14"), { accion: "mover", proximo: "2026-12-14" });
  assert.deepEqual(queHacerAlMandar(lead({ stageId: null }), "2026-12-14"), { accion: "mover", proximo: "2026-12-14" });
  // Alquiler simple: se mueve, pero sin seguimiento (Odoo no se lo arranca).
  assert.deepEqual(queHacerAlMandar(lead({ simple: true }), "2026-12-14"), { accion: "mover", proximo: null });
});

test("al mandar la propuesta: ya en Propuesta Enviada o Negociación", () => {
  // Con seguimiento y el próximo contacto antes: se corre, para que la propuesta no lo frene.
  assert.deepEqual(queHacerAlMandar(lead({ stageId: 20, segEstado: "en_curso", proximo: "2026-12-10" }), "2026-12-14"), { accion: "reprogramar", proximo: "2026-12-14" });
  assert.deepEqual(queHacerAlMandar(lead({ stageId: 21, segEstado: "en_espera", proximo: false }), "2026-12-14"), { accion: "reprogramar", proximo: "2026-12-14" });
  // Con el próximo contacto más adelante: no se toca.
  assert.equal(queHacerAlMandar(lead({ stageId: 20, segEstado: "en_curso", proximo: "2026-12-20" }), "2026-12-14").accion, "nada");
  assert.equal(queHacerAlMandar(lead({ stageId: 20, segEstado: "en_curso", proximo: "2026-12-14" }), "2026-12-14").accion, "nada");
  // Sin seguimiento (nunca arrancó o se cerró): se arranca.
  assert.deepEqual(queHacerAlMandar(lead({ stageId: 20, segEstado: false }), "2026-12-14"), { accion: "arrancar", proximo: "2026-12-14" });
  assert.deepEqual(queHacerAlMandar(lead({ stageId: 21, segEstado: "cerrado" }), "2026-12-14"), { accion: "arrancar", proximo: "2026-12-14" });
  assert.equal(queHacerAlMandar(lead({ stageId: 20, simple: true }), "2026-12-14").accion, "nada");
});

test("al mandar la propuesta: ganada, perdida, lead, etapa desconocida o sin oportunidad no se tocan", () => {
  for (const l of [lead({ stageId: 22 }), lead({ stageId: 23 }), lead({ active: false }), lead({ type: "lead" }), lead({ stageId: 99 }), null]) {
    assert.equal(queHacerAlMandar(l, "2026-12-14").accion, "nada");
  }
});

test("el primer seguimiento: después del freno de «le escribimos hace poco», en día de oficina", () => {
  assert.ok(DIAS_PRIMER_SEGUIMIENTO > DIAS_NUESTRO_RECIENTE);
  assert.equal(primerSeguimiento("2026-12-08", new Set()), "2026-12-14"); // martes → domingo → lunes
  assert.equal(primerSeguimiento("2026-12-09", new Set()), "2026-12-14"); // miércoles → lunes
  assert.equal(primerSeguimiento("2026-12-10", new Set()), "2026-12-15"); // jueves → martes
  assert.equal(primerSeguimiento("2026-12-10", new Set(["2026-12-15"])), "2026-12-16");
});

test("el motivo de pérdida de Odoo según lo que contestó (JS, 10/12)", () => {
  assert.equal(motivoPerdidaOdoo("no_sigue", "precio"), 13);
  assert.equal(motivoPerdidaOdoo("no_sigue", "sin_andamios"), 14);
  assert.equal(motivoPerdidaOdoo("eligio_a_otro", "precio"), 12);
  assert.equal(motivoPerdidaOdoo("eligio_a_otro", "tiempos"), 8);
  assert.equal(motivoPerdidaOdoo("eligio_a_otro", "otro"), 11);
  assert.equal(motivoPerdidaOdoo("eligio_a_otro", null), 11);
});

test("«Mandar ya» saca sólo los frenos de tiempo (JS, 15/12)", () => {
  assert.deepEqual(bloqueosParaMandarYa(["respondio_hace_poco", "le_escribimos_hace_poco", "seguimiento_manual_reciente"]), []);
  assert.deepEqual(
    bloqueosParaMandarYa(["dio_de_baja", "le_debemos_respuesta", "pendiente_nuestro", "sin_respuesta_tras_despedida", "charla_con_persona", "respondio_hace_poco"]),
    ["dio_de_baja", "le_debemos_respuesta", "pendiente_nuestro", "sin_respuesta_tras_despedida", "charla_con_persona"],
  );
});

test("esAlquilerSimple: una obra con «simple» en el título no es un alquiler simple (S03309, 17/12)", () => {
  const s03309 = "Propuesta S03309 — Analia Moschino — Rodó 4190 — Una estructura tubular simple de 20 m de largo…";
  assert.equal(esAlquilerSimple(s03309, [4], "Obra "), false);
  assert.equal(esAlquilerSimple(s03309, [], "Obra "), false);
  // Sin la orden a mano, el título y la etiqueta siguen mandando.
  assert.equal(esAlquilerSimple("Propuesta S03302 — Andres Aguirre — Juncal 2130 — Alquiler simple", [4], "Simple"), true);
  assert.equal(esAlquilerSimple("JUAN - SIMPLE", [], null), true);
  assert.equal(esAlquilerSimple("Propuesta S1 — Pedro — Lima 1", [4], "Alquiler Sin Montaje"), true);
  assert.equal(esAlquilerSimple("Propuesta S1 — Pedro — Lima 1", [], "Obra "), false);
  // «Sociedad simple» es el tipo de sociedad.
  assert.equal(esAlquilerSimple("Rilco sociedad simple - San Martin", [], null), false);
  assert.equal(esAlquilerSimple("Rilco sociedad simple - SIMPLE", [], null), true);
});
