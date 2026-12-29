// Un mundo de mentira para probar a Sofía sin base, sin Meta y sin catastro: la charla, el hilo,
// la historia, lo pendiente y lo que «salió por WhatsApp», todo en memoria. Lo usan los tests
// (turno.test.ts, con un Claude simulado) y scripts/test-agente-clientes.mts (con el modelo de
// verdad). No es un test: no lo corre `npm test`.

import type Anthropic from "@anthropic-ai/sdk";
import type { Lote } from "../catastro/caba.ts";
import { TARIFAS_AGO26 } from "../cotizador/prueba-tarifas.ts";
import type { ConfigSofia } from "./config.ts";
import { HORARIO_POR_DEFECTO } from "./horario.ts";
import { asignarPareja, PAREJAS_15_10 } from "./asignacion.ts";
import type { ContextoFacil } from "./facil.ts";
import { fichaSofiaVacia, type FichaSofia, type PresupuestoAlquiler, type ResultadoFleteAlquiler, type ServiciosSofia } from "./herramientas.ts";
import type { ParametrosAlquiler } from "./alquiler-simple.ts";
import type { HallazgoSalida } from "./filtro-salida.ts";
import type { CharlaSofia, DepsSofia, FilaHistoria, ItemNuevo, NuevaFila, RepoSofia } from "./turno.ts";
import type { EstadoCharla } from "./vista.ts";

export const CONFIG_PRUEBA: ConfigSofia = {
  activa: true,
  modelo: "claude-opus-5-5",
  esfuerzo: "low",
  topeTelefonoUsd: 1,
  topeGlobalUsd: 15,
  horario: HORARIO_POR_DEFECTO,
  telefonoGuardia: "11 0000-0000", datosEmpresa: null, guiaTrabajos: null, saludoVoz: false, alquilerSaleSolo: false,
};

export function lotePrueba(direccion: string, cambios: Partial<Lote> = {}): Lote {
  return {
    fuente: "catastro", direccionConsultada: direccion, smp: "045-123-007", direccionOficial: direccion.toUpperCase(),
    frenteCatastro: 12.4, caras: [12.4], tramosCortos: [], esquina: false, calles: [], fondo: 30, superficie: 372, pisos: 2,
    nota: null, consultado: "2026-10-15T12:00:00Z", ...cambios,
  };
}

/** Los precios del alquiler simple de la propuesta (§5), como los deja la migración 20261112000001. */
export const PARAMETROS_ALQUILER_PRUEBA: ParametrosAlquiler = {
  precioPieza: 18_000, ruedasJuego: 36_000, tornillonesJuego: 36_000, minimoOperativo: 500_000, maxModulos: 10, recargoFranjaPct: 20,
};

/** El flete de Palermo de la lista de Odoo (método 400 inventado; el precio es el de la §5). */
export const FLETE_PALERMO = { carrierId: 400, nombre: "Palermo", precio: 140_400 };

export type Pendiente = { numero: number; tipo: string; carril: string; resumen: string; montoPropuesto: number | null; payload: Record<string, unknown>; enviado?: boolean };

