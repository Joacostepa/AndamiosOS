// «Cotizar con estos datos»: la ficha de Tomás al cotizador, sin IA (rediseño de Comercial,
// etapa 1). Datos inventados: nombres, teléfonos y direcciones no son de clientes reales.

import { test } from "node:test";
import assert from "node:assert/strict";
import { TARIFAS_AGO26 as T } from "../cotizador/prueba-tarifas.ts";
import { borradorVacio, recalcular, type DatosBorrador } from "../asistente/borrador.ts";
import { fichaSofiaVacia, type FichaSofia } from "../clientes/herramientas.ts";
import type { Lote } from "../catastro/caba.ts";
import { formularioDesdeBorrador } from "./formulario.ts";
import {
  armarDesdeCharla, elegirArchivosCharla, ESTRUCTURA_ALQUILER, etiquetasVigentes, faltanParaCotizar, finalidadDeLaTarea, franjaDeCharla, metrosDeLaFicha, tipoDeLaFicha, ultimaPropuestaDelHilo,
  type ArchivoHilo, type PresupuestoDeCharla,
} from "./desde-charla.ts";

const ctx = { tarifas: T };
const HOY = "2026-12-10";
const calc = (d: DatosBorrador) => recalcular(d, { tarifas: T, lista: null, hoy: HOY });

const lote = (direccion: string, caras: number[], esquina = false): Lote => ({
  fuente: "catastro", direccionConsultada: direccion, smp: "099-123-004", direccionOficial: direccion, frenteCatastro: caras[0] ?? null,
  caras, tramosCortos: [], esquina, calles: [], fondo: null, superficie: null, pisos: 6, nota: null, consultado: "2026-12-09T15:00:00Z",
});

function ficha(cambios: Partial<FichaSofia> = {}): FichaSofia {
  return {
    ...fichaSofiaVacia(),
    nombre: "Marcela Ruiz", telefono: "5491155550123", mail: "marcela.ruiz@ejemplo.com", tipoCliente: "particular", trabajo: "bandeja",
    direccion: "Av. Siempreviva 742", enCaba: true, lote: lote("Av. Siempreviva 742", [12.4]), alturaBandeja: 3,
    tarea: "pintar la fachada", mensajesCliente: ["Hola, necesito una bandeja para pintar la fachada"],
    ...cambios,
  };
}

const entrada = (f: FichaSofia, extra: Partial<Parameters<typeof armarDesdeCharla>[1]> = {}) => ({ charlaId: "c-1", telefono: "5491155550123", ficha: f, ...extra });

test("bandeja: cliente, obra, lote del catastro, tarifa del motor y jornadas en «Falta»", () => {
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(ficha({ cubreTodoElFrente: true, inicio: { cuando: "en enero", plazo: "mas_adelante", at: "2026-12-09T15:00:00Z", fecha: "2027-01-04" }, duracion: { cuando: "unos dos meses", dias: 60 } })), ctx);
  assert.equal(datos.cotizador?.tipo, "bandeja");
  assert.equal(datos.cliente.razonSocial, "Marcela Ruiz");
  assert.equal(datos.cliente.email, "marcela.ruiz@ejemplo.com");
  assert.equal(datos.cliente.celular, "5491155550123");
  assert.equal(datos.cliente.esNuevo, true);
  assert.equal(datos.cliente.domicilio, "Av. Siempreviva 742", "al particular nuevo, el domicilio de la obra");
  assert.equal(datos.obra.direccion, "Av. Siempreviva 742");
  assert.ok(datos.obra.lote, "el lote viaja sin volver a consultar el catastro");
  assert.equal(datos.calculos.bandeja?.metros, 12.4, "todo el frente: el catastro");
  assert.equal(datos.calculos.bandeja?.precioMl, undefined, "sin precio: la tarifa la pone el motor");
  assert.deepEqual(datos.jornadas, { armado: null, desarme: null, personas: null });
  assert.equal(datos.oportunidad?.fechaNecesidad, "2027-01-04");
  assert.equal(datos.oportunidad?.duracion, "60 Días");
  const r = calc(datos);
  const bandeja = r.lineas.find((l) => l.id === "bandeja");
  assert.equal(bandeja?.precioUnitario, T.bandeja.m3, "la tarifa vigente de 3 m");
  assert.ok(r.faltantes.some((f) => f.codigo === "jornadas"), "las jornadas frenan el guardado");
  assert.equal(precarga.metros, null, "el cliente no dijo otra medida: no hay nada que elegir");
  assert.deepEqual(precarga.conviene, ["el CUIT o el DNI"]);
  const origen = Object.fromEntries(precarga.origenes.map((o) => [o.clave, o.origen]));
  assert.equal(origen.metros, "catastro");
  assert.equal(origen.precioMl, "tarifa");
  assert.equal(origen.razonSocial, "charla");
});

