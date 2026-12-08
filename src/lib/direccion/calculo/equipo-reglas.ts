// Equipo (/direccion/equipo): reglas PURAS (con test). Cómo trabaja la oficina comercial:
// presupuestos, renovaciones, facturación y cobranzas de cada persona, más lo que tiene
// atrasado hoy. Propuesta y relevamiento: docs/direccion/equipo/.
//
// CÓMO SE ATRIBUYE (relevamiento §0 y §2.0): a quien HIZO la acción en Odoo, no a la
// vendedora del documento. Presupuesto = pase de la oportunidad a «Propuesta Enviada» (se
// mandan por WhatsApp: Odoo no sabe del envío). Renovación = renglón RENOVACIÓN cargado.
// Factura = quien la creó. Gestión de cobranza = actividad «Cobranzas» cerrada con
// «Retroalimentación:» escrita. Lo que hace la app (usuario de la API = Joaquín) va a
// «Otros» y nunca se suma a nadie.
//
// Sin imports de Next/React: lo leen los tests de node.

import { diasEntre, lunesDe, sumarDias } from "../formato.ts";
import { mediana } from "./calle-reglas.ts";

// ─── Personas ───────────────────────────────────────────────────────────────────────────

export type ClavePersona = "agustina" | "rocio" | "sandra" | "tamara";
export type PersonaEquipo = {
  clave: ClavePersona;
  /** Cómo se muestra. */
  nombre: string;
  /** El nombre en Odoo (res.users.name): con esto se cruzan Cobranzas y En la calle. */
  odoo: string;
  /** res.users */
  uid: number;
  /** res.partner del usuario (mail.message.author_id). */
  partner: number;
};

/** Orden alfabético a propósito: la pantalla no ordena por desempeño (§1 de la propuesta). */
export const PERSONAS_EQUIPO: readonly PersonaEquipo[] = [
  { clave: "agustina", nombre: "Agustina", odoo: "Agustina Munaretti", uid: 63, partner: 67 },
  { clave: "rocio", nombre: "Rocío", odoo: "Rocio Riveros", uid: 70, partner: 74 },
  { clave: "sandra", nombre: "Sandra", odoo: "Sandra Soledad Riveros", uid: 71, partner: 75 },
  { clave: "tamara", nombre: "Tamara", odoo: "Tamara Aime Miguez", uid: 73, partner: 77 },
];

/** El usuario de la API (lo que escribe la app figura a su nombre) y su partner. */
export const UID_API = 2;
export const PARTNER_API = 3;
/** OdooBot. */
export const PARTNER_BOT = 2;

/** Etapa «Propuesta Enviada» y «Ganado» del CRM. */
export const ETAPA_PROPUESTA = 20;
export const ETAPA_GANADO = 22;
/** Subtipo «Sales Order Confirmed». */
export const SUBTIPO_CONFIRMADA = 37;
/** Tipos de actividad: 24 «Renovaciones y Seguimiento», 25 «Cobranzas». */
export const ACTIVIDAD_RENOVACION = 24;
export const ACTIVIDAD_COBRANZA = 25;

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/** La persona de un nombre de Odoo ("Tamara Aime Miguez"). null si no es del equipo. */
export function personaPorNombre(nombre: string | null | undefined): PersonaEquipo | null {
  if (!nombre) return null;
  const n = sinTildes(nombre);
  return PERSONAS_EQUIPO.find((p) => sinTildes(p.odoo) === n) ?? null;
}
export const personaPorUid = (uid: number | null | undefined) => PERSONAS_EQUIPO.find((p) => p.uid === uid) ?? null;
export const personaPorPartner = (pid: number | null | undefined) => PERSONAS_EQUIPO.find((p) => p.partner === pid) ?? null;
export const personaPorClave = (c: string | null | undefined) => PERSONAS_EQUIPO.find((p) => p.clave === c) ?? null;

// ─── Fechas ─────────────────────────────────────────────────────────────────────────────

