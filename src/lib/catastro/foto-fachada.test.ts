import { test } from "node:test";
import assert from "node:assert/strict";
import { ajustarABordes, bordesDeLaFranja, svgLineaGuia, encuadrar, frenteDeParcela, objetivoDeCamara, plano, poligonoEnFoto, puntosDeVista, svgSombreado, vistaValida, type LonLat } from "./foto-fachada.ts";

// Una manzana de 100 × 100 m; la calle de abajo es y = 0, la de la izquierda x = 0.
const ORIGEN: LonLat = [-58.4, -34.6];
const { aLL, aM } = plano(ORIGEN);
const anillo = (pts: [number, number][]): LonLat[] => [...pts, pts[0]].map(aLL);
const MANZANA = anillo([[0, 0], [100, 0], [100, 100], [0, 100]]);
// Entre medianeras: 10 m de frente sobre y = 0, 30 m de fondo (con un vértice en el medio del frente).
const MEDIO = anillo([[40, 0], [45, 0], [50, 0], [50, 30], [40, 30]]);
// Esquina: 12 m sobre y = 0 y 20 m sobre x = 0, con una ochava de 2 m.
const ESQUINA = anillo([[2, 0], [12, 0], [12, 20], [0, 20], [0, 2]]);

const cerca = (a: number, b: number, tol = 0.3) => Math.abs(a - b) <= tol;

test("el frente entre medianeras: la línea sobre la calle, de punta a punta", () => {
  const f = frenteDeParcela(MEDIO, MANZANA)!;
  assert.ok(f);
  assert.equal(f.esquina, false);
  assert.ok(cerca(f.largo, 10), `largo ${f.largo}`);
  assert.equal(f.linea.length, 3);
  for (const [, y] of f.linea) assert.ok(cerca(y, 0, 0.5));
  // El objetivo es el medio del frente.
  const { aM: aM2 } = plano(f.origen);
  const o = objetivoDeCamara(f);
  const medio = aM2(aLL([45, 0]));
  assert.ok(cerca(o[0], medio[0]) && cerca(o[1], medio[1]));
});

test("la esquina: las dos caras con la ochava, y el vértice en el cruce de las calles", () => {
  const f = frenteDeParcela(ESQUINA, MANZANA)!;
  assert.ok(f);
  assert.equal(f.esquina, true);
  assert.ok(cerca(f.largo, 10 + Math.SQRT2 * 2 + 18, 0.5), `largo ${f.largo}`);
  const { aM: aM2 } = plano(f.origen);
  const esquina = aM2(aLL([0, 0]));
  assert.ok(cerca(f.vertice![0], esquina[0], 0.5) && cerca(f.vertice![1], esquina[1], 0.5), `vértice ${f.vertice}`);
});

test("sin frente sobre la manzana (un lote interno): null", () => {
  const interno = anillo([[40, 40], [50, 40], [50, 60], [40, 60]]);
  assert.equal(frenteDeParcela(interno, MANZANA), null);
});

test("los puntos de vista: enfrente, del lado de la calle; en esquina, en diagonal", () => {
  const medio = puntosDeVista(frenteDeParcela(MEDIO, MANZANA)!).map(aM);
  for (const [x, y] of medio) {
    assert.ok(y < -5, `del lado de la calle: ${y}`);
    assert.ok(cerca(x, 45, 1));
  }
  const esquina = puntosDeVista(frenteDeParcela(ESQUINA, MANZANA)!).map(aM);
  for (const [x, y] of esquina) assert.ok(x < -5 && y < -5, `en diagonal desde la esquina: ${x}, ${y}`);
});

test("el encuadre y el sombreado: el frente queda en el medio de la foto y abajo del horizonte", () => {
  const f = frenteDeParcela(MEDIO, MANZANA)!;
  const camara = aLL([45, -12]);
  const e = encuadrar(f, camara);
  assert.ok(Math.min(e.heading, 360 - e.heading) < 1, `mira al norte: ${e.heading}`);
  assert.ok(e.fov >= 50 && e.fov <= 120);
  const pol = poligonoEnFoto(f, camara, e, 640, 640)!;
  assert.ok(pol);
  const xs = pol.map(([x]) => x);
  assert.ok(Math.min(...xs) > 0 && Math.max(...xs) < 640, "entra a lo ancho");
  assert.ok(cerca((Math.min(...xs) + Math.max(...xs)) / 2, 320, 5), "centrado");
  // El piso del frente queda abajo del centro (la cámara está a 2,5 m) y la franja sube hasta
  // arriba de la foto.
  const ys = pol.map(([, y]) => y);
  assert.ok(Math.max(...ys) > 320);
  assert.ok(Math.min(...ys) < 0, "sale por arriba de la foto");
});

test("si la foto mira para el otro lado, no se dibuja nada", () => {
  const f = frenteDeParcela(MEDIO, MANZANA)!;
  const camara = aLL([45, -12]);
  assert.equal(poligonoEnFoto(f, camara, { heading: 180, fov: 90, pitch: 12 }, 640, 640), null);
});

test("el SVG del sombreado", () => {
  const svg = svgSombreado([[0, 0], [10, 0], [10, 10]], 640, 640);
  assert.match(svg, /<polygon points="0.0,0.0 10.0,0.0 10.0,10.0"/);
  assert.match(svg, /stroke="#ff7a1a"/);
});

test("la foto sirve si está del lado de la calle y cerca del frente", () => {
  const f = frenteDeParcela(MEDIO, MANZANA)!;
  assert.equal(vistaValida(f, aLL([45, -12])), true);
  assert.equal(vistaValida(f, aLL([45, 50])), false, "del otro lado: adentro de la manzana");
  assert.equal(vistaValida(f, aLL([45, -80])), false, "muy lejos: otra calle");
  for (const p of puntosDeVista(f)) assert.equal(vistaValida(f, p), true, "los puntos de vista propios sirven");
});

test("el ajuste a los bordes que vio la IA: corre y escala la franja, y descarta lo que no es creíble", () => {
  const franja: [number, number][] = [[100, 500], [300, 500], [310, -4], [90, -4]];
  assert.deepEqual(bordesDeLaFranja(franja), [100, 300]);
  // Corrida 20 px a la izquierda y 10 % más angosta.
  const a = ajustarABordes(franja, 80, 260, 640)!;
  assert.deepEqual(a.map(([x]) => Math.round(x)), [80, 260, 269, 71]);
  assert.deepEqual(a.map(([, y]) => y), [500, 500, -4, -4]);
  // No creíble: cruzados, demasiado corrida, demasiado angosta.
  assert.equal(ajustarABordes(franja, 300, 100, 640), null);
  assert.equal(ajustarABordes(franja, 300, 500, 640), null);
  assert.equal(ajustarABordes(franja, 150, 200, 640), null);
  assert.equal(ajustarABordes(franja, Number.NaN, 200, 640), null);
  assert.match(svgLineaGuia(franja, 640, 640), /stroke-dasharray/);
});
