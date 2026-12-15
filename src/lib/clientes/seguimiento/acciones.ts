// Lo que hace una persona con el seguimiento de Tomás desde la bandeja (rediseño de Comercial,
// etapa 4b; propuesta §2.1 y maqueta C/F): Pausar (y Reanudar), Cambiar la fecha, Mandar ya, No
// seguir (y Volver a seguir) y, en «Contestaron», «No es así» para deshacer lo que marcó Tomás.
// SOLO server-side.
//
// Cada acción deja un aviso en el hilo de la charla (EVENTO_SEGUIMIENTO, en-bandeja.ts): de ahí lo
// lee la corrida (no le escribe a una pausada) y lo muestra la bandeja. Las que cambian una fecha o
// reabren una perdida escriben en Odoo, como la corrida. «Mandar ya» corre la corrida sólo para
// esas oportunidades: Tomás lee la charla y decide, con las mismas reglas (puede saltearla).

import type { SupabaseClient } from "@supabase/supabase-js";
import { feriadosDelRango } from "@/lib/feriados/argentina";
import { hoyBA, sumarDias } from "@/lib/tablero/dias-habiles";
import { anotarEvento } from "../webhook";
import { seguimientoActivo } from "../interruptor";
import { accionAgendada, agendadoPorLead, decisionDePersona, diaBA, enLaCorrida, EVENTO_SEGUIMIENTO, leadsDe, ultimaCorreccion } from "./en-bandeja";
import { DIAS_DESPUES_DE_ESCRIBIR, esDiaDeOficina, PLANTILLAS_SEGUIMIENTO, proximoContacto } from "./reglas";
import { cambiarProximo, reabrirPerdida, sigueEnSeguimiento } from "./odoo";
import { correrSeguimiento } from "./correr";

export const ACCIONES_SEGUIMIENTO = ["pausar", "reanudar", "no_seguir", "retomar", "fecha", "mandar_ya", "no_es_asi"] as const;
export type AccionSeguimiento = (typeof ACCIONES_SEGUIMIENTO)[number];

export type ResultadoAccion = { ok: true; texto: string } | { ok: false; error: string; status: number };

const PERDIDA = new Set(["eligio_a_otro", "no_sigue"]);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const mal = (error: string, status = 409): ResultadoAccion => ({ ok: false, error, status });

type UltimoSeguimiento = { momento: string; fecha: string | null; leads: unknown; agendado: unknown };

async function ultimoSeguimiento(db: SupabaseClient, charlaId: string): Promise<UltimoSeguimiento | null> {
  const { data, error } = await db
    .from("cli_hilo")
    .select("momento, fecha:adjunto->>fecha, leads:adjunto->leads, agendado:adjunto->agendado")
    .eq("conversacion_id", charlaId)
    .eq("autor", "plantilla")
    .eq("direccion", "saliente")
    .neq("estado", "error")
    .in("adjunto->>plantilla", PLANTILLAS_SEGUIMIENTO)
    .order("momento", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as UltimoSeguimiento | null) ?? null;
}

/** Lo que dicen los avisos de la charla después del último seguimiento (pausa, no seguir). */
async function decisionActual(db: SupabaseClient, charlaId: string, desde: string) {
  const { data } = await db
    .from("cli_hilo")
    .select("texto, momento")
    .eq("conversacion_id", charlaId)
    .eq("direccion", "evento")
    .gt("momento", desde)
    .order("momento", { ascending: true })
    .limit(200);
  return decisionDePersona((data ?? []) as { texto: string | null; momento: string }[]);
}

