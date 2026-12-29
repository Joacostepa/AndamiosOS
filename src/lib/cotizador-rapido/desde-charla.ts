// «Cotizar con estos datos» desde la charla (rediseño de Comercial, etapa 1; JS, 10/12):
// docs/comercial/rediseno/propuesta.md §2.4 y las decisiones 16 a 19 de §5.
//
// La ficha que juntó Tomás (FichaSofia) pasa a los campos del cotizador rápido POR MAPEO DIRECTO,
// SIN IA: lo que Tomás ya verificó (la dirección con USIG, el lote del catastro) no se vuelve a
// leer ni se pide confirmar con ✓. Cada campo lleva de dónde salió (Charla, Catastro, El cliente
// dijo, Tarifa, Tomás o Falta) y lo que choca se avisa arriba del formulario.
//
// REGLAS (las de JS del 10/12):
//   · metros (16): el frente del catastro si Tomás anotó «todo el frente»; si no, lo que dijo el
//     cliente. Si los dos están y no coinciden, va uno y se avisa para elegir;
//   · jornadas (17): vacías y en «Falta»: en una bandeja que no salió fácil no aplica la regla
//     fácil (1 + 1). Si viene de la tarjeta de Tomás, las de la tarjeta;
//   · alquiler simple (18): los renglones y los precios que calculó el motor (los de la tarjeta de
//     Tomás); escalera o pedido simple: las piezas SIN PRECIO, «el precio lo ponés vos»;
//   · el precio por m.l. queda en blanco: el motor pone la tarifa vigente de esa altura, como en
//     el cotizador de hoy (si es un rango, la pantalla lo muestra para elegir);
//   · fotos (19): las últimas del cliente, la de la fachada que marcó Tomás primero, hasta 12
//     (la IA lee las que tienen tilde, 6 como mucho: leer-charla.ts);
//   · la dirección (JS, 15/12: «tengo que validarla dos veces»): en CABA, sólo calle y altura, con
//     el lote atado a esa misma dirección; el catastro (si Tomás no lo consultó) y el conflicto de
//     canal se revisan al crear el presupuesto (charla.ts → `verificacion`), y en provincia queda
//     marcada «Provincia» y el cotizador no va al catastro;
//   · el alcance (JS, 15/12: «muy básico»): si la IA va a leer la charla, el del desglosado y el
//     «para qué» quedan vacíos para que los redacte ella; si no lee (alquiler y pedido simple), el
//     «para qué» sale de la tarea que anotó Tomás.
//
// Puro (sin base ni red): lo usa la ruta que crea el presupuesto (src/lib/cotizador-rapido/charla.ts)
// y la pantalla (las etiquetas de origen). Con tests en desde-charla.test.ts.

import { frenteDelLote, type DatosBorrador } from "../asistente/borrador.ts";
import { calleYAltura, mismaDireccion } from "../catastro/direccion.ts";
import type { Lote } from "../catastro/caba.ts";
import type { Tarifas } from "../cotizador/tipos.ts";
import { duracionDeDias } from "../odoo/oportunidad.ts";
import { escanearPalabras } from "../clientes/facil.ts";
import { ORIGENES, type FichaSofia } from "../clientes/herramientas.ts";
import type { LineaAlquiler } from "../clientes/alquiler-simple.ts";
import { BANDERA } from "../clientes/para-slack.ts";
import { aplicarFormulario, formularioDesdeBorrador, idFila, type FilaDesglose, type Formulario, type TipoCotizacion } from "./formulario.ts";
import { valorDe, type ClaveOrigen, type MarcaOrigen, type OrigenCampo } from "./origenes.ts";
import type { LecturaCharla } from "./leer-charla.ts";

export { CAMPO_DE_CLAVE, ETIQUETA_ORIGEN, etiquetasVigentes, valorDe, type ClaveOrigen, type MarcaOrigen, type OrigenCampo } from "./origenes.ts";

// ── Lo que queda guardado con el presupuesto (asistente_conversaciones.precarga) ────────

/** Un aviso arriba del formulario: lo que no es un campo (alertas, esquina, trabajo no fácil). */
export type AvisoCharla = { tono: "ambar" | "rojo" | "gris"; titulo: string; detalle: string | null };

/** Una foto o un plano de la charla, ya copiado a los adjuntos del presupuesto. */
export type ArchivoCharla = {
  /** En Storage (bucket comercial), adentro de adjuntos/<presupuesto>/. */
  path: string;
  nombre: string;
  mime: string;
  /** La foto de la fachada que marcó Tomás (va primera y se ofrece para el PDF). */
  fachada: boolean;
  /** El renglón del hilo de donde salió. */
  hiloId: string;
  momento: string;
  /** Llegó con «Traer lo nuevo», después de armar el presupuesto. */
  nuevo?: boolean;
};

