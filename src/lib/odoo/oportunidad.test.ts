import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { camposOportunidad, duracionDeDias, esFecha, tituloOportunidad } from "./oportunidad.ts";

describe("duracionDeDias", () => {
  it("lleva los días a la opción de Odoo", () => {
    assert.equal(duracionDeDias(7), "0-10 Dias");
    assert.equal(duracionDeDias(15), "10-20 Dias");
    assert.equal(duracionDeDias(30), "30 Días");
    assert.equal(duracionDeDias(60), "60 Días");
    assert.equal(duracionDeDias(90), "90 Días");
    assert.equal(duracionDeDias(120), "120 Días");
    assert.equal(duracionDeDias(365), "+120 Días");
  });
  it("sin días, nada", () => {
    assert.equal(duracionDeDias(null), null);
    assert.equal(duracionDeDias(0), null);
  });
});

describe("esFecha", () => {
  it("sólo fechas que existen", () => {
    assert.equal(esFecha("2026-12-14"), true);
    assert.equal(esFecha("2026-02-30"), false);
    assert.equal(esFecha("14/12/2026"), false);
  });
});

describe("camposOportunidad", () => {
  const datos = { direccionObra: "Calle Falsa 123", descripcion: "Bandeja de 3 m por 12 m.l.", fechaNecesidad: "2026-12-14", duracion: "60 Días" };

  it("al crear, todos los que hay", () => {
    assert.deepEqual(camposOportunidad(datos), {
      x_studio_direccion_de_la_obra: "Calle Falsa 123",
      x_studio_descripcion_del_trabajo: "Bandeja de 3 m por 12 m.l.",
      x_studio_fecha_de_necesidad_en_obra: "2026-12-14",
      x_studio_duracion_estimada: "60 Días",
    });
  });

  it("en una que ya existe, no pisa lo cargado a mano", () => {
    const actual = { x_studio_direccion_de_la_obra: "Otra 456", x_studio_descripcion_del_trabajo: false, x_studio_fecha_de_necesidad_en_obra: false, x_studio_duracion_estimada: "30 Días" };
    assert.deepEqual(camposOportunidad(datos, actual), {
      x_studio_descripcion_del_trabajo: "Bandeja de 3 m por 12 m.l.",
      x_studio_fecha_de_necesidad_en_obra: "2026-12-14",
    });
  });

  it("descarta valores que Odoo no acepta", () => {
    assert.deepEqual(camposOportunidad({ fechaNecesidad: "la semana que viene", duracion: "dos meses", direccionObra: "  " }), {});
  });
});

describe("tituloOportunidad", () => {
  const base = { ordenNombre: "S03309", cliente: "Analia Moschino", direccionObra: "Rodó 4190" };

  it("en una obra saca «simple», así Odoo no la etiqueta SIMPLE y arranca el seguimiento", () => {
    const t = tituloOportunidad({ ...base, referencia: "Una estructura tubular simple de 20 m de largo por aproximadamente…", simple: false });
    assert.equal(t, "Propuesta S03309 — Analia Moschino — Rodó 4190 — Una estructura tubular de 20 m de largo por aproximadamente…");
    assert.doesNotMatch(t, /simple/i);
    assert.equal(tituloOportunidad({ ...base, referencia: "Torres SIMPLES, x2", simple: false }), "Propuesta S03309 — Analia Moschino — Rodó 4190 — Torres, x2");
  });

  it("en un alquiler simple lo deja", () => {
    assert.equal(
      tituloOportunidad({ ...base, referencia: "Alquiler simple", simple: true }),
      "Propuesta S03309 — Analia Moschino — Rodó 4190 — Alquiler simple",
    );
  });

  it("sin referencia ni dirección, sólo lo que hay", () => {
    assert.equal(tituloOportunidad({ ordenNombre: "S1", cliente: "Juan", direccionObra: null, referencia: null, simple: false }), "Propuesta S1 — Juan");
  });
});
