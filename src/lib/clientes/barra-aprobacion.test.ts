// La barra de decisión (rediseño de Comercial, etapas 3 y 3b): qué tarjetas van, «Atrasada»,
// «escribió después», «Lo que tenés que mirar» y corregir en el lugar con motivos rápidos.
// Datos inventados.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bloqueosDe, cantidadesDeAlquiler, correccionDeCantidades, correccionDeMetros, escribioDespues, estaAtrasada, leerNumero, loQueTenesQueMirar,
  motivoCorreccion, resumenTarjeta, tarjetasDeLaBarra, textoDeMensaje, ultimoDelCliente, ventanaCorta,
} from "./barra-aprobacion.ts";
import type { ItemHilo } from "./vista.ts";
import type { TarjetaAlquiler, TarjetaAprobacion, TarjetaPrecio } from "./vista-aprobacion.ts";

const tarjeta = (x: Partial<TarjetaAprobacion>): TarjetaAprobacion => ({
  id: "t1", numero: 9072, tipo: "precio", carril: "facil", estado: "pendiente", resumen: null, creada: "2026-12-10T10:00:00Z",
  decididoPor: null, decididoAt: null, error: null, correccionTipo: null, motivoCorreccion: null, odooVenta: null,
  despuesPorDefecto: "sofia", colgada: false, ...x,
});

const precio = (x: Partial<TarjetaPrecio> = {}): TarjetaPrecio => ({
  mensaje: "Hola Marcela…", renglones: [], neto: 1_380_000, iva: 289_800, total: 1_669_800, renovacion: null, metros: 12, precioMl: 115_000,
  tarifaMl: 115_000, montoPropuesto: 1_380_000, cambioDesdeSofia: false, motivos: [{ codigo: "frente", ok: true, texto: "Frente sin esquina", grupo: "trabajo" }], facil: true,
  problemas: [], bloqueos: [], pareja: null, tarifaVigenteDesde: "2026-11-01", tarifaVieja: false, sinCuit: false, ...x,
});

const alquiler = (x: Partial<TarjetaAlquiler> = {}): TarjetaAlquiler => ({
  mensaje: "Hola Diego…", deposito: false, vendedora: "Tamara", pedido: [], dias: 7,
  armado: { texto: "1 torre", torres: 1, modulosPorTorre: 2, apoyo: "ruedas", plataforma: "Plataforma arriba", peldano: null, noLlega: false, barandaSeLleva: true, ajustes: [] },
  lineas: [], flete: null, minimoOperativo: 0, recargo: null, base: 450_000, neto: 450_000, iva: 94_500, totalConIva: 544_500, porDia: 15_000,
  entrega: { fecha: "2026-12-12", texto: "el sábado 12/12", franja: "de 8 a 12", hora: false }, direccion: "Av. Inventada 123",
  motivos: [], facil: true, alertas: [], entraSinPagarMas: [], bloqueos: [], avisos: [], montoPropuesto: 450_000, cambioDesdeTomas: false,
  pareja: null, sinCuit: false, ...x,
});

let n = 0;
const msg = (x: Partial<ItemHilo>): ItemHilo => ({
  id: `m${++n}`, direccion: "entrante", autor: "cliente", autorNombre: null, tipo: "text", texto: "hola", adjunto: null, transcripcion: null,
  estado: "recibido", errorCodigo: null, errorDetalle: null, momento: "2026-12-10T09:00:00Z", ...x,
});

test("la barra: sólo lo que espera o quedó a medio camino, de la más vieja a la más nueva", () => {
  const a = tarjeta({ id: "a", creada: "2026-12-10T11:00:00Z" });
  const b = tarjeta({ id: "b", creada: "2026-12-10T09:00:00Z", estado: "error" });
  const c = tarjeta({ id: "c", estado: "aprobada" });
  assert.deepEqual(tarjetasDeLaBarra([a, b, c]).map((t) => t.id), ["b", "a"]);
});

test("la barra: los textos bloqueados no se apilan (queda el último)", () => {
  const bloq = { texto: "x", motivo: "monto", hallazgos: [] };
  const viejo = tarjeta({ id: "v", tipo: "texto_bloqueado", carril: null, bloqueado: bloq, creada: "2026-12-10T08:00:00Z" });
  const nuevo = tarjeta({ id: "n", tipo: "texto_bloqueado", carril: null, bloqueado: bloq, creada: "2026-12-10T09:00:00Z" });
  const cot = tarjeta({ id: "c", creada: "2026-12-10T07:00:00Z" });
  assert.deepEqual(tarjetasDeLaBarra([viejo, nuevo, cot]).map((t) => t.id), ["c", "n"]);
});

test("atrasada: a las 24 h sin OK, sólo si sigue pendiente (decisión 6)", () => {
  const ahora = Date.parse("2026-12-11T10:00:00Z");
  assert.equal(estaAtrasada(tarjeta({}), ahora), true);
  assert.equal(estaAtrasada(tarjeta({ creada: "2026-12-10T10:30:00Z" }), ahora), false);
  assert.equal(estaAtrasada(tarjeta({ estado: "error" }), ahora), false, "lo que falló no es «atrasada»: tiene su Reintentar");
});

