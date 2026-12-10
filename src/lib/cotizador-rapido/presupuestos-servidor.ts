import type { SupabaseClient } from "@supabase/supabase-js";
import { prolijo } from "@/lib/asistente/mensaje-cliente";
import { nombresDe } from "@/lib/clientes/bandeja";
import { esElVigente, origenDe, tieneContenido, unaPorConversacion, type FilaPresupuesto } from "./presupuestos";

// Lee la lista única de Presupuestos (rediseño de Comercial, etapa 5). Cada presupuesto es una
// conversación del asistente con su borrador (cotizacion_borradores).
//
// LOS PROPIOS: los borradores de quien mira (usuario_id; «Seguir yo» lo cambia junto con la
// conversación), salvo los descartados y los de conversaciones archivadas.
//
// LOS DEL EQUIPO (decisión 12 del 10/12): sólo los que salieron de una charla de la bandeja, y
// sólo para quien atiende la bandeja: el de otra persona no se abre en el formulario, se sigue
// desde la charla con «Seguir yo». Los demás siguen siendo de cada uno.
//
// SIN LA MIGRACIÓN 20261210000001 (cli_conversacion_id) la lista anda igual: todo queda como
// «chat» o «a mano» y no hay filas del equipo.

type Db = SupabaseClient;

const TOPE_PROPIOS = 300;
const TOPE_EQUIPO = 60;
const TANDA = 100;

type FilaBorrador = {
  id: string;
  conversacion_id: string | null;
  usuario_id: string;
  estado: string;
  odoo_venta_nombre: string | null;
  updated_at: string | null;
  created_at: string;
  cliente: string | null;
  obra: string | null;
  total: string | number | null;
};
type FilaConv = { id: string; usuario_id: string; estado: string; ultimo_mensaje_at: string | null; created_at: string; cli_conversacion_id?: string | null; borrador_id?: string | null };

const COLS_BORRADOR =
  "id, conversacion_id, usuario_id, estado, odoo_venta_nombre, updated_at, created_at, cliente:datos->cliente->>razonSocial, obra:datos->obra->>direccion, total:resultado->totales->>subtotal";

function falla(que: string, error: { message?: string } | null): never {
  throw new Error(`${que}: ${error?.message ?? "error desconocido"}`);
}

/** La columna nueva todavía no existe en la base (migración sin aplicar). */
function faltaColumna(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42703" || /cli_conversacion_id/.test(error.message ?? ""));
}

async function enTandas<T>(ids: string[], leer: (tanda: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += TANDA) out.push(...(await leer(ids.slice(i, i + TANDA))));
  return out;
}

/** Las conversaciones de estos ids, con la charla si la columna existe. */
async function leerConversaciones(db: Db, ids: string[]): Promise<FilaConv[]> {
  return enTandas(ids, async (tanda) => {
    const con = await db.from("asistente_conversaciones").select("id, usuario_id, estado, ultimo_mensaje_at, created_at, borrador_id, cli_conversacion_id").in("id", tanda);
    if (!con.error) return (con.data ?? []) as FilaConv[];
    if (!faltaColumna(con.error)) falla("No se pudieron leer los presupuestos", con.error);
    const sin = await db.from("asistente_conversaciones").select("id, usuario_id, estado, ultimo_mensaje_at, created_at, borrador_id").in("id", tanda);
    if (sin.error) falla("No se pudieron leer los presupuestos", sin.error);
    return (sin.data ?? []) as FilaConv[];
  });
}

