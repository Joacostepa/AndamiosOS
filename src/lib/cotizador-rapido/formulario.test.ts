// El cotizador rápido sobre el borrador del asistente: ida y vuelta, y que no pise lo del chat.
// Los casos son los del uso real (docs/asistente-comercial/cotizador-rapido.md), con datos
// inventados.

import { test } from "node:test";
import assert from "node:assert/strict";
import { TARIFAS_AGO26 as T } from "../cotizador/prueba-tarifas.ts";
import { borradorVacio, recalcular, type DatosBorrador } from "../asistente/borrador.ts";
import { precioBaseDelAlquiler } from "../cotizador/totales.ts";
import { agregarRender, alternarRender, aplicarFormulario, categoriaParaPrecio, esAlcanceRedactado, finalidadDe, formularioDesdeBorrador, idFila, referenciaDelAlcance, rendersElegidos, type Formulario } from "./formulario.ts";

const ctx = { tarifas: T };
const calc = (d: DatosBorrador) => recalcular(d, { tarifas: T, lista: null, hoy: "2026-11-07" });
const base = (d: DatosBorrador = borradorVacio()) => formularioDesdeBorrador(d);
const loteCaba = (direccion: string, frente: number) => ({
  fuente: "catastro" as const, direccionConsultada: direccion, smp: "001-014-022", direccionOficial: direccion, frenteCatastro: frente,
  caras: [frente], tramosCortos: [], esquina: false, calles: [], fondo: null, superficie: null, pisos: null, nota: null, consultado: "2026-11-07T12:00:00Z",
});

function bandejaFlorida(): { d: DatosBorrador; f: Formulario } {
  const d0 = borradorVacio();
  d0.obra.lote = loteCaba("Florida 371", 25.62);
  d0.conflictoCanal = { revisado: true, resultado: "Sin antecedentes en el último año." };
  const f = base(d0);
  f.tipo = "bandeja";
  f.cliente = { partnerId: null, razonSocial: "Martín Ferreyra", contacto: "Martín Ferreyra", celular: "11 5555-0123", email: "mferreyra@ejemplo.com", cuit: "20-28456789-8", domicilio: "", domicilioObra: true };
  f.obra = { direccion: "Florida 371", enCaba: true, esquina: null };
  f.bandeja = { ...f.bandeja, metros: 25.62, altura: 3 };
  f.jornadas = { armado: 1, desarme: 1 };
  f.render = { eleccion: "ninguno", renderId: null, path: null };
  return { d: aplicarFormulario(d0, f, ctx), f };
}

test("bandeja del alta pegada: los números del caso real y nada falta", () => {
  const { d } = bandejaFlorida();
  const r = calc(d);
  assert.equal(r.totales.subtotal, 3_586_800);
  assert.equal(r.totales.renovacion?.monto, 1_255_380);
  assert.deepEqual(r.faltantes.map((x) => x.codigo), []);
  // Los 4 opcionales estándar van en el PDF y no en la base.
  const opcionales = r.lineas.filter((l) => l.seccion === "opcional").map((l) => l.id).sort();
  assert.deepEqual(opcionales, ["bandeja:concertina", "gestoria", "ingenieria", "syh"]);
  assert.equal(d.cliente.domicilio, "Florida 371");
  assert.equal(d.cliente.esNuevo, true);
  assert.match(d.seccion1 ?? "", /25,62 m\.l\.\*\* \(todo el frente\)/);
});

test("la pantalla lee lo que guardó y vuelve igual", () => {
  const { d, f } = bandejaFlorida();
  const leido = formularioDesdeBorrador(d);
  assert.equal(leido.tipo, "bandeja");
  assert.equal(leido.bandeja.metros, 25.62);
  assert.equal(leido.cliente.domicilioObra, true);
  assert.equal(leido.syh, "opcional");
  const otraVez = aplicarFormulario(d, leido, ctx);
  assert.deepEqual(calc(otraVez).totales, calc(d).totales);
  assert.equal(f.bandeja.concertina, "opcional");
});

test("sacar el técnico y pasar la gestoría a la base", () => {
  const { d } = bandejaFlorida();
  const f = formularioDesdeBorrador(d);
  f.syh = "no";
  f.bandeja.gestoria = "base";
  const d2 = aplicarFormulario(d, f, ctx);
  const r = calc(d2);
  assert.ok(d2.opcionalesDescartados.includes("syh"));
  assert.ok(!r.lineas.some((l) => l.id === "syh"));
  assert.equal(r.totales.subtotal, 3_586_800 + 350_000);
  assert.equal(d2.trabajo.llevaPermiso, "si");
});