test("metros (decisión 16): sin «todo el frente» va lo del cliente, con el aviso para elegir", () => {
  const f = ficha({ metrosCliente: 12, cubreTodoElFrente: null });
  const mt = metrosDeLaFicha(f);
  assert.equal(mt.metros, 12);
  assert.equal(mt.origen, "cliente");
  assert.deepEqual(mt.aElegir, { cliente: 12, catastro: 12.4, elegido: 12, porQue: "no pidió «todo el frente»" });
  const todo = metrosDeLaFicha({ ...f, cubreTodoElFrente: true });
  assert.equal(todo.metros, 12.4);
  assert.equal(todo.aElegir?.elegido, 12.4);
  assert.equal(metrosDeLaFicha({ ...f, metrosCliente: 12.4 }).aElegir, null, "si coinciden, no se pregunta");
  assert.equal(metrosDeLaFicha({ ...f, lote: null }).metros, 12, "sin lote, lo del cliente");
  assert.equal(metrosDeLaFicha({ ...f, metrosCliente: null, cubreTodoElFrente: false }).metros, null, "una parte sin medida: falta");
  // El lote de otra dirección (Tomás la corrigió después) no vale.
  assert.equal(metrosDeLaFicha({ ...f, metrosCliente: null, lote: lote("Otra 123", [9]) }).metros, null);
});

test("doble altura por la foto: altura 6, la nota y el aviso; el precio queda para elegir del rango", () => {
  const f = ficha({ alturaBandeja: 6, cubreTodoElFrente: true, fachada: { smp: "099-123-004", fecha: "2025-10", plantaBaja: "doble", detalle: "Marquesina en la planta baja.", at: "2026-12-09T15:00:00Z", alturaDeLaFoto: true, coincide: true } });
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(f), ctx);
  assert.equal(datos.calculos.bandeja?.altura, 6);
  assert.match(datos.decisiones.altura ?? "", /oficina técnica/);
  assert.ok(precarga.avisos.some((a) => /foto de la fachada/.test(a.titulo)));
  assert.ok(precarga.avisos.some((a) => a.detalle === "Marquesina en la planta baja."));
});

test("avisos: lo que marcó Tomás y las palabras de alerta, sin repetir", () => {
  const f = ficha({ banderas: ["descuento"], mensajesCliente: ["Si me hacen un descuento lo cerramos", "es urgente"], necesitaAndamio: true });
  const { precarga } = armarDesdeCharla(borradorVacio(), entrada(f), ctx);
  const titulos = precarga.avisos.map((a) => a.titulo);
  assert.equal(titulos.filter((t) => /descuento/i.test(t)).length, 1, "el descuento una sola vez");
  assert.ok(titulos.some((t) => /andamio/.test(t)));
});

test("esquina: los metros no se suman solos y se avisa en rojo", () => {
  const f = ficha({ trabajo: "fachada", lote: lote("Av. Siempreviva 742", [14.2, 9.8], true) });
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(f), ctx);
  assert.equal(datos.cotizador?.tipo, "fachada");
  assert.deepEqual(datos.calculos.fachada, undefined, "sin caras elegidas ni altura no hay cálculo");
  assert.ok(precarga.avisos.some((a) => a.tono === "rojo" && /esquina/i.test(a.titulo)));
  const sinEsquina = armarDesdeCharla(borradorVacio(), entrada(ficha({ trabajo: "fachada" })), ctx);
  assert.ok(sinEsquina.datos.obra.lote, "las caras quedan en «Obra»");
  assert.ok(sinEsquina.precarga.avisos.some((a) => /falta la altura/.test(a.titulo)), "sin altura, se avisa (no se deduce de los pisos)");
});