const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export async function accionSeguimiento(
  db: SupabaseClient,
  charlaId: string,
  yo: { id: string; nombre: string },
  a: { accion: AccionSeguimiento; fecha?: string | null },
  ahora: Date = new Date(),
): Promise<ResultadoAccion> {
  const ultimo = await ultimoSeguimiento(db, charlaId);
  const leads = leadsDe(ultimo?.leads);
  if (!ultimo || !leads.length) return mal("Esta charla no tiene un seguimiento de Tomás: la propuesta se sigue a mano.");
  const hoy = hoyBA(ahora);
  const evento = (texto: string) => anotarEvento(db, charlaId, texto, yo.id);
  const actual = await decisionActual(db, charlaId, ultimo.momento);

  switch (a.accion) {
    case "pausar":
      if (actual.pausa) return { ok: true, texto: `Ya estaba en pausa (la pausó ${actual.pausa.nombre}).` };
      await evento(EVENTO_SEGUIMIENTO.pausa(yo.nombre));
      return { ok: true, texto: "Seguimiento en pausa: Tomás no le escribe hasta que lo reanudes." };
    case "reanudar":
      if (!actual.pausa) return { ok: true, texto: "No estaba en pausa." };
      await evento(EVENTO_SEGUIMIENTO.reanudar(yo.nombre));
      return { ok: true, texto: "Seguimiento reanudado: sale en la próxima corrida que le toque." };
    case "no_seguir":
      if (actual.noSeguir) return { ok: true, texto: `Tomás ya no la seguía (lo decidió ${actual.noSeguir.nombre}).` };
      await evento(EVENTO_SEGUIMIENTO.noSeguir(yo.nombre));
      return { ok: true, texto: "Tomás deja de seguirla. La oportunidad queda como está en Odoo: seguila a mano." };
    case "retomar":
      if (!actual.noSeguir) return { ok: true, texto: "Tomás ya la estaba siguiendo." };
      await evento(EVENTO_SEGUIMIENTO.retomar(yo.nombre));
      return { ok: true, texto: "La propuesta vuelve al seguimiento de Tomás." };
    case "fecha":
      return await cambiarFecha(db, { charlaId, leads, yo, hoy, fecha: a.fecha ?? null, evento });
    case "mandar_ya":
      return await mandarYa(db, { charlaId, leads, yo, hoy, ahora, ultimo, evento });
    case "no_es_asi":
      return await noEsAsi(db, { charlaId, yo, hoy, ultimo, evento });
  }
}

type Ctx = { charlaId: string; yo: { id: string; nombre: string }; hoy: string; evento: (texto: string) => Promise<void> };

async function feriados(hoy: string): Promise<Set<string>> {
  return new Set((await feriadosDelRango(hoy, sumarDias(hoy, 200)).catch(() => [])).map((f) => f.fecha));
}

/** «Cambiar la fecha»: el próximo contacto en Odoo (al día de oficina siguiente si cae feriado). */
async function cambiarFecha(_db: SupabaseClient, c: Ctx & { leads: number[]; fecha: string | null }): Promise<ResultadoAccion> {
  if (!c.fecha || !/^\d{4}-\d{2}-\d{2}$/.test(c.fecha)) return mal("Elegí la fecha del próximo contacto.", 400);
  if (c.fecha <= c.hoy) return mal("La fecha tiene que ser de mañana en adelante. Para hoy, usá «Mandar ya».", 400);
  if (c.fecha > sumarDias(c.hoy, 183)) return mal("Como mucho, dentro de 6 meses.", 400);
  const proximo = proximoContacto(c.fecha, 0, await feriados(c.hoy));
  try {
    const vigentes: number[] = [];
    for (const l of c.leads) if (await sigueEnSeguimiento(l)) vigentes.push(l);
    if (!vigentes.length) return mal("La oportunidad ya no está en seguimiento en Odoo (ganada, perdida o fuera de «Propuesta enviada»).");
    for (const l of vigentes) await cambiarProximo(l, { proximo, nota: `${c.yo.nombre} cambió la fecha del seguimiento desde la bandeja de WhatsApp.` });
  } catch (e) {
    return mal(`Odoo no respondió y la fecha no cambió: ${motivo(e)}`, 502);
  }
  await c.evento(EVENTO_SEGUIMIENTO.fecha(c.yo.nombre, proximo));
  return { ok: true, texto: `Próximo contacto: ${ddmm(proximo)}${proximo !== c.fecha ? " (el día de oficina siguiente)" : ""}.` };
}

/**
 * «Mandar ya»: el próximo contacto pasa a hoy y corre la corrida sólo para estas oportunidades.
 * Tomás lee la charla y decide con las reglas de siempre: puede saltearla (y lo dice por qué).
 */
