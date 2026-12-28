// Reintentar lo que Meta rechaza por un problema suyo (28/12).

import { test } from "node:test";
import assert from "node:assert/strict";
import { conReintento, esErrorPasajero } from "./reintento.ts";

class ErrorMeta extends Error {
  status: number;
  codigo: number | null;
  constructor(status: number, codigo: number | null) {
    super(`meta ${codigo}`);
    this.status = status;
    this.codigo = codigo;
  }
}
const pasajero = (e: unknown) => e instanceof ErrorMeta && esErrorPasajero(e.status, e.codigo);

test("esErrorPasajero: el (#2) Service temporarily unavailable y sus parecidos sí", () => {
  assert.equal(esErrorPasajero(400, 2), true);
  assert.equal(esErrorPasajero(503, 133004), true);
  assert.equal(esErrorPasajero(400, 131000), true);
  assert.equal(esErrorPasajero(400, 130429), true);
  assert.equal(esErrorPasajero(503, null), true);
});

test("esErrorPasajero: lo que no cambia con reintentar, no", () => {
  assert.equal(esErrorPasajero(400, 131047), false); // fuera de las 24 h
  assert.equal(esErrorPasajero(400, 131026), false); // no se puede entregar
  assert.equal(esErrorPasajero(400, 132001), false); // la plantilla no existe
  assert.equal(esErrorPasajero(400, 100), false);
  assert.equal(esErrorPasajero(401, 190), false); // token
  assert.equal(esErrorPasajero(500, null), false);
});

test("conReintento: el (#2) y después sale: lo manda una sola vez, tras esperar", async () => {
  const esperas: number[] = [];
  let llamadas = 0;
  const r = await conReintento(
    async () => { llamadas++; if (llamadas === 1) throw new ErrorMeta(400, 2); return "wamid.1"; },
    pasajero,
    async (ms) => { esperas.push(ms); },
  );
  assert.equal(r, "wamid.1");
  assert.equal(llamadas, 2);
  assert.deepEqual(esperas, [2_000]);
});

test("conReintento: si sigue caído, tres intentos y sale el último error", async () => {
  let llamadas = 0;
  await assert.rejects(
    conReintento(async () => { llamadas++; throw new ErrorMeta(400, 2); }, pasajero, async () => {}),
    (e: unknown) => e instanceof ErrorMeta && e.codigo === 2,
  );
  assert.equal(llamadas, 3);
});

test("conReintento: fuera de las 24 h no reintenta", async () => {
  let llamadas = 0;
  await assert.rejects(conReintento(async () => { llamadas++; throw new ErrorMeta(400, 131047); }, pasajero, async () => {}));
  assert.equal(llamadas, 1);
});

test("conReintento: si se corta la conexión no reintenta (pudo haber salido)", async () => {
  let llamadas = 0;
  await assert.rejects(conReintento(async () => { llamadas++; throw new TypeError("fetch failed"); }, pasajero, async () => {}));
  assert.equal(llamadas, 1);
});
