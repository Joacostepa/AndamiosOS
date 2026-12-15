// La tarjeta de aprobación y «Revisar charlas», del lado de la pantalla: lo que devuelven las
// rutas. Sólo tipos y constantes (sin base ni red): lo importan las rutas y los componentes.

import type { Franja } from "./alquiler-simple";
import type { EstadoAprobacion, Sigue, TipoAprobacion, TipoCorreccion } from "./aprobacion";
import type { TipoCorreccionAlquiler } from "./aprobacion-alquiler";
import type { Motivo } from "./facil";

export type RenglonVista = { id: string; descripcion: string; importe: number; seccion: "base" | "adicional" | "opcional"; unidad?: string };

export type ParejaVista = { tecnico: string | null; asistente: string | null };

export type TarjetaPrecio = {
  /** El mensaje exacto que le llega al cliente (con la pareja y los números del motor de hoy). */
  mensaje: string;
  renglones: RenglonVista[];
  neto: number;
  iva: number;
  total: number;
  renovacion: { pct: number; monto: number } | null;
  metros: number | null;
  /** El $/m.l. que usa el motor (la tarifa o el corregido). */
  precioMl: number | null;
  tarifaMl: number;
  /** Lo que armó Sofía; si el motor de hoy da otro, `cambioDesdeSofia`. */
  montoPropuesto: number | null;
  cambioDesdeSofia: boolean;
  /** «Por qué es fácil», con tildes y cruces (los del cliente: historial, deuda…). */
  motivos: Motivo[];
  facil: boolean;
  /** Lo que avisó el armado (render sin elegir, tope…) y lo que bloquea mandarlo. */
  problemas: string[];
  bloqueos: string[];
  pareja: (ParejaVista & { motivo: string; regla: string }) | null;
  tarifaVigenteDesde: string | null;
  /** Más de 45 días: «revisá si sigue». */
  tarifaVieja: boolean;
  /** Sin CUIT: se guarda igual en Odoo, con el aviso (regla del asistente comercial). */
  sinCuit: boolean;
  /** Sin nombre: va a Odoo con el teléfono como nombre provisorio (nombre-cliente.ts). */
  sinNombre?: boolean;
};

export type TarjetaTecnico = {
  resumen: string;
  motivo: string | null;
  disponibilidad: string | null;
  /** Bandeja con los datos completos que no salió fácil: los renglones en contra de esFacil.
   *  Sólo para el equipo (Sofía recibe un motivo genérico). */
  porQueNoFacil: string[] | null;
  propuesta: (ParejaVista & { motivo: string; regla: string; requiereConfirmacion: boolean; tambienTrabajoCon: string[] }) | null;
  /** Las parejas que se pueden elegir con «Elegir otra». */
  opciones: (ParejaVista & { siguienteEnTurno: boolean; textoCliente: string | null })[];
  /** El texto fijo que le llega al cliente al confirmar (con la pareja propuesta). */
  textoCliente: string | null;
  avisarPorDefecto: boolean;
};

export type TarjetaBloqueado = {
  texto: string;
  motivo: string | null;
  hallazgos: { codigo: string; motivo: string; fragmento: string }[];
};

export type TarjetaSimple = {
  resumen: string;
  piezas: { descripcion: string; cantidad: number }[];
  dias: number | null;
  entrega: string | null;
  barrio: string | null;
  notas: string | null;
  alertas: string[];
};

/**
 * El alquiler simple que cotizó Tomás (carril «alquiler», docs/sofia/alquiler-simple-propuesta.md):
 * todo recalculado con los parámetros, el flete y la fecha de hoy (aprobacion-alquiler.ts).
 */
export type TarjetaAlquiler = {
  /** El mensaje exacto que le llega al cliente (mensajePresupuestoAlquiler). null si no se puede armar. */
  mensaje: string | null;
  /** Lo retira y lo devuelve en el depósito (sin flete, fila 17). */
  deposito: boolean;
  /** La vendedora de la orden: siempre Tamara (aprobar.ts, VENDEDORA_ALQUILER_SIMPLE). */
  vendedora: string;
  /** Lo que dijo el cliente: lugar, altura, techo, espacio, piso. */
  pedido: { etiqueta: string; valor: string }[];
  /** Por cuántos días lo necesita (el precio es el de 30). Se corrige en el lugar (decisión 8). */
  dias?: number | null;
  armado: {
    texto: string;
    torres: number;
    modulosPorTorre: number;
    apoyo: "ruedas" | "tornillones";
    /** «Plataforma arriba…» o «Plataforma EN EL PELDAÑO…»: la tarjeta lo destaca si es peldaño o no llega al techo. */
    plataforma: string;
    peldano: number | null;
    /** No llega cómodo al techo o a la altura de trabajo (se le aclaró al cliente). */
    noLlega: boolean;
    barandaSeLleva: boolean;
    ajustes: string[];
  } | null;
  /** Las líneas de la orden: piezas, flete, mínimo operativo y recargo (netas). */
  lineas: { descripcion: string; cantidad: number; precioUnitario: number; importe: number; tipo: "pieza" | "flete" | "minimo" | "recargo" | "renovacion" }[];
  flete: { barrio: string | null; metodo: string | null; monto: number } | null;
  minimoOperativo: number;
  recargo: { pct: number; monto: number; franja: string } | null;
  /** El servicio por 30 días (sin el recargo), el neto que se manda, el IVA y el total. */
  base: number | null;
  neto: number | null;
  iva: number | null;
  totalConIva: number | null;
  porDia: number | null;
  /** `aConfirmar`: el cliente no sabe la fecha; la de acá es la primera posible, provisoria. */
  entrega: { fecha: string; texto: string; franja: string; hora: boolean; aConfirmar?: boolean } | null;
  direccion: string | null;
  /** «Por qué es fácil»: los del trabajo y los del cliente (deuda, socios). */
  motivos: { ok: boolean; texto: string; grupo: "trabajo" | "cliente" }[];
  facil: boolean;
  /** Las alertas de palabras que dejó la herramienta («descuento», «urgente»…). */
  alertas: string[];
  /** Lo que le entra sin pagar más si es el mínimo (§7). */
  entraSinPagarMas: string[];
  bloqueos: string[];
  avisos: string[];
  /** Lo que armó Tomás; si el motor de hoy da otro, `cambioDesdeTomas`. */
  montoPropuesto: number | null;
  cambioDesdeTomas: boolean;
  pareja: (ParejaVista & { motivo: string; regla: string }) | null;
  sinCuit: boolean;
  sinNombre?: boolean;
};

