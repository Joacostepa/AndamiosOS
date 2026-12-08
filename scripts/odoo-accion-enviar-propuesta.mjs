// «Enviar propuesta por WhatsApp» en el menú ⚙ Acción de la orden de venta de Odoo (JS, 08/12).
// Es una acción de servidor de tipo webhook: manda el id de la orden a
// /api/odoo/webhooks/enviar-propuesta, que manda el último PDF adjunto con la plantilla de Meta
// por el número de clientes y deja una nota en la orden (src/lib/clientes/propuesta-odoo.ts).
//
// Correr (DESPUÉS de publicar la ruta, o Odoo apunta a un 404):
//   node --env-file=.env.local scripts/odoo-accion-enviar-propuesta.mjs
//   node --env-file=.env.local scripts/odoo-accion-enviar-propuesta.mjs --quitar
//
// Idempotente: si ya existe, actualiza la URL y la deja en el menú.

import { searchRead, create, executeKw } from "./odoo-rpc.mjs";

const NOMBRE = "Enviar propuesta por WhatsApp";
const MODELO = "sale.order";
const SECRET = process.env.ODOO_SYNC_SECRET;
if (!SECRET) throw new Error("Falta ODOO_SYNC_SECRET");
const URL = `https://andamios-os.vercel.app/api/odoo/webhooks/enviar-propuesta?secret=${SECRET}`;

const [modelo] = await searchRead("ir.model", [["model", "=", MODELO]], ["id"]);
const [campoId] = await searchRead("ir.model.fields", [["model", "=", MODELO], ["name", "=", "id"]], ["id"]);
const [existente] = await searchRead("ir.actions.server", [["name", "=", NOMBRE], ["model_id", "=", modelo.id]], ["id"]);

if (process.argv.includes("--quitar")) {
  if (existente) await executeKw("ir.actions.server", "unlink", [[existente.id]]);
  console.log(existente ? `↩️  "${NOMBRE}" quitada del menú Acción (id=${existente.id})` : "No existía");
  process.exit(0);
}

const valores = {
  name: NOMBRE,
  model_id: modelo.id,
  state: "webhook",
  webhook_url: URL,
  webhook_field_ids: [[6, 0, [campoId.id]]],
  binding_model_id: modelo.id,
  binding_view_types: "list,form",
};

if (existente) {
  await executeKw("ir.actions.server", "write", [[existente.id], valores]);
  console.log(`· "${NOMBRE}" ya existía (id=${existente.id}): actualizada y en el menú Acción de las órdenes`);
} else {
  const id = await create("ir.actions.server", valores);
  console.log(`✓ "${NOMBRE}" creada (id=${id}) en el menú Acción de las órdenes de venta`);
}
