// «Enviar propuesta por WhatsApp» desde una orden de venta de Odoo (JS, 08/12). SOLO server-side.
//
// Lo dispara la acción de servidor de Odoo (scripts/odoo-accion-enviar-propuesta.mjs) con el id
// de la orden, vía /api/odoo/webhooks/enviar-propuesta:
//   1. el ÚLTIMO PDF adjunto a la orden (JS: «mandaría el último pdf»): el de AndamiosOS queda
//      adjunto ahí al guardar, así que es ése si se hizo con el cotizador;
//   2. a quién (destinatario-odoo.ts): el celular del presupuesto de AndamiosOS, o el del
//      cliente, o el de su primer contacto con teléfono;
//   3. la charla del número de clientes con ese teléfono: la abierta, o la última cerrada (se
//      reabre), o una nueva. Si contesta, lo atiende Tomás (JS: «está perfecto que Tomás los
//      atienda»); no lo saluda como a uno nuevo;
//   4. sale con la plantilla «propuesta_lista» (envio.ts → mandarPropuesta), con la ventana
//      abierta o cerrada;
//   5. lo que pasó queda como nota en la orden de Odoo (y en la charla, como evento).
// Un doble clic no la manda dos veces: el mismo PDF a la misma charla en 10 minutos se saltea.

import type { SupabaseClient } from "@supabase/supabase-js";
import { executeKw } from "@/lib/odoo/client";
import { numeroClientes } from "@/lib/whatsapp/api";
import { telefonoLegible } from "./vista";
import { destinatarioDeOrden, type ContactoOdoo } from "./destinatario-odoo";
import { mandarPropuesta } from "./envio";
import { iaClientesActiva } from "./interruptor";
import { charlaPara, anotarEvento } from "./webhook";

const LECTURA = { timeoutMs: 20_000 };
const ESCRITURA = { timeoutMs: 45_000 };
const REPETIDO_MS = 10 * 60_000;
const BASE_APP = "https://andamios-os.vercel.app";

type Orden = { id: number; name: string; partner_id: [number, string] | false; user_id: [number, string] | false };
type Adjunto = { id: number; name: string; datas: string | false };

export type ResultadoEnvioOdoo = { ok: boolean; texto: string; conversacionId?: string };

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function nota(ordenId: number, html: string): Promise<void> {
  await executeKw("sale.order", "message_post", [[ordenId]], { body: html, message_type: "comment", subtype_xmlid: "mail.mt_note" }, ESCRITURA);
}

/** Manda la propuesta de la orden y deja la nota en Odoo. No tira: el resultado va en la nota. */
export async function enviarPropuestaDesdeOdoo(db: SupabaseClient, ordenId: number): Promise<ResultadoEnvioOdoo> {
  let r: ResultadoEnvioOdoo;
  try {
    r = await enviar(db, ordenId);
  } catch (e) {
    r = { ok: false, texto: `No se pudo mandar la propuesta por WhatsApp: ${e instanceof Error ? e.message : String(e)}` };
  }
  try {
    const enlace = r.conversacionId ? ` <a href="${BASE_APP}/comercial/clientes?c=${r.conversacionId}">Ver la charla en AndamiosOS</a>.` : "";
    await nota(ordenId, `<p>${r.ok ? "✅" : "⚠️"} ${escapar(r.texto)}${enlace}</p>`);
  } catch {
    // Sin la nota igual queda el evento en la charla (si llegó hasta ahí).
  }
  return r;
}

