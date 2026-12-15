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
//
// Etapa 4b del rediseño de Comercial: si una persona pausó el seguimiento o dijo que Tomás no lo
// siga (avisos del hilo, en-bandeja.ts → decisionDePersona), no se le escribe ni se toca Odoo; y
// cada salteo queda en la charla con su motivo y el próximo contacto (EVENTO_SEGUIMIENTO.salteo).
// «Mandar ya» desde la bandeja corre esto mismo sólo para sus oportunidades (`soloLeads`).

import type { SupabaseClient } from "@supabase/supabase-js";
import { crearAlertas } from "@/lib/alertas/servicio";
import { feriadosDelRango } from "@/lib/feriados/argentina";
import { telefonoWhatsapp } from "@/lib/panol/whatsapp";
import { hoyBA, sumarDias } from "@/lib/tablero/dias-habiles";
import { numeroClientes, variantesTelefono } from "@/lib/whatsapp/api";
import { leerFicha } from "../herramientas";
import { nombreParaPlantilla } from "../plantilla-propuesta";
import { mandarSeguimiento, TopeDelDia, YaSalio } from "../envio";
import { anotarEvento, charlaPara } from "../webhook";
import { iaClientesActiva } from "../interruptor";
import { telefonoLegible } from "../vista";
import { decidirSeguimiento, TEXTO_MOTIVO, type DecisionSeguimiento, type MensajeParaLeer } from "./decidir";
import {
  bloqueos as calcularBloqueos, bloqueosParaMandarYa, esDiaDeOficina, fechaParaPosponer, intentoDeHoy, obraDelTitulo, proximoContacto, propuestaDelTitulo,
  TEXTO_BLOQUEO, validarPregunta, DIAS_DESPUES_DE_ESCRIBIR, INTENTO_DESPEDIDA, DIAS_NUESTRO_RECIENTE, DIAS_RESPUESTA_RECIENTE, PLANTILLA_NUMERO_NUEVO, TOPE_PRESENTACIONES_DIA, esSeguimiento, type Bloqueo, type ItemSeguimiento,
} from "./reglas";
import { decisionVigente, EVENTO_SEGUIMIENTO } from "./en-bandeja";
import { cerrarPerdida, contactoDelTelefono, crearTarea, datosDelCliente, leadsParaHoy, notasDelLead, registrarEnviado, registrarSalteo, sigueEnSeguimiento, type LeadSeguimiento } from "./odoo";

/** Por ahora, sólo las de JS (08/12: «arrancamos con las mías»). */
export const TECNICO = "STEPANSKY, Joaquin";
const ESTADOS_TARJETA_PENDIENTE = ["pendiente", "ejecutando", "error", "falta_plantilla"];

export type FilaSeguimiento = {
  leadId: number;
  titulo: string;
  telefono: string | null;
  conversacionId: string | null;
  /** en_pausa / no_sigue: una persona lo pausó o dijo que Tomás no lo siga (no se toca Odoo). */
  resultado: "enviado" | "salteado" | "sin_charla" | "error" | "cerrada" | "simulado_envio" | "simulado_salteo" | "en_pausa" | "no_sigue";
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
type FilaHilo = { direccion: ItemSeguimiento["direccion"]; autor: ItemSeguimiento["autor"]; tipo: string; texto: string | null; transcripcion: string | null; adjunto: Record<string, unknown> | null; momento: string; estado: string | null };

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
  return { momento, quien: QUIEN[f.autor] ?? f.autor, texto: f.estado === "error" ? `${texto} (no le llegó)` : texto };
}