test("fuera de CABA: sin gestoría", () => {
  const { datos } = armarDesdeCharla(borradorVacio(), entrada(ficha({ enCaba: false, lote: null, metrosCliente: 8 })), ctx);
  assert.equal(datos.calculos.bandeja?.gestoria, "no");
  assert.equal(datos.calculos.bandeja?.metros, 8);
});

test("CUIT o DNI: el DNI va a la nota (no al campo de CUIT, que no lo valida) y no se pide; con empresa, el domicilio no es la obra", () => {
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(ficha({ dni: "30111222", tipoCliente: "empresa", contacto: "Julián Paz", nombre: "Constructora Ejemplo SA" })), ctx);
  assert.equal(datos.cliente.cuit, null);
  assert.equal(datos.perfilComercial.dni, "30111222");
  assert.ok(!calc(datos).faltantes.some((f) => f.codigo === "cuit"), "no frena el guardado");
  const conCuit = armarDesdeCharla(borradorVacio(), entrada(ficha({ cuit: "20-28456789-8" })), ctx);
  assert.equal(conCuit.datos.cliente.cuit, "20-28456789-8");
  assert.equal(datos.cliente.contacto, "Julián Paz");
  assert.equal(datos.cliente.razonSocial, "Constructora Ejemplo SA");
  assert.equal(datos.cliente.domicilio, null);
  assert.deepEqual(precarga.conviene, []);
});

test("alquiler simple (decisión 18): los renglones y los precios del motor", () => {
  const f = ficha({ trabajo: "alquiler_simple", lote: null, tarea: "pintar el techo del living" });
  const lineas = [
    { codigo: "cuerpo_ruedas" as const, descripcion: "Torre de 3 módulos con ruedas × 30 días", cantidad: 2, precioUnitario: 200_000, importe: 400_000 },
    { codigo: "flete" as const, descripcion: "Flete a Floresta, ida y vuelta", cantidad: 1, precioUnitario: 120_000, importe: 120_000 },
  ];
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(f, { alquiler: { numero: 9104, lineas: lineas as never } }), ctx);
  assert.equal(datos.cotizador?.tipo, "desglosado");
  assert.equal(datos.lineasManuales.length, 2);
  assert.equal(datos.lineasManuales[0].precioUnitario, 200_000);
  assert.equal(datos.lineasManuales[0].cantidad, 2);
  assert.equal(datos.lineasManuales[1].unicaVez, true, "el flete es de una vez");
  assert.equal(datos.lineasManuales[0].unicaVez, false, "las piezas, por período");
  assert.equal(precarga.tarjetaNumero, 9104);
  assert.deepEqual(precarga.conviene, [], "en el alquiler el DNI se pide cuando acepta");
  assert.equal(calc(datos).totales.subtotal > 0, true);
  assert.equal(datos.contrato, "Alquiler Sin Montaje", "sin montaje: no lleva jornadas");
  assert.ok(!calc(datos).faltantes.some((x) => x.codigo === "jornadas"), "las jornadas no frenan el guardado de un alquiler");
  // «Abrir en el cotizador» desde la tarjeta de alquiler con la ficha sin el trabajo anotado: igual Desglosado.
  const sinTrabajo = armarDesdeCharla(borradorVacio(), entrada({ ...f, trabajo: null, alturaBandeja: 3 }, { alquiler: { numero: 9104, lineas: lineas as never } }), ctx);
  assert.equal(sinTrabajo.datos.cotizador?.tipo, "desglosado");
  assert.equal(sinTrabajo.datos.lineasManuales.length, 2);
});

// ── La dirección y el alcance (JS, 15/12) ───────────────────────────────────────────────

