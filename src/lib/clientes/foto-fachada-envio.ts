// Manda la foto de la fachada con el frente marcado (JS, 08/12) y lee la planta baja.
// El render de referencia confirma QUÉ necesita; esta foto, que la fachada sea ESA. SOLO server-side.

import type { SupabaseClient } from "@supabase/supabase-js";
import { ajustarABordes, bordesDeLaFranja } from "@/lib/catastro/foto-fachada";
import { dibujarGuia, dibujarSombreado, fotoDeFachada, LADO_FOTO } from "@/lib/catastro/foto-fachada-servidor";
import { mandarArchivo } from "./envio";
import { leerFachada, type LecturaFachada, type PlantaBaja } from "./planta-baja";

const BUCKET = "comercial";
/** Las que Tomás todavía atiende: una tomada, derivada o cerrada no recibe nada de él. */
const ATIENDE_TOMAS = new Set(["bot", "espera_ok"]);
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export type ResultadoFotoFachada =
  | { estado: "enviada"; plantaBaja: PlantaBaja; detalle: string; fecha: string | null; marcada: boolean; esquina: boolean }
  | { estado: "ya_enviada" }
  | { estado: "charla_tomada" }
  | { estado: "sin_foto"; motivo: string };

/** El nombre del archivo: uno por parcela, así no se manda dos veces la misma. */
export const nombreFotoFachada = (smp: string) => `fachada-${smp.replace(/[^\w-]/g, "")}.jpg`;

/** «2025-10» → «octubre de 2025». */
export function mesDeFoto(fecha: string | null): string | null {
  const m = fecha?.match(/^(\d{4})-(\d{2})/);
  return m ? `${MESES[Number(m[2]) - 1]} de ${m[1]}` : null;
}

export function epigrafeFotoFachada(o: { trato: "vos" | "usted" | null; fecha: string | null; marcada: boolean }): string {
  const mes = mesDeFoto(o.fecha);
  const de = mes ? ` (foto de Google de ${mes})` : " (foto de Google)";
  if (!o.marcada) return `Es este el edificio?${de}`;
  return `Es este el edificio? ${o.trato === "usted" ? "Se lo" : "Te lo"} marqué en naranja${de}.`;
}

export async function mandarFotoFachada(
  db: SupabaseClient,
  charla: { id: string; telefono: string },
  lote: { smp: string; pisos: number | null },
  trato: "vos" | "usted" | null,
): Promise<ResultadoFotoFachada> {
  const nombre = nombreFotoFachada(lote.smp);
  const [{ data: conv, error: e1 }, { data: previas, error: e2 }] = await Promise.all([
    db.from("cli_conversaciones").select("estado").eq("id", charla.id).maybeSingle(),
    db.from("cli_hilo").select("id").eq("conversacion_id", charla.id).eq("direccion", "saliente").eq("adjunto->>nombre", nombre).neq("estado", "error").limit(1),
  ]);
  if (e1 || e2) throw new Error(`No se pudo revisar la charla: ${(e1 ?? e2)!.message}`);
  if (!conv || !ATIENDE_TOMAS.has(conv.estado as string)) return { estado: "charla_tomada" };
  if (previas?.length) return { estado: "ya_enviada" };

  const foto = await fotoDeFachada(lote);
  if (!("cruda" in foto)) return { estado: "sin_foto", motivo: foto.motivo };

  // La IA ve la franja calculada en punteado: ajusta los bordes al edificio real (el catastro y la
  // foto difieren 1 a 3 m) y lee la planta baja. Si falla, la franja calculada y «no se ve».
  const franja = foto.poligono ? bordesDeLaFranja(foto.poligono) : null;
  let lectura: LecturaFachada;
  try {
    lectura = await leerFachada(foto.poligono ? await dibujarGuia(foto.cruda, foto.poligono) : foto.cruda, franja);
  } catch (e) {
    console.error("[sofia] lectura de la fachada", e);
    lectura = { plantaBaja: "no_se_ve", detalle: "No se pudo leer la foto.", bordes: null };
  }
  const poligono = foto.poligono && lectura.bordes ? ajustarABordes(foto.poligono, lectura.bordes[0], lectura.bordes[1], LADO_FOTO) ?? foto.poligono : foto.poligono;
  const jpg = await dibujarSombreado(foto.cruda, poligono);

  const path = `clientes/${charla.id}/salientes/${Date.now()}-${nombre}`;
  const { error } = await db.storage.from(BUCKET).upload(path, jpg, { contentType: "image/jpeg" });
  if (error) throw new Error(`No se pudo guardar la foto de la fachada: ${error.message}`);
  const marcada = !!poligono;
  await mandarArchivo(db, charla.id, charla.telefono, { path, mime: "image/jpeg", nombre }, epigrafeFotoFachada({ trato, fecha: foto.fecha, marcada }), { autor: "ia" });
  return { estado: "enviada", plantaBaja: lectura.plantaBaja, detalle: lectura.detalle, fecha: foto.fecha, marcada, esquina: foto.esquina };
}