/** Los metros del cliente contra los del catastro (decisión 16): el aviso para elegir. */
export type MetrosAElegir = { cliente: number; catastro: number; elegido: number; porQue: string };

export type Precarga = {
  version: 1;
  charlaId: string;
  /** ficha: «Cotizar con estos datos» · tarjeta: «Abrir en el cotizador» desde la de Tomás · s0: «Editar el S0». */
  desde: "ficha" | "tarjeta" | "s0";
  tarjetaNumero: number | null;
  origenes: MarcaOrigen[];
  avisos: AvisoCharla[];
  metros: MetrosAElegir | null;
  /** «Conviene pedir» (no bloquea): el CUIT o el DNI. */
  conviene: string[];
  archivos: ArchivoCharla[];
  /** El S0 a abrir apenas carga el editor (sólo con `desde: "s0"`). */
  s0: string | null;
  /** Lo que leyó la IA de la charla al abrir el cotizador (etapa 6, decisión 14). Sin leer: no está. */
  ia?: LecturaCharla | null;
  /**
   * «Nueva cotización» (JS, 29/12): otro pedido en la misma charla. La IA lee la charla y se copian
   * los archivos sólo desde acá (la última propuesta, o cuando Tomás empezó el pedido nuevo).
   */
  otroDesde?: string | null;
};

// ── Lo que entra ────────────────────────────────────────────────────────────────────────

export type EntradaCharla = {
  charlaId: string;
  /** El celular de la charla (sólo dígitos, como en cli_conversaciones). */
  telefono: string;
  ficha: FichaSofia;
  /** La última tarjeta de alquiler simple (carril «alquiler»), con los renglones del motor. */
  alquiler?: { numero: number; lineas: LineaAlquiler[] } | null;
  /** La tarjeta del pedido simple (carril «simple»): las piezas que juntó Tomás, sin precio. */
  simple?: { numero: number; piezas: { descripcion: string; cantidad: number }[] } | null;
  /** «Abrir en el cotizador» desde la tarjeta de Tomás: su borrador (renglones y montos). */
  tarjeta?: { numero: number; datos: DatosBorrador } | null;
  archivos?: ArchivoCharla[];
  /** Lo que se verificó de la dirección al crear el presupuesto (en el servidor). */
  verificacion?: VerificacionDireccion | null;
};

/**
 * La dirección verificada en el servidor al crear el presupuesto (charla.ts), así el cotizador
 * abre con el frente y el conflicto de canal resueltos (JS, 15/12). null en lo que no se pudo (el
 * catastro o Odoo no contestaron): ahí queda como antes, para verificar en la pantalla.
 */
export type VerificacionDireccion = {
  /** El catastro, si Tomás no lo había consultado: el lote, una puerta no oficial (CABA) o provincia. */
  catastro: { estado: "encontrado"; lote: Lote } | { estado: "puerta_no_oficial" } | { estado: "fuera_de_caba" } | null;
  /** El conflicto de canal (conclusionCanal), con la dirección de la obra. */
  canal: string | null;
};

// ── El mapeo ────────────────────────────────────────────────────────────────────────────

const texto = (s: string | null | undefined) => (s ?? "").trim();
const r2 = (n: number) => Math.round(n * 100) / 100;
const m = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });
/** «Coinciden» los metros del cliente y los del catastro: menos de 1 cm de diferencia. */
const iguales = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** El lote del catastro sólo si sigue valiendo para la dirección de la ficha (Tomás pudo cambiarla). */
export function loteDeLaFicha(f: FichaSofia): Lote | null {
  const l = f.lote;
  if (!l || l.fuente !== "catastro" || !texto(f.direccion)) return null;
  return l.direccionConsultada.trim() === texto(f.direccion) ? l : null;
}

/**
 * CABA, provincia o no se sabe: lo que anotó Tomás y, si no lo sabía, lo que dio el catastro al
 * crear el presupuesto. En provincia el cotizador no va al catastro (sólo funciona en CABA).
 */
export function enCabaDeLaFicha(f: FichaSofia, v: VerificacionDireccion | null = null): boolean | null {
  if (f.enCaba !== null && f.enCaba !== undefined) return f.enCaba;
  const e = v?.catastro?.estado;
  return e === "encontrado" || e === "puerta_no_oficial" ? true : e === "fuera_de_caba" ? false : null;
}