export type TarjetaAprobacion = {
  id: string;
  numero: number;
  tipo: TipoAprobacion;
  carril: "facil" | "simple" | "tecnico" | "alquiler" | null;
  estado: EstadoAprobacion;
  resumen: string | null;
  creada: string;
  decididoPor: string | null;
  decididoAt: string | null;
  error: string | null;
  correccionTipo: TipoCorreccion | null;
  motivoCorreccion: string | null;
  odooVenta: { nombre: string; url: string } | null;
  /** Quién sigue la charla después, si nadie elige otra cosa (Tomás o una persona). */
  despuesPorDefecto: "sofia" | "persona";
  /**
   * La regla fija de quién sigue (decisión 7 de JS, 10/12: aprobacion.ts → quienSigue), con lo
   * que se puede elegir en el detalle («Cambiar») y el texto de cada opción.
   */
  sigue?: { porDefecto: Sigue; opciones: { valor: Sigue; texto: string; detalle: string }[] };
  /** Quedó «ejecutando» más de 6 minutos (la función se cortó): se puede reintentar. */
  colgada: boolean;
  precio?: TarjetaPrecio;
  tecnico?: TarjetaTecnico;
  bloqueado?: TarjetaBloqueado;
  simple?: TarjetaSimple;
  alquiler?: TarjetaAlquiler;
};

export type TarjetasCharla = {
  tarjetas: TarjetaAprobacion[];
  racha: { actual: number; meta: number; completa: boolean };
  /** La racha propia del alquiler simple (no cuenta para la de la bandeja: aprobacion-alquiler.ts). */
  rachaAlquiler?: { actual: number; meta: number; completa: boolean };
  /** Sofía prendida: se puede elegir que siga ella. */
  iaActiva: boolean;
};

export type CorreccionPedida = {
  tipo: TipoCorreccion;
  motivo: string;
  metros?: number;
  precioMl?: number;
  concertina?: "opcional" | "base" | "no";
  gestoria?: "opcional" | "base" | "no";
  texto?: string;
};

/** «Corregir» en un alquiler simple (aprobacion-alquiler.ts → CorreccionAlquiler). */
export type CorreccionAlquilerPedida = {
  tipo: TipoCorreccionAlquiler;
  motivo: string;
  total?: number;
  modulosPorTorre?: number;
  torres?: number;
  /** Por cuántos días (tipo «dias», o con las cantidades al corregir en el lugar). */
  dias?: number;
  fecha?: string;
  franja?: Franja;
  texto?: string;
};

/** Lo que devuelve «Recalcular» al corregir: el nuevo, antes de mandar. */
export type VistaCorreccion = {
  mensaje: string;
  renglones: RenglonVista[];
  neto: number;
  total: number;
  netoAntes: number;
  bloqueos: string[];
  cortaRacha: boolean;
  /** En un alquiler simple: la tarjeta entera con la corrección. */
  alquiler?: TarjetaAlquiler;
};

export type ResultadoDecision =
  | { ok: true; estado: EstadoAprobacion; avisos: string[]; venta?: string | null; /** Con quién quedó la charla («La charla vuelve a Tomás.»), si se movió. */ sigue?: string }
  | { ok: false; error: string; codigo?: "ya_decidida" | "cambio_monto" | "ventana_por_vencer" | "ventana_cerrada" | "bloqueo" | "error"; antes?: number; despues?: number };

// ── Revisar charlas ─────────────────────────────────────────────────────────────────────

export type DecisionAuditada = {
  id: string;
  numero: number;
  conversacionId: string;
  cliente: string;
  tipo: TipoAprobacion;
  carril: string | null;
  estado: EstadoAprobacion;
  resumen: string | null;
  propuesto: number | null;
  enviado: number | null;
  correccionTipo: TipoCorreccion | null;
  motivoCorreccion: string | null;
  decididoPor: string | null;
  decididoAt: string | null;
  venta: string | null;
};

export type CharlaIntervenida = {
  conversacionId: string;
  cliente: string;
  estado: string;
  personas: string[];
  intervenciones: number;
  ultima: string;
  ultimoTexto: string | null;
};

export type Auditoria = {
  racha: { actual: number; meta: number; completa: boolean; sinTocar: number; ultimoCorte: string | null };
  /** La del alquiler simple, aparte (no cuenta para la etapa 2 de la bandeja). */
  rachaAlquiler?: { actual: number; meta: number; completa: boolean; sinTocar: number; ultimoCorte: string | null };
  decisiones: DecisionAuditada[];
  intervenidas: CharlaIntervenida[];
};
