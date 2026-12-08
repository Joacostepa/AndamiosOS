// A quién le llega la propuesta que se manda desde Odoo (JS, 08/12). Puro, con tests.
//
// En orden: el celular y el contacto del presupuesto de AndamiosOS de esa orden (es lo que
// cargó el vendedor para esa obra); si no, el teléfono del cliente de la orden; si no, el del
// primer contacto suyo que tenga teléfono. Odoo 19 tiene sólo `phone` (ya no `mobile`).

import { telefonoWhatsapp } from "../panol/whatsapp.ts";
import { nombreParaPlantilla } from "./plantilla-propuesta.ts";

export type ContactoOdoo = { name: string | null; phone: string | null | false; is_company?: boolean };

export type Destinatario = { telefono: string; nombre: string; de: string };

export function destinatarioDeOrden(o: {
  borrador?: { contacto?: string | null; celular?: string | null } | null;
  cliente: ContactoOdoo;
  contactos: ContactoOdoo[];
}): Destinatario | null {
  const tel = (t: string | null | false | undefined) => (t ? telefonoWhatsapp(t) : null);
  const esEmpresa = !!o.cliente.is_company;

  const delBorrador = tel(o.borrador?.celular);
  if (delBorrador) {
    return { telefono: delBorrador, nombre: nombreParaPlantilla([o.borrador?.contacto, o.cliente.name], { esEmpresa: !o.borrador?.contacto && esEmpresa }), de: "del presupuesto de AndamiosOS" };
  }
  const delCliente = tel(o.cliente.phone);
  if (delCliente) {
    return { telefono: delCliente, nombre: nombreParaPlantilla([o.borrador?.contacto, o.cliente.name], { esEmpresa: !o.borrador?.contacto && esEmpresa }), de: "del cliente de la orden" };
  }
  for (const c of o.contactos) {
    const t = tel(c.phone);
    if (t) return { telefono: t, nombre: nombreParaPlantilla([c.name, o.cliente.name]), de: `de su contacto ${c.name ?? ""}`.trim() };
  }
  return null;
}

/**
 * El PDF que arma Odoo con su reporte de la orden («Presupuesto - S03220.pdf», «Pedido - …»,
 * «Quotation - …»): no es la propuesta de ABA.
 */
export function esPdfDeOdoo(nombre: string, orden: string): boolean {
  const n = nombre.trim().toLowerCase();
  const o = orden.toLowerCase();
  return /^(presupuesto|cotizaci[oó]n|pedido|orden de venta|quotation|sales order|order|pro-forma|proforma)\b/.test(n) && n.includes(o);
}