test("no pisa lo que agregó el chat: un flete y un SyH con otras jornadas", () => {
  const { d } = bandejaFlorida();
  d.calculos.complementarios = [{ tipo: "flete", seccion: "base", zona: "caba" }, { tipo: "syh", seccion: "base", jornadas: 4 }];
  const f = formularioDesdeBorrador(d);
  assert.equal(f.syh, "base");
  f.bandeja.metros = 20;
  const d2 = aplicarFormulario(d, f, ctx);
  assert.deepEqual(d2.calculos.complementarios, d.calculos.complementarios);
});

test("fachada en esquina con el $/m² que dictó el vendedor", () => {
  const d0 = borradorVacio();
  const f = base(d0);
  f.tipo = "fachada";
  f.obra = { direccion: "Chiriguanos 4587", enCaba: true, esquina: "las dos caras" };
  f.fachada = { ...f.fachada, frentes: [15.17, 2.81], altura: 9, precioM2: 45_000, categoria: categoriaParaPrecio(45_000, T), escalonado: "sin_preguntar" };
  f.jornadas = { armado: 2, desarme: 2 };
  const d = aplicarFormulario(d0, f, ctx);
  const r = calc(d);
  assert.equal(f.fachada.categoria, "estandar");
  // 17,98 m × 9 m = 161,82 m² × 45.000 + memoria obligatoria (más de 6 m).
  assert.equal(r.totales.subtotal, 7_281_900 + 1_250_000);
  assert.equal(r.lineas.find((l) => l.id === "ingenieria")?.seccion, "base");
  assert.equal(d.decisiones.esquina, "las dos caras");
  assert.match(d.seccion1 ?? "", /2 caras/);
});

test("desglosado con los montos del vendedor y un renglón sin monto", () => {
  const d0 = borradorVacio();
  const f = base(d0);
  f.tipo = "desglosado";
  f.desglose = {
    trabajo: "plataforma multidireccional en hueco de escalera",
    filas: [
      { id: idFila("1"), concepto: "Mano de obra de armado y desarme", cantidad: 1, precio: 3_855_000, porPeriodo: false, seccion: "base", producto: "estructura_tubular" },
      { id: idFila("2"), concepto: "Alquiler x 10 días corridos o fracción menor", cantidad: 1, precio: 2_986_000, porPeriodo: true, seccion: "base", producto: "estructura_tubular" },
      { id: idFila("3"), concepto: "Memoria de cálculo", cantidad: 1, precio: 1_335_000, porPeriodo: false, seccion: "base", producto: "ingenieria" },
      { id: idFila("4"), concepto: "Traslado de envío", cantidad: 1, precio: 450_000, porPeriodo: false, seccion: "base", producto: "traslado" },
      { id: idFila("5"), concepto: "Traslado de retiro", cantidad: 1, precio: 450_000, porPeriodo: false, seccion: "base", producto: "traslado" },
      { id: idFila("6"), concepto: "Técnico de SyH durante armado y desarme", cantidad: 1, precio: 500_000, porPeriodo: false, seccion: "base", producto: "seguridad_higiene" },
      { id: idFila("7"), concepto: "Acarreo", cantidad: 1, precio: null, porPeriodo: false, seccion: "base", producto: "traslado" },
    ],
  };
  const d = aplicarFormulario(d0, f, ctx);
  const r = calc(d);
  assert.equal(d.modelo, "D");
  assert.equal(d.lineasManuales.length, 6);
  assert.equal(r.totales.subtotal, 9_576_000);
  assert.equal(d.cotizador?.filasSinMonto.length, 1);
  // El «precio base del alquiler» del PDF es el alquiler, no el subtotal (JS, 04/12, S03220).
  assert.equal(r.totales.renovacion, null);
  assert.equal(r.totales.canonLocativo, 2_986_000);
  assert.equal(precioBaseDelAlquiler(r.totales), 2_986_000);
  const leido = formularioDesdeBorrador(d);
  assert.equal(leido.desglose.filas.length, 7);
  assert.equal(leido.desglose.filas.at(-1)?.precio, null);
  assert.match(d.seccion1 ?? "", /10 días corridos/);
});

