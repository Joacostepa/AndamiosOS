import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { conNombreDeDescarga } from "@/lib/supabase/descarga";
import { esAdmin, nivelEn } from "@/lib/auth/acceso";
import {
  archivarConversacion, eliminarConversacionVacia, leerBorrador, leerConversacion, leerMensajes, type Accion,
} from "@/lib/asistente/datos";
import { historialParaPantalla } from "@/lib/asistente/vista";
import { ultimoMensajeParaCliente } from "@/lib/asistente/mensaje-cliente";
import { vistaBorrador } from "@/lib/asistente/herramientas";
import { vistaAccion } from "@/lib/asistente/acciones";
import { vinculoParaEditor } from "@/lib/cotizador-rapido/charla";
import { errorResponse, exigirModulo, invalido } from "../../../_comun";

// GET   /api/comercial/asistente/conversaciones/:id — la charla para mostrar, el borrador, las
//       acciones y los PDFs.
// PATCH  /api/comercial/asistente/conversaciones/:id — renombrar, archivar o desarchivar.
// DELETE /api/comercial/asistente/conversaciones/:id — sólo si no tiene mensajes; las demás
//        se archivan (ver eliminarConversacionVacia).

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return invalido("Id inválido");
  // También quien sólo tiene el cotizador (la bandeja, decisión 11 del 10/12): lo abre el editor.
  const quien = await exigirModulo("cotizador", "ver");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    const conv = await leerConversacion(db, id);
    if (!conv || (conv.usuario_id !== quien.userId && !esAdmin(quien.acceso))) {
      return NextResponse.json({ error: "No existe esa conversación." }, { status: 404 });
    }
    const [mensajes, borrador, acciones, pdfs, vinculo] = await Promise.all([
      leerMensajes(db, id),
      conv.borrador_id ? leerBorrador(db, conv.borrador_id) : Promise.resolve(null),
      db.from("asistente_acciones").select("*").eq("conversacion_id", id).order("created_at", { ascending: false }).limit(20),
      conv.borrador_id
        ? db.from("cotizacion_pdfs").select("id, nombre, tipo, storage_path, borrador_version, created_at").eq("borrador_id", conv.borrador_id).order("created_at", { ascending: false }).limit(5)
        : Promise.resolve({ data: [] as { id: string; nombre: string; tipo: string; storage_path: string; borrador_version: number; created_at: string }[] }),
      // La charla de la que salió (rediseño de Comercial, etapa 1): «← Charla» y lo precargado.
      vinculoParaEditor(db, conv, quien.userId),
    ]);
    const conUrl = await Promise.all(
      (pdfs.data ?? []).map(async (p) => {
        const { data } = await db.storage.from("comercial").createSignedUrl(p.storage_path, 3600);
        return { id: p.id, nombre: p.nombre, tipo: p.tipo as "preview" | "final", url: data?.signedUrl ? conNombreDeDescarga(data.signedUrl, p.nombre) : "", version: p.borrador_version };
      }),
    );
    // Un turno corriendo que esta pantalla no está siguiendo (se recargó, se abrió en otra
    // pestaña, el celular cortó la conexión): la pantalla lo muestra y consulta hasta que termine.
    // Mismo vencimiento que el candado (asistente_tomar_turno: 330 s).
    const trabajando = !!conv.turno_en_curso && Date.now() - Date.parse(conv.turno_en_curso) < 330_000;
    return NextResponse.json({
      conversacion: {
        id: conv.id, titulo: conv.titulo, modelo: conv.modelo, propia: conv.usuario_id === quien.userId, trabajando,
        // El chat del asistente es sólo de quien tiene el asistente (el cotizador lo abre también la bandeja).
        chat: nivelEn(quien.acceso, "asistente-comercial") === "editar",
      },
      charla: vinculo.charla,
      precarga: vinculo.precarga,
      items: historialParaPantalla(mensajes),
      borrador: borrador ? vistaBorrador(borrador) : null,
      acciones: ((acciones.data ?? []) as Accion[]).map(vistaAccion),
      pdfs: conUrl,
      whatsapp: ultimoMensajeParaCliente(mensajes),
    });
  } catch (e) {
    return errorResponse(e);
  }
}

const schema = z.object({ titulo: z.string().trim().min(1).max(120).optional(), archivar: z.boolean().optional() });

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalido(parsed.error);
  const quien = await exigirModulo("asistente-comercial", "editar");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    const conv = await leerConversacion(db, id);
    if (!conv || conv.usuario_id !== quien.userId) return NextResponse.json({ error: "No existe esa conversación." }, { status: 404 });
    if (parsed.data.titulo) {
      await db.from("asistente_conversaciones").update({ titulo: parsed.data.titulo, updated_at: new Date().toISOString() }).eq("id", id);
    }
    if (parsed.data.archivar !== undefined) await archivarConversacion(db, id, parsed.data.archivar);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return invalido("Id inválido");
  const quien = await exigirModulo("asistente-comercial", "editar");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    const conv = await leerConversacion(db, id);
    if (!conv || conv.usuario_id !== quien.userId) return NextResponse.json({ error: "No existe esa conversación." }, { status: 404 });
    if (!(await eliminarConversacionVacia(db, conv))) {
      return NextResponse.json({ error: "Sólo se borran las conversaciones sin mensajes. Esta se puede archivar." }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