test("la dirección: en CABA sólo calle y altura, con el lote de Tomás atado a ella y el canal revisado al crear", () => {
  // «tengo que validarla dos veces»: con «, CABA» el lote dejaba de valer apenas alguien la tocaba
  // y el conflicto de canal recién corría al salir del campo.
  const f = ficha({ direccion: "Av. Siempreviva 742, CABA", lote: lote("Av. Siempreviva 742, CABA", [12.4]), cubreTodoElFrente: true });
  const { datos } = armarDesdeCharla(borradorVacio(), entrada(f, { verificacion: { catastro: null, canal: "Sin antecedentes en el último año." } }), ctx);
  assert.equal(datos.obra.direccion, "Av. Siempreviva 742");
  assert.equal(datos.obra.lote?.direccionConsultada, "Av. Siempreviva 742", "el lote vale para la dirección tal como queda cargada");
  assert.equal(datos.calculos.bandeja?.metros, 12.4);
  assert.deepEqual(datos.conflictoCanal, { revisado: true, resultado: "Sin antecedentes en el último año." });
  assert.ok(!calc(datos).faltantes.some((x) => x.codigo === "conflicto_canal" || x.codigo === "lote"), calc(datos).faltantes.map((x) => x.texto).join(" · "));
  // Si Odoo no contestó, queda para revisar (como antes).
  const sinCanal = armarDesdeCharla(borradorVacio(), entrada(f, { verificacion: { catastro: null, canal: null } }), ctx);
  assert.equal(sinCanal.datos.conflictoCanal.revisado, false);
});

test("la dirección: si Tomás no consultó el catastro, va el lote de recién; si es de provincia, «Provincia» sin catastro y con la localidad", () => {
  const sinLote = ficha({ trabajo: "otro", direccion: "Gorriti 4500, Palermo", enCaba: null, lote: null });
  const caba = armarDesdeCharla(borradorVacio(), entrada(sinLote, { verificacion: { catastro: { estado: "encontrado", lote: lote("Gorriti 4500, Palermo", [8.66]) }, canal: "Sin antecedentes en el último año." } }), ctx);
  assert.equal(caba.datos.obra.direccion, "Gorriti 4500");
  assert.equal(caba.datos.obra.enCaba, true);
  assert.equal(caba.datos.obra.lote?.direccionConsultada, "Gorriti 4500");

  const prov = ficha({ direccion: "Av. Maipú 1200, Vicente López", enCaba: null, lote: null, metrosCliente: 10 });
  const r = armarDesdeCharla(borradorVacio(), entrada(prov, { verificacion: { catastro: { estado: "fuera_de_caba" }, canal: "Sin antecedentes en el último año." } }), ctx);
  assert.equal(r.datos.obra.enCaba, false, "la solapa «Provincia», y el cotizador no va al catastro");
  assert.equal(r.datos.obra.direccion, "Av. Maipú 1200, Vicente López", "en provincia queda la localidad");
  assert.equal(r.datos.obra.lote, null);
  assert.equal(r.datos.calculos.bandeja?.gestoria, "no");
  assert.equal(formularioDesdeBorrador(r.datos).obra.enCaba, false);
  // Si Tomás ya sabía que es de provincia, lo que anotó manda.
  assert.equal(armarDesdeCharla(borradorVacio(), entrada({ ...prov, enCaba: false }), ctx).datos.obra.enCaba, false);
});

test("el «para qué» del alcance: sale de la tarea de Tomás y va a la Sección 1 del PDF", () => {
  assert.equal(finalidadDeLaTarea("Pintar fachadas."), "pintar fachadas");
  assert.equal(finalidadDeLaTarea("albañilería en el frente, desde la vereda"), "realizar trabajos de albañilería en el frente, desde la vereda");
  assert.equal(finalidadDeLaTarea("Trabajos de pintura en palieres"), "realizar trabajos de pintura en palieres");
  assert.equal(finalidadDeLaTarea(null), "");

  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(ficha({ cubreTodoElFrente: true })), ctx);
  assert.equal(datos.cotizador?.finalidad, "pintar la fachada");
  assert.ok(precarga.origenes.some((o) => o.clave === "finalidad" && o.origen === "charla" && o.valor === "pintar la fachada"), "la IA la puede reemplazar mientras nadie la toque");
  assert.match(datos.seccion1 ?? "", /, mientras se realizan los trabajos para pintar la fachada\.$/);
});