async function charlaDe(db: SupabaseClient, telefono: string, numero: string): Promise<Charla | null> {
  const { data } = await db
    .from("cli_conversaciones")
    .select("id, telefono, estado, opt_out, nombre_perfil, ficha, ultimo_entrante_at")
    .in("telefono", variantesTelefono(telefono))
    .eq("phone_number_id", numero)
    // Cualquier charla, aunque el cliente nunca haya escrito (sólo le llegó la presentación o una
    // propuesta): si ya hay charla, el seguimiento sigue por ahí y nunca se vuelve a presentar el
    // número (revisión 08/12).
    .order("ultimo_mensaje_at", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();
  return (data as Charla | null) ?? null;
}

async function usuarioJS(db: SupabaseClient): Promise<string | null> {
  const { data } = await db.from("user_profiles").select("id").ilike("nombre", "joaqu%").ilike("apellido", "stepansky").eq("activo", true);
  return data?.length === 1 ? (data[0].id as string) : null;
}

/** Tope de la corrida: la función tiene 300 s. Lo que no entra queda para mañana (sigue vencido). */
/** No se empieza otra charla después de esto: lo que queda (modelo, envío, Odoo) entra en 300 s. */
const PRESUPUESTO_MS = 150_000;
const MAX_CHARLAS = 40;

/** `charla` null: el cliente venía hablando por el celular de JS; el primer mensaje presenta el número. */
type Grupo = { charla: Charla | null; telefono: string; leads: LeadSeguimiento[]; nombreCliente: string | null };

/**
 * A quién se saluda (JS, 09/12): la persona de ese celular, nunca la empresa ni el consorcio. El
 * que dio en la charla, el contacto de Odoo con ese celular, el de la oportunidad, el perfil de
 * WhatsApp si parece un nombre y el cliente sólo si es una persona («PÉREZ, Ana»). Sin ninguno,
 * «cómo estás» (y el seguimiento no sale: queda para hacerlo a mano).
 */
async function nombreDelCelular(g: Grupo, ficha: { contacto?: string | null; nombre?: string | null } | null): Promise<string> {
  const delTelefono = await contactoDelTelefono(g.telefono).catch(() => null);
  return nombreParaPlantilla(
    [ficha?.contacto, delTelefono, ...g.leads.map((l) => l.contact_name || null), ficha?.nombre, g.charla?.nombre_perfil, g.nombreCliente?.includes(",") ? g.nombreCliente : null],
    { soloPersonas: true },
  );
}

export async function correrSeguimiento(
  db: SupabaseClient,
  o: {
    simular?: boolean; hoy?: string; soloLead?: number; soloLeads?: number[]; sinAviso?: boolean; ahora?: Date;
    /** Quién apretó «Mandar ya» (acciones.ts): sin los frenos de tiempo, y Tomás lo sabe al decidir. */
    pedidoPor?: string | null;
  } = {},
): Promise<ResultadoSeguimiento> {
  const inicio = Date.now();
  const ahora = o.ahora ?? new Date();
  const hoy = o.hoy ?? hoyBA(ahora);
  const feriados = new Set((await feriadosDelRango(hoy, sumarDias(hoy, 200)).catch(() => [])).map((f) => f.fecha));
  const habil = esDiaDeOficina(hoy, feriados);
  if (!habil && !o.simular) return { fecha: hoy, habil, filas: [] };
  const numero = numeroClientes();
  if (!numero) throw new Error("Falta el número de clientes (WHATSAPP_CLIENTES_PHONE_NUMBER_ID).");

  // 1. A qué charla va cada oportunidad, y un grupo por charla: un solo mensaje por cliente
  //    aunque tenga varias propuestas vencidas (la skill: «varias propuestas, un solo mensaje»).
  const leads = (await leadsParaHoy(TECNICO, hoy)).filter((l) => (!o.soloLead || l.id === o.soloLead) && (!o.soloLeads || o.soloLeads.includes(l.id)));
  const filas: FilaSeguimiento[] = [];
  const grupos = new Map<string, Grupo>();
  const resueltos = await Promise.all(leads.map((lead, i) => new Promise<void>((r) => setTimeout(r, Math.floor(i / 5) * 50)).then(async () => {
    try {
      const cliente = !lead.phone && lead.partner_id ? await datosDelCliente(lead.partner_id[0]) : null;
      const telefono = telefonoWhatsapp(lead.phone || cliente?.telefono || null);
      return { lead, telefono, charla: telefono ? await charlaDe(db, telefono, numero) : null, error: null as string | null };
    } catch (e) {
      return { lead, telefono: null, charla: null, error: e instanceof Error ? e.message : String(e) };
    }
  })));
  for (const { lead, telefono: tel, charla: ch, error } of resueltos) {
    if (error) {
      filas.push({ leadId: lead.id, titulo: lead.name, telefono: null, conversacionId: null, resultado: "error", error });
      continue;
    }
    try {
      const telefono = tel;
      const charla = ch;
      if (!telefono) {
        filas.push({ leadId: lead.id, titulo: lead.name, telefono, conversacionId: null, resultado: "sin_charla" });
        continue;
      }
      // Sin charla en el número de clientes, se habló desde el celular de JS: el primer mensaje
      // sale desde este número, presentándolo, con lo que dicen las notas de Odoo (JS, 08/12).
      // Un mensaje por cliente: si un mismo teléfono (un administrador) está en oportunidades de
      // clientes distintos, no se mezclan en un mensaje (revisión 08/12).
      const clave = `${charla ? charla.id : `tel:${telefono}`}:${lead.partner_id ? lead.partner_id[0] : lead.id}`;
      const g = grupos.get(clave) ?? { charla, telefono, leads: [], nombreCliente: lead.partner_id ? lead.partner_id[1] : null };
      g.leads.push(lead);
      grupos.set(clave, g);
    } catch (e) {
      filas.push({ leadId: lead.id, titulo: lead.name, telefono: null, conversacionId: null, resultado: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  // 2. Primero las que ya hablan con Tomás; después las presentaciones del número nuevo, hasta el
  //    tope del día. Lo que no entra sigue vencido y sale otro día.
  const { count: yaPresentadas } = await db
    .from("cli_hilo")
    .select("id", { count: "exact", head: true })
    .eq("autor", "plantilla")
    .eq("adjunto->>plantilla", PLANTILLA_NUMERO_NUEVO.nombre)
    .eq("adjunto->>fecha", hoy)
    .neq("estado", "error");
  const cupo = Math.max(0, TOPE_PRESENTACIONES_DIA - (yaPresentadas ?? 0));
  const todos = [...grupos.values()];
  const cola = [...todos.filter((g) => g.charla), ...todos.filter((g) => !g.charla).slice(0, cupo)].slice(0, MAX_CHARLAS);
  // De a 5 a la vez: cada una es una lectura del modelo de unos segundos.
  let siguiente = 0;
  await Promise.all(Array.from({ length: Math.min(5, cola.length) }, async () => {
    while (siguiente < cola.length && Date.now() - inicio < PRESUPUESTO_MS) {
      const g = cola[siguiente++];
      try {
        const ctx = { hoy, ahora, feriados, simular: !!o.simular, pedidoPor: o.pedidoPor ?? null };
        filas.push(...(g.charla ? await unGrupo(db, { ...g, charla: g.charla }, ctx) : await unGrupoNuevo(db, g, { ...ctx, numero })));
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        filas.push(...g.leads.map((l) => ({ leadId: l.id, titulo: l.name, telefono: g.telefono, conversacionId: g.charla?.id ?? null, resultado: "error" as const, error })));
      }
    }
  }));
  // Un renglón por oportunidad en los logs de Vercel: qué hizo cada corrida con cada una, también
  // lo que no va al aviso (sin charla, no la sigue). Sin esto no se pudo saber por qué S03089 no
  // avanzaba (JS, 14/12).
  console.log(`[seguimiento] ${hoy}${o.simular ? " (simulación)" : ""}: ${leads.length} vencidas, ${grupos.size} clientes, ${siguiente} leídos, ${((Date.now() - inicio) / 1000).toFixed(0)} s`);
  for (const f of filas) console.log(`[seguimiento] ${f.leadId} ${f.resultado}${f.motivo ? ` · ${f.motivo}` : ""}${f.error ? ` · ${f.error}` : ""}`);
  if (!o.simular && !o.sinAviso) await avisarResumen(db, hoy, filas, grupos.size - siguiente).catch((e) => console.error("[seguimiento] aviso", e));
  return { fecha: hoy, habil, filas };
}

async function unGrupo(
  db: SupabaseClient,
  g: Grupo & { charla: Charla },
  c: { hoy: string; ahora: Date; feriados: Set<string>; simular: boolean; pedidoPor?: string | null },
): Promise<FilaSeguimiento[]> {
  const { charla, telefono } = g;
  const filaDe = (lead: LeadSeguimiento, x: Partial<FilaSeguimiento>): FilaSeguimiento => ({ leadId: lead.id, titulo: lead.name, telefono, conversacionId: charla.id, resultado: "salteado", ...x });

  // Lo más NUEVO de la charla (revisión 08/12: antes se leían los 400 más viejos).
  const [{ data: hiloDesc }, { count: tarjetas }, notasPorLead] = await Promise.all([
    db.from("cli_hilo").select("direccion, autor, tipo, texto, transcripcion, adjunto, momento, estado").eq("conversacion_id", charla.id).order("momento", { ascending: false }).limit(400),
    // Sólo una cotización esperando el OK frena: las tarjetas de técnico quedan abiertas aunque la
    // propuesta ya haya salido (simulación del 08/12: 13 de 19 charlas tenían una).
    db.from("cli_aprobaciones").select("id", { count: "exact", head: true }).eq("conversacion_id", charla.id).eq("tipo", "precio").in("estado", ESTADOS_TARJETA_PENDIENTE),
    Promise.all(g.leads.map((l) => notasDelLead(l.id))),
  ]);
  const items = ((hiloDesc ?? []) as FilaHilo[]).reverse();

  // Salió un seguimiento pero Odoo no lo registró (la oportunidad sigue vencida desde ese día):
  // se registra ahora, en vez de saltearla con una nota falsa (revisión 08/12).
  const sinRegistrar = g.leads.filter((l) => items.some((it) => esSeguimiento(it) && it.estado !== "error" && Array.isArray(it.adjunto?.leads) && (it.adjunto.leads as number[]).includes(l.id) && typeof it.adjunto.fecha === "string" && it.adjunto.fecha < c.hoy && l.x_aba_seg_proximo_contacto && it.adjunto.fecha >= l.x_aba_seg_proximo_contacto));
  if (sinRegistrar.length) {
    const out: FilaSeguimiento[] = [];
    for (const l of sinRegistrar) {
      const ultimo = items.filter((it) => esSeguimiento(it) && it.estado !== "error" && (it.adjunto?.leads as number[] | undefined)?.includes(l.id)).at(-1)!;
      const proximo = proximoContacto(String(ultimo.adjunto!.fecha), DIAS_DESPUES_DE_ESCRIBIR, c.feriados);
      if (!c.simular) await registrarEnviado(l.id, { texto: ultimo.texto ?? "", resumen: "Se registra el seguimiento que salió y no había quedado en Odoo.", proximo });
      out.push(filaDe(l, { resultado: c.simular ? "simulado_envio" : "enviado", motivo: "registro pendiente de un seguimiento que ya había salido", proximo }));
    }
    const resto = g.leads.filter((l) => !sinRegistrar.includes(l));
    return resto.length ? [...out, ...(await unGrupo(db, { ...g, leads: resto }, c))] : out;
  }

  // Una persona lo pausó o dijo que Tomás no lo siga (etapa 4b): no se le escribe ni se toca Odoo.
  // La oportunidad sigue vencida en Odoo: si la reanudan, sale en la corrida siguiente.
  // Sólo lo decidido después de la última propuesta que salió (decisionVigente): una propuesta
  // nueva no queda frenada por un «No seguir» de la anterior.
  const persona = decisionVigente(items);
  if (persona.noSeguir) return g.leads.map((l) => filaDe(l, { resultado: "no_sigue", motivo: `no la sigue: lo decidió ${persona.noSeguir!.nombre}` }));
  if (persona.pausa) return g.leads.map((l) => filaDe(l, { resultado: "en_pausa", motivo: `en pausa: la pausó ${persona.pausa!.nombre}` }));

  const notasOdoo = notasPorLead.flat();
  const seguimientosOdoo = notasOdoo.filter((n) => /mensaje de seguimiento enviado/i.test(n.texto)).map((n) => `${n.fecha.replace(" ", "T")}:00Z`);
  // ¿La fecha de hoy la acordó Tomás con el cliente después de su última respuesta?
  const ultimoEntrante = items.filter((it) => it.direccion === "entrante" && it.estado !== "error").at(-1)?.momento ?? null;
  const acuerdo = notasOdoo.filter((n) => /Respondió por WhatsApp \(Tomás\)/.test(n.texto)).map((n) => `${n.fecha.replace(" ", "T")}:00Z`).sort().at(-1);
  const ultimaPersona = items.filter((it) => it.direccion === "saliente" && it.autor === "persona").at(-1)?.momento ?? null;
  // Si después del acuerdo le escribió alguien del equipo, vale «le escribimos hace poco».
  const fechaAcordada = !!ultimoEntrante && !!acuerdo && acuerdo >= ultimoEntrante.slice(0, 16) && !(ultimaPersona && ultimaPersona.slice(0, 16) > acuerdo.slice(0, 16));
  const todos = calcularBloqueos({ hilo: items, optOut: !!charla.opt_out, tarjetasPendientes: tarjetas ?? 0, ahora: c.ahora, estadoCharla: charla.estado, seguimientosOdoo, fechaAcordada });
  const bloqueos = c.pedidoPor ? bloqueosParaMandarYa(todos) : todos;
  const ficha = leerFicha(charla.ficha, charla.telefono);
  // La obra de la oportunidad, no la de la charla (que puede ser de otro pedido más nuevo).
  const obras = [...new Set(g.leads.map((l) => obraDelTitulo(l.name)).filter((x): x is string => !!x))];
  const obra = obras.length ? obras.slice(0, 2).join(" y ") : ficha.direccion?.trim() || "tu obra";
  const intento = intentoDeHoy(items);

  // No contestó tampoco la despedida: se cierra como perdida («No contestó»), sin modelo. Salvo que
  // la charla la tenga alguien, haya algo pendiente nuestro o el cliente haya pedido algo.
  if (bloqueos.includes("sin_respuesta_tras_despedida") && !bloqueos.some((b) => b === "charla_con_persona" || b === "pendiente_nuestro" || b === "le_debemos_respuesta")) {
    const nota = `Cerrada por Tomás: no contestó ${INTENTO_DESPEDIDA} seguimientos por WhatsApp; el último le avisaba que cerrábamos el seguimiento.`;
    if (c.simular) return g.leads.map((l) => filaDe(l, { resultado: "simulado_salteo", motivo: "se cierra como perdida (no contestó)", resumen: nota }));
    const out: FilaSeguimiento[] = [];
    for (const l of g.leads) {
      try {
        if (await sigueEnSeguimiento(l.id)) await cerrarPerdida(l.id, nota);
        out.push(filaDe(l, { resultado: "cerrada", motivo: "no contestó: se cerró como perdida", resumen: nota }));
      } catch (e) {
        out.push(filaDe(l, { resultado: "error", error: `No se pudo cerrar en Odoo: ${e instanceof Error ? e.message : String(e)}` }));
      }
    }
    await anotarEvento(db, charla.id, `Tomás cerró el seguimiento: no contestó ${INTENTO_DESPEDIDA} mensajes. ${g.leads.length > 1 ? "Las propuestas quedaron" : "La propuesta quedó"} perdida en Odoo («No contestó»). Si escribe, lo atiende Tomás.`).catch(() => {});
    return out;
  }

  const decision = await decidirSeguimiento({
    hoy: c.hoy,
    titulos: g.leads.map((l) => l.name),
    obra,
    intento,
    bloqueos,
    notasOdoo,
    mensajes: items.map(aMensaje).filter((m): m is MensajeParaLeer => !!m),
    pedidoPor: c.pedidoPor ?? null,
  });

  const nombre = await nombreDelCelular(g, ficha);
  const sinNombre = nombre === "cómo estás";
  const pregunta = decision.enviar && !bloqueos.length && !sinNombre ? validarPregunta(decision.pregunta, { despedida: intento === INTENTO_DESPEDIDA }) : null;

  if (pregunta?.ok) {
    const proximo = proximoContacto(c.hoy, DIAS_DESPUES_DE_ESCRIBIR, c.feriados);
    const base = { pregunta: pregunta.texto, resumen: decision.resumen, proximo };
    if (c.simular) return g.leads.map((l) => filaDe(l, { ...base, resultado: "simulado_envio" }));
    try {
      await mandarSeguimiento(db, charla.id, telefono, { nombre, obra, pregunta: pregunta.texto, leads: g.leads.map((l) => l.id), fecha: c.hoy, intento, contexto: decision.resumen, propuestas: g.leads.map((l) => propuestaDelTitulo(l.name)).filter((x): x is string => !!x) });
    } catch (e) {
      if (e instanceof YaSalio) return g.leads.map((l) => filaDe(l, { ...base, resultado: "salteado", motivo: "ya le salió un seguimiento hoy" }));
      const m = e instanceof Error ? e.message : String(e);
      await anotarEvento(db, charla.id, `No salió el seguimiento de la propuesta: ${m.slice(0, 200)}`).catch(() => {});
      return g.leads.map((l) => filaDe(l, { ...base, resultado: "error", error: `No salió: ${m}` }));
    }
    // Si contesta, Tomás no lo saluda como a un cliente nuevo (revisión 08/12).
    await db.from("cli_conversaciones").update({ ia_saludo_at: new Date().toISOString() }).eq("id", charla.id).is("ia_saludo_at", null).then(() => {}, () => {});
    await anotarEvento(db, charla.id, `Tomás le hizo el seguimiento de ${g.leads.length > 1 ? `${g.leads.length} propuestas` : "la propuesta"} (Odoo ${g.leads.map((l) => l.id).join(", ")}). Próximo contacto: ${proximo.slice(8, 10)}/${proximo.slice(5, 7)}.`).catch(() => {});
    const out: FilaSeguimiento[] = [];
    for (const l of g.leads) {
      try {
        await registrarEnviado(l.id, { texto: pregunta.texto, resumen: decision.resumen, proximo });
        out.push(filaDe(l, { ...base, resultado: "enviado" }));
      } catch (e) {
        // Mañana la corrida ve el mensaje y lo registra (sinRegistrar, arriba).
        out.push(filaDe(l, { ...base, resultado: "enviado", error: `Salió, pero no se registró en Odoo (se reintenta mañana): ${e instanceof Error ? e.message : String(e)}` }));
      }
    }
    return out;
  }

  return saltear(db, g.leads, { telefono, conversacionId: charla.id }, decision, bloqueos, pregunta && !pregunta.ok ? pregunta.motivo : null, sinNombre && decision.enviar && !bloqueos.length, c);
}

/** No se le escribe hoy: la fecha nueva, la nota y, si hace falta, una tarea (una por cliente). */
async function saltear(
  db: SupabaseClient,
  leads: LeadSeguimiento[],
  donde: { telefono: string; conversacionId: string | null },
  decision: DecisionSeguimiento,
  bloqueos: Bloqueo[],
  preguntaMala: string | null,
  sinNombre: boolean,
  c: { hoy: string; feriados: Set<string>; simular: boolean },
): Promise<FilaSeguimiento[]> {
  const { telefono } = donde;
  const filaDe = (lead: LeadSeguimiento, x: Partial<FilaSeguimiento>): FilaSeguimiento => ({ leadId: lead.id, titulo: lead.name, telefono, conversacionId: donde.conversacionId, resultado: "salteado", ...x });
  const motivo = motivoDe(bloqueos, decision, preguntaMala, sinNombre);
  const dias = decision.motivo === "pendiente_nuestro" || bloqueos.includes("le_debemos_respuesta") ? 7 : null;
  const proximo = dias ? proximoContacto(c.hoy, dias, c.feriados) : fechaParaPosponer(decision.posponer_hasta, c.hoy, c.feriados);
  const tarea = sinNombre ? "No sabemos cómo se llama el cliente: completar el contacto para que Tomás le pueda escribir" : tareaDe(bloqueos, decision);
  const base = { motivo, resumen: decision.resumen, proximo, tarea };
  if (c.simular) return leads.map((l) => filaDe(l, { ...base, resultado: "simulado_salteo" }));
  const out: FilaSeguimiento[] = [];
  let registrado = false;
  for (const [i, l] of leads.entries()) {
    try {
      await registrarSalteo(l.id, { motivo, resumen: decision.resumen, proximo });
      registrado = true;
      if (tarea && i === 0) {
        const propuestas = leads.map((x) => propuestaDelTitulo(x.name)).filter(Boolean).join(", ");
        await crearTarea(l.id, { resumen: `${propuestas ? `${propuestas}: ` : ""}${tarea}`, detalle: `${tarea}\n\nLo que leyó Tomás: ${decision.resumen}\nTeléfono: ${telefonoLegible(telefono)}.`, fecha: proximoContacto(c.hoy, 1, c.feriados), usuarioId: l.user_id ? l.user_id[0] : null });
      }
      out.push(filaDe(l, { ...base, resultado: "salteado" }));
    } catch (e) {
      out.push(filaDe(l, { ...base, resultado: "error", error: `No se pudo registrar en Odoo: ${e instanceof Error ? e.message : String(e)}` }));
    }
  }
  // El salteo queda en la charla, con el motivo y el próximo contacto (etapa 4b): la bandeja lo
  // muestra en «Seguimientos» sin ir a Odoo.
  if (registrado && donde.conversacionId) await anotarEvento(db, donde.conversacionId, EVENTO_SEGUIMIENTO.salteo(motivo, proximo)).catch(() => {});
  return out;
}

/**
 * El primer seguimiento desde el número de Tomás a un cliente que venía hablando por el celular de
 * JS: no hay charla que leer, así que Tomás lee las notas de Odoo (la skill dejó ahí lo que se le
 * mandó y lo que contestó). Sale con la plantilla que presenta el número; desde entonces la charla
 * queda acá. La charla se crea (o se reabre) sólo si sale el mensaje.
 */
async function unGrupoNuevo(
  db: SupabaseClient,
  g: Grupo,
  c: { hoy: string; ahora: Date; feriados: Set<string>; simular: boolean; numero: string; pedidoPor?: string | null },
): Promise<FilaSeguimiento[]> {
  const { telefono } = g;
  const filaDe = (lead: LeadSeguimiento, x: Partial<FilaSeguimiento>, conv: string | null = null): FilaSeguimiento => ({ leadId: lead.id, titulo: lead.name, telefono, conversacionId: conv, resultado: "salteado", ...x });
  const { data: baja } = await db.from("cli_conversaciones").select("id").in("telefono", variantesTelefono(telefono)).eq("phone_number_id", c.numero).eq("opt_out", true).limit(1);
  const notasOdoo = (await Promise.all(g.leads.map((l) => notasDelLead(l.id)))).flat();
  const enIso = (f: string) => `${f.replace(" ", "T")}:00Z`;
  const t = c.ahora.getTime();
  const bloqueos: Bloqueo[] = [];
  if (baja?.length) bloqueos.push("dio_de_baja");
  if (notasOdoo.some((n) => /mensaje de seguimiento enviado/i.test(n.texto) && t - Date.parse(enIso(n.fecha)) < DIAS_NUESTRO_RECIENTE * 86_400_000)) bloqueos.push("seguimiento_manual_reciente");
  if (notasOdoo.some((n) => /el cliente respondió/i.test(n.texto) && t - Date.parse(enIso(n.fecha)) < DIAS_RESPUESTA_RECIENTE * 86_400_000)) bloqueos.push("respondio_hace_poco");
  const obras = [...new Set(g.leads.map((l) => obraDelTitulo(l.name)).filter((x): x is string => !!x))];
  const obra = obras.length ? obras.slice(0, 2).join(" y ") : "tu obra";

  const decision = await decidirSeguimiento({ hoy: c.hoy, titulos: g.leads.map((l) => l.name), obra, intento: 1, bloqueos: c.pedidoPor ? bloqueosParaMandarYa(bloqueos) : bloqueos, notasOdoo, mensajes: [], numeroNuevo: true, pedidoPor: c.pedidoPor ?? null });
  const nombre = await nombreDelCelular(g, g.charla ? leerFicha(g.charla.ficha, g.telefono) : null);
  const sinNombre = nombre === "cómo estás";
  const pregunta = decision.enviar && !bloqueos.length && !sinNombre && obras.length ? validarPregunta(decision.pregunta) : null;

  if (pregunta?.ok) {
    const proximo = proximoContacto(c.hoy, DIAS_DESPUES_DE_ESCRIBIR, c.feriados);
    const base = { pregunta: pregunta.texto, resumen: decision.resumen, proximo, motivo: "primer mensaje desde el número de Tomás" };
    if (c.simular) return g.leads.map((l) => filaDe(l, { ...base, resultado: "simulado_envio" }));
    const charla = await charlaPara(db, telefono, c.numero, null, { iaActiva: await iaClientesActiva(db), reabrirCon: "Se reabrió para el seguimiento de la propuesta (primer mensaje desde el número de Tomás)." });
    // Una charla que apareció mientras tanto (el cliente escribió) no se presenta: sigue mañana por
    // el camino de siempre (revisión 08/12: podía ser una charla de alguien del equipo).
    if (!charla.nueva) return g.leads.map((l) => filaDe(l, { ...base, resultado: "salteado", motivo: "apareció una charla con este número: se sigue mañana" }, charla.id));
    const cambios: Record<string, unknown> = { ia_saludo_at: new Date().toISOString() };
    const partner = g.leads.find((l) => l.partner_id)?.partner_id;
    if (partner) cambios.partner_id = partner[0];
    await db.from("cli_conversaciones").update(cambios).eq("id", charla.id).then(() => {}, () => {});
    try {
      await mandarSeguimiento(db, charla.id, telefono, { nombre, obra, pregunta: pregunta.texto, leads: g.leads.map((l) => l.id), fecha: c.hoy, intento: 1, numeroNuevo: true, contexto: decision.resumen, propuestas: g.leads.map((l) => propuestaDelTitulo(l.name)).filter((x): x is string => !!x) });
    } catch (e) {
      // Si no salió, la charla creada para esto se cierra (salvo que el cliente haya escrito justo).
      await db.from("cli_conversaciones").update({ estado: "cerrada", cerrada_at: new Date().toISOString() }).eq("id", charla.id).is("ultimo_entrante_at", null).then(() => {}, () => {});
      if (e instanceof TopeDelDia) return g.leads.map((l) => filaDe(l, { ...base, resultado: "salteado", motivo: "ya salieron las presentaciones de hoy: sigue otro día" }, charla.id));
      if (e instanceof YaSalio) return g.leads.map((l) => filaDe(l, { ...base, resultado: "salteado", motivo: "ya le salió un seguimiento hoy" }, charla.id));
      const m = e instanceof Error ? e.message : String(e);
      await anotarEvento(db, charla.id, `No salió el primer seguimiento desde este número: ${m.slice(0, 200)}`).catch(() => {});
      return g.leads.map((l) => filaDe(l, { ...base, resultado: "error", error: `No salió: ${m}` }, charla.id));
    }
    await anotarEvento(db, charla.id, `Tomás le escribió por primera vez desde este número para el seguimiento de ${g.leads.length > 1 ? `${g.leads.length} propuestas` : "la propuesta"} (Odoo ${g.leads.map((l) => l.id).join(", ")}); antes hablaba con Joaquín por su celular. Próximo contacto: ${proximo.slice(8, 10)}/${proximo.slice(5, 7)}.`).catch(() => {});
    const out: FilaSeguimiento[] = [];
    for (const l of g.leads) {
      try {
        await registrarEnviado(l.id, { texto: pregunta.texto, resumen: decision.resumen, proximo });
        out.push(filaDe(l, { ...base, resultado: "enviado" }, charla.id));
      } catch (e) {
        out.push(filaDe(l, { ...base, resultado: "enviado", error: `Salió, pero no se registró en Odoo (se reintenta mañana): ${e instanceof Error ? e.message : String(e)}` }, charla.id));
      }
    }
    return out;
  }
  return saltear(db, g.leads, { telefono, conversacionId: null }, decision, bloqueos, pregunta && !pregunta.ok ? pregunta.motivo : null, sinNombre && decision.enviar && !bloqueos.length, c);
}

function motivoDe(b: Bloqueo[], d: DecisionSeguimiento, preguntaMala: string | null, sinNombre: boolean): string {
  if (b.length) return b.map((x) => TEXTO_BLOQUEO[x]).join("; ");
  if (sinNombre) return "no sabemos cómo se llama el cliente";
  if (preguntaMala) return `la pregunta que armó Tomás no servía (${preguntaMala})`;
  return d.motivo ? TEXTO_MOTIVO[d.motivo] : "Tomás decidió no escribirle hoy";
}

function tareaDe(b: Bloqueo[], d: DecisionSeguimiento): string | null {
  if (b.includes("le_debemos_respuesta")) return d.tarea?.trim() || "El cliente escribió y nadie le contestó: contestarle";
  if (d.motivo === "contrato_a_otro" || d.motivo === "no_sigue") return d.tarea?.trim() || "Ver si se marca perdida";
  return d.tarea?.trim() || null;
}

async function avisarResumen(db: SupabaseClient, hoy: string, filas: FilaSeguimiento[], quedaron: number): Promise<void> {
  // Las que una persona dijo que Tomás no siga no se avisan todos los días; las pausadas, sí.
  const conCharla = filas.filter((f) => f.resultado !== "sin_charla" && f.resultado !== "no_sigue");
  if (!conCharla.length) return;
  const js = await usuarioJS(db);
  const enviados = conCharla.filter((f) => f.resultado === "enviado");
  const salteados = conCharla.filter((f) => f.resultado === "salteado");
  const errores = conCharla.filter((f) => f.resultado === "error" || f.error);
  const cerradas = conCharla.filter((f) => f.resultado === "cerrada");
  const corto = (t: string) => t.split(/\s+[—–-]\s+/).slice(0, 3).join(" — ").slice(0, 70);
  // Los errores y lo que quedó para mañana, primero: la descripción se corta a 3000 letras y antes
  // quedaban afuera (JS, 14/12).
  const lineas = [
    ...errores.map((f) => `⚠️ ${corto(f.titulo)}: ${f.error}`),
    ...(quedaron > 0 ? [`⏳ Quedaron ${quedaron} ${quedaron === 1 ? "cliente" : "clientes"} para la próxima corrida (tope de la corrida).`] : []),
    ...enviados.map((f) => `✉️ ${corto(f.titulo)}: «${f.pregunta}»`),
    ...salteados.map((f) => `⏭️ ${corto(f.titulo)}: no se le escribió (${f.motivo}). Próximo: ${f.proximo?.slice(8, 10)}/${f.proximo?.slice(5, 7)}${f.tarea ? `. Tarea: ${f.tarea}` : ""}`),
    ...conCharla.filter((f) => f.resultado === "en_pausa").map((f) => `⏸️ ${corto(f.titulo)}: ${f.motivo}`),
    ...cerradas.map((f) => `🗂️ ${corto(f.titulo)}: no contestó ${INTENTO_DESPEDIDA} mensajes, quedó perdida («No contestó»)`),
  ];
  await crearAlertas(db, [{
    tipo: "asistente_aviso",
    // Una por corrida: el cron corre varias veces seguidas el mismo día (vercel.json).
    clave: `seguimiento_propuestas:${hoy}:${new Date().toISOString().slice(11, 16)}`,
    titulo: `Seguimiento de hoy: ${enviados.length} ${enviados.length === 1 ? "mensaje" : "mensajes"}, ${salteados.length} ${salteados.length === 1 ? "salteada" : "salteadas"}${errores.length ? `, ${errores.length} con error` : ""}`,
    descripcion: lineas.join("\n").slice(0, 3000),
    prioridad: errores.length ? "alta" : "media",
    enlace: "/comercial/clientes",
    ...(js ? { destinatarioId: js } : { destinatarioRol: "comercial" as const }),
  }]);
}
