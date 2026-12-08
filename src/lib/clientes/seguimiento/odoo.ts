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

import { executeKw } from "@/lib/odoo/client";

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

/** El teléfono del cliente de la oportunidad, si la oportunidad no tiene. */
export async function telefonoDelCliente(partnerId: number): Promise<string | null> {
  const [p] = await executeKw<{ phone: string | false; parent_id: [number, string] | false }[]>("res.partner", "read", [[partnerId]], { fields: ["phone", "parent_id"] }, LECTURA);
  if (p?.phone) return p.phone;
  if (p?.parent_id) {
    const [padre] = await executeKw<{ phone: string | false }[]>("res.partner", "read", [[p.parent_id[0]]], { fields: ["phone"] }, LECTURA);
    return padre?.phone || null;
  }
  return null;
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

/** Una tarea para una persona (la del vendedor de la oportunidad, o la de quien corre esto). */
export async function crearTarea(leadId: number, o: { resumen: string; detalle: string; fecha: string; usuarioId: number | null }): Promise<void> {
  await executeKw("crm.lead", "activity_schedule", [[leadId]], {
    act_type_xmlid: "mail.mail_activity_data_todo",
    date_deadline: o.fecha,
    summary: o.resumen.slice(0, 120),
    note: esc(o.detalle),
    ...(o.usuarioId ? { user_id: o.usuarioId } : {}),
  }, ESCRITURA);
}