/**
 * La dirección como la carga el cotizador: en CABA (o si no se sabe), sólo calle y altura, sin
 * «, CABA» ni el barrio (como la deja el catastro del cotizador: si no, el lote dejaba de valer
 * apenas alguien la tocaba y había que validarla de nuevo). En provincia, con la localidad.
 */
export function direccionParaCotizar(f: FichaSofia, enCaba: boolean | null): string {
  const d = texto(f.direccion);
  return d && enCaba !== false ? calleYAltura(d) || d : d;
}

/**
 * «Para qué» desde la tarea que anotó Tomás, cuando la IA no lee la charla (alquiler y pedido
 * simple): en infinitivo, para el alcance («Pintar fachadas» → «pintar fachadas»; «albañilería en
 * el frente» → «realizar trabajos de albañilería en el frente»).
 */
export function finalidadDeLaTarea(tarea: string | null | undefined): string {
  const t = texto(tarea).replace(/[.\s]+$/, "");
  if (!t) return "";
  const primera = t.split(/\s+/)[0].toLowerCase();
  const minuscula = t.charAt(0).toLowerCase() + t.slice(1);
  if (/(ar|er|ir)$/.test(primera)) return minuscula;
  if (/^trabajos?$/.test(primera)) return `realizar ${minuscula}`;
  return `realizar trabajos de ${minuscula}`;
}

/** El tipo de presupuesto según el trabajo que eligió el cliente. Alquiler simple y otro van a Desglosado. */
export function tipoDeLaFicha(f: FichaSofia): TipoCotizacion {
  if (f.trabajo === "fachada") return "fachada";
  if (f.trabajo === "bandeja") return "bandeja";
  if (f.trabajo === "alquiler_simple" || f.trabajo === "otro") return "desglosado";
  // Sin trabajo anotado: si habló de la altura de la bandeja o de una medida, es una bandeja.
  return f.alturaBandeja || f.metrosCliente || f.cubreTodoElFrente !== null ? "bandeja" : "desglosado";
}

/**
 * Los metros de la bandeja (decisión 16 de JS): el catastro si Tomás anotó «todo el frente»; si
 * no, lo que dijo el cliente. Con uno solo, ése. `aElegir` si están los dos y no coinciden.
 */
export function metrosDeLaFicha(f: FichaSofia): { metros: number | null; origen: OrigenCampo; aElegir: MetrosAElegir | null } {
  const lote = loteDeLaFicha(f);
  const catastro = lote ? frenteDelLote(lote) : null;
  const cliente = f.metrosCliente && f.metrosCliente > 0 ? r2(f.metrosCliente) : null;
  if (catastro === null && cliente === null) return { metros: null, origen: "falta", aElegir: null };
  if (catastro === null) return { metros: cliente, origen: "cliente", aElegir: null };
  if (cliente === null) {
    // Sin medida del cliente: el frente, salvo que haya dicho que es sólo una parte.
    return f.cubreTodoElFrente === false ? { metros: null, origen: "falta", aElegir: null } : { metros: r2(catastro), origen: "catastro", aElegir: null };
  }
  const todo = f.cubreTodoElFrente === true;
  const elegido = todo ? r2(catastro) : cliente;
  const aElegir = iguales(cliente, catastro)
    ? null
    : {
        cliente, catastro: r2(catastro), elegido,
        porQue: todo ? "Tomás anotó que va todo el frente" : f.cubreTodoElFrente === false ? "dijo que es sólo una parte del frente" : "no pidió «todo el frente»",
      };
  return { metros: elegido, origen: todo ? "catastro" : "cliente", aElegir };
}

/** La estructura del alquiler simple y del pedido simple, para el alcance (la detallan los renglones). */
export const ESTRUCTURA_ALQUILER = "andamio tubular según el detalle";

/** Las piezas del pedido simple como renglones sin precio («el precio lo ponés vos»). */
function filasSinPrecio(piezas: { descripcion: string; cantidad: number }[]): FilaDesglose[] {
  return piezas
    .filter((p) => texto(p.descripcion))
    .map((p, i) => ({
      id: idFila(`charla-pieza-${i + 1}`), concepto: texto(p.descripcion), cantidad: p.cantidad > 0 ? p.cantidad : 1, precio: null,
      porPeriodo: true, seccion: "base" as const, producto: "alquiler_sin_montaje",
    }));
}

