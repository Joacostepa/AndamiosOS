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
//      atienda»); no lo saluda como a uno nuevo. Desde el cotizador, con el presupuesto atado a
//      una charla (JS, 10/12), es ESA charla y su teléfono, sin buscar;
//   4. sale con la plantilla «propuesta_lista» (envio.ts → mandarPropuesta), con la ventana
//      abierta o cerrada;
//   5. lo que pasó queda como nota en la orden de Odoo (y en la charla, como evento).
// Un doble clic no la manda dos veces: el mismo PDF a la misma charla en 10 minutos se saltea
// (envio.ts, a prueba de dos clics simultáneos). Si no sale nada, la charla abierta para esto se
// vuelve a cerrar.

import type { SupabaseClient } from "@supabase/supabase-js";
import { executeKw } from "@/lib/odoo/client";
import { numeroClientes, variantesTelefono } from "@/lib/whatsapp/api";
import { telefonoLegible } from "./vista";
import { destinatarioDeOrden, esPdfDeOdoo, type ContactoOdoo } from "./destinatario-odoo";
import { nombreParaPlantilla } from "./plantilla-propuesta";
import { mandarPropuesta, YaSalio } from "./envio";
import { marcarPropuestaEnviada } from "./seguimiento/al-mandar";
import { iaClientesActiva } from "./interruptor";
import { charlaPara, anotarEvento } from "./webhook";

const LECTURA = { timeoutMs: 20_000 };
const ESCRITURA = { timeoutMs: 45_000 };
const BASE_APP = "https://andamios-os.vercel.app";

type Orden = { id: number; name: string; partner_id: [number, string] | false; user_id: [number, string] | false };
type Adjunto = { id: number; name: string; datas: string | false };

export type ResultadoEnvioOdoo = { ok: boolean; texto: string; conversacionId?: string; /** Si salió: en qué quedó la oportunidad («pasó a Propuesta Enviada; primer seguimiento…»). */ etapa?: string };

/**
 * Desde el cotizador, con el presupuesto atado a una charla (rediseño de Comercial, etapa 1, JS
 * 10/12): sale por ESA charla, sin buscarla por teléfono (con el teléfono se podía terminar en
 * otra). `quien`: la persona que la mandó, para el aviso del hilo.
 */
export type OpcionesEnvio = { conversacionId?: string | null; quien?: { id: string; nombre: string } | null };

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function nota(ordenId: number, html: string): Promise<void> {
  await executeKw("sale.order", "message_post", [[ordenId]], { body: html, body_is_html: true, message_type: "comment", subtype_xmlid: "mail.mt_note" }, ESCRITURA);
}

