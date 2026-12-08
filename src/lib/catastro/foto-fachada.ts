// La foto de la fachada con el frente de la parcela marcado (JS, 08/12: «que se recuadre la
// fachada de la dirección que pasó, para validar que sea esa»).
//
// Puro (sin red): la parte que baja el catastro y Street View y dibuja está en
// foto-fachada-servidor.ts. Acá:
//   1. el frente como una línea: los vértices de la parcela sobre el borde de la manzana, en el
//      orden del anillo, cortando donde está el salto más grande (ahí está el fondo del lote);
//   2. desde dónde mirar: enfrente, del otro lado de la calle; en una esquina, desde la esquina
//      (JS: «en esquinas, la foto desde la esquina»), por la bisectriz de las dos caras;
//   3. el encuadre: hacia dónde apunta la cámara y cuánto abre para que entre todo el frente;
//   4. la proyección: Street View Static devuelve una imagen rectilínea con el rumbo (heading)
//      desde el norte y la inclinación (pitch) que se le piden, así que cada punto del frente
//      cae en un píxel calculable. La cámara del auto está a unos 2,5 m del piso.
// Probado el 08/12 en Riobamba 653, Santa Fe 1860, Corrientes 1500 (esquina con ochava) y
// Cabildo 2000 (esquina curva): la franja cae sobre el edificio en los cuatro.

export type LonLat = [number, number];
type XY = [number, number];

/** Hasta dónde un vértice de la parcela "está" sobre el borde de la manzana (como frentes.ts). */
const TOLERANCIA_M = 1.2;
/** A partir de este giro entre dos tramos del frente, el lote es esquina. */
const GIRO_ESQUINA = Math.PI / 4;
/** Los tramos más cortos que esto (ochavas, quiebres) no cuentan para decidir la esquina. */
const TRAMO_CORTO_M = 1.5;
/** La altura de la cámara del auto de Street View. */
export const ALTURA_CAMARA_M = 2.5;
/**
 * Para trazar cada borde vertical del frente hasta arriba de la foto: un punto alto sobre ese
 * borde (sólo marca la dirección de la vertical en perspectiva).
 */
const ALTO_REFERENCIA_M = 60;
/** Hasta dónde sube el sombreado: apenas arriba del borde superior de la foto. */
const ARRIBA_DE_LA_FOTO_PX = -4;

/** A metros (este, norte) alrededor de un origen; en una manzana el error es despreciable. */
export function plano(origen: LonLat): { aM: (p: LonLat) => XY; aLL: (p: XY) => LonLat } {
  const kx = Math.cos((origen[1] * Math.PI) / 180) * 111_320;
  const ky = 110_574;
  return {
    aM: ([lon, lat]) => [(lon - origen[0]) * kx, (lat - origen[1]) * ky],
    aLL: ([x, y]) => [origen[0] + x / kx, origen[1] + y / ky],
  };
}

function distanciaASegmento([px, py]: XY, [ax, ay]: XY, [bx, by]: XY): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const sinCierre = <T extends number[]>(r: T[]): T[] => (r.length > 1 && r[0][0] === r.at(-1)![0] && r[0][1] === r.at(-1)![1] ? r.slice(0, -1) : r);
const rumbo = ([a, b]: [XY, XY]) => Math.atan2(b[1] - a[1], b[0] - a[0]);
/** El giro entre dos rumbos, de 0 a π. */
const giro = (a: number, b: number) => Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

export type Frente = {
  /** El frente, de punta a punta, en metros desde `origen`. */
  linea: XY[];
  /** El centro de la parcela, en metros. */
  centro: XY;
  esquina: boolean;
  /** El vértice donde doblan las dos caras (sólo en esquina). */
  vertice: XY | null;
  /** Lo que mide la línea del frente, en metros. */
  largo: number;
  origen: LonLat;
};

