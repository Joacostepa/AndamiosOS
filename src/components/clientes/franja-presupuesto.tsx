"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Calculator, Check, ExternalLink, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { pesos } from "@/components/cotizador/campos";
import { useFranjaPresupuesto, useMandarDesdeFranja, usePresupuestoCharla, type PedidoPresupuesto } from "@/hooks/use-clientes-whatsapp";
import type { Franja } from "@/lib/cotizador-rapido/desde-charla";
import { cn } from "@/lib/utils";

// La franja «Presupuesto» de la charla (rediseño de Comercial, etapa 1; JS, 10/12): la casa del
// botón «Cotizar con estos datos». Va debajo del encabezado y dice en qué quedó el presupuesto de
// la charla: sin cotizar, cotizando (quién), guardado sin mandar, enviado, la tarjeta de Tomás que
// espera un OK o la última propuesta (un seguimiento: «Editar el S0»). Lo ve todo el equipo
// (decisión 12); el presupuesto de otra persona se sigue con «Seguir yo». El cotizador se abre
// en la misma pestaña, con «← Charla» para volver (decisión 20). En el celular ocupa dos líneas.

const ESTADO_TEXTO = { en_curso: "borrador", en_odoo: "guardado, sin mandar", enviado: "enviada", descartado: "descartado" } as const;

export function useAbrirCotizador(charlaId: string) {
  const router = useRouter();
  const pedir = usePresupuestoCharla(charlaId);
  const abrir = (b: PedidoPresupuesto, exito?: string) =>
    pedir.mutate(b, {
      onSuccess: (r) => {
        if (exito) toast.success(exito);
        router.push(`/comercial/presupuestos?c=${r.conversacionId}`);
      },
      onError: (e) => {
        const otro = e.datos?.presupuesto as string | undefined;
        if (e.status === 409 && otro) {
          toast(e.message, {
            duration: 15_000,
            action: { label: "Seguir yo", onClick: () => abrir({ accion: "seguir", presupuesto: otro }, "El presupuesto ahora es tuyo.") },
            cancel: { label: "Empezar otro", onClick: () => abrir({ ...b, accion: "cotizar", nuevo: true } as PedidoPresupuesto) },
          });
        } else toast.error(e.message);
      },
    });
  return { abrir, pendiente: pedir.isPending };
}

function Fila({ texto, acciones, tono }: { texto: React.ReactNode; acciones?: React.ReactNode; tono?: "ambar" | "gris" }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border bg-muted/30 px-3 py-1.5 text-[13.5px] sm:flex-nowrap">
      <span className="shrink-0 text-[11px] font-bold tracking-wide text-muted-foreground uppercase">Presupuesto</span>
      <span className={cn("min-w-0 flex-1 basis-[calc(100%-110px)] sm:basis-auto sm:truncate", tono === "ambar" && "text-amber-700 dark:text-amber-300", tono === "gris" && "text-muted-foreground")}>{texto}</span>
      {acciones && <span className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5">{acciones}</span>}
    </div>
  );
}

const Enlace = ({ onClick, children, disabled }: { onClick: () => void; children: React.ReactNode; disabled?: boolean }) => (
  <button type="button" onClick={onClick} disabled={disabled} className="inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 text-[13.5px] font-medium text-primary hover:underline disabled:opacity-50">
    {children}
  </button>
);

