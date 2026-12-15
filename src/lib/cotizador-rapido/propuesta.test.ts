import { test } from "node:test";
import assert from "node:assert/strict";
import { borradorVacio } from "../asistente/borrador.ts";
import { formularioDesdeBorrador } from "./formulario.ts";
import { aplicarPropuesta } from "./propuesta.ts";
import type { PropuestaIA } from "./interpretar.ts";

const vacia = (): PropuestaIA => ({ tipo: null, s0: null, campos: [], filas: [], nota: null });

test("el alta pegada llena los vacíos y marca lo deducido", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  const p: PropuestaIA = {
    ...vacia(), tipo: "bandeja",
    campos: [
      { campo: "razonSocial", valor: "Martín Ferreyra", cita: "Razón social: Martín Ferreyra", deducido: false },
      { campo: "direccion", valor: "Florida 375", cita: "Dirección de la obra: Florida 375, CABA", deducido: false },
      { campo: "alturaBandeja", valor: "3", cita: "bandeja estándar", deducido: true },
    ],
  };
  const r = aplicarPropuesta(f, p, "a");
  assert.equal(r.formulario.cliente.razonSocial, "Martín Ferreyra");
  assert.equal(r.formulario.obra.direccion, "Florida 375");
  assert.equal(r.formulario.ia.alturaBandeja.deducido, true);
  assert.equal(r.completados, 3);
  assert.equal(r.cambios.length, 0);
});

test("una corrección no pisa: vuelve como cambio para aplicar", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  f.bandeja.metros = 25.62;
  const p: PropuestaIA = {
    ...vacia(),
    campos: [
      { campo: "metros", valor: "20", cita: "sólo 20 m", deducido: false },
      { campo: "syh", valor: "no", cita: "sin técnico", deducido: false },
    ],
  };
  const r = aplicarPropuesta(f, p, "b");
  assert.equal(r.formulario.bandeja.metros, 25.62);
  assert.equal(r.cambios.length, 2);
  const aplicado = r.cambios.reduce((x, c) => c.aplicar(x), r.formulario);
  assert.equal(aplicado.bandeja.metros, 20);
  assert.equal(aplicado.syh, "no");
});

test("la lista de precios suma renglones; un ajuste a uno existente se propone", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  f.tipo = "desglosado";
  f.desglose.filas = [{ id: "manual:cr-x", concepto: "Mano de obra de armado y desarme", cantidad: 1, precio: 3_855_000, porPeriodo: false, seccion: "base", producto: "estructura_tubular" }];
  const p: PropuestaIA = {
    ...vacia(),
    filas: [
      { concepto: "Mano de obra de armado y desarme", monto: 5_204_250, porPeriodo: false, reemplaza: "Mano de obra de armado y desarme" },
      { concepto: "Traslado de envío", monto: 450_000, porPeriodo: false, reemplaza: null },
    ],
  };
  const r = aplicarPropuesta(f, p, "c");
  assert.equal(r.formulario.desglose.filas.length, 2);
  assert.equal(r.formulario.desglose.filas[1].producto, "traslado");
  assert.equal(r.cambios.length, 1);
  assert.equal(r.cambios[0].aplicar(r.formulario).desglose.filas[0].precio, 5_204_250);
});

// ── JS, 15/12: la dirección, la zona y el alcance desde la charla ──────────────────────────

test("la misma dirección escrita de otra forma no es un cambio (aplicarlo hacía validarla de nuevo)", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  f.obra.direccion = "Suipacha 615, CABA";
  const r = aplicarPropuesta(f, { ...vacia(), campos: [{ campo: "direccion", valor: "Suipacha 615", cita: "Suipacha 615", deducido: false }] }, "a");
  assert.equal(r.cambios.length, 0);
  assert.equal(r.formulario.obra.direccion, "Suipacha 615, CABA");
  // Otra altura sí.
  assert.equal(aplicarPropuesta(f, { ...vacia(), campos: [{ campo: "direccion", valor: "Suipacha 617", cita: "617", deducido: false }] }, "a").cambios.length, 1);
});

test("zona: si el cliente dijo que es en provincia, se propone «Provincia» (el cotizador no va al catastro)", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  f.obra.enCaba = true;
  const r = aplicarPropuesta(f, { ...vacia(), campos: [{ campo: "zona", valor: "provincia", cita: "es en Lanús", deducido: false }] }, "a");
  assert.equal(r.cambios.length, 1);
  assert.equal(r.cambios[0].de, "CABA");
  assert.equal(r.cambios[0].a, "Provincia");
  assert.equal(r.cambios[0].aplicar(f).obra.enCaba, false);
  // Sin saber, se llena.
  const g = formularioDesdeBorrador(borradorVacio());
  assert.equal(aplicarPropuesta(g, { ...vacia(), campos: [{ campo: "zona", valor: "provincia", cita: "Pilar", deducido: false }] }, "a").formulario.obra.enCaba, false);
});

test("el «para qué» y el alcance de la precarga: la IA los reemplaza si nadie los tocó; si no, propone el cambio", () => {
  const f = formularioDesdeBorrador(borradorVacio());
  f.finalidad = "pintar fachadas";
  const p: PropuestaIA = { ...vacia(), campos: [{ campo: "finalidad", valor: "pintar la fachada del patio interno, hasta el piso 13.", cita: "Pintar fachadas / Es del lado de adentro", deducido: false }] };
  const r = aplicarPropuesta(f, p, "a", { paraAceptar: true, reemplazables: new Set(["finalidad"] as const) });
  assert.equal(r.formulario.finalidad, "pintar la fachada del patio interno, hasta el piso 13", "sin el punto final");
  assert.equal(r.formulario.ia.finalidad.deducido, true, "marcado «IA», para aceptar");
  assert.equal(r.cambios.length, 0);
  // Si lo tocó el vendedor (no es reemplazable), sólo lo propone.
  const s = aplicarPropuesta(f, p, "a", { paraAceptar: true });
  assert.equal(s.formulario.finalidad, "pintar fachadas");
  assert.equal(s.cambios.length, 1);
  // Lo mismo que ya está no se marca.
  const igual = aplicarPropuesta(f, { ...vacia(), campos: [{ campo: "finalidad", valor: "pintar fachadas", cita: "x", deducido: false }] }, "a", { reemplazables: new Set(["finalidad"] as const) });
  assert.equal(igual.completados, 0);
});