/** Los renglones del alquiler simple con los precios del motor (decisión 18). */
function filasAlquiler(lineas: LineaAlquiler[]): FilaDesglose[] {
  return lineas
    .filter((l) => l.importe > 0 || l.precioUnitario > 0)
    .map((l, i) => {
      const flete = l.codigo === "flete";
      return {
        id: idFila(`charla-alq-${i + 1}`),
        concepto: l.descripcion,
        cantidad: l.cantidad > 0 ? l.cantidad : 1,
        precio: Math.round(l.precioUnitario),
        // Las piezas se alquilan por período; el flete, el mínimo y el recargo son de una vez.
        porPeriodo: !flete && l.codigo !== "minimo_operativo" && l.codigo !== "recargo_franja",
        seccion: "base" as const,
        producto: flete ? "traslado" : "alquiler_sin_montaje",
      };
    });
}

/** Lo que va como aviso arriba del formulario: lo que marcó Tomás, las palabras de alerta, la esquina… */
export function avisosDeLaFicha(f: FichaSofia, extra: { esquina: boolean; pedidoSimple: boolean; alturaPorFoto: boolean }): AvisoCharla[] {
  const out: AvisoCharla[] = [];
  if (f.segmento === "gama_alta") out.push({ tono: "ambar", titulo: "Cliente de gama alta", detalle: "Escribió una de las palabras que marcan un cliente de gama alta." });
  const banderas = [...new Set(f.banderas)];
  for (const b of banderas) out.push({ tono: "ambar", titulo: `Ojo: ${BANDERA[b] ?? b}`, detalle: "Lo marcó Tomás en la charla." });
  // Las palabras de alerta, con la palabra que escribió (sin repetir lo que ya marcó Tomás).
  const vistas = new Set<string>();
  for (const msj of f.mensajesCliente) {
    for (const a of escanearPalabras(msj)) {
      if (vistas.has(a.codigo) || (banderas as string[]).includes(a.codigo) || a.codigo === "gama_alta") continue;
      vistas.add(a.codigo);
      out.push({ tono: "ambar", titulo: `Ojo: ${a.texto}`, detalle: `Escribió «${a.palabra}».` });
    }
  }
  if (extra.esquina) out.push({ tono: "rojo", titulo: "Es esquina: elegí qué caras van", detalle: "El catastro da dos frentes. En «Obra» se eligen las caras." });
  if (f.necesitaAndamio === true) out.push({ tono: "gris", titulo: "También pidió andamio para trabajar en el frente", detalle: null });
  if (f.cubreTodoElFrente === false) out.push({ tono: "gris", titulo: "Sólo una parte del frente", detalle: f.metrosCliente ? `Dijo ${m(f.metrosCliente)} m.` : "No dijo cuántos metros." });
  if (f.fachada?.detalle?.trim()) {
    out.push({ tono: f.fachada.plantaBaja === "doble" ? "ambar" : "gris", titulo: "La foto de la fachada", detalle: f.fachada.detalle.trim() });
  }
  if (extra.alturaPorFoto) out.push({ tono: "gris", titulo: "La altura la puso la foto de la fachada", detalle: "Planta baja de doble altura: la altura final la define oficina técnica." });
  if (f.alquiler?.porQueNo?.length) out.push({ tono: "ambar", titulo: "Por qué Tomás no lo cotizó solo", detalle: f.alquiler.porQueNo.join(" · ") });
  if (extra.pedidoSimple) out.push({ tono: "gris", titulo: "Pedido simple: Tomás juntó los datos, el precio lo ponés vos", detalle: null });
  if (f.visita?.trim()) out.push({ tono: "gris", titulo: "Visita", detalle: f.visita.trim() });
  return out;
}

/**
 * Arma el borrador del presupuesto desde la charla: los datos de la ficha (o los de la tarjeta de
 * Tomás) en el formulario, con el motor corrido por aplicarFormulario (la tarifa la pone él).
 * `base`: el borrador recién creado de la conversación del cotizador.
 */
