// Otro pedido en la misma charla (JS, 29/12).

import { test } from "node:test";
import assert from "node:assert/strict";
import { fichaSofiaVacia, leerFicha, type FichaSofia } from "./herramientas.ts";
import { archivarPedido, describirAnterior, fichaParaOtraCotizacion, MAX_ANTERIORES, mismoClienteQueAntes } from "./otro-pedido.ts";

function fichaConPedido(): FichaSofia {
  return {
    ...fichaSofiaVacia(),
    telefono: "5491155550000",
    contacto: "Néstor",
    trato: "vos",
    mail: "nestor@ejemplo.com",
    dni: "20111222",
    origen: { via: "google", detalle: null },
    nombre: "Consorcio Av. Santa Fe 5235",
    tipoCliente: "consorcio",
    cuit: "30-71234567-0",
    partnerId: 9295,
    trabajo: "bandeja",
    tarea: "pantalla de protección para la fachada",
    direccion: "Av. Santa Fe 5235",
    enCaba: true,
    metrosCliente: 20,
    alturaBandeja: 3,
    mensajesCliente: ["Necesito una pantalla", "Es urgente"],
    banderas: ["fecha"],
    inicio: { cuando: "fin de enero", plazo: "mas_adelante", at: "2026-12-28T18:00:00Z" },
    duracion: { cuando: "un mes", dias: 30 },
    reclamados: ["mail", "altura", "inicio"],
  };
}

test("archivarPedido: guarda el pedido, vacía lo de la obra y deja lo de la persona", () => {
  const f = fichaConPedido();
  const a = archivarPedido(f, "2026-12-29T17:50:00Z");
  assert.deepEqual(a, { at: "2026-12-29T17:50:00Z", tarea: "pantalla de protección para la fachada", trabajo: "bandeja", direccion: "Av. Santa Fe 5235", nombre: "Consorcio Av. Santa Fe 5235" });
  assert.deepEqual(f.anteriores, [a]);
  assert.equal(f.pedidoDesde, "2026-12-29T17:50:00Z");
  // El pedido y a nombre de quién: vacíos.
  for (const k of ["trabajo", "tarea", "direccion", "enCaba", "metrosCliente", "alturaBandeja", "inicio", "duracion", "nombre", "tipoCliente", "cuit", "partnerId"] as const) {
    assert.equal(f[k], null, k);
  }
  assert.deepEqual(f.mensajesCliente, []);
  assert.deepEqual(f.banderas, []);
  assert.deepEqual(f.reclamados, ["mail"], "el mail no se vuelve a reclamar; la altura y la fecha, sí");
  // La persona: queda.
  assert.equal(f.contacto, "Néstor");
  assert.equal(f.trato, "vos");
  assert.equal(f.mail, "nestor@ejemplo.com");
  assert.equal(f.dni, "20111222");
  assert.equal(f.telefono, "5491155550000");
  assert.deepEqual(f.origen, { via: "google", detalle: null });
});

test("archivarPedido: sin pedido (la charla empezó con la propuesta de Odoo) no archiva, pero el pedido nuevo empieza; guarda los últimos 5", () => {
  const vacia = { ...fichaSofiaVacia(), nombre: "Consorcio X" };
  assert.equal(archivarPedido(vacia, "2026-12-29T17:50:00Z"), null);
  assert.equal(vacia.pedidoDesde, "2026-12-29T17:50:00Z");
  assert.equal(vacia.nombre, null);
  assert.equal(vacia.anteriores, undefined);
  const f = fichaConPedido();
  for (let i = 0; i < MAX_ANTERIORES + 2; i++) {
    f.tarea = `pedido ${i}`;
    archivarPedido(f, `2026-12-29T17:5${i}:00Z`);
  }
  assert.equal(f.anteriores!.length, MAX_ANTERIORES);
  assert.equal(f.anteriores!.at(-1)!.tarea, `pedido ${MAX_ANTERIORES + 1}`);
});

