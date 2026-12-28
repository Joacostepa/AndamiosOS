// La bandeja en cuatro vistas (rediseño de Comercial, etapa 4; propuesta §2.1, maqueta A a D):
// se ordena por quién tiene que mover, no por estado ni por etapa.
//   · «Te necesitan» (la de entrada; la meta es dejarla vacía): lo que espera a una persona, en
//     Urgente / Para aprobar / Para contestar y, al final en gris, «Tuyas, esperando al cliente»;
//   · «Con Tomás»: lo que atiende Tomás solo;
//   · «Seguimientos»: las propuestas que sigue Tomás (seguimiento/en-bandeja.ts);
//   · «Todo»: todo, con filtros por etapa (Nuevas · Cotizando · Propuesta enviada · En
//     seguimiento · Archivadas) y el alquiler simple como filtro aparte (decisión 4 de JS).
// Arriba, el selector «Mías / Todo el equipo / por persona» (decisión 1: vendedoras «Mías», socios
// «Todo el equipo»). Un seguimiento que Tomás resolvió solo queda en «Seguimientos → Contestaron»,
// no en «Te necesitan» (decisión 3): está con Tomás («bot»).
//
// Puro (sin base ni red), con tests (vistas-bandeja.test.ts): lo importa la pantalla.

import { ventana } from "./ventana.ts";
import { conTarjetaAtrasada, esAcuse, inicioCercano, momentoDeOrden, type CharlaListada, type TarjetaEnLista, type Tono } from "./vista.ts";

// ── Las vistas y el selector ────────────────────────────────────────────────────────────

export type Vista = "necesitan" | "tomas" | "seguimientos" | "todo";

/** `corto`: en el celular las cuatro no entran con el nombre entero (como en la maqueta). */
export const VISTAS: readonly { id: Vista; texto: string; corto: string }[] = [
  { id: "necesitan", texto: "Te necesitan", corto: "Necesitan" },
  { id: "tomas", texto: "Con Tomás", corto: "Tomás" },
  { id: "seguimientos", texto: "Seguimientos", corto: "Seguim." },
  { id: "todo", texto: "Todo", corto: "Todo" },
];

/** La vista de la dirección de la página (`?v=`): «Te necesitan» si no hay o no se entiende. */
export function leerVista(v: string | null | undefined): Vista {
  return VISTAS.some((x) => x.id === v) ? (v as Vista) : "necesitan";
}

/** «mias», «equipo» o una persona («p:<id>»). */
export type Quien = "mias" | "equipo" | `p:${string}`;
export type Persona = { id: string; nombre: string };

/** El selector como viene de afuera (la URL, el servidor); null si no se entiende. */
export function leerQuien(q: string | null | undefined): Quien | null {
  if (q === "mias" || q === "equipo") return q;
  return q && /^p:[0-9a-f-]{8,}$/i.test(q) ? (q as Quien) : null;
}

/** El nombre de pila, sin tildes ni mayúsculas: las parejas se guardan así («Rocío»). */
const pila = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";

/**
 * De quién es la pareja de la charla, para quien la mira (JS, 28/12: «si entro tengo que darme
 * cuenta de que ya le pertenece a otros»). «mia»: estoy en la pareja (vendedora o técnico);
 * «otra»: es de otra pareja; null: no tiene pareja o no sé mi nombre.
 */
export function duenoPareja(pareja: CharlaListada["pareja"], miNombre: string): "mia" | "otra" | null {
  const nombres = [pareja?.asistente, pareja?.tecnico].filter((n): n is string => !!n?.trim());
  const yo = pila(miNombre);
  if (!nombres.length || !yo) return null;
  return nombres.some((n) => pila(n) === yo) ? "mia" : "otra";
}

/** La charla es de esa persona: la tomó, o es de su pareja (vendedora o técnico). */
function deLaPersona(c: Pick<CharlaListada, "asistente" | "pareja">, p: Persona): boolean {
  if (c.asistente?.id === p.id) return true;
  const yo = pila(p.nombre);
  return !!yo && [c.pareja?.asistente, c.pareja?.tecnico].some((n) => !!n && pila(n) === yo);
}

/**
 * Si la charla entra con el selector. «Mías»: lo de tu pareja, lo que tomaste vos y lo que todavía
 * no tiene dueño (nadie la tomó y no tiene pareja). «Todo el equipo»: todo. Una persona: lo que
 * tomó y lo de su pareja.
 */