/** Odoo guarda UTC ("2026-12-07 18:38:32"). Argentina es UTC−3 sin horario de verano. */
export function msUtc(s: string): number {
  return Date.parse(`${s.replace(" ", "T")}Z`);
}
/** El día argentino de un instante de Odoo. */
export function diaAr(s: string): string {
  return new Date(msUtc(s) - 3 * 3600e3).toISOString().slice(0, 10);
}
/** La fecha argentina de un datetime de Odoo, o la fecha tal cual si ya es un date. */
export function fechaAr(s: string | false | null | undefined): string | null {
  if (!s) return null;
  return s.length > 10 ? diaAr(s) : s;
}

/** Lunes a viernes que no son feriado, entre dos días (inclusive). */
export function diasHabiles(desde: string, hasta: string, feriados: readonly string[]): string[] {
  const fer = new Set(feriados);
  const out: string[] = [];
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) {
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6 && !fer.has(d)) out.push(d);
  }
  return out;
}

export const DIAS_PERIODO = 28;
export const SEMANAS_SERIE = 8;

export type Ventanas = {
  /** Período de la pantalla: las últimas 4 semanas, hasta hoy. */
  periodo: { desde: string; hasta: string };
  /** Las 8 semanas de la serie (lunes), la última en curso. */
  semanas: string[];
  /** Desde cuándo hay que leer mensajes, facturas y renovaciones. */
  lectura: string;
  /** Presupuestos que ya tuvieron tiempo de resolverse: mandados hace 30 a 90 días. */
  resultado: { desde: string; hasta: string };
};

export function ventanas(hoy: string): Ventanas {
  const desde = sumarDias(hoy, -(DIAS_PERIODO - 1));
  const lunes = lunesDe(hoy);
  const semanas = Array.from({ length: SEMANAS_SERIE }, (_, i) => sumarDias(lunes, -7 * (SEMANAS_SERIE - 1 - i)));
  return {
    periodo: { desde, hasta: hoy },
    semanas,
    lectura: semanas[0] < desde ? semanas[0] : desde,
    resultado: { desde: sumarDias(hoy, -90), hasta: sumarDias(hoy, -30) },
  };
}

// ─── Entrada (lo que lee equipo.ts de Odoo y de las otras pantallas) ───────────────────

/** Un pase de una oportunidad a «Propuesta Enviada» (mail.tracking.value de stage_id). */
export type Pase = { lead: number; uid: number; nombre: string; instante: string };
export type LeadEstado = { id: number; etapa: number | null; won: string | null; activa: boolean };

/** Un mensaje de las cuatro (mail.message, sin el cuerpo). */
export type Mensaje = {
  id: number;
  partner: number;
  instante: string;
  modelo: string | null;
  resId: number | null;
  subtipo: number | null;
  actividad: number | null;
};

export type LineaRenovacion = { orderId: number; orden: string; uid: number; instante: string; subtotal: number };
/** Un corrimiento de la fecha de devolución (tracking de rental_return_date). */
export type CorrimientoDevolucion = { orderId: number; instante: string; anterior: string | null };
export type FacturaEmitida = { id: number; uid: number; fecha: string; tipo: "out_invoice" | "out_refund" };

/** Una factura vencida de la cartera de una persona (sale de Cobranzas). */
export type FacturaVencida = { moveId: number; comprobante: string; cliente: string; dias: number; ars: number; vendedora: string };
/** Un contrato con la devolución vencida o por vencer (sale de En la calle). */
export type ContratoEquipo = { id: number; orden: string; cliente: string; vendedor: string; devolucion: string; dias: number };

