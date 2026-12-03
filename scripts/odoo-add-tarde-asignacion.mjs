// La jornada de la tarde — agrega x_tarde en la asignación (Sistemas #19, pedido de Juan).
//
// EL PROBLEMA: una obra de media jornada que se confirmó para la tarde se dibujaba arriba
// del casillero, como todas, y no había forma de dejar libre el espacio de arriba para
// otra obra posible a la mañana. Con x_tarde la tarjeta va al fondo de la celda (ver el
// paso 4 de repartirPorAltura en src/lib/tablero/bloques.ts).
//
// EN LA ASIGNACIÓN, como x_motivo_fija: es "esta obra, este día, esta cuadrilla". Lo
// escribe el tablero; en Odoo la asignación se ve, no se edita.
//
// HAY QUE CORRERLO ANTES DE PUBLICAR EL CÓDIGO: el tablero lee x_tarde en cada carga, y un
// campo que no existe hace fallar la lectura entera.
//
// Idempotente: se puede re-correr sin duplicar.
// Correr: node --env-file=.env.local scripts/odoo-add-tarde-asignacion.mjs
import { version, authenticate, searchRead, create, fieldsGet } from "./odoo-rpc.mjs";

const MODEL = "x_aba_asignacion";
const CAMPO = "x_tarde";

const v = await version();
console.log(`Odoo ${v.server_version} · uid=${await authenticate()}\n`);

const [modelo] = await searchRead("ir.model", [["model", "=", MODEL]], ["id"]);
if (!modelo) throw new Error(`No existe el modelo ${MODEL}`);

const existentes = await fieldsGet(MODEL, ["type"]);
if (CAMPO in existentes) {
  console.log(`· ${MODEL}.${CAMPO} ya existe (${existentes[CAMPO].type})`);
} else {
  await create("ir.model.fields", {
    model_id: modelo.id,
    model: MODEL,
    state: "manual",
    name: CAMPO,
    field_description: "Va a la tarde",
    ttype: "boolean",
    help: "La jornada parcial se dibuja abajo en el casillero del tablero. Lo escribe el tablero.",
  });
  console.log(`✓ ${MODEL}.${CAMPO} creado (boolean)`);
}

// Verificación de lectura, sin escribir nada.
const [asig] = await searchRead(MODEL, [], ["id", CAMPO], { limit: 1, order: "id desc" });
console.log(asig ? `· lectura ok: asignación ${asig.id} → ${CAMPO} = ${asig[CAMPO]}` : "· sin asignaciones para leer");