export type Mundo = {
  charla: CharlaSofia & { motivo: string | null; ocupada: boolean; costo: number };
  hilo: (ItemNuevo & { autor: ItemNuevo["autor"] })[];
  historia: (FilaHistoria & { tipo: string; texto: string | null })[];
  /** Lo que salió por WhatsApp, en orden. */
  salidas: { texto: string; autor: "ia" | "sistema" }[];
  /** Cuándo le escribimos por última vez (lo que manda Tomás o lo saliente del hilo). */
  ultimaSalidaAt: string | null;
  eventos: string[];
  pendientes: Pendiente[];
  bloqueos: { texto: string; motivo: string; hallazgos: HallazgoSalida[] }[];
  urgentes: string[];
  gasto: { telefono: number; global: number };
  /** Lo que se le mandó al modelo en cada pedido. */
  pedidos: Record<string, unknown>[];
  /** El catastro de mentira: dirección → resultado. */
  catastro: (direccion: string) => Promise<import("../catastro/caba.ts").ConsultaLote>;
  contextoFacil: ContextoFacil | null;
  /** El alquiler simple: de la dirección al flete, la deuda, el último presupuesto y los avisos al equipo. */
  fleteAlquiler: (direccion: string) => Promise<ResultadoFleteAlquiler>;
  deudaVencida: boolean | null;
  presupuestoAlquiler: PresupuestoAlquiler | null;
  feriados: string[];
  avisos: { texto: string; titulo: string }[];
  /** Las imágenes de referencia que mandó Tomás (mostrar_referencia). */
  referencias: string[];
  /** Las fotos de la fachada que mandó Tomás (mostrar_fachada), por SMP, y cómo se "ve" la planta baja. */
  fotosFachada: string[];
  plantaBaja: "normal" | "doble" | "no_se_ve";
  /** Lo que agendó Tomás cuando el cliente contestó un seguimiento (agendar_seguimiento). */
  agendados: { resultado: string; fecha: string | null; loQueDijo: string; competidor?: string | null; motivo?: string | null }[];
  /** Si la charla tiene una propuesta en seguimiento (si no, agendar_seguimiento contesta que no hace falta). */
  conSeguimiento: boolean;
  /** Los presupuestos de alquiler que salieron solos (JS, 14/12), y por qué falla si se quiere probar eso. */
  solos: number[];
  soloFalla: string | null;
  /** Los avisos push de «Espera tu OK» / «la pasó a una persona» (los motivos), en orden. */
  avisosPush: string[];
  /** Agrega un mensaje del cliente al hilo (o de una persona). */
  escribe(texto: string, o?: Partial<ItemNuevo>): ItemNuevo;
  deps(modelo: DepsSofia["modelo"], cambios?: Partial<DepsSofia>): DepsSofia;
};

// Relativo a la hora real: la ventana de 24 h (ventana.ts) se mide contra Date.now().
let reloj = Date.now() - 10 * 60_000;
const tic = () => new Date((reloj += 1_000)).toISOString();

