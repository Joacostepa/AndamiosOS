// El seguimiento de las propuestas del lado de Odoo (JS, 08/12). SOLO server-side.
//
// Lo mismo que hace la skill de seguimiento manual de JS, por API:
//   · la lista es la de «Para contactar hoy» (acción 1196) de un técnico: oportunidades en
//     etapa 20 o 21, con seguimiento en curso o en espera y el próximo contacto vencido;
//   · si se le escribió: el botón «Registrar seguimiento» (acción 1192 → asistente
//     x_aba_seguimiento_wizard) con «Mensaje enviado — esperar respuesta» (acción 1191), y
//     después el próximo contacto a 7 días con su actividad «Seguimiento Propuesta» (tipo 17);
//   · si se salteó: la fecha directo en la oportunidad, la actividad movida y una nota. Nunca
//     el asistente con «sin respuesta»: al tercero Odoo la marca perdida sola, y eso lo decide JS;
//   · lo que tiene que hacer una persona, una tarea a nombre del técnico.

import { pareceNombreDePersona } from "../plantilla-propuesta";
import { executeKw } from "@/lib/odoo/client";
import { ETAPA, esAlquilerSimple, queHacerAlMandar, type LeadAlMandar, type QueHacerAlMandar } from "./reglas";

const LECTURA = { timeoutMs: 20_000 };
const ESCRITURA = { timeoutMs: 45_000 };
const ETAPAS = [20, 21];
const ACCION_REGISTRAR = 1192;
const ACCION_ENVIADO = 1191;
const TIPO_ACTIVIDAD_SEGUIMIENTO = 17;

export type LeadSeguimiento = {
  id: number;
  name: string;
  phone: string | false;
  contact_name: string | false;
  partner_id: [number, string] | false;
  user_id: [number, string] | false;
  x_aba_seg_proximo_contacto: string | false;
  x_aba_seg_estado: string | false;
};

/** Las oportunidades del técnico con el próximo contacto hasta `hoy` (la lista de «Para contactar hoy»). */
export async function leadsParaHoy(tecnico: string, hoy: string): Promise<LeadSeguimiento[]> {
  return executeKw<LeadSeguimiento[]>(
    "crm.lead", "search_read",
    [[
      ["type", "=", "opportunity"],
      ["x_aba_seg_estado", "in", ["en_curso", "en_espera"]],
      ["x_aba_seg_proximo_contacto", "<=", hoy],
      ["stage_id", "in", ETAPAS],
      ["x_aba_tecnico.name", "=", tecnico],
    ]],
    { fields: ["name", "phone", "contact_name", "partner_id", "user_id", "x_aba_seg_proximo_contacto", "x_aba_seg_estado"], order: "x_aba_seg_proximo_contacto asc, id asc", limit: 200 },
    LECTURA,
  );
}

/**
 * El teléfono y el nombre del cliente de la oportunidad, si la oportunidad no tiene. El de la
 * empresa madre no: suele ser una línea compartida y le llegaría a otra persona (revisión 08/12).
 */
export async function datosDelCliente(partnerId: number): Promise<{ telefono: string | null; nombre: string | null }> {
  const [p] = await executeKw<{ phone: string | false; name: string | false }[]>("res.partner", "read", [[partnerId]], { fields: ["phone", "name"] }, LECTURA);
  return { telefono: p?.phone || null, nombre: p?.name || null };
}

/**
 * El nombre del contacto de Odoo que tiene cargado ese celular (JS, 09/12: «que les escriba por
 * el contacto del celular, no por el nombre del cliente»). Sólo personas; null si no hay.
 */
export async function contactoDelTelefono(tel549: string): Promise<string | null> {
  const d = tel549.replace(/\D/g, "");
  if (d.length < 10) return null;
  const sin9 = d.startsWith("549") ? `54${d.slice(3)}` : d;
  const ps = await executeKw<{ name: string | false; is_company: boolean }[]>(
    "res.partner", "search_read",
    [["|", ["phone_sanitized", "in", [`+${d}`, `+${sin9}`]], ["phone", "ilike", d.slice(-8)], ["is_company", "=", false], ["active", "=", true]]],
    { fields: ["name", "is_company"], limit: 5, order: "id desc" },
    LECTURA,
  );
  return ps.map((p) => (p.name || "").trim()).find((n) => n && pareceNombreDePersona(n)) ?? null;
}