test("el alcance del desglosado: lo redacta la IA (no la tarea como si fuera la estructura); el alquiler simple es sin montaje", () => {
  const otro = armarDesdeCharla(borradorVacio(), entrada(ficha({ trabajo: "otro", lote: null, tarea: "recambio de un aire acondicionado en la terraza" })), ctx);
  assert.equal(otro.datos.cotizador?.trabajo, null, "vacío: lo llena la IA al leer la charla");
  assert.equal(otro.datos.cotizador?.finalidad, "realizar trabajos de recambio de un aire acondicionado en la terraza");

  const lineas = [{ codigo: "cuerpo_ruedas" as const, descripcion: "Torre de 2 módulos con ruedas × 30 días", cantidad: 1, precioUnitario: 300_000, importe: 300_000 }];
  const alq = armarDesdeCharla(borradorVacio(), entrada(ficha({ trabajo: "alquiler_simple", lote: null, tarea: "albañilería en el frente" }), { alquiler: { numero: 9120, lineas: lineas as never } }), ctx);
  assert.equal(alq.datos.cotizador?.trabajo, ESTRUCTURA_ALQUILER);
  assert.match(alq.datos.seccion1 ?? "", /^Provisión en alquiler, sin montaje, de \*\*andamio tubular según el detalle\*\* en \*\*Av\. Siempreviva 742\*\*, por un período de \*\*.+\*\*, para que el cliente pueda realizar trabajos de albañilería en el frente\.$/);
});

test("pedido simple o escalera: las piezas sin precio, con su cantidad", () => {
  const f = ficha({ trabajo: "otro", lote: null, tarea: null });
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(f, { simple: { numero: 9110, piezas: [{ descripcion: "Escalera de 6 m", cantidad: 2 }] } }), ctx);
  assert.equal(datos.lineasManuales.length, 0, "sin precio no va a la oferta");
  assert.equal(datos.cotizador?.filasSinMonto.length, 1);
  assert.equal(datos.cotizador?.filasSinMonto[0].cantidad, 2);
  const form = formularioDesdeBorrador(datos);
  assert.equal(form.desglose.filas[0].cantidad, 2, "la cantidad vuelve al formulario");
  assert.ok(precarga.avisos.some((a) => /el precio lo ponés vos/.test(a.titulo)));
  assert.ok(precarga.origenes.some((o) => o.clave === "filas" && o.origen === "falta"));
  assert.equal(datos.contrato, "Alquiler Sin Montaje");
  // «Otro» sin piezas (un apuntalamiento, por ejemplo) sigue siendo de obra.
  assert.equal(armarDesdeCharla(borradorVacio(), entrada(ficha({ trabajo: "otro", lote: null })), ctx).datos.contrato, "Obra ");
});

test("desde la tarjeta de Tomás: sus renglones y montos, con la etiqueta «Tomás»", () => {
  const d = borradorVacio();
  d.cliente = { ...d.cliente, razonSocial: "Marcela Ruiz", contacto: "Marcela Ruiz", celular: "5491155550123", esNuevo: true };
  d.obra = { direccion: "Av. Siempreviva 742", enCaba: true, lote: lote("Av. Siempreviva 742", [12.4]) };
  d.calculos = { bandeja: { metros: 12.4, altura: 3, concertina: "opcional", gestoria: "opcional", enCaba: true } };
  d.jornadas = { armado: 1, desarme: 1, personas: null };
  d.modelo = "A";
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(ficha(), { tarjeta: { numero: 9072, datos: d } }), ctx);
  assert.equal(precarga.desde, "tarjeta");
  assert.equal(precarga.tarjetaNumero, 9072);
  assert.deepEqual(datos.jornadas.armado, 1, "las jornadas de la tarjeta");
  assert.equal(datos.cliente.email, "marcela.ruiz@ejemplo.com", "lo que la tarjeta no tenía, de la ficha");
  assert.ok(precarga.origenes.some((o) => o.clave === "metros" && o.origen === "tomas"));
});

test("las etiquetas se van cuando el vendedor cambia el valor", () => {
  const { datos, precarga } = armarDesdeCharla(borradorVacio(), entrada(ficha({ cubreTodoElFrente: true })), ctx);
  const f = formularioDesdeBorrador(datos);
  assert.equal(etiquetasVigentes(f, precarga.origenes).get("b-metros"), "catastro");
  const cambiado = { ...f, bandeja: { ...f.bandeja, metros: 10 } };
  assert.equal(etiquetasVigentes(cambiado, precarga.origenes).has("b-metros"), false);
});

test("el tipo según el trabajo", () => {
  assert.equal(tipoDeLaFicha(ficha({ trabajo: "fachada" })), "fachada");
  assert.equal(tipoDeLaFicha(ficha({ trabajo: "alquiler_simple" })), "desglosado");
  assert.equal(tipoDeLaFicha(ficha({ trabajo: "otro" })), "desglosado");
  assert.equal(tipoDeLaFicha(ficha({ trabajo: null, alturaBandeja: null, metrosCliente: null })), "desglosado");
  assert.equal(tipoDeLaFicha(ficha({ trabajo: null, alturaBandeja: 3 })), "bandeja");
});

