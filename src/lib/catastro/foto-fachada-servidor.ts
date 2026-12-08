// La foto de la fachada con el frente marcado: baja el catastro y Street View y dibuja.
// La geometría está en foto-fachada.ts (pura, con tests). SOLO server-side.
//
// Street View (JS, 08/12: «vamos por Google»): las fotos del mapa interactivo de la Ciudad son de
// 1997 a 2009; las de Google, de 2024 y 2025. La consulta de metadatos es gratis; cada imagen
// cuesta ~US$ 0,007 y entran 10.000 por mes sin cargo. Usa la misma clave que las rutas.

import sharp from "sharp";
import { geometria } from "./caba";
import { encuadrar, frenteDeParcela, poligonoEnFoto, puntosDeVista, svgLineaGuia, svgSombreado, vistaValida, type LonLat } from "./foto-fachada";

const STREET_VIEW = "https://maps.googleapis.com/maps/api/streetview";
const LADO = 640;
const ESPERA_MS = 10_000;

const claveGoogle = () => process.env.GOOGLE_MAPS_API_KEY || process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || null;

type Metadatos = { status: string; date?: string; pano_id?: string; location?: { lat: number; lng: number } };

export type FotoFachada = {
  /** La foto de Street View, sin marcar. */
  cruda: Buffer;
  /** La franja del frente calculada con el catastro, en píxeles (null si no se pudo proyectar). */
  poligono: [number, number][] | null;
  /** «2025-10»: el mes de la foto de Street View. */
  fecha: string | null;
  panoId: string;
  esquina: boolean;
};

/** El lado de la foto, en píxeles (cuadrada). */
export const LADO_FOTO = 640;

/** La foto con la franja rayada (o sin marcar, si no hay franja), en JPG. */
export async function dibujarSombreado(cruda: Buffer, poligono: [number, number][] | null): Promise<Buffer> {
  const s = sharp(cruda);
  return (poligono ? s.composite([{ input: Buffer.from(svgSombreado(poligono, LADO, LADO)) }]) : s).jpeg({ quality: 85 }).toBuffer();
}

/** La foto con la franja calculada en línea punteada, para que la IA ajuste los bordes. */
export async function dibujarGuia(cruda: Buffer, poligono: [number, number][]): Promise<Buffer> {
  return sharp(cruda).composite([{ input: Buffer.from(svgLineaGuia(poligono, LADO, LADO)) }]).jpeg({ quality: 85 }).toBuffer();
}

export type SinFoto = { estado: "sin_clave" | "sin_frente" | "sin_foto"; motivo: string };

async function pedirJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MS), cache: "no-store" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

/** La sección y la manzana de un SMP («005-030-005F» → «005-030»). */
export function manzanaDeSmp(smp: string): string | null {
  const p = smp.split("-");
  return p.length >= 3 && p[0] && p[1] ? `${p[0]}-${p[1]}` : null;
}

/**
 * La foto de Street View de la parcela, con el frente sombreado. Busca la foto desde varios
 * puntos de vista y se queda con la más nueva. Puede tirar (red, Google, el catastro).
 */
export async function fotoDeFachada(lote: { smp: string; pisos: number | null }): Promise<FotoFachada | SinFoto> {
  const clave = claveGoogle();
  if (!clave) return { estado: "sin_clave", motivo: "Falta la clave de Google Maps (GOOGLE_MAPS_API_KEY)." };
  const sm = manzanaDeSmp(lote.smp);
  if (!sm) return { estado: "sin_frente", motivo: `El SMP ${lote.smp} no tiene sección y manzana.` };

  const [parcela, manzana] = await Promise.all([geometria(`smp=${encodeURIComponent(lote.smp)}`), geometria(`sm=${encodeURIComponent(sm)}`)]);
  const frente = parcela && manzana ? frenteDeParcela(parcela as LonLat[], manzana as LonLat[]) : null;
  if (!frente) return { estado: "sin_frente", motivo: "El catastro no tiene el frente de la parcela sobre la calle." };

  // La foto más nueva entre los puntos de vista; a igual fecha, la del punto más cercano al ideal.
  const candidatas = await Promise.all(
    puntosDeVista(frente).map(([lon, lat]) =>
      pedirJson<Metadatos>(`${STREET_VIEW}/metadata?location=${lat},${lon}&radius=30&source=outdoor&key=${clave}`).catch(() => null),
    ),
  );
  const conFoto = candidatas
    .filter((m): m is Metadatos & { pano_id: string; location: { lat: number; lng: number } } => m?.status === "OK" && !!m.pano_id && !!m.location)
    .filter((m) => vistaValida(frente, [m.location.lng, m.location.lat]));
  if (!conFoto.length) return { estado: "sin_foto", motivo: "Street View no tiene fotos de esa cuadra (o las que tiene no miran al frente)." };
  const elegida = conFoto.reduce((b, m) => ((m.date ?? "") > (b.date ?? "") ? m : b));
  const camara: LonLat = [elegida.location.lng, elegida.location.lat];

  const e = encuadrar(frente, camara);
  const url = `${STREET_VIEW}?size=${LADO}x${LADO}&pano=${encodeURIComponent(elegida.pano_id)}&heading=${e.heading.toFixed(1)}&pitch=${e.pitch}&fov=${e.fov.toFixed(0)}&source=outdoor&key=${clave}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MS), cache: "no-store" });
  if (!r.ok || !(r.headers.get("content-type") ?? "").startsWith("image/")) throw new Error(`Street View no devolvió la foto (HTTP ${r.status}).`);
  const cruda = Buffer.from(await r.arrayBuffer());

  const poligono = poligonoEnFoto(frente, camara, e, LADO, LADO);
  return { cruda, poligono, fecha: elegida.date ?? null, panoId: elegida.pano_id, esquina: frente.esquina };
}