export type EntradaEquipo = {
  hoy: string;
  feriados: string[];
  pases: Pase[];
  leads: LeadEstado[];
  mensajes: Mensaje[];
  /** ids de mensajes «Cobranzas hecho» con «Retroalimentación:» escrita. */
  cobranzaConTexto: number[];
  /** ids de mensajes «Seguimiento registrado» / «Mensaje de seguimiento enviado». */
  seguimientos: number[];
  renovaciones: LineaRenovacion[];
  corrimientos: CorrimientoDevolucion[];
  facturas: FacturaEmitida[];
  /**
   * Cobrado de la cartera de cada uid (con IVA): lo imputado a sus facturas por cobros
   * (no por notas de crédito), con la fecha de la imputación. null = no se pudo leer.
   */
  cobrado: Record<number, { dia: string; ars: number; usd: number | null }[]> | null;
  /** Lo atrasado hoy. null = esa pantalla no respondió. */
  vencidas: FacturaVencida[] | null;
  /** moveIds con gestión registrada en los últimos DIAS_GESTION días. */
  gestionadas: number[];
  contratosVencidos: ContratoEquipo[] | null;
  contratosPorVencer: ContratoEquipo[] | null;
  /** Oportunidades abiertas en «Propuesta Enviada» por uid: total y quietas hace +60 días. */
  cola: Record<number, { abiertas: number; quietas: number }> | null;
  /** Presupuestos en borrador creados hace 30 a 90 días, por uid que los creó. */
  borradores: Record<number, number> | null;
};

export const DIAS_GESTION = 7;
export const DIAS_QUIETA = 60;
/** Borradores «viejos»: creados hace 30 a 90 días y nunca confirmados ni cancelados (los de antes son historia). */
export const DIAS_BORRADOR = 30;
export const DIAS_BORRADOR_HASTA = 90;
/** Un contrato con la devolución vencida hace más de esto suele ser una fecha que nadie corrió. */
export const DIAS_FECHA_VIEJA = 70;

// ─── Reglas ─────────────────────────────────────────────────────────────────────────────

/**
 * Presupuestos: oportunidades DISTINTAS pasadas a «Propuesta Enviada». Si una vuelve a la
 * etapa, cuenta el primer pase de la ventana (y a nombre de quien lo hizo).
 */
export function primerosPases(pases: readonly Pase[]): Pase[] {
  const primero = new Map<number, Pase>();
  for (const p of [...pases].sort((a, b) => a.instante.localeCompare(b.instante))) if (!primero.has(p.lead)) primero.set(p.lead, p);
  return [...primero.values()];
}

/**
 * Renovaciones: los renglones RENOVACIÓN de una misma orden cargados con menos de 3 días
 * entre sí son UNA renovación (se cargan de a varios: andamio, red, etc.). La hace quien
 * cargó más renglones; el monto es lo positivo, sin IVA.
 */
export type Renovacion = { orderId: number; orden: string; uid: number; dia: string; ars: number };
export function agruparRenovaciones(lineas: readonly LineaRenovacion[]): Renovacion[] {
  const porOrden = new Map<number, LineaRenovacion[]>();
  for (const l of lineas) porOrden.set(l.orderId, [...(porOrden.get(l.orderId) ?? []), l]);
  const out: Renovacion[] = [];
  for (const ls of porOrden.values()) {
    const orden = [...ls].sort((a, b) => a.instante.localeCompare(b.instante));
    let grupo: LineaRenovacion[] = [];
    const cerrar = () => {
      if (!grupo.length) return;
      const votos = new Map<number, number>();
      for (const l of grupo) votos.set(l.uid, (votos.get(l.uid) ?? 0) + 1);
      const uid = [...votos.entries()].sort((a, b) => b[1] - a[1])[0][0];
      out.push({ orderId: grupo[0].orderId, orden: grupo[0].orden, uid, dia: diaAr(grupo[0].instante), ars: Math.round(grupo.reduce((a, l) => a + Math.max(0, l.subtotal), 0)) });
      grupo = [];
    };
    for (const l of orden) {
      if (grupo.length && msUtc(l.instante) - msUtc(grupo[grupo.length - 1].instante) >= 3 * 864e5) cerrar();
      grupo.push(l);
    }
    cerrar();
  }
  return out.sort((a, b) => a.dia.localeCompare(b.dia) || a.orden.localeCompare(b.orden));
}

/**
 * Atraso de una renovación: el día en que se cargó menos el vencimiento que tenía el
 * contrato (el valor anterior del corrimiento de la fecha de devolución, ±3 días de la
 * carga). ≤ 0 = antes o el día del vencimiento. null = no se corrió la fecha (no medible).
 */
