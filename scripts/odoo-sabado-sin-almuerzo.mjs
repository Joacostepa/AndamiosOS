// El sábado no se descuenta el almuerzo en las horas de la línea de mano de obra
// (Sistemas #9, decisión de Joaquín del 03/12).
//
// Correr con: node --env-file=.env.local scripts/odoo-sabado-sin-almuerzo.mjs
//             node --env-file=.env.local scripts/odoo-sabado-sin-almuerzo.mjs --revertir
//
// EL PROBLEMA: el sábado se trabaja de 8 a 15 de corrido, sin parar a almorzar. El
// cómputo de x_aba_mano_obra.x_horas restaba siempre el solapamiento con 12-13, así que
// un sábado de 8 a 15 quedaba en 6 horas en vez de 7: una hora por persona de menos en
// las horas-hombre y en el costo de la obra.
//
// La fecha sale de la propia línea (x_aba_mano_obra.x_fecha, que la app escribe siempre:
// verificado 0 líneas sin fecha de 1756), no del parte. Por eso x_fecha se suma a las
// dependencias: si se corrige la fecha de la línea, se recalculan las horas.
//
// La pantalla de partes replica este cálculo en src/lib/tablero/horas.ts (horasEfectivas).
// Si se cambia uno, se cambia el otro.
//
// NO recalcula lo ya cargado (como con el turno nocturno: Odoo sólo re-evalúa un
// calculado almacenado cuando cambian sus dependencias). Los sábados ya cargados quedan
// con las horas que tenían; se recalcula sólo una línea que se vuelva a guardar.

import { searchRead, executeKw } from "./odoo-rpc.mjs";

const REVERTIR = process.argv.includes("--revertir");

const ANTES = {
  compute: `for rec in self:
    d = rec['x_hora_desde'] or 0.0
    h = rec['x_hora_hasta'] or 0.0
    t = h - d
    if t < 0:
        t = t + 24.0
    solape = min(d + t, 13.0) - max(d, 12.0)
    if solape > 0:
        t = t - solape
    rec['x_horas'] = t
`,
  depends: "x_hora_desde,x_hora_hasta",
};

const DESPUES = {
  compute: `for rec in self:
    d = rec['x_hora_desde'] or 0.0
    h = rec['x_hora_hasta'] or 0.0
    t = h - d
    if t < 0:
        t = t + 24.0
    f = rec['x_fecha']
    sabado = bool(f) and f.weekday() == 5
    solape = min(d + t, 13.0) - max(d, 12.0)
    if solape > 0 and not sabado:
        t = t - solape
    rec['x_horas'] = t
`,
  depends: "x_hora_desde,x_hora_hasta,x_fecha",
};

const [campo] = await searchRead(
  "ir.model.fields",
  [["model", "=", "x_aba_mano_obra"], ["name", "=", "x_horas"]],
  ["name", "compute", "depends", "store"],
);
if (!campo) throw new Error("No existe x_aba_mano_obra.x_horas");

const objetivo = REVERTIR ? ANTES : DESPUES;
const otro = REVERTIR ? DESPUES : ANTES;
const igual = (a, b) => String(a.compute ?? "").trim() === b.compute.trim() && String(a.depends ?? "") === b.depends;

if (igual(campo, objetivo)) {
  console.log("Ya estaba así. No se toca nada.");
  process.exit(0);
}
// Se compara con lo que se espera encontrar. Si alguien lo editó a mano desde Odoo,
// pisarlo con esta versión le borraría el cambio sin que nadie se entere.
if (!igual(campo, otro)) {
  console.error("El cómputo de x_horas NO es el que esperaba. Alguien lo editó a mano.");
  console.error("\n── lo que hay ahora ──\n" + String(campo.compute).trim() + "\ndepends: " + campo.depends);
  console.error("\n── lo que esperaba ──\n" + otro.compute.trim() + "\ndepends: " + otro.depends);
  console.error("\nNo se toca nada: revisalo y decidí a mano.");
  process.exit(1);
}

await executeKw("ir.model.fields", "write", [[campo.id], { compute: objetivo.compute, depends: objetivo.depends }]);
console.log(REVERTIR ? "↩️  Vuelto al cómputo anterior." : "✅ El sábado ya no descuenta el almuerzo.");

const [chk] = await searchRead("ir.model.fields", [["id", "=", campo.id]], ["compute", "depends"]);
console.log("\n── como quedó ──\n" + String(chk.compute).trim() + "\ndepends: " + chk.depends);