export function FranjaPresupuesto({ charlaId, puedeEditar }: { charlaId: string; puedeEditar: boolean }) {
  const router = useRouter();
  const q = useFranjaPresupuesto(charlaId);
  const { abrir, pendiente } = useAbrirCotizador(charlaId);
  const mandar = useMandarDesdeFranja(charlaId);
  const d = q.data;
  if (!d) return null;
  const f: Franja = d.franja;
  const puede = d.puedeCotizar && puedeEditar;
  const spin = pendiente ? <Loader2 className="size-4 animate-spin" /> : <Calculator className="size-4" />;
  const cotizar = (etiqueta: string) =>
    puede ? (
      <Button className="h-9 gap-1.5 bg-hd-boton px-3 text-[13.5px] text-white hover:bg-hd-boton-hover" onClick={() => abrir({ accion: "cotizar" })} disabled={pendiente}>
        {spin} {pendiente ? "Armando…" : etiqueta}
      </Button>
    ) : null;

  // «Nueva cotización» (JS, 29/12): otro pedido en la misma charla, después de una propuesta. Arranca
  // sin el pedido anterior y con la persona que escribe como cliente. Destacada si Tomás ya juntó
  // el pedido nuevo.
  const nueva = (destacada: boolean) =>
    puede ? (
      <Button
        variant={destacada ? "default" : "outline"}
        className={cn("h-9 gap-1.5 px-3 text-[13.5px]", destacada && "bg-hd-boton text-white hover:bg-hd-boton-hover")}
        onClick={() => abrir({ accion: "cotizar", otro: true })}
        disabled={pendiente}
      >
        {spin} {destacada ? "Cotizar el pedido nuevo" : "Nueva cotización"}
      </Button>
    ) : null;
  const pedidoNuevo = (que: string | undefined) => (que ? <> · <span className="text-amber-700 dark:text-amber-300">Tomás juntó otro pedido: {que}</span></> : null);

  switch (f.tipo) {
    case "sin_permiso":
      return puedeEditar ? <Fila tono="gris" texto="Pedile a JS el cotizador para cotizar desde la charla." /> : null;
    case "postulante":
      return <Fila tono="gris" texto="Busca trabajo: Tomás le hace la entrevista y queda en RRHH › Postulantes. No hay nada que cotizar." />;
        case "sin_cotizar":
      return f.faltan.length ? (
        <Fila tono="ambar" texto={<span className="inline-flex items-center gap-1"><AlertTriangle className="size-3.5" /> Faltan {lista(f.faltan)}</span>} acciones={cotizar("Cotizar igual")} />
      ) : (
        <Fila texto="Todavía no se cotizó" acciones={cotizar("Cotizar con estos datos")} />
      );
    case "tarjeta": {
      const t = f.tarjeta;
      return (
        <Fila
          texto={t.sinPrecio ? <>Tomás juntó el pedido <b>#{t.numero}</b> · sin precio: lo ponés vos</> : <>Tomás armó <b>#{t.numero}</b>{t.monto ? <> · <span className="font-mono tabular-nums">{pesos(t.monto)}</span> + IVA</> : null} · espera tu OK</>}
          acciones={puede ? <Enlace onClick={() => abrir({ accion: "cotizar", aprobacionId: t.id })} disabled={pendiente}>{pendiente ? <Loader2 className="size-3.5 animate-spin" /> : <ExternalLink className="size-3.5" />} Abrir en el cotizador</Enlace> : null}
        />
      );
    }
    case "seguimiento":
      return (
        <Fila
          texto={<><b>{f.venta}</b> · salió por esta charla{pedidoNuevo(f.otroPedido)}</>}
          acciones={puede ? <>{nueva(!!f.otroPedido)}<Button variant="outline" className="h-9 px-3 text-[13.5px]" onClick={() => abrir({ accion: "cotizar", s0: f.venta })} disabled={pendiente}>{spin} Editar el S0</Button></> : null}
        />
      );
    case "presupuesto": {
      const p = f.presupuesto;
      const monto = p.neto ? <> · <span className="font-mono tabular-nums">{pesos(p.neto)}</span> + IVA</> : null;
      const quien = f.propio ? null : p.duenoNombre;
      const antes = f.antes ? <span className="text-muted-foreground"> · antes salió {f.antes}</span> : null;
      // El propio se abre directo (es éste: no hace falta pedirle al servidor cuál es).
      const abrirPropio = <Enlace onClick={() => router.push(`/comercial/presupuestos?c=${p.id}`)} disabled={pendiente}>Abrir</Enlace>;
      const seguir = puede ? <Button variant="outline" className="h-9 px-3 text-[13.5px]" onClick={() => abrir({ accion: "seguir", presupuesto: p.id }, "El presupuesto ahora es tuyo.")} disabled={pendiente}>Seguir yo</Button> : null;
      if (p.estado === "enviado") {
        return (
          <Fila
            texto={<span className="inline-flex items-center gap-1"><Check className="size-3.5 text-emerald-600" /> <b>{p.venta}</b> enviada{quien ? ` por ${quien}` : ""}{monto}{antes}{pedidoNuevo(f.otroPedido)}</span>}
            acciones={puede ? <>{nueva(!!f.otroPedido)}{p.venta && <Button variant="outline" className="h-9 px-3 text-[13.5px]" onClick={() => abrir({ accion: "cotizar", s0: p.venta! })} disabled={pendiente}>{spin} Editar el S0</Button>}</> : null}
          />
        );
      }
      if (p.estado === "en_odoo") {
        return (
          <Fila
            texto={<><b>{p.venta}</b>{monto} · {quien ? `guardado por ${quien}, ` : "guardado, "}sin mandar{antes}</>}
            acciones={
              f.propio && puede ? (
                <>
                  <Button className="h-9 gap-1.5 bg-hd-boton px-3 text-[13.5px] text-white hover:bg-hd-boton-hover" disabled={mandar.isPending}
                    onClick={() => mandar.mutate(p.id, { onSuccess: (r) => toast.success(`${p.venta} salió por WhatsApp`, { description: r.texto }), onError: (e) => toast.error(e.message) })}>
                    {mandar.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Mandar con Tomás
                  </Button>
                  {abrirPropio}
                </>
              ) : seguir
            }
          />
        );
      }
      return (
        <Fila
          texto={<span className="inline-flex items-center gap-1"><Calculator className="size-3.5" /> {quien ? `${quien} está cotizando esta charla` : "Estás cotizando"} · {ESTADO_TEXTO[p.estado]}{monto}{antes}</span>}
          acciones={f.propio ? abrirPropio : <>{seguir}{puede && <Enlace onClick={() => abrir({ accion: "cotizar", nuevo: true })} disabled={pendiente}>Empezar otro</Enlace>}</>}
        />
      );
    }
  }
}

/** «medida y CUIT», «medida, dirección y CUIT». */
function lista(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`;
}

/** «Abrir en el cotizador» desde la tarjeta de Tomás (para lo que «Corregir» no cubre). */
export function AbrirEnCotizador({ charlaId, aprobacionId, className, variant = "ghost", etiqueta = "Abrir en el cotizador" }: { charlaId: string; aprobacionId: string; className?: string; variant?: "ghost" | "outline" | "default"; etiqueta?: string }) {
  const q = useFranjaPresupuesto(charlaId);
  const { abrir, pendiente } = useAbrirCotizador(charlaId);
  if (!q.data?.puedeCotizar) return null;
  return (
    <Button variant={variant} className={cn("h-11", className)} onClick={() => abrir({ accion: "cotizar", aprobacionId })} disabled={pendiente}>
      {pendiente ? <Loader2 className="animate-spin" /> : <ExternalLink />} {etiqueta}
    </Button>
  );
}
