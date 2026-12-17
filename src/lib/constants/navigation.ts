import {
  Building2, Users, Wrench, Package, UserCheck, Bell,
  Settings, FileText, ClipboardList, Calculator, Calendar, HardHat,
  PackagePlus, AlertTriangle, Search, Car, Hammer,
  MapPin, Fingerprint, UserPlus, Bot, Inbox, ListOrdered, ShieldCheck, FileBarChart, Landmark, SlidersHorizontal, Network, Boxes, Gauge, LifeBuoy,
  type LucideIcon,
} from "lucide-react";

import { puedeAbrir, type Acceso } from "@/lib/auth/acceso";

export type NavSubItem = { title: string; href: string };
export type NavItem = { title: string; href: string; icon: LucideIcon; subItems?: NavSubItem[] };
export type NavGroup = { label?: string; items: NavItem[] };

export const navigation: NavGroup[] = [
  {
    // El tablero de los socios (docs/direccion/diseno.md §2.3): primero en el menú y SIN
    // sub-entradas; las secciones son pestañas dentro del sector. Sólo con el módulo.
    label: "Dirección",
    items: [{ title: "Dirección", href: "/direccion", icon: Gauge }],
  },
  {
    // Comercial por trabajo (rediseño de Comercial, etapa 5; docs/comercial/rediseno/propuesta.md
    // §2.3, decisión 10): Bandeja · Presupuestos · Clientes · Parámetros, más un acceso fijo al
    // Asistente. Cada ítem sale sólo con su módulo (el menú filtra con puedeAbrir): la Bandeja
    // con clientes-whatsapp, Presupuestos con el cotizador (que heredan el asistente y la
    // bandeja) y el Asistente con asistente-comercial. En la compu el Asistente abre el cajón
    // «Preguntale al asistente» (app-sidebar.tsx); en el celular, la pantalla completa
    // (decisión 9: Gabriel y Jorge lo usan así).
    label: "Comercial",
    items: [
      { title: "Bandeja", href: "/comercial/clientes", icon: Inbox },
      { title: "Presupuestos", href: "/comercial/presupuestos", icon: Calculator },
      { title: "Clientes", href: "/clientes", icon: Users },
      { title: "Parámetros", href: "/comercial/parametros", icon: SlidersHorizontal },
      { title: "Asistente", href: "/comercial/asistente", icon: Bot },
    ],
  },
  {
    label: "Operaciones",
    items: [
      { title: "Obras", href: "/obras", icon: Building2 },
      { title: "Órdenes de trabajo", href: "/ordenes-trabajo", icon: ListOrdered },
      { title: "Habilitaciones", href: "/habilitaciones", icon: ShieldCheck },
      { title: "Informes de obra", href: "/informes-obra", icon: FileBarChart },
      { title: "Mapa de obras", href: "/mapa-obras", icon: MapPin },
      {
        title: "Planificación", href: "/planificacion", icon: Calendar,
        subItems: [
          { title: "Tablero", href: "/planificacion" },
          { title: "Hoja del día", href: "/planificacion/hoja" },
        ],
      },
    ],
  },
  {
    // Trámites que ABA hace ante organismos por cuenta del cliente. Grupo propio y no
    // dentro de Operaciones: es un servicio que se cobra y tiene su propio circuito, y es
    // donde van a sumarse las próximas gestorías.
    label: "Gestorías",
    items: [
      { title: "Permisos de andamio", href: "/permisos-via-publica", icon: Landmark },
    ],
  },
  {
    label: "Oficina técnica",
    items: [
      { title: "Cómputos", href: "/oficina-tecnica/computos", icon: Calculator },
      { title: "Modelador", href: "/oficina-tecnica/modelador", icon: Boxes },
    ],
  },
  {
    label: "Depósito y logística",
    items: [
      { title: "Stock", href: "/deposito/stock", icon: Package },
      { title: "Catálogo de piezas", href: "/deposito/catalogo", icon: Wrench },
      { title: "Movimientos", href: "/deposito/movimientos", icon: ClipboardList },
      { title: "Remitos", href: "/logistica/remitos", icon: FileText },
      { title: "Pañol", href: "/deposito/panol", icon: Hammer },
    ],
  },
  {
    label: "Campo",
    items: [
      { title: "Partes de obra", href: "/partes", icon: HardHat },
      { title: "Solicitudes extra", href: "/solicitudes-extra", icon: PackagePlus },
      { title: "Incidentes", href: "/incidentes", icon: AlertTriangle },
      { title: "Inspecciones", href: "/inspecciones", icon: Search },
    ],
  },
  {
    label: "Personal y flota",
    items: [
      { title: "Legajos", href: "/personal", icon: UserCheck },
      { title: "Fichadas", href: "/fichadas", icon: Fingerprint },
      { title: "Vehículos", href: "/vehiculos", icon: Car },
      { title: "Organigrama", href: "/organigrama/lienzo", icon: Network },
      { title: "Postulantes", href: "/rrhh/postulantes", icon: UserPlus },
    ],
  },
  {
    label: "Sistema",
    items: [
      // Reportar a Sistemas (docs/sistemas/contrato.md §4): «Mis reportes» es de todos;
      // «Revisión» sólo con el módulo `sistemas` (navegacionPara la esconde al resto).
      {
        title: "Sistemas", href: "/sistemas/mis-reportes", icon: LifeBuoy,
        subItems: [
          { title: "Mis reportes", href: "/sistemas/mis-reportes" },
          { title: "Revisión", href: "/sistemas/revision" },
        ],
      },
      { title: "Alertas", href: "/alertas", icon: Bell },
      {
        title: "Configuración", href: "/configuracion", icon: Settings,
        subItems: [
          { title: "Cuadrillas", href: "/configuracion/cuadrillas" },
          { title: "Agentes IA", href: "/configuracion/agentes-ia" },
          { title: "Datos empresa", href: "/configuracion/empresa" },
          { title: "Lista de precios", href: "/configuracion/lista-precios" },
          { title: "Fletes por zona", href: "/configuracion/fletes" },
          { title: "Imágenes referencia", href: "/configuracion/imagenes" },
          { title: "Usuarios", href: "/configuracion/usuarios" },
        ],
      },
    ],
  },
];

/**
 * El menú que le corresponde a quien entra.
 *
 * Filtra con la MISMA función con la que el proxy bloquea las rutas (acceso.ts), así el
 * menú no puede prometer una pantalla que después rebota. Los sub-ítems se filtran igual
 * —Usuarios es sólo de admin aunque Configuración no lo sea— y los grupos que quedan sin
 * ítems desaparecen enteros: un encabezado "Depósito y Logística" con nada debajo es peor
 * que no estar.
 */
export function navegacionPara(acceso: Acceso | null): NavGroup[] {
  return navigation
    .map((g) => ({
      ...g,
      items: g.items
        .map((i) => (i.subItems ? { ...i, subItems: i.subItems.filter((s) => puedeAbrir(acceso, s.href)) } : i))
        // Un ítem con sub-ítems se muestra si queda alguno, aunque el padre no se pueda abrir
        // (Hoja del día sin Planificación): entonces el ítem lleva al primero que sí.
        .filter((i) => (i.subItems ? i.subItems.length > 0 : puedeAbrir(acceso, i.href)))
        .map((i) => (i.subItems && !puedeAbrir(acceso, i.href) ? { ...i, href: i.subItems[0].href } : i)),
    }))
    .filter((g) => g.items.length > 0);
}