test("lo último del cliente y «escribió después» (sin contar un «ok» o «gracias»)", () => {
  const items = [
    msg({ texto: "Necesito andamio para 28 m de frente", momento: "2026-12-10T09:00:00Z" }),
    msg({ direccion: "saliente", autor: "ia", texto: "Te armo el presupuesto", momento: "2026-12-10T09:30:00Z" }),
  ];
  assert.equal(escribioDespues(items, "2026-12-10T10:00:00Z"), null);
  assert.deepEqual(ultimoDelCliente(items), { texto: "Necesito andamio para 28 m de frente", momento: "2026-12-10T09:00:00Z" });
  const gracias = [...items, msg({ texto: "Gracias!", momento: "2026-12-10T10:05:00Z" })];
  assert.equal(escribioDespues(gracias, "2026-12-10T10:00:00Z"), null, "un acuse no cambia lo que hay que mandar");
  const pidio = [...gracias, msg({ texto: "y si hacemos sólo 20 m?", momento: "2026-12-10T10:20:00Z" })];
  assert.deepEqual(escribioDespues(pidio, "2026-12-10T10:00:00Z"), { texto: "y si hacemos sólo 20 m?", momento: "2026-12-10T10:20:00Z" });
  const foto = [...items, msg({ tipo: "image", texto: null, momento: "2026-12-10T11:00:00Z" })];
  assert.equal(escribioDespues(foto, "2026-12-10T10:00:00Z")?.texto, "Mandó una foto");
});

test("textoDeMensaje: la transcripción del audio, y lo largo se corta", () => {
  assert.equal(textoDeMensaje(msg({ tipo: "audio", texto: null, transcripcion: "quiero para el lunes" })), "quiero para el lunes");
  const largo = textoDeMensaje(msg({ texto: "a".repeat(400) }));
  assert.ok(largo.length <= 220 && largo.endsWith("…"));
});

test("el renglón: cotización, alquiler, técnico (rutina) y pedido sin precio", () => {
  assert.deepEqual(resumenTarjeta(tarjeta({ precio: precio() })), { titulo: "Cotización #9072", detalle: "Bandeja peatonal 12 m.l.", neto: 1_380_000, rutina: false });
  const alq = resumenTarjeta(tarjeta({ carril: "alquiler", alquiler: alquiler() }));
  assert.equal(alq.titulo, "Alquiler simple #9072");
  assert.equal(alq.detalle, "1 torre de 2 módulos · 7 días");
  assert.equal(alq.neto, 450_000);
  const tec = resumenTarjeta(tarjeta({ tipo: "tecnico", carril: "tecnico", tecnico: {
    resumen: "", motivo: null, disponibilidad: null, porQueNoFacil: null, opciones: [], textoCliente: null, avisarPorDefecto: true,
    propuesta: { tecnico: "Gabriel", asistente: "Sandra", motivo: "turno", regla: "turno", requiereConfirmacion: true, tambienTrabajoCon: [] },
  } }));
  assert.equal(tec.rutina, true, "asignar técnico va en neutro, no en rojo");
  assert.equal(tec.detalle, "Sandra con Gabriel");
  assert.equal(resumenTarjeta(tarjeta({ carril: "simple", resumen: "2 módulos", simple: { resumen: "2 módulos", piezas: [], dias: null, entrega: null, barrio: null, notas: null, alertas: [] } })).neto, null);
});

test("lo que tenés que mirar: sólo lo que está en contra", () => {
  const limpio = tarjeta({ precio: precio() });
  assert.deepEqual(loQueTenesQueMirar(limpio), []);
  const sucio = tarjeta({ precio: precio({ tarifaVieja: true, tarifaVigenteDesde: "2026-09-01", sinCuit: true, motivos: [{ codigo: "deuda", ok: false, texto: "Debe una factura", grupo: "cliente" }] }) });
  const m = loQueTenesQueMirar(sucio, { escribio: { texto: "y si son 20 m?", momento: "2026-12-10T11:00:00Z" } });
  assert.match(m[0], /Escribió después.*20 m/);
  assert.ok(m.some((x) => /01\/09\/2026/.test(x)));
  assert.ok(m.some((x) => /Sin CUIT/.test(x)));
  assert.ok(m.includes("Debe una factura"));
  const peldano = tarjeta({ carril: "alquiler", alquiler: alquiler({ armado: { ...alquiler().armado!, peldano: 3, plataforma: "Plataforma EN EL PELDAÑO 3" } }) });
  assert.ok(loQueTenesQueMirar(peldano).some((x) => /peldaño/.test(x)));
});

