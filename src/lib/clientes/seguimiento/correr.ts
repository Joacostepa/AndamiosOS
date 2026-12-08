// La corrida diaria del seguimiento de propuestas por Tomás (JS, 08/12). SOLO server-side.
//
// Para cada oportunidad de JS que vence hoy en «Para contactar hoy» y que tiene charla en el
// número de clientes (las demás se hablaron desde los celulares: siguen a mano):
//   1. lee la charla entera, las tarjetas pendientes y las notas de Odoo;
//   2. los bloqueos del código (reglas.ts): con uno, no sale nada;
//   3. Tomás decide (decidir.ts): escribirle con una pregunta propia o saltearla, y por qué;
//   4. si escribe: la plantilla «seguimiento_propuesta» (envio.ts → mandarSeguimiento), y en
//      Odoo «Registrar seguimiento» con el próximo contacto a 7 días;
//      si saltea: el próximo contacto a 10 días (o la fecha que dio el cliente), la nota con el
//      porqué, y una tarea para JS si hay algo que hacer;
//   5. al final, un aviso a JS con lo que pasó.
// Con `simular`, hace 1 a 3 y devuelve lo que haría, sin mandar ni escribir nada.

import type { SupabaseClient } from "@supabase/supabase-js";
import { crearAlertas } from "@/lib/alertas/servicio";
import { feriadosDelRango } from "@/lib/feriados/argentina";
import { telefonoWhatsapp } from "@/lib/panol/whatsapp";
import { hoyBA, sumarDias } from "@/lib/tablero/dias-habiles";
import { numeroClientes, variantesTelefono } from "@/lib/whatsapp/api";
import { leerFicha } from "../herramientas";
import { nombreParaPlantilla } from "../plantilla-propuesta";
import { mandarSeguimiento, YaSalio } from "../envio";
import { anotarEvento } from "../webhook";
import { telefonoLegible } from "../vista";
import { decidirSeguimiento, TEXTO_MOTIVO, type DecisionSeguimiento, type MensajeParaLeer } from "./decidir";
import {
  bloqueos as calcularBloqueos, esDiaDeOficina, fechaParaPosponer, intentoDeHoy, obraDelTitulo, proximoContacto, propuestaDelTitulo,
  TEXTO_BLOQUEO, validarPregunta, DIAS_DESPUES_DE_ESCRIBIR, type Bloqueo, type ItemSeguimiento,
} from "./reglas";
import { crearTarea, leadsParaHoy, notasDelLead, registrarEnviado, registrarSalteo, telefonoDelCliente, type LeadSeguimiento } from "./odoo";

/** Por ahora, sólo las de JS (08/12: «arrancamos con las mías»). */
export const TECNICO = "STEPANSKY, Joaquin";
const ESTADOS_TARJETA_PENDIENTE = ["pendiente", "ejecutando", "error", "falta_plantilla"];

export type FilaSeguimiento = {
  leadId: number;
  titulo: string;
  telefono: string | null;
  conversacionId: string | null;
  resultado: "enviado" | "salteado" | "sin_charla" | "error" | "simulado_envio" | "simulado_salteo";
  pregunta?: string | null;
  texto?: string | null;
  motivo?: string | null;
  resumen?: string | null;
  proximo?: string | null;
  tarea?: string | null;
  error?: string | null;
};

export type ResultadoSeguimiento = { fecha: string; habil: boolean; filas: FilaSeguimiento[] };

type Charla = { id: string; telefono: string; estado: string; opt_out: boolean; nombre_perfil: string | null; ficha: unknown };
type FilaHilo = { direccion: ItemSeguimiento["direccion"]; autor: ItemSeguimiento["autor"]; tipo: string; texto: string | null; transcripcion: string | null; adjunto: Record<string, unknown> | null; momento: string; autor_id: string | null };

const QUIEN: Record<string, string> = { cliente: "Cliente", ia: "Tomás", persona: "Equipo de ABA", sistema: "ABA (mensaje fijo)", plantilla: "ABA (plantilla)" };

