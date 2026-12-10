"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Inicio } from "@/components/cotizador/inicio";
import { Editor } from "@/components/cotizador/editor";

// Comercial → Presupuestos (rediseño de Comercial, etapa 5; docs/comercial/rediseno/propuesta.md
// §2.3). El cotizador rápido con la lista única de presupuestos: sin ?c=, la entrada (pegar o
// elegir el tipo, abrir un S0) y la lista En curso · Guardados · Enviados; con ?c=<conversación>,
// el formulario del presupuesto (docs/asistente-comercial/cotizador-rapido.md). Abrir un
// presupuesto siempre lleva al formulario. Antes vivía en /comercial/asistente/cotizar, que ahora
// redirige acá.

function Presupuestos() {
  const params = useSearchParams();
  const c = params.get("c");
  return c ? <Editor key={c} id={c} /> : <Inicio pestana={params.get("tab")} />;
}

export default function PresupuestosPage() {
  return (
    <Suspense>
      <Presupuestos />
    </Suspense>
  );
}