test("archivos (decisión 19): la fachada primero, después lo último del cliente, hasta 12", () => {
  const fila = (id: string, direccion: ArchivoHilo["direccion"], mime: string, momento: string, nombre = `${id}.jpg`, tipo = "image"): ArchivoHilo =>
    ({ id, direccion, tipo, path: `clientes/c-1/${id}`, mime, nombre, momento });
  const filas: ArchivoHilo[] = [
    ...Array.from({ length: 12 }, (_, i) => fila(`f${i}`, "entrante", "image/jpeg", `2026-12-08T${String(i + 10).padStart(2, "0")}:00:00Z`)),
    fila("plano", "entrante", "application/pdf", "2026-12-09T18:00:00Z", "plano.pdf", "document"),
    fila("video", "entrante", "video/mp4", "2026-12-09T19:00:00Z", "v.mp4", "video"),
    fila("fach", "saliente", "image/jpeg", "2026-12-09T09:00:00Z", "fachada-099-123-004.jpg"),
    fila("render", "saliente", "image/jpeg", "2026-12-09T09:30:00Z", "render-bandeja.jpg"),
    fila("sticker", "entrante", "image/webp", "2026-12-09T20:00:00Z", "s.webp", "sticker"),
  ];
  const elegidos = elegirArchivosCharla(filas, "099-123-004");
  assert.equal(elegidos.length, 12);
  assert.equal(elegidos[0].id, "fach");
  assert.deepEqual(elegidos.slice(1).map((x) => x.id), ["plano", "f11", "f10", "f9", "f8", "f7", "f6", "f5", "f4", "f3", "f2"]);
  assert.equal(elegirArchivosCharla(filas, null)[0].id, "fach", "sin parcela, igual se reconoce por el nombre");
});

test("la franja: presupuesto atado > tarjeta > seguimiento > sin cotizar", () => {
  const p: PresupuestoDeCharla = { id: "p1", duenoId: "u-rocio", duenoNombre: "Rocío", estado: "en_curso", venta: null, neto: 2_418_000, actualizado: "2026-12-10T11:00:00Z" };
  const base = { puedeCotizar: true, yo: "u-yo", presupuestos: [] as PresupuestoDeCharla[], tarjeta: null, ultimaPropuesta: null, ficha: ficha() };
  assert.deepEqual(franjaDeCharla({ ...base, presupuestos: [p] }), { tipo: "presupuesto", presupuesto: p, propio: false });
  assert.equal(franjaDeCharla({ ...base, presupuestos: [{ ...p, estado: "descartado" }] }).tipo, "sin_cotizar");
  const t = { id: "a1", numero: 9072, monto: 1_380_000, sinPrecio: false };
  assert.equal(franjaDeCharla({ ...base, tarjeta: t }).tipo, "tarjeta");
  assert.equal(franjaDeCharla({ ...base, ultimaPropuesta: "S09233" }).tipo, "seguimiento");
  assert.equal(franjaDeCharla({ ...base, puedeCotizar: false }).tipo, "sin_permiso");
  assert.deepEqual(faltanParaCotizar(ficha({ lote: null, metrosCliente: null })), ["medida", "CUIT"]);
});

