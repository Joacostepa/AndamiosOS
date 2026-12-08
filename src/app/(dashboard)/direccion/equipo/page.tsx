// Equipo 🔒 (/direccion/equipo): ¿cómo viene la oficina comercial?
//
// Presupuestos, renovaciones, facturación y cobranzas de Agustina, Rocío, Sandra y Tamara,
// y lo que tiene atrasado hoy cada una. Reservada: sin direccion-socios vuelve a La semana
// con el aviso y no se calcula nada (decisión de JS del 08/12/2026: la ven los cuatro que
// hoy ven Dirección). Propuesta y relevamiento: docs/direccion/equipo/.

import { EnConstruccion, MarcoPantalla } from "@/components/direccion";
import { VistaEquipo } from "@/components/direccion/equipo/vista";
import type { DetalleEquipo } from "@/lib/direccion/calculo/equipo-reglas";
import { exigirSociosPagina } from "@/lib/direccion/permisos-servidor";
import { registrarAuditoria } from "@/lib/direccion/auditoria";
import { obtenerPantalla } from "@/lib/direccion/servidor";

export default async function PaginaEquipo() {
  const s = await exigirSociosPagina();
  await registrarAuditoria(s.userId, "abrir_equipo", { via: "pagina" });
  const r = await obtenerPantalla<DetalleEquipo>("equipo", { conSocios: true });
  return (
    <MarcoPantalla respuesta={r}>
      {(r) => (r.detalle?.personas ? <VistaEquipo resultado={r} /> : <EnConstruccion resultado={r} titulo="Equipo" />)}
    </MarcoPantalla>
  );
}