test("desglosado: el alcance redactado va tal cual a la Sección 1, con la dirección y el período", () => {
  const d0 = borradorVacio();
  const f = base(d0);
  f.tipo = "desglosado";
  const alcance = "Provisión, armado y desarme de **estructura multidireccional en hueco de escalera**, para que la cuadrilla del cliente pinte las paredes de los 4 pisos.";
  f.desglose = {
    trabajo: alcance,
    filas: [{ id: idFila("1"), concepto: "Alquiler del material x 30 días", cantidad: 1, precio: 1_000_000, porPeriodo: true, seccion: "base", producto: "estructura_tubular" }],
  };
  const d = aplicarFormulario(d0, f, ctx);
  assert.ok((d.seccion1 ?? "").startsWith("Provisión, armado y desarme de **estructura multidireccional en hueco de escalera**, para que"));
  assert.match(d.seccion1 ?? "", /pisos\. En \*\*.+\*\*, por un período de \*\*30 días\*\*\.$/);
  assert.equal(d.referencia, "Estructura multidireccional en hueco de escalera");
});

test("el alcance: párrafo redactado o frase corta de antes", () => {
  assert.equal(esAlcanceRedactado("plataforma multidireccional en hueco de escalera"), false);
  assert.equal(esAlcanceRedactado("Torre de 6 m."), false);
  assert.equal(esAlcanceRedactado("Provisión de una torre"), true);
  assert.equal(esAlcanceRedactado("Torre de 6 m. Para pintar el tanque."), true);
  assert.equal(referenciaDelAlcance("plataforma en sala de máquinas"), "Plataforma en sala de máquinas");
  assert.equal(referenciaDelAlcance("Provisión de **torre móvil** para pintar"), "Torre móvil");
});

test("cambiar de bandeja a fachada saca la bandeja", () => {
  const { d } = bandejaFlorida();
  const f = formularioDesdeBorrador(d);
  f.tipo = "fachada";
  f.fachada.frentes = [25.62];
  f.fachada.altura = 6;
  const d2 = aplicarFormulario(d, f, ctx);
  assert.equal(d2.calculos.bandeja, undefined);
  assert.equal(d2.calculos.fachada?.altura, 6);
});

test("textos a mano no se pisan", () => {
  const { d } = bandejaFlorida();
  const f = formularioDesdeBorrador(d);
  f.textos = { aMano: true, referencia: "Pantalla especial", seccion1: "Texto mío", seccion2: [{ titulo: "Alcance", contenido: "* Lo que dije" }] };
  f.bandeja.metros = 30;
  const d2 = aplicarFormulario(d, f, ctx);
  assert.equal(d2.seccion1, "Texto mío");
  assert.equal(d2.referencia, "Pantalla especial");
});

// ── Varios renders (JS, 19/11) ──────────────────────────────────────────────────────────

test("varios renders: se eligen y se sacan tocándolos, en orden; las fotos se suman al final", () => {
  let r = base().render;
  r = alternarRender(r, { renderId: "bandeja-std", path: null });
  r = alternarRender(r, { renderId: "doble-altura", path: null });
  r = agregarRender(r, { renderId: null, path: "adjuntos/c/captura.png" });
  assert.deepEqual(rendersElegidos(r).map((e) => e.renderId ?? e.path), ["bandeja-std", "doble-altura", "adjuntos/c/captura.png"]);
  assert.equal(r.eleccion, "biblioteca");
  // La misma foto pegada dos veces no se repite.
  assert.equal(rendersElegidos(agregarRender(r, { renderId: null, path: "adjuntos/c/captura.png" })).length, 3);
  // Sacar la principal: pasa a serlo la siguiente.
  r = alternarRender(r, { renderId: "bandeja-std", path: null });
  assert.equal(r.renderId, "doble-altura");
  r = alternarRender(r, { renderId: "doble-altura", path: null });
  assert.equal(r.eleccion, "propio");
  assert.equal(r.path, "adjuntos/c/captura.png");
  // Sin ninguna: queda sin decidir (falta elegir).
  assert.equal(alternarRender(r, { renderId: null, path: "adjuntos/c/captura.png" }).eleccion, null);
  // Con «Sin render» no hay elegidas.
  assert.deepEqual(rendersElegidos({ eleccion: "ninguno", renderId: null, path: null, extras: [{ renderId: "x", path: null }] }), []);
});

test("varios renders: llegan al borrador y vuelven iguales a la pantalla, sin repetidos", () => {
  const { d } = bandejaFlorida();
  const f = formularioDesdeBorrador(d);
  f.render = { eleccion: "biblioteca", renderId: "a", path: null, extras: [{ renderId: "b", path: null }, { renderId: null, path: "adjuntos/c/p.png" }, { renderId: "a", path: null }] };
  const d2 = aplicarFormulario(d, f, ctx);
  assert.deepEqual(d2.render, { eleccion: "biblioteca", renderId: "a", path: null, extras: [{ renderId: "b", path: null }, { renderId: null, path: "adjuntos/c/p.png" }] });
  assert.deepEqual(formularioDesdeBorrador(d2).render, d2.render);
  // «Sin render» borra las de más.
  f.render = { eleccion: "ninguno", renderId: null, path: null, extras: [{ renderId: "b", path: null }] };
  assert.deepEqual(aplicarFormulario(d, f, ctx).render.extras, []);
});

