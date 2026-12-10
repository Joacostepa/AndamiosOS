// La IA lee la charla sola al abrir el cotizador desde la charla (rediseño de Comercial, etapa 6;
// decisiones 14 y 19 de JS, 10/12). docs/comercial/rediseno/propuesta.md §2.4, paso 3.
//
//   · la precarga directa (desde-charla.ts) ya puso lo que juntó Tomás: la IA SÓLO PROPONE lo que
//     falta. Llena lo vacío marcado como propuesto (se acepta con un clic) y lo que choca con lo
//     cargado va a «La IA propone cambiar» (Aplicar o Descartar): nunca pisa lo de la ficha;
//   · lee los mensajes del cliente (los de Tomás van marcados aparte, sólo para entender un «sí»)
//     y las fotos con tilde en la tira: la fachada de Tomás primero, hasta 6 (decisión 19);
//   · nunca pone precios, jornadas ni el render: eso lo decide una persona;
//   · «Traer lo nuevo»: lo que el cliente dijo después de la lectura entra todo como propuesta.
//
// Puro (sin base ni red): lo usan la ruta (charla.ts) y la pantalla. Tests en leer-charla.test.ts.

import type { CampoIA, PropuestaIA } from "./interpretar.ts";
import { recortarPegado, TOPE_PEGADO } from "./pegado.ts";

/** El tope de fotos y planos que lee la IA de una vez (el de interpretar). */
export const MAX_PARA_IA = 6;

// ── Lo que queda guardado con el presupuesto (precarga.ia) ──────────────────────────────

export type LecturaCharla = {
  /** Cuándo leyó por última vez. */
  at: string;
  /** El momento del último mensaje del cliente que leyó: lo de después es «lo nuevo». */
  hasta: string | null;
  /** Cuántos mensajes del cliente y cuántas fotos o planos leyó (para el renglón «Leyó…»). */
  mensajes: number;
  archivos: number;
  /** Lo que propuso, ya filtrado (sin precios ni jornadas). Se suma lo de «Traer lo nuevo». */
  propuesta: PropuestaIA;
  /** Lo que ya se aplicó o se descartó (claveDeCampo / claveDeFila): no se vuelve a proponer. */
  resueltos: string[];
};

// ── Lo que se le pasa a la IA ───────────────────────────────────────────────────────────

/** Un renglón del hilo de la charla (cli_hilo), lo justo para leerlo. */
export type RenglonHilo = {
  id: string;
  direccion: "entrante" | "saliente" | "evento";
  autor: string | null;
  tipo: string;
  texto: string | null;
  transcripcion: string | null;
  /** Del adjunto: el asunto de un mail y el nombre del archivo. */
  asunto?: string | null;
  archivo?: string | null;
  momento: string;
};

const NO_DICE = new Set(["reaction", "sticker"]);

/** «09/12 18:20», en Buenos Aires. */
export function horaCorta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // «2026-12-09 18:20:00»: sv-SE da siempre los dos dígitos.
  const m = d.toLocaleString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).match(/^\d{4}-(\d{2})-(\d{2}) (\d{2}):(\d{2})/);
  return m ? `${m[2]}/${m[1]} ${m[3]}:${m[4]}` : "";
}

/** Lo que dice un renglón: el texto, la transcripción del audio, el asunto del mail o qué mandó. */
function dicho(r: RenglonHilo): string {
  const t = r.texto?.trim() || r.transcripcion?.trim() || "";
  const asunto = r.asunto?.trim();
  if (t) return asunto && r.tipo === "email" ? `(mail «${asunto}») ${t}` : t;
  if (asunto) return `(mail «${asunto}»)`;
  switch (r.tipo) {
    case "image": return `(mandó una foto${r.archivo ? `: ${r.archivo}` : ""})`;
    case "document": return `(mandó un archivo${r.archivo ? `: ${r.archivo}` : ""})`;
    case "audio": return "(mandó un audio sin transcribir)";
    case "video": return "(mandó un video: miralo en la charla)";
    case "location": return "(mandó una ubicación)";
    default: return r.archivo ? `(mandó ${r.archivo})` : "";
  }
}

/** Quién habla: el cliente, Tomás o alguien del equipo. Los avisos del sistema no van. */
function quien(r: RenglonHilo): "CLIENTE" | "TOMÁS" | "VENDEDOR" | null {
  if (r.direccion === "evento") return null;
  if (r.direccion === "entrante") return "CLIENTE";
  if (r.autor === "persona") return "VENDEDOR";
  if (r.autor === "ia" || r.autor === "plantilla") return "TOMÁS";
  return null;
}

