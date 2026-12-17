import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { faltantesPostulante, leerPostulante, postulanteVacio, renglonesPostulante, tareaPostulante, ventanaDeLaEntrevista, type DatosPostulante } from "./postulantes.ts";

const con = (p: Partial<DatosPostulante>): DatosPostulante => ({ ...postulanteVacio(), ...p });

describe("faltantesPostulante", () => {
  it("sin nada, arranca por el puesto y termina en el CV", () => {
    const f = faltantesPostulante(postulanteVacio());
    assert.match(f[0], /puesto/);
    assert.match(f.at(-1)!, /CV/);
    // Sin puesto todavía no se sabe si va la IERIC, el registro o la soldadura.
    assert.ok(!f.some((x) => /IERIC|registro|soldadura/.test(x)));
  });

  it("a un oficial de andamios le pregunta la IERIC, no el registro", () => {
    const f = faltantesPostulante(con({ puestos: ["oficial"] }));
    assert.ok(f.some((x) => /IERIC/.test(x)));
    assert.ok(!f.some((x) => /registro|soldadura/.test(x)));
  });

  it("a un chofer le pregunta el registro y no la IERIC; al herrero, la soldadura y la IERIC", () => {
    const chofer = faltantesPostulante(con({ puestos: ["chofer"] }));
    assert.ok(chofer.some((x) => /registro/.test(x)));
    assert.ok(!chofer.some((x) => /IERIC/.test(x)));
    const herrero = faltantesPostulante(con({ puestos: ["herrero"] }));
    assert.ok(herrero.some((x) => /soldadura/.test(x)));
    assert.ok(herrero.some((x) => /IERIC/.test(x)));
  });

  it("completo no falta nada; «no trabaja» cuenta como contestado", () => {
    const p = con({
      nombre: "Juan Pérez", puestos: ["oficial"], experiencia: "5 años en Tubos Argentinos, multidireccional", ieric: "si",
      localidad: "Lanús", trabajaActualmente: false, disponibilidad: "ya", referencias: "sí, dos", cv: "no_tiene",
    });
    assert.deepEqual(faltantesPostulante(p), []);
  });
});

describe("leerPostulante", () => {
  it("completa lo que falta y descarta puestos que no existen", () => {
    const p = leerPostulante({ nombre: "Ana", puestos: ["chofer", "astronauta"] })!;
    assert.equal(p.nombre, "Ana");
    assert.deepEqual(p.puestos, ["chofer"]);
    assert.equal(p.ieric, null);
    assert.equal(leerPostulante(null), null);
  });
});

describe("renglones y tarea", () => {
  it("muestra sólo lo que tiene, con las etiquetas", () => {
    const r = renglonesPostulante(con({ puestos: ["oficial", "chofer"], ieric: "vencida", trabajaActualmente: true }));
    assert.deepEqual(r, ["Puesto: Oficial de andamios, Chofer", "IERIC: Vencida", "Trabaja ahora: Sí"]);
    assert.equal(tareaPostulante(con({ puestos: ["herrero"] })), "Busca trabajo · Herrero / soldador");
    assert.equal(tareaPostulante(postulanteVacio()), "Busca trabajo");
  });
});

describe("ventana de la entrevista", () => {
  it("RRHH ve desde 6 h antes de la primera respuesta hasta 3 días después de terminar", () => {
    const v = ventanaDeLaEntrevista("2026-12-17T15:00:00.000Z", "2026-12-17T15:30:00.000Z");
    assert.deepEqual(v, { desde: "2026-12-17T09:00:00.000Z", hasta: "2026-12-20T15:30:00.000Z" });
  });
});