export function armarDesdeCharla(base: DatosBorrador, e: EntradaCharla, ctx: { tarifas: Tarifas }): { datos: DatosBorrador; precarga: Precarga } {
  const fi = e.ficha;
  const origenes: { clave: ClaveOrigen; origen: OrigenCampo }[] = [];
  const marcar = (clave: ClaveOrigen, origen: OrigenCampo) => origenes.push({ clave, origen });
  const deTarjeta = !!e.tarjeta;

  const d0: DatosBorrador = structuredClone(deTarjeta ? e.tarjeta!.datos : base);
  const v = e.verificacion ?? null;
  const enCaba = enCabaDeLaFicha(fi, v);
  const direccion = direccionParaCotizar(fi, enCaba);
  // El lote de Tomás o el del catastro de recién, atado a la dirección tal como queda cargada
  // (loteVigente compara las dos); en provincia, ninguno.
  const loteBase = enCaba === false ? null : loteDeLaFicha(fi) ?? (v?.catastro?.estado === "encontrado" ? v.catastro.lote : null);
  const lote = loteBase && direccion ? { ...loteBase, direccionConsultada: direccion } : null;
  if (!deTarjeta) d0.obra = { ...d0.obra, direccion: direccion || null, enCaba, lote };
  else if (!d0.obra.lote && lote && mismaDireccion(d0.obra.direccion, direccion)) d0.obra = { ...d0.obra, lote: { ...lote, direccionConsultada: texto(d0.obra.direccion) } };
  // El conflicto de canal revisado al crear: el de la misma dirección que queda cargada.
  if (v?.canal && direccion && mismaDireccion(d0.obra.direccion, direccion)) d0.conflictoCanal = { revisado: true, resultado: v.canal };

  // Lo que va a la nota interna de la orden (no es un campo del cotizador).
  d0.perfilComercial = {
    ...d0.perfilComercial,
    origen: "WhatsApp de clientes",
    ...(fi.tipoCliente ? { tipoCliente: fi.tipoCliente } : {}),
    ...(fi.origen ? { comoNosConocio: `${ORIGENES[fi.origen.via]}${fi.origen.detalle ? ` (${fi.origen.detalle})` : ""}` } : {}),
    // El DNI va con el presupuesto, a la nota interna: el campo del cotizador es de CUIT y un DNI
    // no lo valida (frenaría el guardado).
    ...(texto(fi.dni) ? { dni: texto(fi.dni) } : {}),
  };
  if (!deTarjeta) d0.notasInternas = "Armado desde la charla de WhatsApp con «Cotizar con estos datos» (los datos que juntó Tomás).";

  const f: Formulario = formularioDesdeBorrador(d0);
  // Con la tarjeta de alquiler simple o del pedido simple, siempre Desglosado (aunque la ficha no
  // tenga el trabajo anotado o diga otra cosa).
  const tipo = deTarjeta ? f.tipo : e.alquiler?.lineas.length || e.simple ? "desglosado" : tipoDeLaFicha(fi);
  f.tipo = tipo;

  // ── Cliente ──
  const nombre = texto(fi.nombre);
  const contacto = texto(fi.contacto) || nombre;
  const idFiscal = texto(fi.cuit);
  if (!deTarjeta || !f.cliente.razonSocial) {
    f.cliente = {
      ...f.cliente,
      partnerId: fi.partnerId ?? f.cliente.partnerId ?? null,
      razonSocial: nombre || contacto,
      contacto,
      celular: e.telefono || f.cliente.celular,
      email: texto(fi.mail),
      cuit: idFiscal,
      // Al cliente nuevo particular o de un consorcio, el domicilio es el de la obra.
      domicilioObra: !fi.partnerId && fi.tipoCliente !== "empresa",
    };
  } else {
    // Desde la tarjeta: lo de Tomás manda; se completa lo que no tenga.
    f.cliente = {
      ...f.cliente,
      contacto: f.cliente.contacto || contacto,
      celular: f.cliente.celular || e.telefono,
      email: f.cliente.email || texto(fi.mail),
      cuit: f.cliente.cuit || idFiscal,
    };
  }
  const origenCliente: OrigenCampo = deTarjeta ? "tomas" : "charla";
  if (f.cliente.razonSocial) marcar("razonSocial", origenCliente);
  if (f.cliente.contacto) marcar("contacto", origenCliente);
  if (f.cliente.celular) marcar("celular", "charla");
  if (f.cliente.email) marcar("email", "charla");
  if (f.cliente.cuit) marcar("cuit", "charla");

  // ── Obra ──
  if (!deTarjeta) f.obra = { direccion, enCaba, esquina: null };
  if (f.obra.direccion) marcar("direccion", deTarjeta ? "tomas" : "charla");
  const esquina = !!lote?.esquina && lote.caras.length > 1 && !f.obra.esquina;

  // ── Fechas (la oportunidad del CRM) ──
  const fecha = fi.inicio?.fecha ?? null;
  const duracion = duracionDeDias(fi.duracion?.dias ?? null);
  f.oportunidad = { fechaNecesidad: f.oportunidad?.fechaNecesidad || fecha, duracion: f.oportunidad?.duracion ?? duracion };
  if (fecha && f.oportunidad.fechaNecesidad === fecha) marcar("fechaNecesidad", "charla");
  if (duracion && f.oportunidad.duracion === duracion) marcar("duracion", "charla");

  // ── El trabajo ──
  let metrosAElegir: MetrosAElegir | null = null;
  let pedidoSimple = false;
  let avisoFachada: string | null = null;
  const alturaPorFoto = !!fi.fachada?.alturaDeLaFoto && fi.alturaBandeja === 6;
  if (deTarjeta) {
    // Los renglones y montos de la tarjeta, con la etiqueta «Tomás».
    if (tipo === "bandeja" && f.bandeja.metros) marcar("metros", "tomas");
    if (tipo === "bandeja") marcar("altura", "tomas");
    if (tipo === "bandeja") marcar("precioMl", f.bandeja.precioMl ? "tomas" : "tarifa");
    if (tipo === "desglosado" && f.desglose.filas.length) marcar("filas", "tomas");
  } else if (tipo === "bandeja") {
    const mt = metrosDeLaFicha(fi);
    metrosAElegir = mt.aElegir;
    const altura = fi.alturaBandeja && fi.alturaBandeja > 0 ? fi.alturaBandeja : 3;
    f.bandeja = { ...f.bandeja, metros: mt.metros, altura, precioMl: null, motivoPrecio: "" };
    marcar("metros", mt.origen);
    if (fi.alturaBandeja) marcar("altura", "charla");
    // El precio en blanco: el motor pone la tarifa de esa altura (decisión de la §2.4).
    marcar("precioMl", "tarifa");
    // Decisión 17: en una bandeja que no salió fácil, las jornadas quedan vacías («Falta»).
    f.jornadas = { armado: null, desarme: null };
  } else if (tipo === "fachada") {
    const caras = lote ? (lote.caras.length ? lote.caras : lote.frenteCatastro ? [lote.frenteCatastro] : []) : [];
    // Con esquina, las caras se eligen en «Obra» (no se suman solas). Los frentes quedan en el
    // borrador recién con la altura (el motor no calcula una fachada sin altura): mientras tanto,
    // el lote está en «Obra» con sus caras para usarlas.
    f.fachada = { ...f.fachada, frentes: esquina ? [] : caras.map(r2), altura: null };
    if (caras.length && !esquina) marcar("frentes", "catastro");
    if (!esquina && caras.length) avisoFachada = `El catastro da ${caras.map((c) => `${m(c)} m`).join(" + ")} de frente. Falta la altura (no se deduce de los pisos).`;
    f.jornadas = { armado: null, desarme: null };
  } else {
    // Desglosado: alquiler simple con los precios del motor, o las piezas sin precio. El alcance
    // de otro trabajo (una torre multidireccional, una plataforma) lo redacta la IA al leer la
    // charla: la tarea que anotó Tomás («Pintar fachadas») no es la estructura que se cotiza.
    if (e.alquiler?.lineas.length) {
      f.desglose = { trabajo: ESTRUCTURA_ALQUILER, filas: filasAlquiler(e.alquiler.lineas) };
      marcar("filas", "tarifa");
      f.plazoDias = 30;
    } else {
      const piezas = e.simple?.piezas.length ? e.simple.piezas : fi.alquiler?.piezas ?? [];
      pedidoSimple = piezas.length > 0;
      f.desglose = { trabajo: pedidoSimple ? ESTRUCTURA_ALQUILER : "", filas: filasSinPrecio(piezas) };
      if (pedidoSimple) marcar("filas", "falta");
      if (fi.alquiler?.dias && fi.alquiler.dias > 0) f.plazoDias = Math.round(fi.alquiler.dias);
    }
    // El alquiler simple y el pedido simple son sin montaje: sin esto aplicarFormulario lo deja en
    // «Obra » y pide jornadas de armado y desarme que no existen (frenaba el guardado).
    if (e.alquiler?.lineas.length || pedidoSimple) d0.contrato = "Alquiler Sin Montaje";
    if (f.desglose.trabajo) marcar("trabajo", "charla");
    f.jornadas = { armado: null, desarme: null };
  }
  // Para qué lo va a usar el cliente (JS, 15/12): va al alcance del PDF. Sale de la tarea que
  // anotó Tomás; si la IA lee la charla, lo reemplaza con su redacción mientras nadie lo toque.
  if (!deTarjeta || !texto(f.finalidad)) {
    f.finalidad = finalidadDeLaTarea(fi.tarea);
    if (f.finalidad) marcar("finalidad", "charla");
  }
  if (alturaPorFoto && tipo === "bandeja") {
    d0.decisiones = { ...d0.decisiones, altura: "Planta baja de doble altura (por la foto de la fachada): la altura final la define oficina técnica." };
  }

  // Lo que completó la IA en otro presupuesto no viaja: acá no hay IA.
  f.ia = {};
  const datos = aplicarFormulario(d0, f, ctx);

  const avisos = avisosDeLaFicha(fi, { esquina, pedidoSimple, alturaPorFoto });
  if (avisoFachada) avisos.push({ tono: "gris", titulo: "Fachada: falta la altura", detalle: avisoFachada });
  const conviene: string[] = [];
  // El CUIT o el DNI conviene pedirlos (no bloquea). En el alquiler simple el DNI se pide recién
  // cuando el cliente acepta.
  if (!f.cliente.cuit && !texto(fi.dni) && fi.trabajo !== "alquiler_simple") conviene.push("el CUIT o el DNI");
  if (!f.cliente.cuit && texto(fi.dni)) avisos.push({ tono: "gris", titulo: `DNI ${texto(fi.dni)}`, detalle: "Lo dio en la charla: va a la nota interna de la orden. El campo de arriba es para el CUIT." });

  const precarga: Precarga = {
    version: 1,
    charlaId: e.charlaId,
    desde: deTarjeta ? "tarjeta" : "ficha",
    tarjetaNumero: e.tarjeta?.numero ?? e.alquiler?.numero ?? e.simple?.numero ?? null,
    origenes: origenes.map((o) => ({ ...o, valor: valorDe(f, o.clave) })),
    avisos,
    metros: metrosAElegir,
    conviene,
    archivos: e.archivos ?? [],
    s0: null,
  };
  return { datos, precarga };
}

