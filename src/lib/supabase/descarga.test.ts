import { test } from "node:test";
import assert from "node:assert/strict";
import { conNombreDeDescarga } from "./descarga.ts";

test("el nombre de descarga con «&» no se corta (JS, 03/12)", () => {
  const nombre = "Propuesta N° S03209 - G&S Proyectos - Estructura #2 + 360 m².pdf";
  const url = conNombreDeDescarga("https://x.supabase.co/storage/v1/object/sign/comercial/a.pdf?token=abc", nombre);
  const u = new URL(url);
  assert.equal(u.searchParams.get("token"), "abc");
  assert.equal(u.searchParams.get("download"), nombre);
  assert.equal([...u.searchParams.keys()].length, 2);
});

test("el nombre de descarga en una URL sin parámetros", () => {
  assert.equal(conNombreDeDescarga("https://x/a.pdf", "a b.pdf"), "https://x/a.pdf?download=a%20b.pdf");
});
