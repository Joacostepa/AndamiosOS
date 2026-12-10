import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { esAdmin, nivelEn } from "@/lib/auth/acceso";
import { numeroClientes } from "@/lib/whatsapp/api";
import { listarCharlas, listarSeguimientos, nombresDe } from "@/lib/clientes/bandeja";
import { iaClientesActiva } from "@/lib/clientes/interruptor";
import type { ListaCharlas } from "@/lib/clientes/vista";
import { errorResponse, exigirModulo } from "../../_comun";

// GET /api/comercial/clientes/conversaciones — la bandeja: todas las abiertas y las últimas
// cerradas, lo último primero. Todos ven todas (docs/sofia/crm-propuesta.md §7): los
// filtros «Para vos», «Todas» y «Cerradas» los hace la pantalla. La pantalla consulta cada
// pocos segundos. ?cerradas=N: cuántas cerradas trae (60 de entrada; «Ver más» suma).
// `seguimientos`: las de la pestaña «Seguimientos» (etapa 1b), que no se mezclan en «Todas».
// Las cuatro vistas (etapa 4) las arma la pantalla; acá van mi nombre de pila (las parejas se
// guardan por nombre) y con qué selector arranca (decisión 1: socios y admin «Todo el equipo»,
// el resto «Mías»).

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const quien = await exigirModulo("clientes-whatsapp", "ver");
  if (quien instanceof NextResponse) return quien;
  try {
    const db = createAdminClient();
    const cerradas = Number(req.nextUrl.searchParams.get("cerradas")) || undefined;
    // Si la pestaña «Seguimientos» falla, la bandeja igual anda (sin la pestaña).
    const [{ charlas, totalCerradas }, iaActiva, seguimientos, nombres] = await Promise.all([
      listarCharlas(db, cerradas),
      iaClientesActiva(db),
      listarSeguimientos(db).catch((e) => {
        console.error("[clientes] seguimientos de la bandeja", e);
        return [];
      }),
      nombresDe(db, [quien.userId]),
    ]);
    const socio = esAdmin(quien.acceso) || !!nivelEn(quien.acceso, "direccion-socios");
    const cuerpo: ListaCharlas = {
      yo: quien.userId,
      yoNombre: nombres.get(quien.userId) ?? "",
      quienInicial: socio ? "equipo" : "mias",
      puedeEditar: nivelEn(quien.acceso, "clientes-whatsapp") === "editar",
      iaActiva,
      esAdmin: esAdmin(quien.acceso),
      numeroConfigurado: !!numeroClientes(),
      charlas,
      totalCerradas,
      seguimientos,
    };
    return NextResponse.json(cuerpo);
  } catch (e) {
    return errorResponse(e);
  }
}