export function atrasoRenovacion(r: Renovacion, corrimientos: readonly CorrimientoDevolucion[]): number | null {
  const cerca = corrimientos
    .filter((c) => c.orderId === r.orderId && c.anterior && Math.abs(diasEntre(r.dia, diaAr(c.instante))) <= 3)
    .sort((a, b) => Math.abs(diasEntre(r.dia, diaAr(a.instante))) - Math.abs(diasEntre(r.dia, diaAr(b.instante))));
  const c = cerca[0];
  return c?.anterior ? diasEntre(fechaAr(c.anterior)!, r.dia) : null;
}

/**
 * Cierres en lote: 3 o más actividades cerradas por la misma persona en el mismo minuto
 * y sin texto (marcar 20 actividades de un clic no es gestionar). Devuelve sus ids.
 */
export function idsEnLote(mensajes: readonly Mensaje[], conTexto: ReadonlySet<number>): Set<number> {
  const grupos = new Map<string, number[]>();
  for (const m of mensajes) {
    if (m.actividad == null || conTexto.has(m.id)) continue;
    const k = `${m.partner}|${m.instante.slice(0, 16)}`;
    grupos.set(k, [...(grupos.get(k) ?? []), m.id]);
  }
  const out = new Set<number>();
  for (const ids of grupos.values()) if (ids.length >= 3) ids.forEach((id) => out.add(id));
  return out;
}

/**
 * Horas con rastro en un día: las acciones (sin las de lote) en tramos que se cortan a los
 * 15 minutos sin nada; cada tramo suma su duración más 2 minutos. Es un PISO: mirar Odoo,
 * el WhatsApp y el teléfono no dejan rastro.
 */
export function horasConRastro(instantesMs: readonly number[]): number {
  if (!instantesMs.length) return 0;
  const t = [...instantesMs].sort((a, b) => a - b);
  const CORTE = 15 * 60e3;
  const EXTRA = 2 * 60e3;
  let total = 0;
  let ini = t[0];
  let fin = t[0];
  for (const x of t.slice(1)) {
    if (x - fin > CORTE) {
      total += fin - ini + EXTRA;
      ini = x;
    }
    fin = x;
  }
  total += fin - ini + EXTRA;
  return Math.round((total / 3600e3) * 10) / 10;
}

// ─── Detalle ────────────────────────────────────────────────────────────────────────────

/** Las tareas que se cuentan por día hábil. */
export const TAREAS = ["presupuestos", "renovaciones", "facturas", "cobranza", "confirmadas", "seguimientos"] as const;
export type Tarea = (typeof TAREAS)[number];
export const ETIQUETA_TAREA: Record<Tarea, string> = {
  presupuestos: "Presupuestos",
  renovaciones: "Renovaciones",
  facturas: "Facturas",
  cobranza: "Cobranza con texto",
  confirmadas: "Confirmadas",
  seguimientos: "Seguimientos",
};

export type Semana = { lunes: string; habiles: number; parcial: boolean };

export type FilaPersona = {
  clave: ClavePersona;
  nombre: string;
  /** Totales del período (4 semanas). */
  total: Record<Tarea, number>;
  notasCredito: number;
  /** Por semana, en el orden de `semanas`. */
  serie: Record<Tarea, number[]>;
  revisar: {
    /** Facturas de su cartera vencidas y sin gestión registrada en 7 días. null = Cobranzas no respondió. */
    cobranzas: { n: number; diasMax: number | null } | null;
    contratosVencidos: { n: number; medianaDias: number | null; viejos: number } | null;
    vencen7: number | null;
    propuestas: { abiertas: number; quietas: number } | null;
    borradores: number | null;
  };
  cartera: {
    /** Cobrado de su cartera en el período (con IVA; usd = cada imputación a su dólar). null = no se pudo leer. */
    cobrado: { ars: number; usd: number | null } | null;
    vencido30: { ars: number; facturas: number } | null;
    /** Renovaciones del período hechas antes o el día del vencimiento, sobre las medibles. */
    renovAntes: { antes: number; medibles: number };
    /** Lo que mandó hace 30 a 90 días: cómo terminó. */
    resultado: { ganadas: number; perdidas: number; abiertas: number };
    /** Monto renovado en el período, sin IVA. */
    renovadoArs: number;
  };
  calidad: {
    /** Actividades «Cobranzas» que cerró en el período, y cuántas en lote sin texto. */
    cobranzasCerradas: number;
    cobranzasEnLote: number;
  };
  /** Mediana de horas con rastro por día (días hábiles con algún rastro), por semana. */
  horas: (number | null)[];
  /** Los documentos de «Para revisar hoy» que son pocos (los nodos de desglose los listan). */
  listas: { cobranzas: FacturaVencida[]; contratos: ContratoEquipo[]; vencen: ContratoEquipo[] };
};

