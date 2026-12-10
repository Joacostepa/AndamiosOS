import { redirect } from "next/navigation";

// La dirección vieja del cotizador. Desde el rediseño de Comercial (etapa 5) el cotizador es
// «Presupuestos» (/comercial/presupuestos): los links viejos (avisos, favoritos, el historial)
// llevan al mismo presupuesto (?c=) o a la lista.

export default async function CotizarViejoPage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const c = (await searchParams).c;
  redirect(typeof c === "string" && /^[0-9a-f-]{36}$/i.test(c) ? `/comercial/presupuestos?c=${c}` : "/comercial/presupuestos");
}