async function mandarYa(
  db: SupabaseClient,
  c: Ctx & { leads: number[]; ahora: Date; ultimo: UltimoSeguimiento },
): Promise<ResultadoAccion> {
  if (!(await seguimientoActivo(db))) return mal("El seguimiento automático está apagado en Parámetros: no sale nada.");
  if (!esDiaDeOficina(c.hoy, await feriados(c.hoy))) return mal("Hoy no es día de oficina: el seguimiento sale el próximo día hábil.");
  // Mientras anda la corrida de las 10 (cuatro vueltas, hasta las 10:45 y unos minutos más), las
  // dos podrían leer la misma charla a la vez y mandarle dos mensajes (revisión de la etapa 4b).
  if (enLaCorrida(c.ahora)) return mal("Está andando la corrida de las 10: probá de nuevo después de las 10:55.");
  if ((c.ultimo.fecha ?? diaBA(new Date(c.ultimo.momento))) === c.hoy) return mal("Ya le salió un seguimiento hoy.");
  const vigentes: number[] = [];
  try {
    for (const l of c.leads) if (await sigueEnSeguimiento(l)) vigentes.push(l);
  } catch (e) {
    return mal(`Odoo no respondió: ${motivo(e)}`, 502);
  }
  if (!vigentes.length) return mal("La oportunidad ya no está en seguimiento en Odoo (ganada, perdida o fuera de «Propuesta enviada»).");
  try {
    for (const l of vigentes) await cambiarProximo(l, { proximo: c.hoy, nota: `${c.yo.nombre} pidió mandar el seguimiento ya, desde la bandeja de WhatsApp.` });
  } catch (e) {
    return mal(`Odoo no respondió y no salió nada: ${motivo(e)}`, 502);
  }
  // El aviso va antes de correr: saca la pausa (si la había) para que la corrida no la saltee.
  await c.evento(EVENTO_SEGUIMIENTO.mandarYa(c.yo.nombre));
  // Lo pidió una persona: sin los frenos de tiempo («escribió hace poco»), y Tomás lo sabe (JS, 15/12).
  const r = await correrSeguimiento(db, { soloLeads: vigentes, sinAviso: true, ahora: c.ahora, pedidoPor: c.yo.nombre });
  const filas = r.filas.filter((f) => vigentes.includes(f.leadId));
  const enviada = filas.find((f) => f.resultado === "enviado");
  if (enviada) return { ok: true, texto: `Salió el seguimiento: «${enviada.pregunta}».${enviada.error ? ` ${enviada.error}` : ""}` };
  const salteada = filas.find((f) => f.resultado === "salteado");
  if (salteada) return { ok: true, texto: `Tomás no le escribió: ${salteada.motivo}.${salteada.proximo ? ` Próximo contacto: ${ddmm(salteada.proximo)}.` : ""}` };
  const error = filas.find((f) => f.error);
  if (error) return mal(error.error ?? "No salió el seguimiento.", 502);
  return mal("La oportunidad no está en la lista de Tomás (sólo sigue las propuestas de Joaquín). Quedó para hoy en Odoo: seguila a mano.");
}

/**
 * «No es así» en «Contestaron»: deshace lo que marcó Tomás. Una perdida se vuelve a abrir en
 * Odoo y vuelve el seguimiento; una fecha que agendó vuelve al ritmo de siempre (7 días).
 */
async function noEsAsi(db: SupabaseClient, c: Ctx & { ultimo: UltimoSeguimiento }): Promise<ResultadoAccion> {
  const marcado = agendadoPorLead(c.ultimo.agendado);
  if (!marcado.length) return mal("Tomás no marcó nada en este seguimiento: no hay nada que deshacer.");
  // Ya lo deshizo alguien (dos personas a la vez, o dos clics) y el cliente no volvió a escribir:
  // no se reabre dos veces ni se dejan dos notas en Odoo.
  const { data: despues, error: eD } = await db
    .from("cli_hilo")
    .select("direccion, texto, momento")
    .eq("conversacion_id", c.charlaId)
    .in("direccion", ["entrante", "evento"])
    .gt("momento", c.ultimo.momento)
    .order("momento", { ascending: true })
    .limit(500);
  if (eD) throw new Error(eD.message);
  const filas = (despues ?? []) as { direccion: string; texto: string | null; momento: string }[];
  const ya = ultimaCorreccion(filas.filter((f) => f.direccion === "evento"));
  if (ya && !filas.some((f) => f.direccion === "entrante" && Date.parse(f.momento) > Date.parse(ya.at))) {
    return { ok: true, texto: `Ya lo había deshecho ${ya.nombre}.` };
  }
  const que = accionAgendada(c.ultimo.agendado)?.texto ?? "lo que marcó";
  const proximo = proximoContacto(c.hoy, DIAS_DESPUES_DE_ESCRIBIR, await feriados(c.hoy));
  const nota = `${c.yo.nombre} dijo «No es así» desde la bandeja de WhatsApp: deshizo lo que marcó Tomás (${que}).`;
  try {
    for (const m of marcado) {
      if (PERDIDA.has(m.resultado)) await reabrirPerdida(m.leadId, { proximo, nota });
      else await cambiarProximo(m.leadId, { proximo, nota });
    }
  } catch (e) {
    return mal(`Odoo no respondió y quedó como estaba: ${motivo(e)}`, 502);
  }
  await c.evento(EVENTO_SEGUIMIENTO.noEsAsi(c.yo.nombre, que, proximo));
  const reabrio = marcado.some((m) => PERDIDA.has(m.resultado));
  return { ok: true, texto: `Deshiciste lo que hizo Tomás: ${reabrio ? "la oportunidad se volvió a abrir y " : ""}vuelve a «Esperando respuesta». Próximo contacto: ${ddmm(proximo)}.` };
}