/** El frente de la parcela: la línea sobre el borde de la manzana. null si no hay. */
export function frenteDeParcela(parcela: LonLat[], manzana: LonLat[]): Frente | null {
  const anilloLL = sinCierre(parcela);
  const manzanaLL = sinCierre(manzana);
  if (anilloLL.length < 3 || manzanaLL.length < 3) return null;
  const origen = anilloLL[0];
  const { aM } = plano(origen);
  const anillo = anilloLL.map(aM);
  const M = manzanaLL.map(aM);
  const sobre = (p: XY) => M.some((a, i) => distanciaASegmento(p, a, M[(i + 1) % M.length]) <= TOLERANCIA_M);

  const idx = anillo.map((p, i) => (sobre(p) ? i : -1)).filter((i) => i >= 0);
  if (idx.length < 2) return null;
  // Se corta donde el salto entre dos vértices del frente es más grande: ahí está el fondo.
  let corte = 0;
  let mayor = -1;
  for (let k = 0; k < idx.length; k++) {
    const salto = (idx[(k + 1) % idx.length] - idx[k] + anillo.length) % anillo.length;
    if (salto > mayor) { mayor = salto; corte = (k + 1) % idx.length; }
  }
  const linea = [...idx.slice(corte), ...idx.slice(0, corte)].map((i) => anillo[i]);
  const centro: XY = anillo.reduce<XY>((s, p) => [s[0] + p[0] / anillo.length, s[1] + p[1] / anillo.length], [0, 0]);

  const tramos: [XY, XY][] = [];
  for (let i = 0; i + 1 < linea.length; i++) tramos.push([linea[i], linea[i + 1]]);
  const largo = tramos.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
  if (largo < 1) return null;

  // Esquina: el primer tramo largo y el último doblan más de GIRO_ESQUINA (con una ochava o una
  // curva en el medio, cada quiebre es menor, pero el total no). El vértice es el cruce de las dos
  // líneas de calle: la esquina "verdadera", afuera de la ochava.
  const largos = tramos.filter(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]) > TRAMO_CORTO_M);
  let vertice: XY | null = null;
  if (largos.length >= 2 && giro(rumbo(largos[0]), rumbo(largos.at(-1)!)) > GIRO_ESQUINA) {
    vertice = cruce(largos[0], largos.at(-1)!);
    // Si el cruce queda lejos (caras casi paralelas), el punto medio de la línea.
    if (!vertice || Math.min(...linea.map((p) => Math.hypot(p[0] - vertice![0], p[1] - vertice![1]))) > 15) vertice = puntoMedio(linea);
  }
  return { linea, centro, esquina: vertice !== null, vertice, largo, origen };
}