export function esDe(c: Pick<CharlaListada, "asistente" | "pareja">, quien: Quien, yo: Persona, personas: readonly Persona[] = []): boolean {
  if (quien === "equipo") return true;
  if (quien === "mias") return deLaPersona(c, yo) || (!c.asistente && !c.pareja?.asistente && !c.pareja?.tecnico);
  const id = quien.slice(2);
  const p = id === yo.id ? yo : personas.find((x) => x.id === id);
  return !!p && deLaPersona(c, p);
}

/**
 * Las charlas de la lista con su seguimiento (las archivadas que sólo vienen en `seguimientos`
 * también), y cuáles están en «Seguimientos». La usan la lista y el número del título de la
 * pestaña: así cuentan lo mismo (revisión de la etapa 4).
 */
export function unirSeguimientos<T extends CharlaListada>(charlas: readonly T[], seguimientos: readonly T[], enPestana: (c: T) => boolean): { todas: T[]; enSeguimiento: Set<string> } {
  const m = new Map(charlas.map((c) => [c.id, c]));
  for (const s of seguimientos) {
    const c = m.get(s.id);
    m.set(s.id, c ? { ...c, seguimiento: s.seguimiento } : s);
  }
  return { todas: [...m.values()], enSeguimiento: new Set(seguimientos.filter(enPestana).map((c) => c.id)) };
}

// ── «Te necesitan» ─────────────────────────────────────────────────────────────────────

const DIA = 86_400_000;
/**
 * Una archivada sin contestar entra en «Para contestar» si el cliente escribió en estos días. Más
 * atrás, ya no se le puede escribir libre (la ventana de 24 h) y la lista se llenaría de charlas
 * viejas que terminaron con un «nos vemos».
 */
export const DIAS_ARCHIVADA_SIN_CONTESTAR = 7;

type ParaNecesitan = Pick<CharlaListada, "id" | "estado" | "ultimoEntranteAt" | "ultimoMensajeAt" | "ultimoResumen" | "okDesde" | "cerradaAt">;

/**
 * El cliente escribió último: nada nuestro (Tomás, una persona, un texto fijo) salió después. La
 * plantilla de seguimiento no mueve el último mensaje (etapa 1b): por eso las de «Seguimientos»
 * se miran aparte.
 */
export function clienteEscribioUltimo(c: Pick<CharlaListada, "ultimoEntranteAt" | "ultimoMensajeAt">): boolean {
  if (!c.ultimoEntranteAt) return false;
  const e = Date.parse(c.ultimoEntranteAt);
  const m = Date.parse(c.ultimoMensajeAt ?? c.ultimoEntranteAt);
  return Number.isFinite(e) && (!Number.isFinite(m) || e >= m);
}

/** Lo último del cliente no pide respuesta: un «ok», un «gracias», una reacción o un sticker. */
function esSoloAcuse(resumen: string | null): boolean {
  const t = (resumen ?? "").trim();
  return esAcuse(t) || /^(Reaccionó con|Sacó su reacción|Sticker$)/.test(t);
}

/**
 * «Le debemos respuesta» (§2.1): el cliente escribió último, no fue un simple «ok» o «gracias», y
 * no la atiende Tomás. Incluye las archivadas sin responder (de los últimos días), salvo que una
 * persona la haya archivado después de leer lo último del cliente: archivar es decidir que no hace
 * falta contestar (JS, 10/12). Las de «Seguimientos» no: la plantilla salió después aunque no
 * figure como último mensaje.
 */
export function leDebemosRespuesta(c: ParaNecesitan, ahora: number = Date.now(), enSeguimiento: ReadonlySet<string> = new Set()): boolean {
  if (c.estado === "bot" || enSeguimiento.has(c.id)) return false;
  if (!clienteEscribioUltimo(c) || esSoloAcuse(c.ultimoResumen)) return false;
  if (c.estado === "cerrada") {
    if (ahora - Date.parse(c.ultimoEntranteAt!) > DIAS_ARCHIVADA_SIN_CONTESTAR * DIA) return false;
    if (c.cerradaAt && Date.parse(c.cerradaAt) >= Date.parse(c.ultimoEntranteAt!)) return false;
  }
  return true;
}

/**
 * La charla espera a una persona: una tarjeta pendiente (la tenga quien la tenga), Tomás la pasó y
 * nadie la tomó, espera un OK, o le debemos respuesta.
 */