export function crearMundo(o: { perfil?: string | null; estado?: EstadoCharla; config?: Partial<ConfigSofia>; ficha?: Partial<FichaSofia> } = {}): Mundo {
  let n = 0;
  let numero = 1041;
  const mundo: Mundo = {
    charla: {
      id: "charla-1",
      telefono: "5491155550000",
      nombrePerfil: o.perfil === undefined ? "Marcela Ríos" : o.perfil,
      estado: o.estado ?? "bot",
      // Con el mail y para cuándo ya dados: el control del mail, la altura y el inicio (02/12) tiene sus propias pruebas.
      ficha: { ...fichaSofiaVacia(), telefono: "5491155550000", mail: "cliente@ejemplo.com", inicio: { cuando: "en marzo", plazo: "mas_adelante", at: "2026-10-14T12:00:00Z" }, ...o.ficha },
      ultimoEntranteAt: null,
      iaLeidoHasta: null,
      iaSaludoAt: null,
      motivo: null,
      ocupada: false,
      costo: 0,
    },
    hilo: [],
    historia: [],
    salidas: [],
    ultimaSalidaAt: null,
    eventos: [],
    pendientes: [],
    bloqueos: [],
    urgentes: [],
    gasto: { telefono: 0, global: 0 },
    pedidos: [],
    catastro: async (direccion) => ({ estado: "encontrado", lote: lotePrueba(direccion) }),
    contextoFacil: null,
    fleteAlquiler: async (direccion) => ({ estado: "ok", enCaba: true, lugar: "Palermo", partido: null, normalizada: direccion.toUpperCase(), flete: FLETE_PALERMO }),
    deudaVencida: false,
    presupuestoAlquiler: null,
    feriados: [],
    avisos: [],
    agendados: [],
    conSeguimiento: true,
    solos: [],
    soloFalla: null,
    avisosPush: [],
    referencias: [],
    fotosFachada: [],
    plantaBaja: "normal",
    escribe(texto, x = {}) {
      const ahora = tic();
      const it: ItemNuevo = {
        id: `h${++n}`, direccion: "entrante", autor: "cliente", autorNombre: null, tipo: "text", texto, transcripcion: null, adjunto: null,
        creado: ahora, momento: ahora, ...x,
      };
      mundo.hilo.push(it);
      if (it.direccion === "entrante") mundo.charla.ultimoEntranteAt = ahora;
      if (it.direccion === "saliente") mundo.ultimaSalidaAt = ahora;
      return it;
    },
    deps(modelo, cambios = {}) {
      const repo: RepoSofia = {
        async leerCharla() {
          return structuredClone({ ...mundo.charla });
        },
        async tomarTurno() {
          if (mundo.charla.ocupada) return false;
          mundo.charla.ocupada = true;
          return true;
        },
        async soltarTurno() {
          mundo.charla.ocupada = false;
        },
        async nuevosDelHilo(_id, desde) {
          return mundo.hilo.filter((h) => (!desde || h.creado > desde) && (h.direccion === "entrante" || h.autor === "persona" || h.autor === "plantilla"));
        },
        async avanzarCursor(_id, hasta) {
          mundo.charla.iaLeidoHasta = hasta;
        },
        async marcarSaludo() {
          mundo.charla.iaSaludoAt = tic();
        },
        async leerHistoria() {
          return structuredClone(mundo.historia);
        },
        async agregarHistoria(_id, seq, filas: NuevaFila[]) {
          filas.forEach((f, i) => mundo.historia.push({
            seq: seq + i, rol: f.rol, tipo: f.tipo, contenido: structuredClone(f.contenido), texto: f.texto, turno_id: f.turno_id,
            enviado: f.enviado ?? null, nota: f.nota ?? null,
          }));
          return seq + filas.length;
        },
        async guardarFicha(_id, ficha) {
          mundo.charla.ficha = structuredClone(ficha);
        },
        async cambiarEstado(_id, estado, motivo, desde) {
          if (!desde.includes(mundo.charla.estado)) return false;
          mundo.charla.estado = estado;
          mundo.charla.motivo = motivo;
          mundo.avisosPush.push(motivo);
          return true;
        },
        async sumarCosto(_id, usd) {
          mundo.charla.costo += usd;
        },
        async gastoHoy() {
          return mundo.gasto;
        },
        async pendientes() {
          const nombre = (p: Pendiente) => (p.tipo !== "precio" ? "asignación" : p.carril === "simple" ? "pedido de alquiler" : p.carril === "alquiler" ? "presupuesto de alquiler" : "cotización");
          return mundo.pendientes.map((p) => `${nombre(p)} #${p.numero}: ${p.enviado ? "se envió" : "pendiente de revisión del equipo"}`);
        },
        async registrarBloqueo(_id, texto, motivo, hallazgos) {
          mundo.bloqueos.push({ texto, motivo, hallazgos });
        },
        async ultimaSalidaAt() {
          return mundo.ultimaSalidaAt;
        },
        async mandar(_id, _tel, texto, autor) {
          mundo.ultimaSalidaAt = tic();
          mundo.salidas.push({ texto, autor });
        },
        async evento(_id, texto) {
          mundo.eventos.push(texto);
        },
        async avisarUrgente(_id, resumen) {
          mundo.urgentes.push(resumen);
        },
        // Como aprobar.ts: sólo con la charla en «bot»; manda el presupuesto en dos mensajes y la
        // charla sigue con Tomás.
        async mandarAlquilerSolo(_id, numero) {
          if (mundo.soloFalla) return { ok: false, motivo: mundo.soloFalla, tarjeta: true };
          if (mundo.charla.estado !== "bot") return { ok: false, motivo: `la charla no está con Tomás (está «${mundo.charla.estado}»)`, tarjeta: true };
          mundo.solos.push(numero);
          const p = mundo.pendientes.find((x) => x.numero === numero);
          if (p) p.enviado = true;
          const enviados = [`Te paso el presupuesto (#${numero}).`, "Te cuento cómo funciona."];
          for (const texto of enviados) mundo.salidas.push({ texto, autor: "sistema" });
          return { ok: true, enviados };
        },
      };
      const servicios = (): ServiciosSofia => ({
        verificarDireccion: (d) => mundo.catastro(d),
        contextoFacil: async () => mundo.contextoFacil ?? {
          parametros: { maxMl: 25, jornadas: 1, renderId: "render-bandeja-generico", empresasConPersona: false, dobleMl: 190000 },
          clienteConHistorial: false, deudaVencida: false, direccionCotizada: false,
        },
        tarifas: async () => TARIFAS_AGO26,
        asignar: async (f) => asignarPareja({ alquilerSimple: f.trabajo === "alquiler_simple" }, { config: PAREJAS_15_10, cuentasSocios: [], turno: { ultimo: null } }),
        registrarPendiente: async (p) => {
          const previo = mundo.pendientes.find((x) => x.tipo === p.tipo && x.carril === p.carril && !x.enviado);
          if (previo) {
            Object.assign(previo, p);
            return { numero: previo.numero, yaEstaba: true };
          }
          mundo.pendientes.push({ numero: ++numero, ...p });
          return { numero, yaEstaba: false };
        },
        fleteAlquiler: (d) => mundo.fleteAlquiler(d),
        contextoAlquiler: async () => ({ parametros: PARAMETROS_ALQUILER_PRUEBA, deudaVencida: mundo.deudaVencida }),
        feriados: async () => mundo.feriados,
        presupuestoAlquiler: async () => mundo.presupuestoAlquiler,
        agendarSeguimiento: async (p) => {
          if (!mundo.conSeguimiento) return { ok: false, motivo: "Esta charla no tiene una propuesta en seguimiento: no hace falta agendar nada. Seguí con la charla." };
          mundo.agendados.push(p);
          return { ok: true, propuestas: ["S03220"] };
        },
        avisarEquipo: async (texto, titulo) => {
          mundo.avisos.push({ texto, titulo });
          mundo.eventos.push(texto);
        },
        mandarReferencia: async (tipo) => {
          if (mundo.referencias.includes(tipo)) return "ya_enviada";
          mundo.referencias.push(tipo);
          return "enviada";
        },
        mandarFotoFachada: async (lote) => {
          if (mundo.fotosFachada.includes(lote.smp)) return { estado: "ya_enviada" };
          mundo.fotosFachada.push(lote.smp);
          const detalle = { normal: "Casa de dos plantas; el primer balcón está a la altura común.", doble: "El local de planta baja tiene vidriera de doble altura; el primer balcón está muy alto.", no_se_ve: "Un árbol tapa la planta baja." }[mundo.plantaBaja];
          return { estado: "enviada", plantaBaja: mundo.plantaBaja, detalle, fecha: "2025-10", marcada: true, esquina: false };
        },
        hoy: "2026-10-15",
        ahora: () => new Date("2026-10-15T13:30:00Z"),
      });
      return {
        repo,
        config: async () => ({ ...CONFIG_PRUEBA, ...o.config }),
        feriados: async () => new Set<string>(),
        servicios,
        modelo: async (params, senal) => {
          mundo.pedidos.push(structuredClone(params) as unknown as Record<string, unknown>);
          return modelo(params, senal);
        },
        ahora: () => new Date("2026-10-15T13:30:00Z"),
        nuevoId: () => `t${++n}`,
        ...cambios,
      };
    },
  };
  return mundo;
}