// ── Los archivos de la charla (decisión 19) ─────────────────────────────────────────────

/** Un renglón del hilo con un archivo (cli_hilo con adjunto.path). */
export type ArchivoHilo = { id: string; direccion: "entrante" | "saliente" | "evento"; tipo: string; path: string | null; mime: string | null; nombre: string | null; momento: string };

/** Los que se copian al presupuesto (la IA lee hasta 6 de éstos, los que tienen tilde). */
export const MAX_ARCHIVOS_CHARLA = 12;

const IMAGEN = /^image\/(jpe?g|png|webp|gif)$/;
const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "application/pdf": "pdf" };

export const esImagen = (mime: string | null | undefined) => !!mime && IMAGEN.test(mime);
export const extensionDe = (mime: string) => EXTENSION[mime] ?? "bin";

/**
 * Las fotos y los planos que se copian al presupuesto: la foto de la fachada que mandó Tomás
 * (`fachada-<parcela>.jpg`) primero y después lo último que mandó el cliente (fotos y PDF), hasta
 * MAX_ARCHIVOS_CHARLA. Los videos y los audios no (los audios ya llegan transcriptos).
 */
export function elegirArchivosCharla(filas: readonly ArchivoHilo[], smpFachada: string | null): ArchivoHilo[] {
  const conArchivo = filas.filter((x) => x.path && x.mime && x.tipo !== "sticker");
  const nombreFachada = smpFachada ? `fachada-${smpFachada.replace(/[^\w-]/g, "")}.jpg` : null;
  const porFecha = (a: ArchivoHilo, b: ArchivoHilo) => b.momento.localeCompare(a.momento);
  const fachada = conArchivo
    .filter((x) => x.direccion === "saliente" && esImagen(x.mime) && (nombreFachada ? x.nombre === nombreFachada : /^fachada-[\w-]+\.jpg$/.test(x.nombre ?? "")))
    .sort(porFecha)[0];
  const delCliente = conArchivo
    .filter((x) => x.direccion === "entrante" && (esImagen(x.mime) || x.mime === "application/pdf"))
    .sort(porFecha);
  return [...(fachada ? [fachada] : []), ...delCliente].slice(0, MAX_ARCHIVOS_CHARLA);
}