export function necesita(c: ParaNecesitan, ahora: number = Date.now(), enSeguimiento: ReadonlySet<string> = new Set()): boolean {
  if (c.okDesde && c.estado !== "cerrada") return true;
  if (c.estado === "derivada" || c.estado === "espera_ok") return true;
  return leDebemosRespuesta(c, ahora, enSeguimiento);
}

export type GrupoNecesitan = "urgente" | "aprobar" | "contestar";

/** Los motivos de derivación que no pueden esperar (MOTIVOS_DERIVACION). */
const MOTIVOS_URGENTES = /Urgente|Quiere avanzar|Otra oferta/;

/**
 * Urgente, sin importar el tipo (§2.1): tarjeta atrasada, «quiere avanzar» o un desprendimiento,
 * gama alta, arrancan esta semana, o la ventana de 24 h con menos de 2 h.
 */
export function esUrgente(c: Pick<CharlaListada, "estado" | "okDesde" | "segmento" | "motivo" | "inicio" | "ultimoEntranteAt">, ahora: number = Date.now()): boolean {
  if (conTarjetaAtrasada(c, ahora)) return true;
  if (c.segmento === "gama_alta" || MOTIVOS_URGENTES.test(c.motivo ?? "")) return true;
  if (inicioCercano(c.inicio, ahora) === "esta_semana") return true;
  return ventana(c.ultimoEntranteAt, ahora).porVencer;
}

/** En qué grupo de «Te necesitan» va una charla que necesita a alguien. */
export function grupoNecesitan(c: CharlaListada, ahora: number = Date.now()): GrupoNecesitan {
  if (esUrgente(c, ahora)) return "urgente";
  return c.okDesde ? "aprobar" : "contestar";
}

/** Desde cuándo espera: la tarjeta más vieja si hay; si no, lo último del cliente. */
export function esperaDesde(c: Pick<CharlaListada, "okDesde" | "ultimoEntranteAt" | "ultimoMensajeAt" | "createdAt">): string {
  return c.okDesde ?? c.ultimoEntranteAt ?? c.ultimoMensajeAt ?? c.createdAt;
}

const t = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);

type Opciones = { quien: Quien; yo: Persona; personas?: readonly Persona[]; enSeguimiento?: ReadonlySet<string>; ahora?: number };

/**
 * «Te necesitan»: Urgente (las atrasadas primero), Para aprobar y Para contestar, cada uno con la
 * que espera hace más tiempo primero. Al final, en gris, «Tuyas, esperando al cliente»: las que
 * tomaste y contestaste (lo más reciente arriba). Cuando el cliente escribe, suben solas.
 */
export function armarNecesitan<T extends CharlaListada>(charlas: readonly T[], o: Opciones) {
  const ahora = o.ahora ?? Date.now();
  const seg = o.enSeguimiento ?? new Set<string>();
  const elegidas = charlas.filter((c) => esDe(c, o.quien, o.yo, o.personas) && necesita(c, ahora, seg));
  const orden = (a: T, b: T) =>
    Number(conTarjetaAtrasada(b, ahora)) - Number(conTarjetaAtrasada(a, ahora)) || t(esperaDesde(a)) - t(esperaDesde(b));
  const de = (g: GrupoNecesitan) => elegidas.filter((c) => grupoNecesitan(c, ahora) === g).sort(orden);
  const veoLasMias = o.quien !== "equipo" ? o.quien === "mias" || o.quien === `p:${o.yo.id}` : true;
  const esperandoCliente = veoLasMias
    ? charlas.filter((c) => c.estado === "humano" && c.asistente?.id === o.yo.id && !necesita(c, ahora, seg)).sort((a, b) => t(momentoDeOrden(b)) - t(momentoDeOrden(a)))
    : [];
  return { urgente: de("urgente"), aprobar: de("aprobar"), contestar: de("contestar"), esperandoCliente };
}

/** Cuántas te necesitan (el número de la vista y del título de la pestaña). */
export function cuantasNecesitan(charlas: readonly CharlaListada[], o: Opciones): number {
  const ahora = o.ahora ?? Date.now();
  const seg = o.enSeguimiento ?? new Set<string>();
  return charlas.filter((c) => esDe(c, o.quien, o.yo, o.personas) && necesita(c, ahora, seg)).length;
}

// ── «Con Tomás» ────────────────────────────────────────────────────────────────────────