async function enviar(db: SupabaseClient, ordenId: number): Promise<ResultadoEnvioOdoo> {
  const numero = numeroClientes();
  if (!numero) return { ok: false, texto: "No se mandó: el número de WhatsApp de clientes no está configurado en AndamiosOS." };

  const [orden] = await executeKw<Orden[]>("sale.order", "search_read", [[["id", "=", ordenId]]], { fields: ["id", "name", "partner_id", "user_id"], limit: 1 }, LECTURA);
  if (!orden) return { ok: false, texto: `No se mandó: no encontré la orden ${ordenId} en Odoo.` };

  // 1. El último PDF adjunto a la orden.
  const [pdf] = await executeKw<Adjunto[]>(
    "ir.attachment", "search_read",
    [[["res_model", "=", "sale.order"], ["res_id", "=", ordenId], ["mimetype", "=", "application/pdf"]]],
    { fields: ["id", "name", "datas"], order: "create_date desc, id desc", limit: 1 }, LECTURA,
  );
  if (!pdf?.datas) return { ok: false, texto: "No se mandó: la orden no tiene ningún PDF adjunto. Adjuntá la propuesta (o generala en AndamiosOS) y volvé a probar." };

  // 2. A quién.
  if (!orden.partner_id) return { ok: false, texto: "No se mandó: la orden no tiene cliente." };
  const [cliente] = await executeKw<(ContactoOdoo & { child_ids: number[] })[]>("res.partner", "read", [[orden.partner_id[0]]], { fields: ["name", "phone", "is_company", "child_ids"] }, LECTURA);
  const contactos = cliente?.child_ids?.length
    ? await executeKw<ContactoOdoo[]>("res.partner", "read", [cliente.child_ids.slice(0, 20)], { fields: ["name", "phone"] }, LECTURA)
    : [];
  const { data: borrador } = await db
    .from("cotizacion_borradores")
    .select("datos")
    .eq("odoo_venta_nombre", orden.name)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const datosCliente = (borrador?.datos as { cliente?: { contacto?: string | null; celular?: string | null } } | null)?.cliente ?? null;
  const para = destinatarioDeOrden({ borrador: datosCliente, cliente: cliente ?? { name: orden.partner_id[1], phone: false }, contactos });
  if (!para) return { ok: false, texto: `No se mandó: ${orden.partner_id[1]} no tiene un celular cargado (ni en el cliente ni en sus contactos). Cargalo en el campo Teléfono y volvé a probar.` };

  // 3. La charla.
  const iaActiva = await iaClientesActiva(db);
  const charla = await charlaPara(db, para.telefono, numero, null, { iaActiva, reabrirCon: `Se reabrió para mandarle la propuesta ${orden.name} desde Odoo.` });
  if (charla.optOut) return { ok: false, texto: `No se mandó: el cliente (${telefonoLegible(para.telefono)}) pidió no recibir más mensajes de ABA.`, conversacionId: charla.id };

  const { data: previas } = await db
    .from("cli_hilo")
    .select("adjunto, momento")
    .eq("conversacion_id", charla.id)
    .eq("autor", "plantilla")
    .gte("momento", new Date(Date.now() - REPETIDO_MS).toISOString());
  if ((previas ?? []).some((h) => (h.adjunto as { odooAdjunto?: number } | null)?.odooAdjunto === pdf.id)) {
    return { ok: false, texto: `No se volvió a mandar: esta misma propuesta ya salió a ${telefonoLegible(para.telefono)} hace menos de 10 minutos.`, conversacionId: charla.id };
  }

  // Tomás no lo saluda como a uno nuevo, y la charla queda vinculada al cliente de Odoo.
  const { data: actual } = await db.from("cli_conversaciones").select("ia_saludo_at, partner_id").eq("id", charla.id).maybeSingle();
  const cambios: Record<string, unknown> = {};
  if (!actual?.ia_saludo_at) cambios.ia_saludo_at = new Date().toISOString();
  if (!actual?.partner_id) cambios.partner_id = orden.partner_id[0];
  if (Object.keys(cambios).length) await db.from("cli_conversaciones").update(cambios).eq("id", charla.id);

  // 4. El PDF a Storage (para verlo en la charla y para que Meta lo baje) y la plantilla.
  const path = `clientes/${charla.id}/salientes/${Date.now()}-propuesta-${orden.name.replace(/[^\w-]/g, "")}.pdf`;
  const { error: eSubir } = await db.storage.from("comercial").upload(path, Buffer.from(pdf.datas, "base64"), { contentType: "application/pdf" });
  if (eSubir) return { ok: false, texto: `No se mandó: no se pudo preparar el PDF (${eSubir.message}).`, conversacionId: charla.id };

  const vendedor = orden.user_id ? orden.user_id[1] : "alguien del equipo";
  try {
    await mandarPropuesta(db, charla.id, para.telefono, { path }, { nombre: para.nombre, numero: orden.name, odooAdjunto: pdf.id });
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    await anotarEvento(db, charla.id, `No salió la propuesta ${orden.name} que se mandó desde Odoo: ${motivo.slice(0, 300)}`);
    return { ok: false, texto: `No se mandó: WhatsApp no la aceptó (${motivo}).`, conversacionId: charla.id };
  }
  await anotarEvento(db, charla.id, `Se le mandó la propuesta ${orden.name} desde Odoo (orden de ${vendedor}), con el PDF «${pdf.name}». Si contesta, lo atiende Tomás.`);
  return {
    ok: true,
    texto: `Propuesta enviada por WhatsApp al ${telefonoLegible(para.telefono)} (el teléfono de ${para.de}), con el PDF «${pdf.name}». Si contesta, lo atiende Tomás en la bandeja de clientes.`,
    conversacionId: charla.id,
  };
}
