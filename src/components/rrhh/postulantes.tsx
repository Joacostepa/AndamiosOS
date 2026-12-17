"use client";

// RRHH › Postulantes (JS, 17/12/2026): los que le escribieron a Tomás buscando trabajo y la
// mini entrevista que les hizo. Lo usa Juan Agustín, que no tiene la bandeja de WhatsApp: por
// eso la ficha trae también la charla y los archivos (el CV).
//
// `?p=<id>` (el enlace del aviso de la campanita) abre la ficha de ese postulante. La ficha
// abierta vive en la URL: abrir y cerrar sólo la reemplazan.

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, TriangleAlert, UserPlus } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ESTADOS_POSTULANTE, PUESTOS, type Puesto } from "@/lib/rrhh/postulantes";
import { EstadoBadge, fechaCorta, iericDe, nombreDe, puestosDe } from "./comun";
import { FichaPostulante } from "./ficha-postulante";
import { usePostulantes, type Postulante } from "./use-postulantes";

const FILTRO_ESTADO: Record<string, string> = {
  activos: "Todos menos descartados",
  todos: "Todos",
  ...ESTADOS_POSTULANTE,
};
const FILTRO_PUESTO: Record<string, string> = { todos: "Todos los puestos", ...PUESTOS };

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function coincide(p: Postulante, estado: string, puesto: string, busqueda: string): boolean {
  if (estado === "activos" && p.estado === "descartado") return false;
  if (estado !== "activos" && estado !== "todos" && p.estado !== estado) return false;
  if (puesto !== "todos" && !p.puestos.includes(puesto as Puesto)) return false;
  const q = sinTildes(busqueda.trim());
  if (!q) return true;
  const texto = sinTildes([p.nombre, p.localidad, p.telefono, p.experiencia].filter(Boolean).join(" "));
  const digitos = q.replace(/\D/g, "");
  return texto.includes(q) || (digitos.length >= 3 && p.telefono.includes(digitos));
}

function EnCurso() {
  return <span className="text-[11.5px] font-medium text-amber-700 dark:text-amber-400">Entrevista en curso</span>;
}

export function Postulantes() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const abierto = params.get("p");

  const { data, isLoading, error } = usePostulantes();
  const [estado, setEstado] = useState("activos");
  const [puesto, setPuesto] = useState("todos");
  const [busqueda, setBusqueda] = useState("");

  const lista = useMemo(
    () => (data ?? []).filter((p) => coincide(p, estado, puesto, busqueda)),
    [data, estado, puesto, busqueda],
  );

  const abrir = (id: string) => router.replace(`${pathname}?p=${encodeURIComponent(id)}`, { scroll: false });
  const cerrar = () => router.replace(pathname, { scroll: false });

  const total = data?.length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Postulantes"
        description="Los que escribieron buscando trabajo. Tomás les hizo el primer filtro por WhatsApp."
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Select items={FILTRO_ESTADO} value={estado} onValueChange={(v) => v && setEstado(String(v))}>
          <SelectTrigger className="h-10 w-full sm:h-8 sm:w-56" aria-label="Estado">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(FILTRO_ESTADO).map(([v, l]) => (
              <SelectItem key={v} value={v}>{l}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select items={FILTRO_PUESTO} value={puesto} onValueChange={(v) => v && setPuesto(String(v))}>
          <SelectTrigger className="h-10 w-full sm:h-8 sm:w-56" aria-label="Puesto">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(FILTRO_PUESTO).map(([v, l]) => (
              <SelectItem key={v} value={v}>{l}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar nombre, localidad, teléfono…"
            className="h-10 pl-8 sm:h-8"
            aria-label="Buscar"
          />
        </div>
        {!isLoading && !error && total > 0 && (
          <span className="text-[12.5px] text-muted-foreground sm:ml-auto">
            {lista.length === total ? `${total} en total` : `${lista.length} de ${total}`}
          </span>
        )}
      </div>

      {isLoading && (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-3 text-[13.5px]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-600" />
          <span>{error.message || "No pudimos traer los postulantes."}</span>
        </div>
      )}

      {!isLoading && !error && total === 0 && (
        <EmptyState icon={UserPlus} title="Todavía no hay postulantes." description="Cuando alguien le escriba a Tomás buscando trabajo, aparece acá." />
      )}

      {!isLoading && !error && total > 0 && lista.length === 0 && (
        <p className="py-10 text-center text-[13.5px] text-muted-foreground">Ninguno coincide con los filtros.</p>
      )}

      {!isLoading && !error && lista.length > 0 && (
        <>
          {/* Escritorio: tabla */}
          <div className="hidden rounded-lg border md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Fecha</TableHead>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Puesto</TableHead>
                  <TableHead>Localidad</TableHead>
                  <TableHead>IERIC</TableHead>
                  <TableHead>Experiencia</TableHead>
                  <TableHead className="w-28">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.map((p) => (
                  <TableRow
                    key={p.id}
                    tabIndex={0}
                    className="cursor-pointer"
                    data-state={abierto === p.id ? "selected" : undefined}
                    onClick={() => abrir(p.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        abrir(p.id);
                      }
                    }}
                  >
                    <TableCell className="tabular-nums text-muted-foreground">{fechaCorta(p.createdAt)}</TableCell>
                    <TableCell>
                      <div className="font-medium">{nombreDe(p)}</div>
                      {!p.completoAt && <EnCurso />}
                    </TableCell>
                    <TableCell className="max-w-48 whitespace-normal">{puestosDe(p) || "—"}</TableCell>
                    <TableCell>{p.localidad || "—"}</TableCell>
                    <TableCell>{iericDe(p) ?? "—"}</TableCell>
                    <TableCell className="max-w-72">
                      <span className="block truncate" title={p.experiencia ?? undefined}>{p.experiencia || "—"}</span>
                    </TableCell>
                    <TableCell><EstadoBadge estado={p.estado} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Celular: tarjetas */}
          <div className="flex flex-col gap-2 md:hidden">
            {lista.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => abrir(p.id)}
                className="flex flex-col gap-1 rounded-lg border bg-card px-3.5 py-3 text-left text-[13.5px] transition-colors hover:bg-muted/50"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{nombreDe(p)}</div>
                    {!p.completoAt && <EnCurso />}
                  </div>
                  <EstadoBadge estado={p.estado} />
                </div>
                <div className="text-muted-foreground">
                  {[fechaCorta(p.createdAt), puestosDe(p), p.localidad].filter(Boolean).join(" · ")}
                </div>
                {iericDe(p) && <div className="text-[12.5px] text-muted-foreground">IERIC: {iericDe(p)}</div>}
                {p.experiencia && <div className="line-clamp-2 text-[12.5px]">{p.experiencia}</div>}
              </button>
            ))}
          </div>
        </>
      )}

      <FichaPostulante id={abierto} onCerrar={cerrar} />
    </div>
  );
}