/**
 * Lo que Tomás atiende solo: consultas nuevas, mails y formularios, charlas juntando datos y
 * alquileres aprobados esperando que el cliente acepte. Sin las de «Seguimientos» ni las que
 * tienen una tarjeta. Lo más nuevo primero.
 */
export function armarConTomas<T extends CharlaListada>(charlas: readonly T[], o: Opciones): T[] {
  const ahora = o.ahora ?? Date.now();
  const seg = o.enSeguimiento ?? new Set<string>();
  return charlas
    // Los postulantes no son ventas: su entrevista está en RRHH › Postulantes (JS, 17/12).
    .filter((c) => c.estado === "bot" && !c.postulante && !seg.has(c.id) && !necesita(c, ahora, seg) && esDe(c, o.quien, o.yo, o.personas))
    .sort((a, b) => t(b.ultimoMensajeAt ?? b.createdAt) - t(a.ultimoMensajeAt ?? a.createdAt));
}

// ── «Todo» ─────────────────────────────────────────────────────────────────────────────

export type Etapa = "nueva" | "cotizando" | "enviada" | "seguimiento" | "archivada";
export type FiltroTodo = Etapa | "alquiler";

export const ETAPAS: readonly { id: Etapa; texto: string; plural: string }[] = [
  { id: "nueva", texto: "Nueva", plural: "Nuevas" },
  { id: "cotizando", texto: "Cotizando", plural: "Cotizando" },
  { id: "enviada", texto: "Propuesta enviada", plural: "Propuesta enviada" },
  { id: "seguimiento", texto: "En seguimiento", plural: "En seguimiento" },
  { id: "archivada", texto: "Archivada", plural: "Archivadas" },
];

/**
 * La etapa de la charla, con lo que se sabe sin Odoo («Ganadas» llega con el vínculo a Odoo, etapa
 * 6): archivada; en seguimiento si está en «Seguimientos»; cotizando si espera un OK o la tiene
 * (o la espera) una persona; propuesta enviada si salió una; nueva, lo demás (Tomás juntando datos).
 */
export function etapaDe(c: Pick<CharlaListada, "id" | "estado" | "okDesde" | "propuesta">, enSeguimiento: ReadonlySet<string> = new Set()): Etapa {
  if (enSeguimiento.has(c.id)) return "seguimiento";
  if (c.estado === "cerrada") return "archivada";
  if (c.okDesde) return "cotizando";
  if (c.propuesta) return "enviada";
  if (c.estado !== "bot") return "cotizando";
  return "nueva";
}

/** Alquiler simple (decisión 4: pastilla y filtro, sin vista aparte): lo anotó Tomás o es su tarjeta. */
export function esAlquilerSimple(c: Pick<CharlaListada, "trabajo" | "tarjeta">): boolean {
  return c.trabajo === "alquiler_simple" || c.tarjeta?.carril === "simple";
}

/** «Todo» con el selector y el filtro (etapa o alquiler simple). Lo más reciente primero. */
export function armarTodo<T extends CharlaListada>(charlas: readonly T[], o: Opciones & { filtro?: FiltroTodo | null }): T[] {
  const seg = o.enSeguimiento ?? new Set<string>();
  return charlas
    .filter((c) => esDe(c, o.quien, o.yo, o.personas))
    .filter((c) => !o.filtro || (o.filtro === "alquiler" ? esAlquilerSimple(c) : etapaDe(c, seg) === o.filtro))
    .sort((a, b) => t(momentoDeOrden(b)) - t(momentoDeOrden(a)));
}

/** El número de cada filtro de «Todo». */
export function cuentasTodo(charlas: readonly CharlaListada[], o: Opciones): Record<FiltroTodo, number> {
  const seg = o.enSeguimiento ?? new Set<string>();
  const n: Record<FiltroTodo, number> = { nueva: 0, cotizando: 0, enviada: 0, seguimiento: 0, archivada: 0, alquiler: 0 };
  for (const c of charlas) {
    if (!esDe(c, o.quien, o.yo, o.personas)) continue;
    n[etapaDe(c, seg)]++;
    if (esAlquilerSimple(c)) n.alquiler++;
  }
  return n;
}

// ── La fila de «Te necesitan» ────────────────────────────────────────────────────────────

export type PastillaFila = { texto: string; tono: Tono | "suave" | "gama"; icono?: "reloj" | "alarma" | "gema" | "calendario"; fuerte?: boolean };