// ── La franja «Presupuesto» de la charla ────────────────────────────────────────────────

/** Un presupuesto del cotizador atado a la charla. */
export type PresupuestoDeCharla = {
  id: string;
  duenoId: string;
  duenoNombre: string;
  estado: "en_curso" | "en_odoo" | "enviado" | "descartado";
  venta: string | null;
  /** El neto (sin IVA) del motor. */
  neto: number | null;
  actualizado: string;
};

/** La tarjeta de Tomás que espera un OK. */
export type TarjetaDeCharla = { id: string; numero: number; monto: number | null; sinPrecio: boolean };

export type Franja =
  | { tipo: "sin_permiso" }
  /** `antes`: la propuesta anterior, si ésta es otra. `otroPedido`: Tomás juntó otro pedido después de la
   *  última propuesta (su tarea), para «Nueva cotización». */
  | { tipo: "presupuesto"; presupuesto: PresupuestoDeCharla; propio: boolean; antes?: string; otroPedido?: string }
  | { tipo: "tarjeta"; tarjeta: TarjetaDeCharla }
  | { tipo: "seguimiento"; venta: string; otroPedido?: string }
  | { tipo: "sin_cotizar"; faltan: string[] }
  /** Busca trabajo (17/12): no hay nada que cotizar; la entrevista queda en RRHH › Postulantes. */
  | { tipo: "postulante" };

