// La IA lee la charla sola al abrir el cotizador (rediseño de Comercial, etapa 6; decisiones 14
// y 19 de JS). Datos inventados: nombres, teléfonos y direcciones no son de clientes reales.

import { test } from "node:test";
import assert from "node:assert/strict";
import { borradorVacio } from "../asistente/borrador.ts";
import { formularioDesdeBorrador } from "./formulario.ts";
import { aplicarPropuesta, claveDeCampo } from "./propuesta.ts";
import type { PropuestaIA } from "./interpretar.ts";
import {
  ajustarAlTipo, alternarParaIa, charlaParaIa, filtrarParaCharla, leeSola, MAX_PARA_IA, mismasFotos, nuevosDesde, paraIaPorDefecto, sumarCambios, sumarPropuestas,
  textoLectura, textoNuevos, textoTraido, type RenglonHilo,
} from "./leer-charla.ts";

const vacia = (): PropuestaIA => ({ tipo: null, s0: null, campos: [], filas: [], nota: null });
const r = (id: string, direccion: RenglonHilo["direccion"], autor: string, texto: string | null, momento: string, extra: Partial<RenglonHilo> = {}): RenglonHilo =>
  ({ id, direccion, autor, tipo: "text", texto, transcripcion: null, momento, ...extra });

const HILO: RenglonHilo[] = [
  r("1", "entrante", "cliente", "Hola, necesito una bandeja para pintar la fachada", "2026-12-09T21:10:00Z"),
  r("2", "saliente", "ia", "Hola! Me pasás la dirección?", "2026-12-09T21:10:30Z"),
  r("3", "entrante", "cliente", null, "2026-12-09T21:12:00Z", { tipo: "audio", transcripcion: "Av. Siempreviva 742, y quiero la gestoría incluida" }),
  r("4", "evento", "sistema", "Rocío tomó la charla.", "2026-12-09T21:13:00Z"),
  r("5", "entrante", "cliente", null, "2026-12-09T21:14:00Z", { tipo: "reaction", texto: "👍" }),
  r("6", "saliente", "persona", "Te paso el presupuesto mañana", "2026-12-09T21:15:00Z"),
  r("7", "entrante", "cliente", null, "2026-12-09T21:16:00Z", { tipo: "image", archivo: "frente.jpg" }),
];

test("la charla para la IA: en orden, con quién habla, sin avisos ni reacciones", () => {
  const c = charlaParaIa([...HILO].reverse());
  const lineas = c.texto.split("\n");
  assert.equal(lineas.length, 5);
  assert.match(lineas[0], /^\[09\/12 18:10\] CLIENTE: Hola, necesito una bandeja/);
  assert.match(lineas[1], /TOMÁS: Hola! Me pasás la dirección\?/);
  assert.match(lineas[2], /CLIENTE: Av\. Siempreviva 742, y quiero la gestoría incluida/, "el audio va transcripto");
  assert.match(lineas[3], /VENDEDOR: Te paso el presupuesto mañana/);
  assert.match(lineas[4], /CLIENTE: \(mandó una foto: frente\.jpg\)/);
  assert.equal(c.mensajes, 3);
  assert.equal(c.hasta, "2026-12-09T21:16:00Z");
  assert.equal(c.recortado, false);
});

test("«Traer lo nuevo»: sólo lo de después de la última lectura", () => {
  const c = charlaParaIa(HILO, "2026-12-09T21:12:00Z");
  assert.equal(c.mensajes, 1);
  assert.ok(!c.texto.includes("Siempreviva"));
  assert.ok(c.texto.includes("VENDEDOR"));
  assert.deepEqual(charlaParaIa(HILO, "2026-12-09T22:00:00Z"), { texto: "", mensajes: 0, hasta: null, recortado: false });
});

test("una charla larga se recorta en lugar de fallar", () => {
  const largo = Array.from({ length: 400 }, (_, i) => r(`x${i}`, "entrante", "cliente", `mensaje ${i} `.repeat(10), `2026-12-0${1 + (i % 9)}T10:${String(i % 60).padStart(2, "0")}:00Z`));
  const c = charlaParaIa(largo, null, 5000);
  assert.ok(c.recortado);
  assert.ok(c.texto.length <= 5000);
});

test("lo nuevo del cliente: mensajes y archivos después de la lectura, sin reacciones", () => {
  const n = nuevosDesde([
    { direccion: "entrante", tipo: "text", momento: "2026-12-10T12:00:00Z" },
    { direccion: "entrante", tipo: "image", momento: "2026-12-10T12:01:00Z" },
    { direccion: "entrante", tipo: "reaction", momento: "2026-12-10T12:02:00Z" },
    { direccion: "saliente", tipo: "text", momento: "2026-12-10T12:03:00Z" },
    { direccion: "entrante", tipo: "text", momento: "2026-12-10T10:00:00Z" },
  ], "2026-12-10T11:00:00Z");
  assert.deepEqual(n, { mensajes: 1, archivos: 1 });
  assert.equal(textoNuevos(n, "Marcela"), "1 mensaje y 1 archivo nuevos de Marcela");
  assert.equal(textoNuevos({ mensajes: 2, archivos: 0 }, "Marcela"), "2 mensajes nuevos de Marcela");
  assert.equal(textoNuevos({ mensajes: 0, archivos: 0 }, "Marcela"), null);
});