/** Donde se cruzan las rectas de dos tramos. null si son paralelas. */
function cruce([a, b]: [XY, XY], [c, d]: [XY, XY]): XY | null {
  const r: XY = [b[0] - a[0], b[1] - a[1]], s: XY = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

/** Hacia la calle desde el frente (vector unitario). En esquina, la bisectriz de las dos caras. */
function haciaLaCalle(f: Frente): XY {
  const objetivo = f.vertice ?? puntoMedio(f.linea);
  let v: XY = [objetivo[0] - f.centro[0], objetivo[1] - f.centro[1]];
  if (f.esquina) {
    // La suma de las normales hacia afuera de los tramos largos.
    const s: XY = [0, 0];
    for (let i = 0; i + 1 < f.linea.length; i++) {
      const a = f.linea[i], b = f.linea[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
      if (l <= TRAMO_CORTO_M) continue;
      let n: XY = [dy / l, -dx / l];
      const m: XY = [(a[0] + b[0]) / 2 - f.centro[0], (a[1] + b[1]) / 2 - f.centro[1]];
      if (n[0] * m[0] + n[1] * m[1] < 0) n = [-n[0], -n[1]];
      s[0] += n[0]; s[1] += n[1];
    }
    if (Math.hypot(...s) > 0.1) v = s;
  }
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l];
}

/** El punto de la línea a mitad de camino (por largo, no por cantidad de vértices). */
export function puntoMedio(linea: XY[]): XY {
  const largos = linea.slice(1).map((p, i) => Math.hypot(p[0] - linea[i][0], p[1] - linea[i][1]));
  let falta = largos.reduce((a, b) => a + b, 0) / 2;
  for (let i = 0; i < largos.length; i++) {
    if (falta <= largos[i] && largos[i] > 0) {
      const t = falta / largos[i];
      return [linea[i][0] + (linea[i + 1][0] - linea[i][0]) * t, linea[i][1] + (linea[i + 1][1] - linea[i][1]) * t];
    }
    falta -= largos[i];
  }
  return linea[0];
}

/** Hacia dónde mira la cámara: la esquina o el medio del frente. */
export function objetivoDeCamara(f: Frente): XY {
  return f.vertice ?? puntoMedio(f.linea);
}

/**
 * Los puntos desde donde buscar una foto, en lon/lat, del más cercano al ideal al más lejano:
 * enfrente (o en diagonal desde la esquina), a distintas distancias. Street View devuelve la
 * foto más cercana a cada uno; después se elige la más nueva.
 */
export function puntosDeVista(f: Frente): LonLat[] {
  const { aLL } = plano(f.origen);
  const o = objetivoDeCamara(f);
  const v = haciaLaCalle(f);
  const base = f.esquina ? 16 : Math.max(12, f.largo * 0.9);
  return [1, 0.7, 1.4].map((k) => aLL([o[0] + v[0] * base * k, o[1] + v[1] * base * k]));
}

/**
 * Si la foto que eligió Street View sirve: del lado de la calle y no muy lejos del frente (la más
 * cercana a un punto de vista lejano puede ser de otra calle; revisión 08/12).
 */
export function vistaValida(f: Frente, camara: LonLat): boolean {
  const { aM } = plano(f.origen);
  const c = aM(camara);
  const o = objetivoDeCamara(f);
  const v = haciaLaCalle(f);
  const d: XY = [c[0] - o[0], c[1] - o[1]];
  const base = f.esquina ? 16 : Math.max(12, f.largo * 0.9);
  return Math.hypot(...d) <= Math.max(45, base * 1.6) && d[0] * v[0] + d[1] * v[1] > 0;
}

export type Encuadre = { heading: number; fov: number; pitch: number };

/** Rumbo desde el norte, en grados (0 a 360), de `desde` hacia `hacia`, en metros. */
function rumboDesdeNorte(desde: XY, hacia: XY): number {
  return ((Math.atan2(hacia[0] - desde[0], hacia[1] - desde[1]) * 180) / Math.PI + 360) % 360;
}

/** Hacia dónde apuntar y cuánto abrir desde la cámara (lon/lat de la foto que eligió Street View). */
export function encuadrar(f: Frente, camara: LonLat): Encuadre {
  const { aM } = plano(f.origen);
  const c = aM(camara);
  const heading = rumboDesdeNorte(c, objetivoDeCamara(f));
  let span = 0;
  for (const p of f.linea) {
    let d = rumboDesdeNorte(c, p) - heading;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    span = Math.max(span, Math.abs(d));
  }
  const fov = Math.min(120, Math.max(f.esquina ? 70 : 50, span * 2 * 1.35));
  return { heading, fov, pitch: 12 };
}

/**
 * El sombreado del frente en la foto, en píxeles: una franja desde el piso hasta el borde de arriba
 * de la foto (JS, 08/12: con la altura del catastro, Maturín 2570 quedaba cortado porque AGIP dice
 * 1 piso; la franja marca el lote sin depender de los pisos). null si algún punto queda detrás de
 * la cámara (la foto no mira hacia el frente).
 */
export function poligonoEnFoto(f: Frente, camara: LonLat, e: Encuadre, ancho: number, alto: number): XY[] | null {
  const { aM } = plano(f.origen);
  const c = aM(camara);
  const h = (e.heading * Math.PI) / 180;
  const th = (e.pitch * Math.PI) / 180;
  const focal = ancho / 2 / Math.tan((e.fov * Math.PI) / 360);
  let detras = false;
  const proyectar = ([x, y]: XY, z: number): XY => {
    const dx = x - c[0], dy = y - c[1], dz = z - ALTURA_CAMARA_M;
    const adelante = dx * Math.sin(h) + dy * Math.cos(h);
    const derecha = dx * Math.cos(h) - dy * Math.sin(h);
    const adelante2 = adelante * Math.cos(th) + dz * Math.sin(th);
    const arriba2 = dz * Math.cos(th) - adelante * Math.sin(th);
    if (adelante2 <= 0.5) detras = true;
    return [ancho / 2 + (focal * derecha) / adelante2, alto / 2 - (focal * arriba2) / adelante2];
  };
  const abajo = f.linea.map((p) => proyectar(p, 0));
  // Cada borde sube por su vertical (en perspectiva) hasta salir por arriba de la foto.
  const arriba = f.linea.map((p, i): XY => {
    const b = abajo[i];
    const t = proyectar(p, ALTO_REFERENCIA_M);
    const dy = t[1] - b[1];
    if (dy >= -1e-6) return [b[0], ARRIBA_DE_LA_FOTO_PX];
    const k = (ARRIBA_DE_LA_FOTO_PX - b[1]) / dy;
    return [b[0] + (t[0] - b[0]) * k, ARRIBA_DE_LA_FOTO_PX];
  }).reverse();
  return detras ? null : [...abajo, ...arriba];
}

/** El SVG con el rayado naranja y el borde, para componer sobre la foto. */
export function svgSombreado(poligono: XY[], ancho: number, alto: number): string {
  const puntos = poligono.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}">` +
    `<defs><pattern id="r" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<line x1="0" y1="0" x2="0" y2="14" stroke="#ff7a1a" stroke-width="5" stroke-opacity="0.55"/></pattern></defs>` +
    `<polygon points="${puntos}" fill="url(#r)" stroke="#ff7a1a" stroke-width="4" stroke-linejoin="round"/></svg>`;
}