/** Manda la propuesta de la orden y deja la nota en Odoo. No tira: el resultado va en la nota. */
export async function enviarPropuestaDesdeOdoo(db: SupabaseClient, ordenId: number, o: OpcionesEnvio = {}): Promise<ResultadoEnvioOdoo> {
  let r: ResultadoEnvioOdoo;
  try {
    r = await enviar(db, ordenId, o);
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

/**
 * La charla atada al presupuesto, lista para mandar: si estaba cerrada se reabre (con Tomás si
 * está prendido, como cuando el cliente vuelve a escribir). null si ya no existe o es de otro
 * número; si el cliente tiene otra charla abierta, ésa (la de siempre, por teléfono).
 */
async function charlaAtada(db: SupabaseClient, id: string, numero: string, iaActiva: boolean, reabrirCon: string) {
  const { data } = await db.from("cli_conversaciones").select("id, telefono, estado, opt_out, phone_number_id, asistente_id").eq("id", id).maybeSingle();
  if (!data || data.phone_number_id !== numero) return null;
  const base = { telefono: data.telefono as string, optOut: !!data.opt_out };
  if (data.estado !== "cerrada") return { ...base, charla: { id: data.id as string, nueva: false, reabierta: false, optOut: base.optOut } };
  // Como charlaPara: con dueño vuelve a esa persona («humano»); sin dueño, a Tomás (o derivada si
  // está apagado). Nunca «bot» con una persona asignada. Después de mandar, alMandarDesdeCotizador
  // la pasa a Tomás (decisión 13).
  const { data: reabierta, error } = await db
    .from("cli_conversaciones")
    .update({ estado: data.asistente_id ? "humano" : iaActiva ? "bot" : "derivada", cerrada_at: null, cerrada_por: null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("estado", "cerrada")
    .select("id");
  if (error && error.code !== "23505") throw new Error(`No se pudo reabrir la charla: ${error.message}`);
  if (reabierta?.length) {
    await anotarEvento(db, id, reabrirCon);
    return { ...base, charla: { id, nueva: false, reabierta: true, optOut: base.optOut } };
  }
  // Otra charla abierta del mismo cliente (23505) o alguien la reabrió recién: la de siempre.
  return { ...base, charla: await charlaPara(db, base.telefono, numero, null, { iaActiva, reabrirCon }) };
}

async function enviar(db: SupabaseClient, ordenId: number, o: OpcionesEnvio = {}): Promise<ResultadoEnvioOdoo> {
  const desdeCotizador = !!o.conversacionId;
  const numero = numeroClientes();
  if (!numero) return { ok: false, texto: "No se mandó: el número de WhatsApp de clientes no está configurado en AndamiosOS." };

  const [orden] = await executeKw<Orden[]>("sale.order", "search_read", [[["id", "=", ordenId]]], { fields: ["id", "name", "partner_id", "user_id"], limit: 1 }, LECTURA);
  if (!orden) return { ok: false, texto: `No se mandó: no encontré la orden ${ordenId} en Odoo.` };

  // 1. El último PDF adjunto a la orden, salvo el PDF propio de Odoo («Presupuesto - S03220.pdf»,
  //    el que adjunta «Enviar por correo»): ése no es la propuesta.
  const pdfs = await executeKw<Adjunto[]>(
    "ir.attachment", "search_read",
    [[["res_model", "=", "sale.order"], ["res_id", "=", ordenId], ["mimetype", "=", "application/pdf"]]],
    { fields: ["id", "name"], order: "create_date desc, id desc", limit: 20 }, LECTURA,
  );
  const elegido = pdfs.find((a) => !esPdfDeOdoo(a.name, orden.name));
  if (!elegido) {
    return { ok: false, texto: pdfs.length ? "No se mandó: el único PDF adjunto es el presupuesto que genera Odoo, no la propuesta. Adjuntá la propuesta (o generala en AndamiosOS) y volvé a probar." : "No se mandó: la orden no tiene ningún PDF adjunto. Adjuntá la propuesta (o generala en AndamiosOS) y volvé a probar." };
  }
  const [pdf] = await executeKw<Adjunto[]>("ir.attachment", "read", [[elegido.id]], { fields: ["id", "name", "datas"] }, LECTURA);
  if (!pdf?.datas) return { ok: false, texto: `No se mandó: no se pudo leer el PDF «${elegido.name}» de la orden.` };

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
  const iaActiva = await iaClientesActiva(db);
  const reabrirCon = `Se reabrió para mandarle la propuesta ${orden.name} desde ${desdeCotizador ? "el cotizador" : "Odoo"}.`;

  // 2 y 3. A quién y por qué charla. Desde el cotizador con la charla atada: ésa, a su teléfono.
  const atada = o.conversacionId ? await charlaAtada(db, o.conversacionId, numero, iaActiva, reabrirCon) : null;
  if (o.conversacionId && !atada) return { ok: false, texto: "No se mandó: la charla de este presupuesto ya no existe en la bandeja." };
  if (atada?.optOut) return { ok: false, texto: `No se mandó: el cliente (${telefonoLegible(atada.telefono)}) pidió no recibir más mensajes de ABA.`, conversacionId: atada.charla.id };
  const para = atada
    ? { telefono: atada.telefono, nombre: nombreParaPlantilla([datosCliente?.contacto, cliente?.name || orden.partner_id[1]], { esEmpresa: !datosCliente?.contacto && !!cliente?.is_company }), de: "de la charla" }
    : destinatarioDeOrden({ borrador: datosCliente, cliente: cliente ?? { name: orden.partner_id[1], phone: false }, contactos });
  if (!para) return { ok: false, texto: `No se mandó: ${orden.partner_id[1]} no tiene un celular cargado (ni en el cliente ni en sus contactos). Cargalo en el campo Teléfono y volvé a probar.` };

  // Si pidió no recibir más mensajes, ni se abre.
  if (!atada) {
    const { data: baja } = await db.from("cli_conversaciones").select("id").in("telefono", variantesTelefono(para.telefono)).eq("phone_number_id", numero).eq("opt_out", true).limit(1);
    if (baja?.length) return { ok: false, texto: `No se mandó: el cliente (${telefonoLegible(para.telefono)}) pidió no recibir más mensajes de ABA.`, conversacionId: baja[0].id as string };
  }
  const charla = atada ? atada.charla : await charlaPara(db, para.telefono, numero, null, { iaActiva, reabrirCon });

  // Si no sale nada, la charla que se abrió o se creó para esto vuelve a quedar cerrada.
  const deshacer = async (motivo: string) => {
    await anotarEvento(db, charla.id, motivo);
    if (charla.nueva || charla.reabierta) {
      await db.from("cli_conversaciones").update({ estado: "cerrada", cerrada_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", charla.id);
    }
  };

  // Tomás no le manda el saludo de bienvenida (turno.ts se presenta junto con lo que conteste),
  // y la charla queda vinculada al cliente de Odoo.
  const { data: actual } = await db.from("cli_conversaciones").select("ia_saludo_at, partner_id").eq("id", charla.id).maybeSingle();
  const cambios: Record<string, unknown> = {};
  if (!actual?.ia_saludo_at) cambios.ia_saludo_at = new Date().toISOString();
  if (!actual?.partner_id) cambios.partner_id = orden.partner_id[0];
  if (Object.keys(cambios).length) await db.from("cli_conversaciones").update(cambios).eq("id", charla.id);

  // 4. La plantilla. El PDF se sube a Storage (para verlo en la charla y para que Meta lo baje)
  //    recién después de ver que no es un segundo clic (mandarPropuesta).
  const path = `clientes/${charla.id}/salientes/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-propuesta-${orden.name.replace(/[^\w-]/g, "")}.pdf`;
  const subir = async () => {
    const { error } = await db.storage.from("comercial").upload(path, Buffer.from(pdf.datas as string, "base64"), { contentType: "application/pdf" });
    if (error) throw new Error(`no se pudo preparar el PDF (${error.message})`);
  };
  const vendedor = orden.user_id ? orden.user_id[1] : "alguien del equipo";
  try {
    await mandarPropuesta(db, charla.id, para.telefono, { path, subir }, { nombre: para.nombre, numero: orden.name, odooAdjunto: pdf.id });
  } catch (e) {
    if (e instanceof YaSalio) {
      return { ok: false, texto: `No se volvió a mandar: esta misma propuesta ya salió (o estaba saliendo) a ${telefonoLegible(para.telefono)} hace menos de 10 minutos.`, conversacionId: charla.id };
    }
    const motivo = e instanceof Error ? e.message : String(e);
    await deshacer(`No salió la propuesta ${orden.name} que se mandó desde ${desdeCotizador ? "el cotizador" : "Odoo"}: ${motivo.slice(0, 300)}`);
    return { ok: false, texto: `No se mandó: ${motivo}.`, conversacionId: charla.id };
  }
  // 5. La oportunidad pasa a «Propuesta Enviada» y arranca el seguimiento (JS, 08/12).
  const etapa = await marcarPropuestaEnviada(orden.id, orden.name);
  await anotarEvento(db, charla.id, `Se le mandó la propuesta ${orden.name} desde ${desdeCotizador ? `el cotizador${o.quien ? ` (la mandó ${o.quien.nombre})` : ""}` : `Odoo (orden de ${vendedor})`}, con el PDF «${pdf.name}». Si contesta, lo atiende Tomás. ${etapa.texto}`);
  return {
    ok: true,
    texto: `Propuesta enviada por WhatsApp al ${telefonoLegible(para.telefono)} (el teléfono ${para.de}), con el PDF «${pdf.name}». Si contesta, lo atiende Tomás en la bandeja de clientes. ${etapa.texto}`,
    conversacionId: charla.id,
    etapa: etapa.texto,
  };
}