function aMensaje(f: FilaHilo): MensajeParaLeer | null {
  const momento = new Date(f.momento).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
  if (f.direccion === "evento") return f.texto ? { momento, quien: "Aviso interno", texto: f.texto } : null;
  const t = f.texto?.trim();
  const archivo = typeof f.adjunto?.nombre === "string" ? ` (${f.adjunto.nombre})` : "";
  const texto =
    f.tipo === "audio" ? `[audio] ${f.transcripcion?.trim() || "(sin transcribir)"}`
    : f.tipo === "image" ? `[foto]${t ? ` ${t}` : ""}`
    : f.tipo === "document" ? `[archivo${archivo}]${t ? ` ${t}` : ""}`
    : f.tipo === "location" ? `[ubicación] ${t ?? ""}`
    : t || `[${f.tipo}]`;
  return { momento, quien: QUIEN[f.autor] ?? f.autor, texto };
}

async function charlaDe(db: SupabaseClient, telefono: string, numero: string): Promise<Charla | null> {
  const { data } = await db
    .from("cli_conversaciones")
    .select("id, telefono, estado, opt_out, nombre_perfil, ficha, ultimo_entrante_at")
    .in("telefono", variantesTelefono(telefono))
    .eq("phone_number_id", numero)
    .not("ultimo_entrante_at", "is", null)
    .order("ultimo_mensaje_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Charla | null) ?? null;
}

async function usuarioJS(db: SupabaseClient): Promise<string | null> {
  const { data } = await db.from("user_profiles").select("id").ilike("nombre", "joaqu%").ilike("apellido", "stepansky").eq("activo", true);
  return data?.length === 1 ? (data[0].id as string) : null;
}

export async function correrSeguimiento(db: SupabaseClient, o: { simular?: boolean; hoy?: string; soloLead?: number; ahora?: Date } = {}): Promise<ResultadoSeguimiento> {
  const ahora = o.ahora ?? new Date();
  const hoy = o.hoy ?? hoyBA(ahora);
  const feriados = new Set((await feriadosDelRango(hoy, sumarDias(hoy, 200)).catch(() => [])).map((f) => f.fecha));
  const habil = esDiaDeOficina(hoy, feriados);
  if (!habil && !o.simular) return { fecha: hoy, habil, filas: [] };
  const numero = numeroClientes();
  if (!numero) throw new Error("Falta el número de clientes (WHATSAPP_CLIENTES_PHONE_NUMBER_ID).");

  const leads = (await leadsParaHoy(TECNICO, hoy)).filter((l) => !o.soloLead || l.id === o.soloLead);
  // De a 3 a la vez: cada una es una lectura del modelo de unos segundos.
  const filas: FilaSeguimiento[] = new Array(leads.length);
  let siguiente = 0;
  await Promise.all(Array.from({ length: Math.min(3, leads.length) }, async () => {
    while (siguiente < leads.length) {
      const i = siguiente++;
      const lead = leads[i];
      try {
        filas[i] = await uno(db, lead, { hoy, ahora, feriados, numero, simular: !!o.simular });
      } catch (e) {
        filas[i] = { leadId: lead.id, titulo: lead.name, telefono: null, conversacionId: null, resultado: "error", error: e instanceof Error ? e.message : String(e) };
      }
    }
  }));
  if (!o.simular) await avisarResumen(db, hoy, filas).catch((e) => console.error("[seguimiento] aviso", e));
  return { fecha: hoy, habil, filas };
}

async function uno(
  db: SupabaseClient,
  lead: LeadSeguimiento,
  c: { hoy: string; ahora: Date; feriados: Set<string>; numero: string; simular: boolean },
): Promise<FilaSeguimiento> {
  const crudo = lead.phone || (lead.partner_id ? await telefonoDelCliente(lead.partner_id[0]) : null);
  const telefono = telefonoWhatsapp(crudo);
  const base: FilaSeguimiento = { leadId: lead.id, titulo: lead.name, telefono, conversacionId: null, resultado: "sin_charla" };
  if (!telefono) return base;
  const charla = await charlaDe(db, telefono, c.numero);
  // Sin charla en el número de clientes se habló desde un celular: Tomás no la puede leer.
  if (!charla) return base;
  base.conversacionId = charla.id;

  const [{ data: hilo }, { count: tarjetas }, notasOdoo] = await Promise.all([
    db.from("cli_hilo").select("direccion, autor, tipo, texto, transcripcion, adjunto, momento, autor_id").eq("conversacion_id", charla.id).order("momento", { ascending: true }).limit(400),
    // Sólo una cotización esperando el OK frena: las tarjetas de técnico quedan abiertas aunque la
    // propuesta ya haya salido (simulación del 08/12: 13 de 19 charlas tenían una).
    db.from("cli_aprobaciones").select("id", { count: "exact", head: true }).eq("conversacion_id", charla.id).eq("tipo", "precio").in("estado", ESTADOS_TARJETA_PENDIENTE),
    notasDelLead(lead.id),
  ]);
  const items = (hilo ?? []) as FilaHilo[];
  const bloqueos = calcularBloqueos({ hilo: items, optOut: !!charla.opt_out, tarjetasPendientes: tarjetas ?? 0, ahora: c.ahora });
  const ficha = leerFicha(charla.ficha, charla.telefono);
  const obra = ficha.direccion?.trim() || obraDelTitulo(lead.name) || "tu obra";
  const intento = intentoDeHoy(items);

  const decision = await decidirSeguimiento({
    hoy: c.hoy,
    titulo: lead.name,
    obra,
    intento,
    bloqueos,
    notasOdoo,
    mensajes: items.map(aMensaje).filter((m): m is MensajeParaLeer => !!m),
  });

  const pregunta = decision.enviar && !bloqueos.length ? validarPregunta(decision.pregunta) : null;
  const vaAEnviar = !!pregunta?.ok;
  const motivoSalteo = motivoDe(bloqueos, decision, pregunta && !pregunta.ok ? pregunta.motivo : null);
  const nombre = nombreParaPlantilla([ficha.contacto, ficha.nombre, charla.nombre_perfil, lead.contact_name || null]);

  if (vaAEnviar && pregunta?.ok) {
    const proximo = proximoContacto(c.hoy, DIAS_DESPUES_DE_ESCRIBIR, c.feriados);
    const fila: FilaSeguimiento = { ...base, resultado: c.simular ? "simulado_envio" : "enviado", pregunta: pregunta.texto, resumen: decision.resumen, proximo };
    if (c.simular) return fila;
    let texto: string;
    try {
      await mandarSeguimiento(db, charla.id, telefono, { nombre, obra, pregunta: pregunta.texto, leadId: lead.id, fecha: c.hoy });
      texto = (await db.from("cli_hilo").select("texto").eq("conversacion_id", charla.id).eq("adjunto->>fecha", c.hoy).eq("adjunto->>plantilla", "seguimiento_propuesta").order("created_at", { ascending: false }).limit(1).maybeSingle()).data?.texto ?? pregunta.texto;
    } catch (e) {
      if (e instanceof YaSalio) return { ...fila, resultado: "salteado", motivo: "ya salió hoy" };
      const m = e instanceof Error ? e.message : String(e);
      await anotarEvento(db, charla.id, `No salió el seguimiento de la propuesta (${lead.name.slice(0, 60)}): ${m.slice(0, 200)}`);
      return { ...fila, resultado: "error", error: m };
    }
    await anotarEvento(db, charla.id, `Tomás le hizo el seguimiento de la propuesta (oportunidad de Odoo ${lead.id}). Próximo contacto: ${proximo.slice(8, 10)}/${proximo.slice(5, 7)}.`);
    try {
      await registrarEnviado(lead.id, { texto: pregunta.texto, resumen: decision.resumen, proximo });
    } catch (e) {
      return { ...fila, texto, error: `Salió, pero no se registró en Odoo: ${e instanceof Error ? e.message : String(e)}` };
    }
    return { ...fila, texto };
  }

  const proximo = bloqueos.includes("tres_sin_respuesta") ? proximoContacto(c.hoy, 10, c.feriados) : fechaParaPosponer(decision.posponer_hasta, c.hoy, c.feriados);
  const tarea = tareaDe(bloqueos, decision);
  const fila: FilaSeguimiento = { ...base, resultado: c.simular ? "simulado_salteo" : "salteado", motivo: motivoSalteo, resumen: decision.resumen, proximo, tarea };
  if (c.simular) return fila;
  await registrarSalteo(lead.id, { motivo: motivoSalteo, resumen: decision.resumen, proximo });
  if (tarea) {
    const propuesta = propuestaDelTitulo(lead.name);
    await crearTarea(lead.id, { resumen: `${propuesta ? `${propuesta}: ` : ""}${tarea}`, detalle: `${tarea}\n\nLo que leyó Tomás: ${decision.resumen}\nCharla: ${telefonoLegible(telefono)}.`, fecha: proximoContacto(c.hoy, 1, c.feriados), usuarioId: lead.user_id ? lead.user_id[0] : null });
  }
  return fila;
}

function motivoDe(b: Bloqueo[], d: DecisionSeguimiento, preguntaMala: string | null): string {
  if (b.length) return b.map((x) => TEXTO_BLOQUEO[x]).join("; ");
  if (preguntaMala) return `la pregunta que armó Tomás no servía (${preguntaMala})`;
  return d.motivo ? TEXTO_MOTIVO[d.motivo] : "Tomás decidió no escribirle hoy";
}

function tareaDe(b: Bloqueo[], d: DecisionSeguimiento): string | null {
  if (b.includes("tres_sin_respuesta")) return "Recibió 3 seguimientos sin contestar: ver si se cierra como perdida (motivo «No contestó»)";
  if (b.includes("le_debemos_respuesta")) return d.tarea?.trim() || "El cliente escribió y nadie le contestó: contestarle";
  if (d.motivo === "contrato_a_otro" || d.motivo === "no_sigue") return d.tarea?.trim() || "Ver si se marca perdida";
  return d.tarea?.trim() || null;
}

async function avisarResumen(db: SupabaseClient, hoy: string, filas: FilaSeguimiento[]): Promise<void> {
  const conCharla = filas.filter((f) => f.resultado !== "sin_charla");
  if (!conCharla.length) return;
  const js = await usuarioJS(db);
  const enviados = conCharla.filter((f) => f.resultado === "enviado");
  const salteados = conCharla.filter((f) => f.resultado === "salteado");
  const errores = conCharla.filter((f) => f.resultado === "error" || f.error);
  const corto = (t: string) => t.split(/\s+[—–-]\s+/).slice(0, 3).join(" — ").slice(0, 70);
  const lineas = [
    ...enviados.map((f) => `✉️ ${corto(f.titulo)}: «${f.pregunta}»`),
    ...salteados.map((f) => `⏭️ ${corto(f.titulo)}: no se le escribió (${f.motivo}). Próximo: ${f.proximo?.slice(8, 10)}/${f.proximo?.slice(5, 7)}${f.tarea ? `. Tarea: ${f.tarea}` : ""}`),
    ...errores.map((f) => `⚠️ ${corto(f.titulo)}: ${f.error}`),
  ];
  await crearAlertas(db, [{
    tipo: "asistente_aviso",
    clave: `seguimiento_propuestas:${hoy}`,
    titulo: `Seguimiento de hoy: ${enviados.length} ${enviados.length === 1 ? "mensaje" : "mensajes"}, ${salteados.length} ${salteados.length === 1 ? "salteada" : "salteadas"}${errores.length ? `, ${errores.length} con error` : ""}`,
    descripcion: lineas.join("\n").slice(0, 3000),
    prioridad: errores.length ? "alta" : "media",
    enlace: "/comercial/clientes",
    ...(js ? { destinatarioId: js } : { destinatarioRol: "comercial" as const }),
  }]);
}