/** Lo que falta en la ficha para cotizar («Faltan medida y CUIT · Cotizar igual»). */
export function faltanParaCotizar(f: FichaSofia): string[] {
  const out: string[] = [];
  const tipo = tipoDeLaFicha(f);
  if (tipo === "bandeja" && metrosDeLaFicha(f).metros === null) out.push("medida");
  if (tipo === "fachada" && !loteDeLaFicha(f) && !f.metrosCliente) out.push("medida");
  if (!texto(f.direccion)) out.push("dirección");
  if (!texto(f.cuit) && !texto(f.dni) && f.trabajo !== "alquiler_simple") out.push("CUIT");
  return out;
}

/**
 * Qué muestra la franja: el presupuesto atado más reciente (el que no se descartó); si no hay,
 * la tarjeta de Tomás que espera un OK; si no, la última propuesta que salió por la charla (un
 * seguimiento: «Editar el S0»); si no, «Todavía no se cotizó».
 */
export function franjaDeCharla(p: {
  puedeCotizar: boolean;
  yo: string;
  presupuestos: readonly PresupuestoDeCharla[];
  tarjeta: TarjetaDeCharla | null;
  ultimaPropuesta: string | null;
  ficha: FichaSofia;
  /** Cuándo salió la última propuesta: si Tomás empezó otro pedido después, la franja lo dice. */
  ultimaPropuestaAt?: string | null;
}): Franja {
  const vivo = [...p.presupuestos].filter((x) => x.estado !== "descartado").sort((a, b) => b.actualizado.localeCompare(a.actualizado))[0];
  // La propuesta de antes, si el de ahora es otro (JS, 29/12: dos cotizaciones en la charla).
  const antes = vivo && p.ultimaPropuesta && p.ultimaPropuesta !== vivo.venta ? p.ultimaPropuesta : null;
  // Tomás empezó otro pedido después de la última propuesta (empezar_otro_pedido) y nadie lo cotizó
  // después (una propuesta mandada por mail no deja rastro en la charla: la mira `vivo`).
  const desde = p.ficha.pedidoDesde;
  const otro = p.ultimaPropuesta && desde && (!p.ultimaPropuestaAt || desde > p.ultimaPropuestaAt) && (!vivo || vivo.actualizado < desde)
    ? { otroPedido: p.ficha.tarea || "otro pedido" } : {};
  // La tarjeta de Tomás que espera un OK va antes que una propuesta ya mandada: al mandar desde el
  // cotizador las pendientes se cierran, así que una pendiente es de después (del pedido nuevo).
  if (vivo && !(vivo.estado === "enviado" && p.tarjeta)) return { tipo: "presupuesto", presupuesto: vivo, propio: vivo.duenoId === p.yo, ...(antes ? { antes } : {}), ...(vivo.estado === "enviado" ? otro : {}) };
  if (p.tarjeta) return { tipo: "tarjeta", tarjeta: p.tarjeta };
  if (!p.puedeCotizar) return { tipo: "sin_permiso" };
  if (p.ultimaPropuesta) return { tipo: "seguimiento", venta: p.ultimaPropuesta, ...otro };
  if (p.ficha.postulante && !p.ficha.trabajo) return { tipo: "postulante" };
  return { tipo: "sin_cotizar", faltan: faltanParaCotizar(p.ficha) };
}

/** La última propuesta (S0) que salió por la charla, de los textos del hilo (plantillas y avisos). */
export function ultimaPropuestaDelHilo(filas: readonly { texto: string | null; nombre: string | null; momento: string }[]): string | null {
  return ultimaPropuestaConMomento(filas)?.s0 ?? null;
}

/** La última propuesta que salió por la charla y cuándo (para la «Nueva cotización»). */
export function ultimaPropuestaConMomento(filas: readonly { texto: string | null; nombre: string | null; momento: string }[]): { s0: string; momento: string } | null {
  const orden = [...filas].sort((a, b) => b.momento.localeCompare(a.momento));
  for (const f of orden) {
    // Un envío que falló («No salió la propuesta S0…», «No se mandó…») o la reapertura para
    // mandarla («Se reabrió para mandarle la propuesta S0…») no son una propuesta que salió.
    if (/^\s*(no\s|se reabri)/i.test(f.texto ?? "")) continue;
    const s0 = `${f.nombre ?? ""} ${f.texto ?? ""}`.match(/\bS\d{4,6}\b/)?.[0];
    if (s0) return { s0, momento: f.momento };
  }
  return null;
}