/**
 * La charla como texto para la IA, de la más vieja a la más nueva: cada renglón con la hora y
 * quién habla («CLIENTE», «TOMÁS» o «VENDEDOR»), así la IA saca los datos sólo de lo que dijo el
 * cliente. `desde`: sólo lo de después (para «Traer lo nuevo»). Una charla larga se recorta como
 * lo pegado (el principio y, sobre todo, el final).
 */
export function charlaParaIa(filas: readonly RenglonHilo[], desde: string | null = null, tope = TOPE_PEGADO): { texto: string; mensajes: number; hasta: string | null; recortado: boolean } {
  const orden = [...filas].sort((a, b) => a.momento.localeCompare(b.momento));
  const lineas: string[] = [];
  let mensajes = 0;
  let hasta: string | null = null;
  for (const r of orden) {
    if (desde && r.momento <= desde) continue;
    // Todo lo que mandó el cliente queda leído, aunque no diga nada (un contacto, un tipo que no
    // se muestra): si no, «1 mensaje nuevo · Traer» no se iba nunca.
    if (r.direccion === "entrante" && (!hasta || r.momento > hasta)) hasta = r.momento;
    if (NO_DICE.has(r.tipo)) continue;
    const q = quien(r);
    const t = dicho(r);
    if (!q || !t) continue;
    lineas.push(`[${horaCorta(r.momento)}] ${q}: ${t.replace(/\s*\n\s*/g, " / ")}`);
    if (q === "CLIENTE") mensajes++;
  }
  const r = recortarPegado(lineas.join("\n"), tope);
  return { texto: r.texto, mensajes, hasta, recortado: r.recortado };
}

/** Lo que el cliente dijo o mandó después de la última lectura: «2 mensajes nuevos de Marcela». */
export function nuevosDesde(filas: readonly Pick<RenglonHilo, "direccion" | "tipo" | "momento" | "archivo">[], hasta: string | null): { mensajes: number; archivos: number } {
  let mensajes = 0;
  let archivos = 0;
  for (const r of filas) {
    if (r.direccion !== "entrante" || NO_DICE.has(r.tipo)) continue;
    if (hasta && r.momento <= hasta) continue;
    if (r.tipo === "image" || r.tipo === "document") archivos++;
    else mensajes++;
  }
  return { mensajes, archivos };
}