test("la franja con otro pedido en la charla (JS, 29/12): la propuesta de antes y el pedido que juntó Tomás", () => {
  const base = { puedeCotizar: true, yo: "u-yo", presupuestos: [] as PresupuestoDeCharla[], tarjeta: null, ultimaPropuesta: "S03382", ultimaPropuestaAt: "2026-12-29T15:11:00Z", ficha: ficha() };
  assert.deepEqual(franjaDeCharla(base), { tipo: "seguimiento", venta: "S03382" });
  const conOtro = ficha({ pedidoDesde: "2026-12-29T17:50:00Z", tarea: "pintar un techo de 6 m" });
  assert.deepEqual(franjaDeCharla({ ...base, ficha: conOtro }), { tipo: "seguimiento", venta: "S03382", otroPedido: "pintar un techo de 6 m" });
  // Un pedido que Tomás empezó ANTES de la última propuesta ya se cotizó.
  assert.deepEqual(franjaDeCharla({ ...base, ficha: ficha({ pedidoDesde: "2026-12-29T10:00:00Z" }) }), { tipo: "seguimiento", venta: "S03382" });
  // La cotización nueva, en curso: dice cuál salió antes.
  const p: PresupuestoDeCharla = { id: "p2", duenoId: "u-yo", duenoNombre: "Joaquín", estado: "en_curso", venta: null, neto: null, actualizado: "2026-12-29T18:00:00Z" };
  assert.deepEqual(franjaDeCharla({ ...base, presupuestos: [p] }), { tipo: "presupuesto", presupuesto: p, propio: true, antes: "S03382" });
  // La misma que salió: sin «antes».
  const enviada: PresupuestoDeCharla = { ...p, estado: "enviado", venta: "S03382", actualizado: "2026-12-29T15:11:00Z" };
  assert.deepEqual(franjaDeCharla({ ...base, presupuestos: [enviada], ficha: conOtro }), { tipo: "presupuesto", presupuesto: enviada, propio: true, otroPedido: "pintar un techo de 6 m" });
  // El pedido nuevo ya se cotizó y salió por mail (no deja rastro en la charla): no se ofrece de nuevo.
  const porMail: PresupuestoDeCharla = { ...p, estado: "enviado", venta: "S03400", actualizado: "2026-12-30T10:00:00Z" };
  assert.equal((franjaDeCharla({ ...base, presupuestos: [porMail], ficha: conOtro }) as { otroPedido?: string }).otroPedido, undefined);
  // La tarjeta de Tomás del pedido nuevo va antes que la propuesta ya mandada; un borrador en curso, no.
  const t = { id: "a2", numero: 9100, monto: 500_000, sinPrecio: false };
  assert.equal(franjaDeCharla({ ...base, presupuestos: [enviada], tarjeta: t }).tipo, "tarjeta");
  assert.equal(franjaDeCharla({ ...base, presupuestos: [p], tarjeta: t }).tipo, "presupuesto");
});

test("la última propuesta de la charla, de los textos del hilo", () => {
  assert.equal(ultimaPropuestaDelHilo([
    { texto: "Se le mandó la propuesta S09201 desde Odoo", nombre: null, momento: "2026-12-01T10:00:00Z" },
    { texto: "Hola Marcela, te comparto la propuesta", nombre: "Propuesta S09233.pdf", momento: "2026-12-05T10:00:00Z" },
    { texto: "Hola, cómo va?", nombre: null, momento: "2026-12-06T10:00:00Z" },
  ]), "S09233");
  assert.equal(ultimaPropuestaDelHilo([{ texto: "nada", nombre: null, momento: "2026-12-06T10:00:00Z" }]), null);
  // Lo que no salió (ni la reapertura para mandarlo) no cuenta: vale la última que sí salió.
  assert.equal(ultimaPropuestaDelHilo([
    { texto: "Se le mandó la propuesta S09201 desde Odoo", nombre: null, momento: "2026-12-01T10:00:00Z" },
    { texto: "Se reabrió para mandarle la propuesta S09240 desde el cotizador.", nombre: null, momento: "2026-12-07T10:00:00Z" },
    { texto: "No salió la propuesta S09240 que se mandó desde el cotizador: sin ventana", nombre: null, momento: "2026-12-07T10:00:01Z" },
  ]), "S09201");
});

test("la franja de un postulante (17/12): no hay nada que cotizar; si después pide un trabajo, vuelve lo de siempre", () => {
  const base = { puedeCotizar: true, yo: "u-yo", presupuestos: [] as PresupuestoDeCharla[], tarjeta: null, ultimaPropuesta: null };
  const postulante = { puestos: ["oficial" as const], nombre: null, experiencia: null, ieric: null, localidad: null, trabajaActualmente: null, disponibilidad: null, registro: null, soldadura: null, referencias: null, cv: null, notas: null, completoAt: null };
  assert.deepEqual(franjaDeCharla({ ...base, ficha: ficha({ postulante, trabajo: null }) }), { tipo: "postulante" });
  assert.equal(franjaDeCharla({ ...base, ficha: ficha({ postulante, trabajo: "bandeja" }) }).tipo, "sin_cotizar");
});
