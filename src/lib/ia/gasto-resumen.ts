// Gasto de Tomás (JS, 17/12/2026): el resumen que se ve en Comercial › Parámetros. Puro (con
// tests): recibe lo que suma la base por día y por origen (ia_gasto_por_dia) y arma los días del
// gráfico, los totales del mes y el desglose. En dólares, estimado con la lista de precios de
// Anthropic (src/lib/asistente/costo.ts): la factura real está en la consola de Anthropic.

export const ORIGENES = {
  charlas: { etiqueta: "Charlas de Tomás", delEquipo: false },
  documentos: { etiqueta: "Documentos de alquiler", delEquipo: false },
  seguimiento: { etiqueta: "Seguimiento de propuestas", delEquipo: false },
  mail: { etiqueta: "Consultas por mail y web", delEquipo: false },
  fachada: { etiqueta: "Foto de la fachada", delEquipo: false },
  mejorar_texto: { etiqueta: "«Mejorar con IA» en la bandeja", delEquipo: true },
  cotizador: { etiqueta: "Cotizador (leer lo pegado, alcance)", delEquipo: true },
} as const;
export type Origen = keyof typeof ORIGENES;
const esOrigen = (x: string): x is Origen => x in ORIGENES;

/** Una fila de ia_gasto_por_dia. */
export type FilaGastoDia = { dia: string; origen: string; usd: number | string; pedidos: number | string };

export type DiaGasto = { dia: string; usd: number; porOrigen: Partial<Record<Origen, number>> };

export type ResumenGasto = {
  /** Los últimos `dias` días, de más viejo a hoy, con los días sin gasto en cero. */
  dias: DiaGasto[];
  hoy: number;
  ayer: number;
  esteMes: number;
  mesPasado: number;
  /** A este ritmo (los días ya cerrados del mes), cuánto da el mes. null el día 1. */
  proyeccionMes: number | null;
  /** Promedio de los días hábiles (lunes a viernes) del período, sin contar hoy. */
  promedioDiaHabil: number | null;
  /** De qué se fue el período, de mayor a menor. */
  porOrigen: { origen: Origen; etiqueta: string; delEquipo: boolean; usd: number; pedidos: number }[];
};

/** Una de las charlas que más gastaron en el período. */
export type CharlaQueGasto = { id: string; nombre: string; usd: number; turnos: number; ultimo: string };
/** Lo que devuelve GET /api/comercial/parametros/gasto-tomas. */
export type RespuestaGastoTomas = ResumenGasto & { charlas: CharlaQueGasto[]; hoyFecha: string };

const DIA_MS = 86_400_000;
const aFecha = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const desdeFecha = (f: string) => Date.parse(`${f}T00:00:00Z`);
export const sumarDias = (f: string, n: number) => aFecha(desdeFecha(f) + n * DIA_MS);
const redondear = (n: number) => Math.round(n * 100) / 100;

/** El primer día del mes anterior a `hoy` (YYYY-MM-DD). */
export function inicioMesPasado(hoy: string): string {
  const [a, m] = hoy.split("-").map(Number);
  return aFecha(Date.UTC(a, m - 2, 1));
}

/** Desde qué día hay que pedirle a la base: el período del gráfico y el mes pasado entero. */
export function desdeParaResumen(hoy: string, dias: number): string {
  const periodo = sumarDias(hoy, -(dias - 1));
  const mes = inicioMesPasado(hoy);
  return periodo < mes ? periodo : mes;
}

export function resumirGasto(filas: FilaGastoDia[], hoy: string, dias = 30): ResumenGasto {
  const porDia = new Map<string, DiaGasto>();
  const totalDe = (d: string) => porDia.get(d)?.usd ?? 0;
  for (const f of filas) {
    const usd = Number(f.usd) || 0;
    const origen = esOrigen(f.origen) ? f.origen : null;
    if (!origen || usd <= 0) continue;
    const d = porDia.get(f.dia) ?? { dia: f.dia, usd: 0, porOrigen: {} };
    d.usd += usd;
    d.porOrigen[origen] = (d.porOrigen[origen] ?? 0) + usd;
    porDia.set(f.dia, d);
  }

  const primero = sumarDias(hoy, -(dias - 1));
  const lista: DiaGasto[] = [];
  for (let i = 0; i < dias; i++) {
    const dia = sumarDias(primero, i);
    const d = porDia.get(dia);
    lista.push(d ? { dia, usd: redondear(d.usd), porOrigen: Object.fromEntries(Object.entries(d.porOrigen).map(([k, v]) => [k, redondear(v)])) } : { dia, usd: 0, porOrigen: {} });
  }

  const mes = hoy.slice(0, 7);
  const mesAnterior = inicioMesPasado(hoy).slice(0, 7);
  let esteMes = 0;
  let mesPasado = 0;
  for (const d of porDia.values()) {
    if (d.dia > hoy) continue;
    if (d.dia.startsWith(mes)) esteMes += d.usd;
    else if (d.dia.startsWith(mesAnterior)) mesPasado += d.usd;
  }

  const diaDelMes = Number(hoy.slice(8, 10));
  const [a, m] = hoy.split("-").map(Number);
  const diasDelMes = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const cerrados = esteMes - totalDe(hoy);
  const proyeccionMes = diaDelMes > 1 ? redondear((cerrados / (diaDelMes - 1)) * diasDelMes) : null;

  const habiles = lista.filter((d) => d.dia < hoy && ![0, 6].includes(new Date(desdeFecha(d.dia)).getUTCDay()));
  const promedioDiaHabil = habiles.length ? redondear(habiles.reduce((s, d) => s + totalDe(d.dia), 0) / habiles.length) : null;

  const acumulado = new Map<Origen, { usd: number; pedidos: number }>();
  for (const f of filas) {
    if (!esOrigen(f.origen) || f.dia < primero || f.dia > hoy) continue;
    const x = acumulado.get(f.origen) ?? { usd: 0, pedidos: 0 };
    x.usd += Number(f.usd) || 0;
    x.pedidos += Number(f.pedidos) || 0;
    acumulado.set(f.origen, x);
  }
  const porOrigen = [...acumulado.entries()]
    .filter(([, x]) => x.usd > 0)
    .map(([origen, x]) => ({ origen, etiqueta: ORIGENES[origen].etiqueta, delEquipo: ORIGENES[origen].delEquipo, usd: redondear(x.usd), pedidos: x.pedidos }))
    .sort((x, y) => y.usd - x.usd);

  return {
    dias: lista,
    hoy: redondear(totalDe(hoy)),
    ayer: redondear(totalDe(sumarDias(hoy, -1))),
    esteMes: redondear(esteMes),
    mesPasado: redondear(mesPasado),
    proyeccionMes,
    promedioDiaHabil,
    porOrigen,
  };
}