export type DetalleEquipo = {
  hoy: string;
  periodo: { desde: string; hasta: string; habiles: number };
  semanas: Semana[];
  personas: FilaPersona[];
  /** Lo que no se suma a nadie. */
  otros: { presupuestosSistema: number; presupuestosOtros: { nombre: string; n: number }[]; renovacionesSistema: number };
  /** Qué no se pudo leer (para avisarlo). */
  faltan: string[];
};

const ceros = (): Record<Tarea, number> => ({ presupuestos: 0, renovaciones: 0, facturas: 0, cobranza: 0, confirmadas: 0, seguimientos: 0 });

export function calcularEquipo(e: EntradaEquipo): DetalleEquipo {
  const v = ventanas(e.hoy);
  const enPeriodo = (dia: string) => dia >= v.periodo.desde && dia <= v.periodo.hasta;
  const semanaDe = (dia: string): number => {
    if (dia < v.semanas[0] || dia > e.hoy) return -1;
    return Math.min(SEMANAS_SERIE - 1, Math.floor(diasEntre(v.semanas[0], dia) / 7));
  };
  const habilesPeriodo = diasHabiles(v.periodo.desde, v.periodo.hasta, e.feriados);
  const habilesSet = new Set(diasHabiles(v.semanas[0], e.hoy, e.feriados));
  const semanas: Semana[] = v.semanas.map((l, i) => {
    const fin = i === SEMANAS_SERIE - 1 ? e.hoy : sumarDias(l, 6);
    return { lunes: l, habiles: diasHabiles(l, fin, e.feriados).length, parcial: i === SEMANAS_SERIE - 1 && fin < sumarDias(l, 4) };
  });

  const filas = new Map<ClavePersona, { total: Record<Tarea, number>; serie: Record<Tarea, number[]> }>();
  for (const p of PERSONAS_EQUIPO) filas.set(p.clave, { total: ceros(), serie: Object.fromEntries(TAREAS.map((t) => [t, Array(SEMANAS_SERIE).fill(0)])) as Record<Tarea, number[]> });
  const sumar = (p: PersonaEquipo | null, t: Tarea, dia: string) => {
    if (!p) return;
    const f = filas.get(p.clave)!;
    if (enPeriodo(dia)) f.total[t]++;
    const s = semanaDe(dia);
    if (s >= 0) f.serie[t][s]++;
  };

  // Presupuestos (y lo que no es de nadie del equipo, a «Otros»). Las repeticiones se
  // descartan dentro de la ventana que se cuenta: la de la serie para producción, la de 90
  // días para «cómo terminó».
  const pases = primerosPases(e.pases.filter((p) => diaAr(p.instante) >= v.lectura));
  const pases90 = primerosPases(e.pases);
  let presupuestosSistema = 0;
  const otros = new Map<string, number>();
  for (const p of pases) {
    const dia = diaAr(p.instante);
    const per = personaPorUid(p.uid);
    if (per) sumar(per, "presupuestos", dia);
    else if (enPeriodo(dia)) {
      if (p.uid === UID_API) presupuestosSistema++;
      else otros.set(p.nombre, (otros.get(p.nombre) ?? 0) + 1);
    }
  }

  // Renovaciones.
  const renovaciones = agruparRenovaciones(e.renovaciones);
  let renovacionesSistema = 0;
  for (const r of renovaciones) {
    const per = personaPorUid(r.uid);
    if (per) sumar(per, "renovaciones", r.dia);
    else if (r.uid === UID_API && enPeriodo(r.dia)) renovacionesSistema++;
  }

  // Facturas.
  const nc = new Map<ClavePersona, number>();
  for (const f of e.facturas) {
    const per = personaPorUid(f.uid);
    if (!per) continue;
    if (f.tipo === "out_invoice") sumar(per, "facturas", f.fecha);
    else if (enPeriodo(f.fecha)) nc.set(per.clave, (nc.get(per.clave) ?? 0) + 1);
  }

  // Mensajes: cobranza con texto, confirmaciones, seguimientos; lotes y horas.
  const conTexto = new Set(e.cobranzaConTexto);
  const seguimientos = new Set(e.seguimientos);
  const lote = idsEnLote(e.mensajes, conTexto);
  const cerradas = new Map<ClavePersona, { n: number; lote: number }>();
  const eventos = new Map<string, number[]>(); // clave|día → instantes
  for (const m of e.mensajes) {
    const per = personaPorPartner(m.partner);
    if (!per) continue;
    const dia = diaAr(m.instante);
    if (m.actividad === ACTIVIDAD_COBRANZA) {
      if (conTexto.has(m.id)) sumar(per, "cobranza", dia);
      if (enPeriodo(dia)) {
        const c = cerradas.get(per.clave) ?? { n: 0, lote: 0 };
        c.n++;
        if (lote.has(m.id)) c.lote++;
        cerradas.set(per.clave, c);
      }
    }
    if (m.subtipo === SUBTIPO_CONFIRMADA && m.modelo === "sale.order") sumar(per, "confirmadas", dia);
    if (seguimientos.has(m.id)) sumar(per, "seguimientos", dia);
    if (!lote.has(m.id) && habilesSet.has(dia)) {
      const k = `${per.clave}|${dia}`;
      eventos.set(k, [...(eventos.get(k) ?? []), msUtc(m.instante)]);
    }
  }

  // Resultado de lo mandado hace 30 a 90 días.
  const estado = new Map(e.leads.map((l) => [l.id, l]));
  const resultadoDe = (p: PersonaEquipo) => {
    const r = { ganadas: 0, perdidas: 0, abiertas: 0 };
    for (const x of pases90) {
      if (x.uid !== p.uid) continue;
      const dia = diaAr(x.instante);
      if (dia < v.resultado.desde || dia > v.resultado.hasta) continue;
      const l = estado.get(x.lead);
      if (!l) continue;
      if (l.won === "won" || l.etapa === ETAPA_GANADO) r.ganadas++;
      else if (l.won === "lost" || !l.activa) r.perdidas++;
      else r.abiertas++;
    }
    return r;
  };

  const gestionadas = new Set(e.gestionadas);
  const personas: FilaPersona[] = PERSONAS_EQUIPO.map((p) => {
    const f = filas.get(p.clave)!;
    const mias = renovaciones.filter((r) => r.uid === p.uid && enPeriodo(r.dia));
    const atrasos = mias.map((r) => atrasoRenovacion(r, e.corrimientos)).filter((x): x is number => x != null);
    const vencidas = e.vencidas ? porFactura(e.vencidas.filter((x) => personaPorNombre(x.vendedora)?.clave === p.clave)) : null;
    const sinGestion = vencidas?.filter((x) => !gestionadas.has(x.moveId)) ?? null;
    const venc30 = vencidas?.filter((x) => x.dias > 30) ?? null;
    const contratos = e.contratosVencidos?.filter((c) => personaPorNombre(c.vendedor)?.clave === p.clave) ?? null;
    const cob = e.cobrado?.[p.uid];
    const c = cerradas.get(p.clave) ?? { n: 0, lote: 0 };
    return {
      clave: p.clave,
      nombre: p.nombre,
      total: f.total,
      notasCredito: nc.get(p.clave) ?? 0,
      serie: f.serie,
      revisar: {
        cobranzas: sinGestion ? { n: sinGestion.length, diasMax: sinGestion.length ? Math.max(...sinGestion.map((x) => x.dias)) : null } : null,
        contratosVencidos: contratos ? { n: contratos.length, medianaDias: mediana(contratos.map((x) => x.dias)), viejos: contratos.filter((x) => x.dias > DIAS_FECHA_VIEJA).length } : null,
        vencen7: e.contratosPorVencer ? e.contratosPorVencer.filter((x) => personaPorNombre(x.vendedor)?.clave === p.clave).length : null,
        propuestas: e.cola ? (e.cola[p.uid] ?? { abiertas: 0, quietas: 0 }) : null,
        borradores: e.borradores ? (e.borradores[p.uid] ?? 0) : null,
      },
      cartera: {
        cobrado: e.cobrado ? sumarCobrado((cob ?? []).filter((x) => enPeriodo(x.dia))) : null,
        vencido30: venc30 ? { ars: Math.round(venc30.reduce((a, x) => a + x.ars, 0)), facturas: venc30.length } : null,
        renovAntes: { antes: atrasos.filter((x) => x <= 0).length, medibles: atrasos.length },
        resultado: resultadoDe(p),
        renovadoArs: mias.reduce((a, r) => a + r.ars, 0),
      },
      calidad: { cobranzasCerradas: c.n, cobranzasEnLote: c.lote },
      listas: {
        cobranzas: [...(sinGestion ?? [])].sort((a, b) => b.dias - a.dias),
        contratos: [...(contratos ?? [])].sort((a, b) => b.dias - a.dias),
        vencen: (e.contratosPorVencer ?? []).filter((x) => personaPorNombre(x.vendedor)?.clave === p.clave).sort((a, b) => a.devolucion.localeCompare(b.devolucion)),
      },
      horas: v.semanas.map((l, i) => {
        const fin = i === SEMANAS_SERIE - 1 ? e.hoy : sumarDias(l, 6);
        const dias = diasHabiles(l, fin, e.feriados).map((d) => eventos.get(`${p.clave}|${d}`)).filter((x): x is number[] => !!x && x.length > 0);
        return dias.length ? mediana(dias.map(horasConRastro)) : null;
      }),
    };
  });

  const faltan: string[] = [];
  if (!e.vencidas) faltan.push("cobranzas vencidas (la pantalla Cobranzas no respondió)");
  if (!e.contratosVencidos) faltan.push("contratos (la pantalla En la calle no respondió)");
  if (!e.cobrado) faltan.push("cobrado de cada cartera");
  if (!e.cola) faltan.push("cola de propuestas");
  if (!e.borradores) faltan.push("borradores");

  return {
    hoy: e.hoy,
    periodo: { ...v.periodo, habiles: habilesPeriodo.length },
    semanas,
    personas,
    otros: { presupuestosSistema, presupuestosOtros: [...otros.entries()].map(([nombre, n]) => ({ nombre, n })).sort((a, b) => b.n - a.n), renovacionesSistema },
    faltan,
  };
}

/** Una factura con dos vencimientos abiertos son dos partidas en Cobranzas: acá, una factura. */
export function porFactura(xs: readonly FacturaVencida[]): FacturaVencida[] {
  const m = new Map<number, FacturaVencida>();
  for (const x of xs) {
    const y = m.get(x.moveId);
    m.set(x.moveId, y ? { ...y, ars: y.ars + x.ars, dias: Math.max(y.dias, x.dias) } : { ...x });
  }
  return [...m.values()];
}

function sumarCobrado(xs: { ars: number; usd: number | null }[]): { ars: number; usd: number | null } {
  return { ars: Math.round(xs.reduce((a, x) => a + x.ars, 0)), usd: xs.some((x) => x.usd == null) ? null : xs.reduce((a, x) => a + (x.usd ?? 0), 0) };
}

/** Por día hábil, con un decimal. null si no hubo días hábiles. */
export function porDia(n: number, habiles: number): number | null {
  return habiles > 0 ? Math.round((n / habiles) * 10) / 10 : null;
}