function aFila(b: FilaBorrador, c: FilaConv, dueno: string | null): FilaPresupuesto | null {
  if (b.estado === "descartado" || c.estado !== "activa") return null;
  const total = b.total === null || b.total === undefined ? null : Number(b.total);
  const fila: FilaPresupuesto = {
    id: c.id,
    estado: b.estado === "enviado" ? "enviado" : b.estado === "en_odoo" ? "en_odoo" : "en_curso",
    venta: b.odoo_venta_nombre,
    cliente: b.cliente?.trim() ? prolijo(b.cliente) : null,
    obra: b.obra?.trim() ? prolijo(b.obra) : null,
    total: total !== null && Number.isFinite(total) ? total : null,
    origen: origenDe({ charlaId: c.cli_conversacion_id ?? null, conMensajes: !!c.ultimo_mensaje_at }),
    charlaId: c.cli_conversacion_id ?? null,
    dueno,
    actividad: [c.ultimo_mensaje_at, b.updated_at, b.created_at].filter((x): x is string => !!x).reduce((a, x) => (Date.parse(x) > Date.parse(a) ? x : a)),
  };
  return tieneContenido(fila) ? fila : null;
}

async function propios(db: Db, yo: string): Promise<FilaPresupuesto[]> {
  const { data, error } = await db
    .from("cotizacion_borradores")
    .select(COLS_BORRADOR)
    .eq("usuario_id", yo)
    .neq("estado", "descartado")
    .not("conversacion_id", "is", null)
    .order("updated_at", { ascending: false })
    .limit(TOPE_PROPIOS);
  if (error) falla("No se pudieron leer los presupuestos", error);
  const bs = (data ?? []) as unknown as FilaBorrador[];
  const convs = new Map((await leerConversaciones(db, bs.map((b) => b.conversacion_id!))).map((c) => [c.id, c]));
  return bs.flatMap((b) => {
    const c = convs.get(b.conversacion_id!);
    // La conversación es de otra persona (un borrador que quedó con el dueño viejo): no va.
    if (!c || c.usuario_id !== yo) return [];
    // Un borrador viejo de la conversación (el chat arrancó otro): el formulario abre el vigente.
    if (!esElVigente(b.id, c)) return [];
    const f = aFila(b, c, null);
    return f ? [f] : [];
  });
}

async function delEquipo(db: Db, yo: string): Promise<FilaPresupuesto[]> {
  const { data, error } = await db
    .from("asistente_conversaciones")
    .select("id, usuario_id, estado, ultimo_mensaje_at, created_at, cli_conversacion_id, borrador_id")
    .not("cli_conversacion_id", "is", null)
    .neq("usuario_id", yo)
    .eq("estado", "activa")
    .order("created_at", { ascending: false })
    .limit(TOPE_EQUIPO);
  if (error) {
    if (faltaColumna(error)) return [];
    falla("No se pudieron leer los presupuestos del equipo", error);
  }
  const convs = (data ?? []) as FilaConv[];
  const ids = convs.map((c) => c.borrador_id).filter((x): x is string => !!x);
  if (!ids.length) return [];
  const [bs, nombres] = await Promise.all([
    enTandas(ids, async (tanda) => {
      const r = await db.from("cotizacion_borradores").select(COLS_BORRADOR).in("id", tanda);
      if (r.error) falla("No se pudieron leer los presupuestos del equipo", r.error);
      return (r.data ?? []) as unknown as FilaBorrador[];
    }),
    nombresDe(db, convs.map((c) => c.usuario_id)),
  ]);
  const porId = new Map(bs.map((b) => [b.id, b]));
  return convs.flatMap((c) => {
    const b = c.borrador_id ? porId.get(c.borrador_id) : undefined;
    const f = b ? aFila(b, c, nombres.get(c.usuario_id) ?? "otra persona") : null;
    return f ? [f] : [];
  });
}

/** `equipo`: suma los de las charlas que tienen otras personas (quien atiende la bandeja). */
export async function listarPresupuestos(db: Db, yo: string, o: { equipo: boolean }): Promise<FilaPresupuesto[]> {
  const [mios, otros] = await Promise.all([propios(db, yo), o.equipo ? delEquipo(db, yo) : Promise.resolve([])]);
  return unaPorConversacion([...mios, ...otros]);
}