/** «12 min», «3 h», «2 días». */
export function duracionCorta(ms: number): string {
  const min = Math.max(1, Math.floor(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 día" : `${d} días`;
}

/**
 * Como mucho tres pastillas (§2.1): de quién es («Tuya», «Sin tomar», «La tiene Sandra»), el reloj
 * «espera hace 3 h» (gris; ámbar desde 4 h; rojo desde 24 h) y una más: «Atrasada», gama alta,
 * arranca pronto, archivada, alquiler simple o la ventana de 24 h, en ese orden.
 */
export function pastillasNecesitan(c: CharlaListada, yo: string, ahora: number = Date.now()): PastillaFila[] {
  const duenio: PastillaFila = c.estado === "humano" && c.asistente
    ? { texto: c.asistente.id === yo ? "Tuya" : `La tiene ${c.asistente.nombre}`, tono: "coral" }
    : c.estado === "bot"
      ? { texto: "Con Tomás", tono: "gris" }
      : { texto: "Sin tomar", tono: "ambar" };
  const espera = Math.max(0, ahora - t(esperaDesde(c)));
  const reloj: PastillaFila = { texto: `espera hace ${duracionCorta(espera)}`, tono: espera >= DIA ? "rojo" : espera >= 4 * 3_600_000 ? "ambar" : "gris", icono: "reloj" };
  return [duenio, reloj, terceraPastilla(c, ahora)].filter((p): p is PastillaFila => !!p).slice(0, 3);
}

function terceraPastilla(c: CharlaListada, ahora: number): PastillaFila | null {
  if (conTarjetaAtrasada(c, ahora)) return { texto: "Atrasada", tono: "rojo", icono: "alarma", fuerte: true };
  if (c.segmento === "gama_alta") return { texto: "Gama alta", tono: "gama", icono: "gema", fuerte: true };
  if (inicioCercano(c.inicio, ahora) === "esta_semana") return { texto: "Arranca pronto", tono: "rojo", icono: "calendario", fuerte: true };
  if (c.estado === "cerrada") return { texto: "Archivada", tono: "gris" };
  if (esAlquilerSimple(c)) return { texto: "Alquiler simple", tono: "suave" };
  const v = ventana(c.ultimoEntranteAt, ahora);
  if (v.sinMensajes) return null;
  if (!v.abierta) return { texto: "24 h vencida", tono: "suave" };
  return { texto: `quedan ${duracionCorta(v.restanteMs)}`, tono: v.porVencer ? "ambar" : "suave" };
}

/** «Cotización», «Alquiler simple», «Técnico»… */
export function tipoTarjeta(x: Pick<TarjetaEnLista, "tipo" | "carril">): string {
  if (x.tipo === "tecnico") return "Técnico";
  if (x.tipo === "texto_bloqueado") return "Texto bloqueado";
  if (x.tipo === "traspaso") return "Pase a una persona";
  return x.carril === "simple" ? "Alquiler simple" : "Cotización";
}

/** La segunda línea de la fila: la tarjeta, por qué la pasó Tomás o lo que preguntó el cliente. */
export function lineaNecesitan(c: CharlaListada, ahora: number = Date.now()): string {
  const x = c.tarjeta;
  if (x && c.okDesde) {
    const mas = x.cuantas > 1 ? ` (y ${x.cuantas - 1} más)` : "";
    return `${tipoTarjeta(x)} #${x.numero}${x.resumen ? ` · ${x.resumen}` : ""}${mas}`;
  }
  const cita = c.ultimoResumen ? `«${c.ultimoResumen}»` : null;
  if (c.estado === "derivada") return [c.motivo ? `Sin tomar · ${c.motivo}` : "Tomás la pasó a una persona", cita].filter(Boolean).join(" · ");
  if (c.estado === "cerrada") return `Sin contestar${cita ? `: ${cita}` : ""} · archivada`;
  if (c.estado === "espera_ok") return c.motivo ? `Espera tu OK · ${c.motivo}` : "Espera tu OK";
  if (leDebemosRespuesta(c, ahora)) return cita ?? "Escribió y nadie le contestó";
  return c.ultimoResumen ?? "—";
}

/** El monto de la tarjeta, si tiene: va a la derecha de la fila. «sin precio» si es un pedido sin precio. */
export function montoDeFila(c: Pick<CharlaListada, "tarjeta" | "okDesde">): number | "sin_precio" | null {
  const x = c.tarjeta;
  if (!x || !c.okDesde || x.tipo !== "precio") return null;
  return x.monto && x.monto > 0 ? x.monto : "sin_precio";
}