test("desde la charla la IA nunca pone precios, jornadas, render ni S0", () => {
  const p: PropuestaIA = {
    tipo: "bandeja", s0: "S01234", nota: null,
    campos: [
      { campo: "precioMl", valor: "100000", cita: "me pasaron 100 mil", deducido: false },
      { campo: "jornadasArmado", valor: "1", cita: "un día", deducido: false },
      { campo: "render", valor: "ninguno", cita: "no hace falta dibujo", deducido: false },
      { campo: "gestoria", valor: "base", cita: "quiero la gestoría incluida", deducido: false },
    ],
    filas: [{ concepto: "Escalera de 6 m", monto: 50_000, porPeriodo: true, reemplaza: "Torre" }],
  };
  const f = filtrarParaCharla(p);
  assert.deepEqual(f.campos.map((c) => c.campo), ["gestoria"]);
  assert.equal(f.s0, null);
  assert.equal(f.filas[0].monto, null);
  assert.equal(f.filas[0].reemplaza, null);
});

test("lo que juntó Tomás no se pisa: lo vacío queda para aceptar, lo distinto se propone", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  f.tipo = "bandeja";
  f.cliente.razonSocial = "Marcela Ruiz";
  f.obra.direccion = "Av. Siempreviva 742";
  f.bandeja.metros = 12;
  const p: PropuestaIA = {
    ...vacia(),
    campos: [
      { campo: "metros", valor: "10", cita: "son 10 metros nomás", deducido: false },
      { campo: "email", valor: "marcela.ruiz@ejemplo.com", cita: "marcela.ruiz@ejemplo.com", deducido: false },
      { campo: "gestoria", valor: "base", cita: "quiero la gestoría incluida", deducido: false },
    ],
    filas: [{ concepto: "Media sombra", monto: null, porPeriodo: true, reemplaza: null }],
  };
  const r1 = aplicarPropuesta(f, p, "s", { paraAceptar: true, filasComoCambio: true });
  assert.equal(r1.formulario.bandeja.metros, 12, "no pisa los metros");
  assert.equal(r1.formulario.cliente.email, "marcela.ruiz@ejemplo.com", "llena el mail vacío");
  assert.equal(r1.formulario.ia.email.deducido, true, "queda para aceptar con un clic");
  assert.equal(r1.formulario.desglose.filas.length, 0, "el renglón se propone, no se suma");
  assert.deepEqual(r1.cambios.map((c) => c.campo), ["Metros lineales", "Gestoría del permiso", "Renglón nuevo"]);
  assert.equal(r1.cambios[0].cita, "son 10 metros nomás");
  assert.deepEqual(r1.llenados, [claveDeCampo("email", "marcela.ruiz@ejemplo.com")]);
  // Aplicar un cambio es aceptarlo: no queda para confirmar.
  const aplicado = r1.cambios[0].aplicar(r1.formulario);
  assert.equal(aplicado.bandeja.metros, 10);
  assert.equal(aplicado.ia.metros.deducido, false);
});

test("lo resuelto no vuelve; al recargar o con «Traer», lo vacío también es propuesta", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  f.bandeja.metros = 12;
  const p: PropuestaIA = {
    ...vacia(),
    campos: [
      { campo: "metros", valor: "10", cita: "son 10", deducido: false },
      { campo: "contacto", valor: "Marcela", cita: "soy Marcela", deducido: false },
    ],
  };
  const resueltos = new Set([claveDeCampo("metros", "10")]);
  const r1 = aplicarPropuesta(f, p, "s", { soloCambios: true, resueltos });
  assert.equal(r1.completados, 0);
  assert.equal(r1.formulario.cliente.contacto, "");
  assert.deepEqual(r1.cambios.map((c) => [c.campo, c.de, c.a]), [["Dirigido a", "—", "Marcela"]]);
  // Otro valor para el mismo campo es otra propuesta.
  const r2 = aplicarPropuesta(f, { ...vacia(), campos: [{ campo: "metros", valor: "9", cita: "al final 9", deducido: false }] }, "s", { soloCambios: true, resueltos });
  assert.equal(r2.cambios.length, 1);
});

test("sumar lo nuevo a lo leído: el campo nuevo reemplaza, los renglones no se repiten", () => {
  const antes: PropuestaIA = { ...vacia(), campos: [{ campo: "metros", valor: "12", cita: "12 m", deducido: false }, { campo: "syh", valor: "no", cita: "sin técnico", deducido: false }], filas: [{ concepto: "Escalera", monto: null, porPeriodo: true, reemplaza: null }] };
  const nueva: PropuestaIA = { ...vacia(), campos: [{ campo: "metros", valor: "10", cita: "al final 10", deducido: false }], filas: [{ concepto: "escalera ", monto: null, porPeriodo: true, reemplaza: null }], nota: "Pidió factura A" };
  const s = sumarPropuestas(antes, nueva);
  assert.deepEqual(s.campos.map((c) => `${c.campo}=${c.valor}`), ["metros=10", "syh=no"]);
  assert.equal(s.filas.length, 1);
  assert.equal(s.nota, "Pidió factura A");
});