test("describirAnterior y leerFicha: lo guardado vuelve igual, lo roto no", () => {
  const f = fichaConPedido();
  archivarPedido(f, "2026-12-29T17:50:00Z");
  assert.equal(describirAnterior(f.anteriores![0]), "pantalla de protección para la fachada en Av. Santa Fe 5235, a nombre de Consorcio Av. Santa Fe 5235");
  const leida = leerFicha(JSON.parse(JSON.stringify(f)), null);
  assert.deepEqual(leida.anteriores, f.anteriores);
  assert.equal(leida.pedidoDesde, "2026-12-29T17:50:00Z");
  const rota = leerFicha({ anteriores: [null, { tarea: "sin fecha" }, { at: "2026-12-01T00:00:00Z", trabajo: "cualquiera" }], pedidoDesde: 3 }, null);
  assert.deepEqual(rota.anteriores, [{ at: "2026-12-01T00:00:00Z", tarea: null, trabajo: null, direccion: null, nombre: null }]);
  assert.equal(rota.pedidoDesde, null);
});

test("Nueva cotización sin que Tomás la haya empezado: sin el pedido anterior, a nombre de la persona que escribe", () => {
  const f = fichaConPedido();
  delete f.contacto;
  const r = fichaParaOtraCotizacion(f, { ultimaPropuestaAt: "2026-12-29T15:11:00Z", perfil: "Nestor Cella", ahora: "2026-12-29T18:30:00Z" });
  assert.equal(r.yaEmpezado, false);
  assert.equal(r.desde, "2026-12-29T15:11:00Z", "la IA lee desde la propuesta anterior");
  assert.equal(r.ficha.direccion, null);
  assert.equal(r.ficha.nombre, null);
  assert.equal(r.ficha.contacto, "Nestor Cella", "el cliente es el que escribe");
  assert.equal(r.ficha.mail, "nestor@ejemplo.com");
  assert.equal(f.direccion, "Av. Santa Fe 5235", "la ficha de la charla no se toca");
});

test("Nueva cotización con el pedido que ya juntó Tomás: ésa, con lo que dijo", () => {
  const f = fichaConPedido();
  archivarPedido(f, "2026-12-29T17:50:00Z");
  f.trabajo = "alquiler_simple";
  f.tarea = "pintar un techo de 6 m";
  f.nombre = "Néstor Cella";
  const r = fichaParaOtraCotizacion(f, { ultimaPropuestaAt: "2026-12-29T15:11:00Z", perfil: "Nestor Cella", ahora: "2026-12-29T18:30:00Z" });
  assert.equal(r.yaEmpezado, true);
  assert.equal(r.desde, "2026-12-29T17:50:00Z");
  assert.equal(r.ficha.trabajo, "alquiler_simple");
  assert.equal(r.ficha.nombre, "Néstor Cella");
  assert.equal(r.ficha.contacto, "Néstor", "lo que dijo que se llama, antes que el perfil");
  // Si después salió otra propuesta (la del pedido de Tomás), la siguiente vuelve a archivar.
  const otra = fichaParaOtraCotizacion(f, { ultimaPropuestaAt: "2026-12-30T12:00:00Z", perfil: null, ahora: "2026-12-30T13:00:00Z" });
  assert.equal(otra.yaEmpezado, false);
  assert.equal(otra.ficha.trabajo, null);
});

test("mismoClienteQueAntes: el cliente de Odoo de la charla sirve sólo si va al mismo nombre", () => {
  const f = fichaConPedido();
  assert.equal(mismoClienteQueAntes(f), true, "sin otro pedido, el de la charla");
  archivarPedido(f, "2026-12-29T17:50:00Z");
  assert.equal(mismoClienteQueAntes(f), false, "todavía no dijo a nombre de quién");
  f.nombre = "consorcio av santa fe 5235";
  assert.equal(mismoClienteQueAntes(f), true);
  f.nombre = "Néstor Cella";
  assert.equal(mismoClienteQueAntes(f), false);
});