/** «2 mensajes y 1 foto nuevos de Marcela». null si no hay nada nuevo. */
export function textoNuevos(n: { mensajes: number; archivos: number }, nombre: string): string | null {
  if (!n.mensajes && !n.archivos) return null;
  const partes = [
    n.mensajes ? `${n.mensajes} mensaje${n.mensajes === 1 ? "" : "s"}` : null,
    n.archivos ? `${n.archivos} archivo${n.archivos === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  const total = n.mensajes + n.archivos;
  return `${partes.join(" y ")} nuevo${total === 1 ? "" : "s"} de ${nombre}`;
}

// ── Lo que se acepta de la IA ───────────────────────────────────────────────────────────

/** Lo que la IA no pone nunca desde la charla: los precios, las jornadas y el render los decide una persona. */
export const NUNCA_DE_LA_CHARLA: ReadonlySet<CampoIA> = new Set<CampoIA>(["precioMl", "precioM2", "jornadasArmado", "jornadasDesarme", "render"]);

/** La propuesta sin precios, jornadas, render ni S0, y los renglones sin monto. */
export function filtrarParaCharla(p: PropuestaIA): PropuestaIA {
  return {
    tipo: p.tipo,
    s0: null,
    campos: p.campos.filter((c) => !NUNCA_DE_LA_CHARLA.has(c.campo)),
    filas: p.filas.map((f) => ({ ...f, monto: null, reemplaza: null })),
    nota: p.nota,
  };
}

/**
 * Los renglones sueltos sólo existen en el desglosado: en una bandeja o una fachada «Aplicar» no
 * mostraba nada (el renglón quedaba escondido). Ahí van a la nota («Además: …»), para el vendedor.
 */
export function ajustarAlTipo(p: PropuestaIA, tipo: string): PropuestaIA {
  if (!p.filas.length || tipo === "desglosado" || p.tipo === "desglosado") return p;
  const pide = `Pidió además: ${p.filas.map((f) => f.concepto.trim()).filter(Boolean).join(", ")}.`;
  return { ...p, filas: [], nota: p.nota ? `${p.nota} ${pide}` : pide };
}

/**
 * Suma lo de «Traer lo nuevo» a lo que ya se había leído: un campo nuevo reemplaza al anterior
 * del mismo nombre; los renglones se suman sin repetir.
 */
export function sumarPropuestas(antes: PropuestaIA, nueva: PropuestaIA): PropuestaIA {
  const campos = new Map(antes.campos.map((c) => [c.campo, c]));
  for (const c of nueva.campos) campos.set(c.campo, c);
  const conceptos = new Set(antes.filas.map((f) => f.concepto.trim().toLowerCase()));
  const filas = [...antes.filas, ...nueva.filas.filter((f) => !conceptos.has(f.concepto.trim().toLowerCase()))];
  return { tipo: nueva.tipo ?? antes.tipo, s0: null, campos: [...campos.values()], filas, nota: nueva.nota ?? antes.nota };
}

/** De qué es un cambio propuesto: el campo («campo:metros»), el tipo, o el renglón (su clave entera). */
function deQueEs(clave: string): string {
  if (clave.startsWith("tipo:")) return "tipo";
  if (clave.startsWith("campo:")) return clave.split("=")[0];
  return clave;
}

/**
 * Suma los cambios de una lectura nueva a los que están a la vista: lo nuevo para un campo
 * reemplaza lo propuesto antes para ese mismo campo («al final 9» después de «son 10»). Si no,
 * quedaban los dos y «Aplicar todo» aplicaba el último de la lista, que podía ser el viejo.
 */
export function sumarCambios<T extends { clave: string }>(antes: readonly T[], nuevos: readonly T[]): T[] {
  const tapados = new Set(nuevos.map((c) => deQueEs(c.clave)));
  return [...antes.filter((c) => !tapados.has(deQueEs(c.clave))), ...nuevos];
}

// ── La tira «De la charla»: qué fotos lee la IA (decisión 19) ───────────────────────────

const PARA_IA = /^(image\/(jpe?g|png|webp|gif)|application\/pdf)$/;

/** Si la IA puede leer ese archivo (fotos y PDF). */
export const legiblePorIa = (mime: string) => PARA_IA.test(mime);

/** Si el PDF de la propuesta acepta esa imagen (JPG o PNG). */
export const sirveParaPdf = (mime: string) => /^image\/(jpe?g|png)$/.test(mime);

/** Las que van con tilde al abrir: la fachada de Tomás primero y después las últimas, hasta 6. */
export function paraIaPorDefecto(archivos: readonly { path: string; mime: string; fachada: boolean }[]): string[] {
  const legibles = archivos.filter((a) => legiblePorIa(a.mime));
  return [...legibles.filter((a) => a.fachada), ...legibles.filter((a) => !a.fachada)].slice(0, MAX_PARA_IA).map((a) => a.path);
}

/** Poner o sacar el tilde de un archivo. Con 6 ya elegidos no se suma otro (hay que sacar uno). */
export function alternarParaIa(elegidos: readonly string[], path: string, si: boolean): string[] {
  if (!si) return elegidos.filter((x) => x !== path);
  if (elegidos.includes(path) || elegidos.length >= MAX_PARA_IA) return [...elegidos];
  return [...elegidos, path];
}

// ── El renglón de arriba ────────────────────────────────────────────────────────────────

/** «Leyó la charla y 3 fotos: completó 1 dato y no pisó nada» (con lo que propone cambiar). */
export function textoLectura(l: { archivos: number; completados: number; cambios: number }): string {
  const que = l.archivos ? `la charla y ${l.archivos} foto${l.archivos === 1 ? "" : "s"}` : "la charla";
  const hizo = l.completados
    ? `propone ${l.completados} dato${l.completados === 1 ? "" : "s"} que faltaba${l.completados === 1 ? "" : "n"}`
    : "no encontró datos que falten";
  const cambios = l.cambios ? ` y ${l.cambios} cambio${l.cambios === 1 ? "" : "s"} para revisar` : "";
  return `Leyó ${que}: ${hizo}${cambios}. No pisó nada de lo que juntó Tomás.`;
}

/** «Leyó lo nuevo de la charla: 1 cambio para revisar». */
export function textoTraido(cambios: number): string {
  return cambios
    ? `Leyó lo nuevo de la charla: ${cambios} cambio${cambios === 1 ? "" : "s"} para revisar.`
    : "Leyó lo nuevo de la charla: nada cambia el presupuesto.";
}

/**
 * Si la IA lee la charla sola al abrir (decisión 14): sí desde la ficha o la tarjeta de Tomás; no
 * al editar un S0 ni en el alquiler simple o el pedido simple, que ya vienen con sus renglones
 * (los precios de la tarifa o «el precio lo ponés vos»: no hay nada que la IA complete).
 */
export function leeSola(p: { desde: "ficha" | "tarjeta" | "s0"; origenes: readonly { clave: string; origen: string }[] }): boolean {
  if (p.desde === "s0") return false;
  return !p.origenes.some((o) => o.clave === "filas" && (o.origen === "tarifa" || o.origen === "falta"));
}

/** Si dos listas de fotos son las mismas (sin importar el orden). */
export const mismasFotos = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