const sinHtml = (s: string) =>
  s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').trim();

/** Las últimas notas de la oportunidad, de la más vieja a la más nueva. */
export async function notasDelLead(leadId: number): Promise<{ fecha: string; texto: string }[]> {
  const msgs = await executeKw<{ date: string; body: string | false; author_id: [number, string] | false }[]>(
    "mail.message", "search_read",
    [[["model", "=", "crm.lead"], ["res_id", "=", leadId], ["message_type", "in", ["comment", "email"]]]],
    { fields: ["date", "body", "author_id"], order: "date desc", limit: 10 },
    LECTURA,
  );
  return msgs
    .map((m) => ({ fecha: m.date.slice(0, 16), texto: `${m.author_id ? `${m.author_id[1]}: ` : ""}${sinHtml(m.body || "")}`.slice(0, 600) }))
    .filter((n) => n.texto.length > 3)
    .reverse();
}

async function nota(leadId: number, html: string): Promise<void> {
  await executeKw("crm.lead", "message_post", [[leadId]], { body: html, body_is_html: true, message_type: "comment", subtype_xmlid: "mail.mt_note" }, ESCRITURA);
}

async function moverProximo(leadId: number, fecha: string): Promise<void> {
  await executeKw("crm.lead", "write", [[leadId], { x_aba_seg_proximo_contacto: fecha }], {}, ESCRITURA);
  const acts = await executeKw<{ id: number }[]>(
    "mail.activity", "search_read",
    [[["res_model", "=", "crm.lead"], ["res_id", "=", leadId], ["activity_type_id", "=", TIPO_ACTIVIDAD_SEGUIMIENTO]]],
    { fields: ["id"] }, LECTURA,
  );
  if (acts.length) await executeKw("mail.activity", "write", [acts.map((a) => a.id), { date_deadline: fecha }], {}, ESCRITURA);
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Se le escribió: el asistente de Odoo («mensaje enviado») y el próximo contacto a `proximo`. */
export async function registrarEnviado(leadId: number, o: { texto: string; resumen: string; proximo: string }): Promise<void> {
  const accion = await executeKw<{ res_id?: number } | false>(
    "ir.actions.server", "run", [[ACCION_REGISTRAR]],
    { context: { active_model: "crm.lead", active_id: leadId, active_ids: [leadId] } }, ESCRITURA,
  );
  const wizId = accion && typeof accion === "object" ? accion.res_id : undefined;
  if (!wizId) throw new Error("Odoo no abrió «Registrar seguimiento»");
  await executeKw("x_aba_seguimiento_wizard", "write", [[wizId], { x_ya_respondio: "no", x_nota: `Enviado por WhatsApp (Tomás, número de clientes): «${o.texto}»` }], {}, ESCRITURA);
  await executeKw("ir.actions.server", "run", [[ACCION_ENVIADO]], { context: { active_model: "x_aba_seguimiento_wizard", active_id: wizId, active_ids: [wizId] } }, ESCRITURA);
  await moverProximo(leadId, o.proximo);
  await nota(leadId, `<p>Seguimiento automático (Tomás). Leyó la charla: ${esc(o.resumen)}</p><p>Próximo contacto: ${ddmm(o.proximo)}.</p>`);
}

/** No se le escribió hoy: la fecha nueva, la actividad movida y por qué. */
export async function registrarSalteo(leadId: number, o: { motivo: string; resumen: string; proximo: string }): Promise<void> {
  await moverProximo(leadId, o.proximo);
  await nota(leadId, `<p>Seguimiento automático (Tomás): <b>hoy no se le escribió</b>, porque ${esc(o.motivo)}.</p><p>Leyó la charla: ${esc(o.resumen)}</p><p>Próximo contacto: ${ddmm(o.proximo)}.</p>`);
}

/**
 * «Cambiar la fecha» o «No es así» sobre una fecha que agendó Tomás, desde la bandeja (rediseño de
 * Comercial, etapa 4b): el próximo contacto y su actividad, con una nota de quién lo cambió.
 */
export async function cambiarProximo(leadId: number, o: { proximo: string; nota: string }): Promise<void> {
  await moverProximo(leadId, o.proximo);
  await nota(leadId, `<p>${esc(o.nota)}</p><p>Próximo contacto: ${ddmm(o.proximo)}.</p>`);
}

/**
 * «No es así» sobre una perdida que marcó Tomás (etapa 4b): la oportunidad vuelve a abrirse
 * (desarchivada y sin motivo de pérdida, como «Restaurar» en Odoo) y vuelve el seguimiento con el
 * próximo contacto en `proximo`. El competidor que anotó Tomás queda como dato.
 */
export async function reabrirPerdida(leadId: number, o: { proximo: string; nota: string }): Promise<void> {
  const ctx = { context: { active_test: false } };
  const [l] = await executeKw<{ active: boolean }[]>("crm.lead", "read", [[leadId]], { fields: ["active"], ...ctx }, LECTURA);
  if (l && !l.active) await executeKw("crm.lead", "action_unarchive", [[leadId]], ctx, ESCRITURA);
  await executeKw("crm.lead", "write", [[leadId], { lost_reason_id: false }], ctx, ESCRITURA).catch(() => {});
  await arrancarSeguimiento(leadId, o.proximo);
  await nota(leadId, `<p>${esc(o.nota)}</p><p>Se volvió a abrir y sigue el seguimiento. Próximo contacto: ${ddmm(o.proximo)}.</p>`);
}

/** Una tarea para una persona (la del vendedor de la oportunidad, o la de quien corre esto). */
/** Lo que lleva toda tarea de Tomás en la nota (correr.ts → saltear): así se reconocen. */
export const MARCA_TAREA_TOMAS = "Lo que leyó Tomás:";

/**
 * La tarea para una persona cuando Tomás no le escribe. Una sola por oportunidad (JS, 14/12: en
 * 10 oportunidades había 2 o más, una por cada vez que la salteó): si ya hay una tarea de Tomás
 * abierta, se actualiza (texto, fecha y a quién); las de más se dan por hechas.
 */
export async function crearTarea(leadId: number, o: { resumen: string; detalle: string; fecha: string; usuarioId: number | null }): Promise<void> {
  const datos = {
    date_deadline: o.fecha,
    summary: o.resumen.slice(0, 120),
    note: esc(o.detalle),
    ...(o.usuarioId ? { user_id: o.usuarioId } : {}),
  };
  const abiertas = await executeKw<{ id: number }[]>(
    "mail.activity", "search_read",
    [[["res_model", "=", "crm.lead"], ["res_id", "=", leadId], ["activity_type_id", "!=", TIPO_ACTIVIDAD_SEGUIMIENTO], ["note", "ilike", MARCA_TAREA_TOMAS]]],
    { fields: ["id"], order: "id asc" }, LECTURA,
  );
  if (!abiertas.length) {
    await executeKw("crm.lead", "activity_schedule", [[leadId]], { act_type_xmlid: "mail.mail_activity_data_todo", ...datos }, ESCRITURA);
    return;
  }
  const [queda, ...sobran] = abiertas;
  await executeKw("mail.activity", "write", [[queda.id], datos], {}, ESCRITURA);
  if (sobran.length) {
    await executeKw("mail.activity", "action_feedback", [sobran.map((a) => a.id)], { feedback: "Reemplazada por la tarea más nueva de Tomás." }, ESCRITURA).catch(() => {});
  }
}

const RESULTADO_ODOO: Record<string, string> = { lo_esta_viendo: "atendio", pidio_tiempo: "pidio_tiempo", eligio_a_otro: "rechazo", no_sigue: "rechazo" };

/**
 * El cliente contestó el seguimiento (Tomás, agendar_seguimiento): «Registrar seguimiento» con «el
 * cliente respondió», el resultado, la nota y el próximo contacto en `fecha` (acción «reagendar»
 * con fecha propia). Nunca «perdido»: eso lo decide una persona con la tarea que deja Tomás.
 */
export async function registrarRespuesta(leadId: number, o: { resultado: string; fecha: string; nota: string }): Promise<{ nombre: string; vendedor: number | null }> {
  const accion = await executeKw<{ res_id?: number } | false>(
    "ir.actions.server", "run", [[ACCION_REGISTRAR]],
    { context: { active_model: "crm.lead", active_id: leadId, active_ids: [leadId] } }, ESCRITURA,
  );
  const wizId = accion && typeof accion === "object" ? accion.res_id : undefined;
  if (!wizId) throw new Error("Odoo no abrió «Registrar seguimiento»");
  await executeKw("x_aba_seguimiento_wizard", "write", [[wizId], {
    x_ya_respondio: "si",
    x_resultado: RESULTADO_ODOO[o.resultado] ?? "atendio",
    x_accion: "reagendar",
    x_reagendar_periodo: "fecha",
    x_fecha_custom: o.fecha,
    x_nota: o.nota.slice(0, 1000),
  }], {}, ESCRITURA);
  await executeKw("ir.actions.server", "run", [[ACCION_ENVIADO]], { context: { active_model: "x_aba_seguimiento_wizard", active_id: wizId, active_ids: [wizId] } }, ESCRITURA);
  const [l] = await executeKw<{ name: string; user_id: [number, string] | false }[]>("crm.lead", "read", [[leadId]], { fields: ["name", "user_id"] }, LECTURA);
  return { nombre: l?.name ?? "", vendedor: l?.user_id ? l.user_id[0] : null };
}

/** ¿La oportunidad sigue en seguimiento (activa, etapa 20 o 21, en curso o en espera)? */
export async function sigueEnSeguimiento(leadId: number): Promise<boolean> {
  const [l] = await executeKw<{ active: boolean; stage_id: [number, string] | false; x_aba_seg_estado: string | false }[]>(
    "crm.lead", "search_read", [[["id", "=", leadId], ["active", "in", [true, false]]]], { fields: ["active", "stage_id", "x_aba_seg_estado"], limit: 1 }, LECTURA,
  );
  return !!l && l.active && !!l.stage_id && ETAPAS.includes(l.stage_id[0]) && (l.x_aba_seg_estado === "en_curso" || l.x_aba_seg_estado === "en_espera");
}

/**
 * El cliente contestó que eligió a otro o que la obra no se hace (JS, 10/12: «si ya detecta que
 * está perdida, que la marque como perdida automáticamente»): «Registrar seguimiento» con «el
 * cliente respondió», «Rechazó», perdida, el motivo y la nota. Odoo la archiva. Con `competidor`,
 * también el campo «Competidor» (x_studio_competidor, creado el 10/12).
 */
export async function registrarPerdida(leadId: number, o: { motivoId: number; nota: string; competidor?: string | null }): Promise<{ nombre: string; vendedor: number | null }> {
  const wizId = await abrirRegistrar(leadId);
  await executeKw("x_aba_seguimiento_wizard", "write", [[wizId], {
    x_ya_respondio: "si", x_resultado: "rechazo", x_accion: "perdido", x_motivo_perdida_id: o.motivoId, x_nota: o.nota.slice(0, 1000),
  }], {}, ESCRITURA);
  await executeKw("ir.actions.server", "run", [[ACCION_ENVIADO]], { context: { active_model: "x_aba_seguimiento_wizard", active_id: wizId, active_ids: [wizId] } }, ESCRITURA);
  if (o.competidor) await executeKw("crm.lead", "write", [[leadId], { x_studio_competidor: o.competidor.slice(0, 120) }], { context: { active_test: false } }, ESCRITURA);
  await borrarSeguimientosAbiertos(leadId);
  return await nombreYVendedor(leadId);
}

/**
 * Perdida, Odoo la archiva pero deja las actividades «Seguimiento Propuesta» abiertas (10/12: la
 * 3846 quedó con dos, y había 17 perdidas así): se borran, para que no aparezcan en la lista de
 * actividades de nadie.
 */
async function borrarSeguimientosAbiertos(leadId: number): Promise<void> {
  const acts = await executeKw<{ id: number }[]>(
    "mail.activity", "search_read",
    [[["res_model", "=", "crm.lead"], ["res_id", "=", leadId], ["activity_type_id", "=", TIPO_ACTIVIDAD_SEGUIMIENTO]]],
    { fields: ["id"] }, LECTURA,
  );
  if (acts.length) await executeKw("mail.activity", "unlink", [acts.map((a) => a.id)], {}, ESCRITURA);
}

/**
 * Ya quedó perdida y después contó con quién lo hizo o por qué (la pregunta de Tomás, JS 10/12):
 * el competidor, el motivo de pérdida y una nota en la oportunidad (archivada).
 */
export async function anotarPerdida(leadId: number, o: { motivoId: number | null; nota: string; competidor?: string | null }): Promise<{ nombre: string; vendedor: number | null }> {
  const cambios: Record<string, unknown> = {};
  if (o.competidor) cambios.x_studio_competidor = o.competidor.slice(0, 120);
  if (o.motivoId) cambios.lost_reason_id = o.motivoId;
  if (Object.keys(cambios).length) await executeKw("crm.lead", "write", [[leadId], cambios], { context: { active_test: false } }, ESCRITURA);
  await executeKw("crm.lead", "message_post", [[leadId]], { body: o.nota.slice(0, 1000), message_type: "comment", subtype_xmlid: "mail.mt_note", context: { active_test: false } }, ESCRITURA);
  return await nombreYVendedor(leadId);
}

async function nombreYVendedor(leadId: number): Promise<{ nombre: string; vendedor: number | null }> {
  const [l] = await executeKw<{ name: string; user_id: [number, string] | false }[]>("crm.lead", "read", [[leadId]], { fields: ["name", "user_id"], context: { active_test: false } }, LECTURA);
  return { nombre: l?.name ?? "", vendedor: l?.user_id ? l.user_id[0] : null };
}

async function abrirRegistrar(leadId: number): Promise<number> {
  const accion = await executeKw<{ res_id?: number } | false>(
    "ir.actions.server", "run", [[ACCION_REGISTRAR]],
    { context: { active_model: "crm.lead", active_id: leadId, active_ids: [leadId] } }, ESCRITURA,
  );
  const wizId = accion && typeof accion === "object" ? accion.res_id : undefined;
  if (!wizId) throw new Error("Odoo no abrió «Registrar seguimiento»");
  return wizId;
}

/**
 * No contestó tampoco la despedida (JS, 08/12: «si no responde, ahí sí que la cierre»): «Registrar
 * seguimiento» con perdida, motivo 9 «No contestó» y la nota. Odoo la archiva.
 */
export async function cerrarPerdida(leadId: number, nota: string): Promise<void> {
  const wizId = await abrirRegistrar(leadId);
  // El asistente no tiene «no contestó» como resultado (sólo atendió, pidió tiempo…): va vacío, el
  // motivo de pérdida es «No contestó» y después se marca como lo hace Odoo al cerrar por silencio.
  const valores = { x_ya_respondio: "si", x_accion: "perdido", x_motivo_perdida_id: MOTIVO_NO_CONTESTO, x_nota: nota.slice(0, 1000) };
  // Si Odoo exige un resultado, «Rechazó» es lo más cercano (la nota y el motivo dicen la verdad).
  await executeKw("x_aba_seguimiento_wizard", "write", [[wizId], { ...valores, x_resultado: false }], {}, ESCRITURA)
    .catch(() => executeKw("x_aba_seguimiento_wizard", "write", [[wizId], { ...valores, x_resultado: "rechazo" }], {}, ESCRITURA));
  await executeKw("ir.actions.server", "run", [[ACCION_ENVIADO]], { context: { active_model: "x_aba_seguimiento_wizard", active_id: wizId, active_ids: [wizId] } }, ESCRITURA);
  await executeKw("crm.lead", "write", [[leadId], { x_aba_seg_ultimo_resultado: "no_contesto" }], { context: { active_test: false } }, ESCRITURA).catch(() => {});
  await borrarSeguimientosAbiertos(leadId).catch(() => {});
}
const MOTIVO_NO_CONTESTO = 9;

type LeadEtapa = { id: number; name: string; active: boolean; type: string; stage_id: [number, string] | false; tag_ids: number[]; x_aba_seg_estado: string | false; x_aba_seg_proximo_contacto: string | false };

async function leerLeadEtapa(leadId: number): Promise<LeadEtapa | null> {
  const [l] = await executeKw<LeadEtapa[]>("crm.lead", "read", [[leadId]], {
    fields: ["name", "active", "type", "stage_id", "tag_ids", "x_aba_seg_estado", "x_aba_seg_proximo_contacto"],
    context: { active_test: false },
  }, LECTURA);
  return l ?? null;
}

function paraDecidir(l: LeadEtapa, contratoOrden: string | null): LeadAlMandar {
  return {
    active: l.active,
    type: l.type,
    stageId: l.stage_id ? l.stage_id[0] : null,
    segEstado: l.x_aba_seg_estado,
    proximo: l.x_aba_seg_proximo_contacto,
    simple: esAlquilerSimple(l.name, l.tag_ids, contratoOrden),
  };
}

/** Lo mismo que la acción de Odoo «Iniciar seguimiento (auto)» (1195), con la fecha que se le pase. */
async function arrancarSeguimiento(leadId: number, fecha: string): Promise<void> {
  const [l] = await executeKw<{ x_aba_seg_tipo: string | false }[]>("crm.lead", "read", [[leadId]], { fields: ["x_aba_seg_tipo"] }, LECTURA);
  await executeKw("crm.lead", "write", [[leadId], {
    x_aba_seg_estado: "en_curso", x_aba_seg_silencios: 0, x_aba_seg_proximo_contacto: fecha,
    ...(l?.x_aba_seg_tipo ? {} : { x_aba_seg_tipo: "reciente" }),
  }], {}, ESCRITURA);
  const acts = await executeKw<{ id: number }[]>(
    "mail.activity", "search_read",
    [[["res_model", "=", "crm.lead"], ["res_id", "=", leadId], ["activity_type_id", "=", TIPO_ACTIVIDAD_SEGUIMIENTO]]],
    { fields: ["id"] }, LECTURA,
  );
  if (acts.length) await executeKw("mail.activity", "write", [acts.map((a) => a.id), { date_deadline: fecha }], {}, ESCRITURA);
  else await executeKw("crm.lead", "activity_schedule", [[leadId]], { activity_type_id: TIPO_ACTIVIDAD_SEGUIMIENTO, date_deadline: fecha, summary: "Seguimiento propuesta" }, ESCRITURA);
}

export type AlMandar = { leadId: number | null; hecho: QueHacerAlMandar["accion"]; proximo: string | null; motivo: string | null };

/**
 * La propuesta salió por WhatsApp (la bandeja o el botón de Odoo; JS, 08/12: «que
 * automáticamente pase a Propuesta Enviada»): la oportunidad de la orden pasa a «Propuesta
 * Enviada», Odoo arranca el seguimiento y el primer contacto queda en `primer` (ver
 * DIAS_PRIMER_SEGUIMIENTO). Deja una nota en la oportunidad. No toca ganadas ni perdidas.
 */
export async function alMandarLaPropuesta(ordenId: number, ordenNombre: string, primer: string): Promise<AlMandar> {
  const [o] = await executeKw<{ opportunity_id: [number, string] | false; x_studio_tipo_de_contrato: string | false }[]>(
    "sale.order", "read", [[ordenId]], { fields: ["opportunity_id", "x_studio_tipo_de_contrato"] }, LECTURA,
  );
  const leadId = o?.opportunity_id ? o.opportunity_id[0] : null;
  const lead = leadId ? await leerLeadEtapa(leadId) : null;
  const que = queHacerAlMandar(lead ? paraDecidir(lead, o?.x_studio_tipo_de_contrato || null) : null, primer);
  if (que.accion === "nada" || !leadId) return { leadId, hecho: "nada", proximo: null, motivo: que.accion === "nada" ? que.motivo : null };

  const proximo: string | null = que.proximo;
  let hecho: QueHacerAlMandar["accion"] = que.accion;
  if (que.accion === "mover") {
    // La automatización «Iniciar seguimiento al pasar a Propuesta Enviada» arranca el seguimiento a 2 días.
    await executeKw("crm.lead", "write", [[leadId], { stage_id: ETAPA.propuestaEnviada }], {}, ESCRITURA);
    if (proximo) {
      const despues = await leerLeadEtapa(leadId);
      const anda = despues?.x_aba_seg_estado === "en_curso" || despues?.x_aba_seg_estado === "en_espera";
      if (anda) await moverProximo(leadId, proximo);
      else await arrancarSeguimiento(leadId, proximo);
    }
  } else if (que.accion === "arrancar") {
    await arrancarSeguimiento(leadId, que.proximo);
  } else {
    await moverProximo(leadId, que.proximo);
    hecho = "reprogramar";
  }

  const cuando = proximo ? ` Primer seguimiento de Tomás: ${ddmm(proximo)}.` : "";
  const que_paso =
    hecho === "mover" ? "Pasó a Propuesta Enviada" : hecho === "arrancar" ? "Arrancó el seguimiento" : "Se corrió el próximo seguimiento";
  await nota(leadId, `<p>📲 Se mandó la propuesta ${esc(ordenNombre)} por WhatsApp. ${que_paso}.${esc(cuando)}</p>`);
  return { leadId, hecho, proximo, motivo: null };
}