// ── Respuestas del Claude simulado ─────────────────────────────────────────────────────

let idHerr = 0;

const USO = { input_tokens: 1200, output_tokens: 150, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 };

export function respuestaTexto(texto: string, stop: "end_turn" | "refusal" = "end_turn"): Anthropic.Beta.BetaMessage {
  return {
    id: "msg", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: stop, stop_sequence: null,
    content: [{ type: "text", text: texto, citations: null }], usage: USO,
  } as unknown as Anthropic.Beta.BetaMessage;
}

export function respuestaHerramientas(...usos: [string, unknown][]): Anthropic.Beta.BetaMessage {
  return {
    id: "msg", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: "tool_use", stop_sequence: null,
    content: usos.map(([name, input]) => ({ type: "tool_use", id: `tu_${++idHerr}`, name, input })), usage: USO,
  } as unknown as Anthropic.Beta.BetaMessage;
}

/** Un Claude que contesta en orden lo que tiene en el guion. */
export function guion(...pasos: (Anthropic.Beta.BetaMessage | ((params: Record<string, unknown>) => Anthropic.Beta.BetaMessage))[]): DepsSofia["modelo"] & { quedan(): number } {
  const cola = [...pasos];
  const f = (async (params: unknown) => {
    const p = cola.shift();
    if (!p) throw new Error("El guion del Claude simulado se terminó.");
    return typeof p === "function" ? p(params as Record<string, unknown>) : p;
  }) as unknown as DepsSofia["modelo"] & { quedan(): number };
  f.quedan = () => cola.length;
  return f;
}

/** Los resultados de herramientas que vio el modelo, en texto. */
export function resultadosDeHerramientas(m: Mundo): string[] {
  return m.historia
    .filter((h) => h.tipo === "resultados" && Array.isArray(h.contenido))
    .flatMap((h) => (h.contenido as { type: string; content?: unknown }[]).filter((b) => b.type === "tool_result").map((b) => String(b.content)));
}