// ── El «para qué» en el alcance (JS, 15/12) ───────────────────────────────────────────────

test("el «para qué» va a la Sección 1 en los tres tipos; sin él, el texto de siempre", () => {
  const d0 = borradorVacio();
  const f = base(d0);
  f.tipo = "fachada";
  f.obra = { direccion: "Chiriguanos 4587", enCaba: true, esquina: null };
  f.fachada = { ...f.fachada, frentes: [15.17], altura: 9, precioM2: 45_000, categoria: categoriaParaPrecio(45_000, T), escalonado: "sin_preguntar" };
  f.finalidad = "Realizar la puesta en valor del frente (hidrolavado, albañilería y pintura).";
  const d = aplicarFormulario(d0, f, ctx);
  assert.equal(d.cotizador?.finalidad, "Realizar la puesta en valor del frente (hidrolavado, albañilería y pintura).");
  assert.match(d.seccion1 ?? "", /por un período de \*\*30 días\*\*, para que el cliente pueda realizar la puesta en valor del frente \(hidrolavado, albañilería y pintura\)\.$/);
  assert.equal(formularioDesdeBorrador(d).finalidad, f.finalidad, "vuelve igual a la pantalla");
  assert.doesNotMatch(aplicarFormulario(d0, { ...f, finalidad: "" }, ctx).seccion1 ?? "", /para que/);

  const { d: bandeja, f: fb } = bandejaFlorida();
  assert.match(aplicarFormulario(bandeja, { ...fb, finalidad: "pintar la fachada" }, ctx).seccion1 ?? "", /\*\*30 días\*\*, mientras se realizan los trabajos para pintar la fachada\./);

  const g = base(d0);
  g.tipo = "desglosado";
  g.obra = { direccion: "Lavalle 1200", enCaba: true, esquina: null };
  g.desglose = { trabajo: "torre en andamio multidireccional", filas: [{ id: idFila("t"), concepto: "Torre multidireccional, armado y desarme", cantidad: 1, precio: 900_000, porPeriodo: false, seccion: "base", producto: "estructura_tubular" }] };
  g.finalidad = "hacer el recambio del equipo de aire acondicionado de la terraza";
  assert.match(aplicarFormulario(d0, g, ctx).seccion1 ?? "", /^Provisión, armado y desarme de \*\*torre en andamio multidireccional\*\* en \*\*Lavalle 1200\*\*, por un período de \*\*30 días\*\*, para que el cliente pueda hacer el recambio del equipo de aire acondicionado de la terraza\.$/);
  // Un alcance ya redactado dice para qué: no se repite.
  const redactado = "Provisión en alquiler, montaje y desmontaje de **una torre en andamio multidireccional** para que el cliente pueda hacer el recambio del equipo de aire acondicionado.";
  const s1 = aplicarFormulario(d0, { ...g, desglose: { ...g.desglose, trabajo: redactado } }, ctx).seccion1 ?? "";
  assert.equal((s1.match(/para que el cliente pueda/g) ?? []).length, 1);
});

test("finalidadDe: lista para ir después de «para», con o sin lo que escribió el vendedor de más", () => {
  const con = (finalidad: string) => finalidadDe({ cotizador: { finalidad } as never });
  assert.equal(con("Pintar la fachada."), "pintar la fachada");
  assert.equal(con("para que el cliente pueda pintar la fachada"), "pintar la fachada");
  assert.equal(con("para pintar"), "pintar");
  assert.equal(con("AA del contrafrente"), "AA del contrafrente", "una sigla queda como está");
  assert.equal(con("  "), null);
});

test("otra dirección: el conflicto de canal revisado era de la anterior; la misma escrita distinto, no", () => {
  const { d, f } = bandejaFlorida();
  assert.equal(d.conflictoCanal.revisado, true);
  assert.equal(aplicarFormulario(d, { ...f, obra: { ...f.obra, direccion: "Florida 371, CABA" } }, ctx).conflictoCanal.revisado, true);
  assert.equal(aplicarFormulario(d, { ...f, obra: { ...f.obra, direccion: "Florida 600" } }, ctx).conflictoCanal.revisado, false);
});
