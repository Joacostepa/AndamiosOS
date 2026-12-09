import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { camposOportunidad, duracionDeDias, esFecha } from "./oportunidad.ts";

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