test("bloqueos: los de la cotización y los del alquiler (sin mensaje, no sale)", () => {
  assert.deepEqual(bloqueosDe(tarjeta({ precio: precio({ bloqueos: ["Falta la altura"] }) })), ["Falta la altura"]);
  assert.deepEqual(bloqueosDe(tarjeta({ carril: "alquiler", alquiler: alquiler({ mensaje: null }) })), ["No se puede armar el mensaje."]);
  assert.equal(bloqueosDe(tarjeta({ carril: "alquiler", error: "Odoo caído" }))[0], "Odoo caído");
});

test("la ventana corta para la barra", () => {
  const ahora = Date.parse("2026-12-10T12:00:00Z");
  assert.deepEqual(ventanaCorta("2026-12-10T10:00:00Z", ahora), { texto: "quedan 22 h", nivel: "ok" });
  assert.deepEqual(ventanaCorta("2026-12-09T13:20:00Z", ahora), { texto: "quedan 1 h 20 min", nivel: "por_vencer" });
  assert.equal(ventanaCorta("2026-12-08T10:00:00Z", ahora).nivel, "cerrada");
  assert.equal(ventanaCorta(null, ahora).nivel, "cerrada");
});

test("motivos rápidos: los tres fijos y «Otro: …» con al menos tres letras (decisión 8)", () => {
  assert.equal(motivoCorreccion("Pasé por la obra", ""), "Pasé por la obra");
  assert.equal(motivoCorreccion("Error de Tomás", "ignorado"), "Error de Tomás");
  assert.equal(motivoCorreccion("Otro", "  "), null);
  assert.equal(motivoCorreccion("Otro", "lo pidió  el arquitecto"), "Otro: lo pidió el arquitecto");
  assert.equal(motivoCorreccion(null, "algo"), null);
  assert.equal(motivoCorreccion("Inventado", ""), null);
});

test("corregir en el lugar: los metros de la bandeja", () => {
  assert.equal(leerNumero("12,5"), 12.5);
  assert.equal(leerNumero(" 20 "), 20);
  assert.equal(leerNumero(""), null);
  assert.equal(leerNumero("-3"), null);
  assert.deepEqual(correccionDeMetros(11, 12, "Pasé por la obra"), { tipo: "metros", motivo: "Pasé por la obra", metros: 11 });
  assert.equal(correccionDeMetros(12, 12, "x"), null, "si no cambió, no hay corrección");
  assert.equal(correccionDeMetros(null, 12, "x"), null);
  assert.equal(correccionDeMetros(900, 12, "x"), null);
});

test("corregir en el lugar: módulos, torres y días del alquiler", () => {
  const antes = cantidadesDeAlquiler(tarjeta({ carril: "alquiler", alquiler: alquiler() }));
  assert.deepEqual(antes, { modulosPorTorre: 2, torres: 1, dias: 7 });
  assert.equal(correccionDeCantidades(antes, antes, "x"), null);
  assert.deepEqual(correccionDeCantidades({ ...antes, dias: 10 }, antes, "Cliente frecuente"), { tipo: "dias", motivo: "Cliente frecuente", dias: 10 });
  assert.deepEqual(correccionDeCantidades({ ...antes, torres: 2 }, antes, "Pasé por la obra"), { tipo: "piezas", motivo: "Pasé por la obra", torres: 2 });
  assert.deepEqual(correccionDeCantidades({ modulosPorTorre: 3, torres: 1, dias: 15 }, antes, "Error de Tomás"), { tipo: "piezas", motivo: "Error de Tomás", modulosPorTorre: 3, dias: 15 });
  assert.equal(correccionDeCantidades({ ...antes, torres: null }, antes, "x"), null, "vacío no corrige");
});

test("escribió después: una reacción, un sticker o «Ok, gracias!» no cuentan (revisión)", () => {
  const creada = "2026-12-10T10:00:00Z";
  const base = [msg({ texto: "Necesito andamio para 28 m", momento: "2026-12-10T09:00:00Z" })];
  for (const x of [
    msg({ tipo: "reaction", texto: "Reaccionó con 👍", momento: "2026-12-10T10:05:00Z" }),
    msg({ tipo: "sticker", texto: null, momento: "2026-12-10T10:06:00Z" }),
    msg({ texto: "Ok, gracias!", momento: "2026-12-10T10:07:00Z" }),
    msg({ texto: "Dale, muchas gracias 🙏", momento: "2026-12-10T10:08:00Z" }),
    msg({ texto: "👍🏻", momento: "2026-12-10T10:09:00Z" }),
  ]) {
    assert.equal(escribioDespues([...base, x], creada), null, `«${x.texto ?? x.tipo}» es un acuse`);
  }
  assert.equal(escribioDespues([...base, msg({ texto: "Ok, pero mejor 20 m", momento: "2026-12-10T10:10:00Z" })], creada)?.texto, "Ok, pero mejor 20 m");
  // Lo último que dijo no es una reacción.
  const conReaccion = [...base, msg({ tipo: "reaction", texto: "Reaccionó con 👍", momento: "2026-12-10T10:05:00Z" })];
  assert.equal(ultimoDelCliente(conReaccion)?.texto, "Necesito andamio para 28 m");
});
