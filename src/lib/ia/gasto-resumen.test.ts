import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { desdeParaResumen, inicioMesPasado, resumirGasto, type FilaGastoDia } from "./gasto-resumen.ts";

const f = (dia: string, origen: string, usd: number, pedidos = 1): FilaGastoDia => ({ dia, origen, usd: String(usd), pedidos: String(pedidos) });

describe("resumirGasto", () => {
  const filas = [
    f("2026-11-28", "charlas", 1),
    f("2026-12-15", "charlas", 5.6, 228), // martes
    f("2026-12-16", "charlas", 6, 273), // miércoles
    f("2026-12-16", "seguimiento", 0.4, 12),
    f("2026-12-17", "charlas", 3.87, 150), // hoy, jueves
    f("2026-12-17", "mejorar_texto", 0.03, 2),
    f("2026-12-17", "otra_cosa", 99), // un origen que no existe no suma
  ];
  const r = resumirGasto(filas, "2026-12-17", 30);

  it("arma 30 días terminando hoy, con ceros donde no hubo gasto", () => {
    assert.equal(r.dias.length, 30);
    assert.equal(r.dias[0].dia, "2026-11-18");
    assert.equal(r.dias.at(-1)!.dia, "2026-12-17");
    assert.equal(r.dias.find((d) => d.dia === "2026-12-01")!.usd, 0);
    assert.deepEqual(r.dias.find((d) => d.dia === "2026-12-16")!.porOrigen, { charlas: 6, seguimiento: 0.4 });
  });

  it("hoy, ayer, el mes y el mes pasado", () => {
    assert.equal(r.hoy, 3.9);
    assert.equal(r.ayer, 6.4);
    assert.equal(r.esteMes, 15.9);
    assert.equal(r.mesPasado, 1);
  });

  it("la proyección usa sólo los días cerrados del mes", () => {
    // (5.6 + 6.4) en 16 días cerrados → 31 días.
    assert.equal(r.proyeccionMes, Math.round((12 / 16) * 31 * 100) / 100);
    assert.equal(resumirGasto(filas, "2026-12-01").proyeccionMes, null);
  });

  it("el promedio es de lunes a viernes, sin hoy", () => {
    // 21 días hábiles entre el 18/11 y el 16/12; suman 5.6 + 6.4 (el 28/11 fue sábado: no cuenta).
    assert.equal(r.promedioDiaHabil, Math.round((12 / 21) * 100) / 100);
  });

  it("el desglose va de mayor a menor y marca lo del equipo", () => {
    assert.deepEqual(r.porOrigen.map((o) => [o.origen, o.usd, o.pedidos, o.delEquipo]), [
      ["charlas", 16.47, 652, false],
      ["seguimiento", 0.4, 12, false],
      ["mejorar_texto", 0.03, 2, true],
    ]);
  });
});

describe("desde qué día se pide", () => {
  it("el período o el mes pasado entero, lo que empiece antes", () => {
    assert.equal(inicioMesPasado("2026-12-17"), "2026-11-01");
    assert.equal(inicioMesPasado("2026-01-05"), "2025-12-01");
    assert.equal(desdeParaResumen("2026-12-17", 30), "2026-11-01");
    assert.equal(desdeParaResumen("2026-12-17", 90), "2026-09-19");
  });
});