test("las fotos para la IA (decisión 19): la fachada primero, hasta 6, cambiables con un tilde", () => {
  const archivos = [
    ...Array.from({ length: 7 }, (_, i) => ({ path: `adjuntos/p/charla-${i + 2}.jpg`, mime: "image/jpeg", fachada: false })),
    { path: "adjuntos/p/charla-9.mp4", mime: "video/mp4", fachada: false },
    { path: "adjuntos/p/charla-1.jpg", mime: "image/jpeg", fachada: true },
  ];
  const d = paraIaPorDefecto(archivos);
  assert.equal(d.length, MAX_PARA_IA);
  assert.equal(d[0], "adjuntos/p/charla-1.jpg");
  assert.ok(!d.includes("adjuntos/p/charla-9.mp4"));
  // Con 6 no se suma otra: hay que sacar una.
  assert.deepEqual(alternarParaIa(d, "adjuntos/p/charla-8.jpg", true), d);
  const sin = alternarParaIa(d, d[3], false);
  assert.equal(sin.length, 5);
  assert.equal(alternarParaIa(sin, "adjuntos/p/charla-8.jpg", true).at(-1), "adjuntos/p/charla-8.jpg");
  assert.ok(mismasFotos(["a", "b"], ["b", "a"]));
  assert.ok(!mismasFotos(["a"], ["a", "b"]));
});

test("lee sola desde la ficha o la tarjeta; no en un S0, el alquiler simple ni el pedido simple", () => {
  assert.equal(leeSola({ desde: "ficha", origenes: [{ clave: "metros", origen: "cliente" }] }), true);
  assert.equal(leeSola({ desde: "tarjeta", origenes: [{ clave: "filas", origen: "tomas" }] }), true);
  assert.equal(leeSola({ desde: "s0", origenes: [] }), false);
  assert.equal(leeSola({ desde: "ficha", origenes: [{ clave: "filas", origen: "tarifa" }] }), false);
  assert.equal(leeSola({ desde: "ficha", origenes: [{ clave: "filas", origen: "falta" }] }), false);
});

test("los textos del renglón de arriba", () => {
  assert.equal(textoLectura({ archivos: 3, completados: 1, cambios: 0 }), "Leyó la charla y 3 fotos: propone 1 dato que faltaba. No pisó nada de lo que juntó Tomás.");
  assert.equal(textoLectura({ archivos: 0, completados: 0, cambios: 2 }), "Leyó la charla: no encontró datos que falten y 2 cambios para revisar. No pisó nada de lo que juntó Tomás.");
  assert.equal(textoTraido(1), "Leyó lo nuevo de la charla: 1 cambio para revisar.");
});

test("lo que manda el cliente sin texto igual queda leído (no deja «Traer» colgado)", () => {
  const hilo = [...HILO, r("8", "entrante", "cliente", null, "2026-12-09T21:20:00Z", { tipo: "contacts" })];
  const c = charlaParaIa(hilo, "2026-12-09T21:16:00Z");
  assert.equal(c.mensajes, 0);
  assert.equal(c.hasta, "2026-12-09T21:20:00Z");
});

test("en una bandeja los renglones sueltos van a la nota (en el desglosado se proponen)", () => {
  const p: PropuestaIA = { ...vacia(), filas: [{ concepto: "Escalera de 6 m", monto: null, porPeriodo: true, reemplaza: null }], nota: "Quiere factura A." };
  const b = ajustarAlTipo(p, "bandeja");
  assert.equal(b.filas.length, 0);
  assert.equal(b.nota, "Quiere factura A. Pidió además: Escalera de 6 m.");
  assert.equal(ajustarAlTipo(p, "desglosado"), p);
  assert.equal(ajustarAlTipo({ ...p, tipo: "desglosado" }, "bandeja").filas.length, 1, "si propone pasar a desglosado, quedan");
});

test("las claves se recortan (un alcance largo no se pierde al resolverlo)", () => {
  const largo = "Armado de andamio ".repeat(40);
  assert.ok(claveDeCampo("trabajo", largo).length <= 400);
  assert.equal(claveDeCampo("trabajo", largo), claveDeCampo("trabajo", `  ${largo.toUpperCase()}`));
});

test("lo nuevo para un campo reemplaza lo propuesto antes para ese campo", () => {
  const c = (clave: string) => ({ clave });
  const antes = [c("campo:metros=10"), c("campo:syh=no"), c("tipo:fachada"), c("fila:escalera")];
  const s = sumarCambios(antes, [c("campo:metros=9"), c("tipo:desglosado"), c("fila:media sombra")]);
  assert.deepEqual(s.map((x) => x.clave), ["campo:syh=no", "fila:escalera", "campo:metros=9", "tipo:desglosado", "fila:media sombra"]);
});