/** Hasta cuánto puede correr la IA cada borde (en píxeles) y cuánto puede cambiar el ancho. */
export const AJUSTE_MAX_PX = 120;
const ANCHO_MIN = 0.6;
const ANCHO_MAX = 1.6;

/** Los bordes izquierdo y derecho de la franja a la altura de la vereda (las dos puntas del frente). */
export function bordesDeLaFranja(poligono: XY[]): [number, number] {
  const n = poligono.length / 2;
  const a = poligono[0][0], b = poligono[n - 1][0];
  return [Math.min(a, b), Math.max(a, b)];
}

/**
 * La franja corrida a los bordes reales que vio la IA (JS, 08/12: «tienen como un desfasaje»: el
 * plano del catastro y la posición de la foto de Google difieren 1 a 3 m, y a 10 m de distancia eso
 * corre el rayado 40 a 60 píxeles). Mapeo lineal en x: las verticales conservan su perspectiva.
 * null si el ajuste no es creíble (bordes cruzados, un corrimiento muy grande o un ancho muy
 * distinto): ahí queda la franja calculada.
 */
export function ajustarABordes(poligono: XY[], izquierda: number, derecha: number, ancho: number): XY[] | null {
  const [i0, d0] = bordesDeLaFranja(poligono);
  if (!(Number.isFinite(izquierda) && Number.isFinite(derecha)) || derecha - izquierda < 10) return null;
  if (izquierda < -AJUSTE_MAX_PX || derecha > ancho + AJUSTE_MAX_PX) return null;
  if (Math.abs(izquierda - i0) > AJUSTE_MAX_PX || Math.abs(derecha - d0) > AJUSTE_MAX_PX) return null;
  const razon = (derecha - izquierda) / (d0 - i0);
  if (razon < ANCHO_MIN || razon > ANCHO_MAX) return null;
  return poligono.map(([x, y]): XY => [izquierda + (x - i0) * razon, y]);
}

/** El SVG con la franja calculada en línea punteada, para que la IA vea a qué edificio apunta. */
export function svgLineaGuia(poligono: XY[], ancho: number, alto: number): string {
  const puntos = poligono.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}">` +
    `<polygon points="${puntos}" fill="none" stroke="#ff7a1a" stroke-width="3" stroke-dasharray="10,6"/></svg>`;
}
