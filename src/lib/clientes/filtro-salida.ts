// Filtro de salida: ¿este texto que va al cliente habla de plata? Puro, con su lista de
// pruebas (filtro-salida.test.ts).
//
// Lo va a usar el agente en el paso 5 (crm-propuesta.md §3, §11 riesgo 4 y §13): todo texto que
// escriba la IA pasa por acá antes de salir. Si bloquea, al cliente no le llega nada, la charla
// pasa a «Espera tu OK» con el motivo («texto bloqueado: monto en letras») y aparece en
// «Revisar charlas». Los textos fijos del servidor (el del presupuesto aprobado, los datos de
// pago) NO pasan por acá: esos llevan montos a propósito y los arma el código.
//
// SE DEFINE POR PATRONES DE PLATA, NO POR «CUALQUIER NÚMERO»: medidas (12,40 m), direcciones
// (Los Aromos 1234), cantidades de piezas (3 cuerpos, 4 tablones), días (30 días), pisos y el
// número del presupuesto (#1042) pasan. Bloquea:
//   · el signo y las monedas: «$», «pesos», «ARS», «dólares», «USD», «u$s», «mangos», «gambas»;
//   · los miles y millones: «mil» (salvo «mil gracias»), «millón», «palo(s)» con un número,
//     «luca(s)», «140k»;
//   · porcentajes: «%», «por ciento», «x ciento»;
//   · descuentos: «descuento», «bonificación», «rebaja», y el «IVA» (si la IA dice «más IVA»
//     está hablando de un precio);
//   · datos bancarios: «CBU», «CVU», «alias», y 22 dígitos seguidos (con o sin espacios);
//   · montos en letras: las centenas («ciento cuarenta», «doscientos»);
//   · números con forma de monto: con punto de miles («140.000», «1.736.000») o de 5 cifras o
//     más que no sean un CUIT ni un teléfono («140000»).
//
// Prefiere equivocarse para el lado de bloquear: un falso positivo es un texto que revisa una
// persona; un falso negativo es un precio inventado en el WhatsApp de un cliente.

import { normalizar, primeraCoincidencia } from "./texto.ts";

export type CodigoPlata = "moneda" | "miles" | "porcentaje" | "descuento" | "datos_bancarios" | "monto_en_letras" | "numero_de_monto";

export type HallazgoPlata = { codigo: CodigoPlata; motivo: string; fragmento: string };

export type ResultadoFiltro = { bloquea: boolean; hallazgos: HallazgoPlata[] };

const MOTIVO: Record<CodigoPlata, string> = {
  moneda: "signo de pesos o moneda",
  miles: "monto («mil», «lucas», «palos»)",
  porcentaje: "porcentaje",
  descuento: "descuento, bonificación o IVA",
  datos_bancarios: "CBU, CVU o alias",
  monto_en_letras: "monto en letras",
  numero_de_monto: "número con forma de monto",
};

const CENTENAS = "(?:cien|ciento|doscientos|trescientos|cuatrocientos|quinientos|seiscientos|setecientos|ochocientos|novecientos)";
const NUMERO_O_PALABRA = "(?:\\d+(?:[.,]\\d+)?|un|uno|medio|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|veinte|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien)";

// Las listas se escriben normalizadas: sin tildes y sin letras dobles (ver texto.ts).
const REGLAS: { codigo: CodigoPlata; terminos: (string | RegExp)[] }[] = [
  {
    codigo: "moneda",
    terminos: [/(\$)/, /\b(u\s*\$\s*s|u\s*s\s*\$)/, "pesos", "peso argentino", "ars", "dolares", "dolar", "usd", "mangos", "mango", "gambas"],
  },
  {
    codigo: "miles",
    // «mil» suelto, pero no «mil gracias»/«mil disculpas»: eso es una forma de hablar.
    terminos: [
      /(?:^|[^a-z0-9])(mil)(?![a-z0-9])(?!\s+(?:gracias|disculpas|perdones|perdon)\b)/,
      "miles", "milon", "milones", "lucas", "luca", "luquitas", "lukas", "luka", "lukitas",
      new RegExp(`(?:^|[^a-z0-9])(${NUMERO_O_PALABRA}\\s+palos?)(?![a-z0-9])`),
      /(?:^|[^a-z0-9])(\d+(?:[.,]\d+)?\s*k)(?![a-z0-9])/,
    ],
  },
  { codigo: "porcentaje", terminos: [/(%)/, "por ciento", "porciento", "porcentaje"] },
  {
    codigo: "descuento",
    terminos: [/(?:^|[^a-z0-9])(descuent[a-z]*|descont[a-z]*|bonific[a-z]*|rebaj[a-z]*)/, "iva"],
  },
  { codigo: "datos_bancarios", terminos: ["cbu", "cvu", "alias"] },
  {
    codigo: "monto_en_letras",
    terminos: [new RegExp(`(?:^|[^a-z0-9])(${CENTENAS})(?![a-z0-9])`)],
  },
];

/** CUIT con o sin guiones (20-12345678-9; normalizado, los guiones son espacios): no es un monto. */
const CUIT = /\b\d{2}\s?\d{8}\s?\d\b/g;
/** Teléfonos argentinos escritos como se escriben: grupos de 2 a 4 cifras con espacios o guiones. */
const TELEFONO = /(?:\+?54\s*)?(?:9\s*)?\b\d{2,4}[\s-]\d{3,4}[\s-]\d{4}\b/g;

/** Las palabras que, antes de un número, lo vuelven un monto: «son 15000», «a 15000». */
const ANTES_DE_MONTO = new Set(["son", "es", "sale", "salen", "cuesta", "cuestan", "vale", "valen", "cobra", "cobran", "cobramos", "a", "de", "por", "total", "precio", "seria", "serian", "queda", "quedan"]);

/**
 * Las alturas de 5 cifras existen (Rivadavia 11500): un número de hasta 19999 que viene después
 * del nombre de una calle pasa. Si viene después de «son», «a», «sale»… es un monto.
 */
function esAlturaDeCalle(texto: string, inicio: number, numero: string): boolean {
  if (numero.length !== 5 || Number(numero) > 19_999) return false;
  const antes = texto.slice(0, inicio).trim().split(" ").at(-1) ?? "";
  return /^[a-z]{3,}$/.test(antes) && !ANTES_DE_MONTO.has(antes);
}

function numerosDeMonto(normalizado: string): string | null {
  // 22 dígitos (CBU/CVU), aunque vengan en grupos.
  const soloDigitosYEspacios = normalizado.match(/\d[\d\s.-]{20,}\d/g) ?? [];
  for (const s of soloDigitosYEspacios) if (s.replace(/\D/g, "").length === 22) return s;

  const sinCuitNiTelefono = normalizado.replace(CUIT, " ").replace(TELEFONO, " ");
  // Dígitos sueltos separados para esquivar el filtro: «1 4 0 0 0 0» → 140000.
  const juntos = sinCuitNiTelefono.replace(/\b\d(?:[\s.]\d\b){3,}/g, (m) => m.replace(/\D/g, ""));
  const conPunto = /(?:^|[^0-9,.])(\d{1,3}(?:\.\d{3})+)(?![0-9])/.exec(juntos);
  if (conPunto) return conPunto[1];
  // «140 000», «1 736 000»: miles separados con espacio, terminados en 000.
  const conEspacio = /(?:^|[^0-9,.])(\d{1,3}(?: \d{3})* 000)(?![0-9])/.exec(juntos);
  if (conEspacio) return conEspacio[1];
  for (const m of juntos.matchAll(/(?:^|[^0-9,.])(\d{5,})(?![0-9])/g)) {
    if (!esAlturaDeCalle(juntos, (m.index ?? 0) + m[0].indexOf(m[1]), m[1])) return m[1];
  }
  return null;
}

/**
 * «Lucas» como nombre (Lucas Zurieta, 30/11: se le frenó un mensaje por el saludo). Sale del texto
 * antes de buscar plata sólo si va con mayúscula y como vocativo: después de un saludo, al
 * principio o tras una coma, y seguido de un signo o del final («Buen día Lucas!», «Gracias Lucas,»,
 * «Perfecto, Lucas.»). «quinientas Lucas», «son Lucas» o «Lucas 140» siguen frenando (revisión 17/12).
 */
const LUCAS_NOMBRE =
  /(^|[,;:¡!¿?.]\s*|\b(?:[Hh]ola|[Bb]uen d[ií]a|[Bb]uenas(?: tardes| noches)?|[Gg]racias|[Dd]ale|[Pp]erfecto|[Gg]enial|[Ll]isto|[Bb]ueno|[Cc]he|[Gg]usto)\s+)(Lucas|Luca)(?=\s*(?:[,;:.!?]|$))/g;

export function sinNombreLucas(texto: string): string {
  return texto.replace(LUCAS_NOMBRE, "$1");
}

export function detectarPlata(texto: string): ResultadoFiltro {
  const n = normalizar(sinNombreLucas(texto));
  const hallazgos: HallazgoPlata[] = [];
  for (const r of REGLAS) {
    const f = primeraCoincidencia(n, r.terminos);
    if (f) hallazgos.push({ codigo: r.codigo, motivo: MOTIVO[r.codigo], fragmento: f });
  }
  const numero = numerosDeMonto(n);
  if (numero) {
    const bancario = numero.replace(/\D/g, "").length === 22;
    const codigo: CodigoPlata = bancario ? "datos_bancarios" : "numero_de_monto";
    if (!hallazgos.some((h) => h.codigo === codigo)) hallazgos.push({ codigo, motivo: MOTIVO[codigo], fragmento: numero });
  }
  return { bloquea: hallazgos.length > 0, hallazgos };
}

/** «texto bloqueado: monto en letras»: el motivo que se muestra en la charla y en «Revisar charlas». */
export function motivoBloqueo(r: ResultadoFiltro): string | null {
  if (!r.bloquea) return null;
  return `texto bloqueado: ${r.hallazgos.map((h) => h.motivo).join(", ")}`;
}

// ── Lo que además revisa Sofía (paso 5) ─────────────────────────────────────────────────
//
// Además de la plata (§11, riesgo 4: «también links, teléfonos y mails que no sean de ABA»):
//   · contacto: links, mails y teléfonos. Sofía no tiene por qué escribir ninguno: un link o un
//     CBU «de su cosecha» es justo lo que busca una trampa. Pasa lo de ABA (andamiosbuenosaires).
//     El teléfono de guardia va en un texto fijo del servidor, que no pasa por acá;
//   · negar que es una IA (decisión 17 de JS): «no soy un bot», «soy una persona». Si el modelo
//     lo escribe igual, no sale. «No soy una persona» (la verdad) sí pasa.

export type CodigoSalida = CodigoPlata | "contacto" | "niega_ia" | "asistente_digital" | "notas_internas";

export type HallazgoSalida = { codigo: CodigoSalida; motivo: string; fragmento: string };

export type RevisionSalida = { bloquea: boolean; hallazgos: HallazgoSalida[]; motivo: string | null };

const DOMINIO_ABA = /andamiosbuenosaires\.com(?:\.ar)?/i;
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|ar|io|me|ly|info|app|xyz|online|site|link|gob|edu)(?:\.ar)?\b(?:\/\S*)?/gi;
const MAIL = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g;
/** Un teléfono: 8 o más dígitos, con espacios, guiones, puntos o paréntesis en el medio. */
const TELEFONO_CRUDO = /(?:\+\s*)?\(?\d[\d\s().-]{6,}\d/g;

/**
 * Las alturas de una dirección («calle 12 1126-1128», «2780/2783»): dos números parecidos, el
 * segundo apenas mayor. Un teléfono (4555-0000) no lo es. (09/12: se frenó dos veces una charla
 * de La Plata por «1126-1128».)
 */
export function esRangoDeAlturas(crudo: string): boolean {
  const m = /^(\d{2,5})\s?[-/]\s?(\d{2,5})$/.exec(crudo.trim());
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return b > a && b - a <= 100;
}

function contacto(texto: string): string | null {
  for (const m of texto.matchAll(MAIL)) if (!DOMINIO_ABA.test(m[0])) return m[0];
  for (const m of texto.matchAll(LINK)) if (!DOMINIO_ABA.test(m[0])) return m[0];
  for (const m of texto.matchAll(TELEFONO_CRUDO)) {
    const crudo = m[0].trim();
    // Un CUIT con guiones (20-12345678-9) no es un teléfono.
    if (/^\d{2}-\d{8}-\d$/.test(crudo)) continue;
    if (esRangoDeAlturas(crudo)) continue;
    if (crudo.replace(/\D/g, "").length >= 8) return crudo;
  }
  return null;
}

const NIEGA_IA = [
  /(?:^|[^a-z])(no soy (?:un |una )?(?:bot|robot|ia|inteligencia artificial|maquina|programa|asistente virtual|chatbot|contestador))(?![a-z])/,
  /(?:^|[^a-z])((?<!no )soy (?:una |un )?(?:persona|humana|humano|ser humano)(?: real| de verdad| de carne y hueso)?)(?![a-z])/,
  /(?:^|[^a-z])((?<!no )soy (?:real|de carne y hueso))(?![a-z])/,
  /(?:^|[^a-z])(te (?:escribe|atiende|habla) una persona(?: real)?,? no (?:un |una )?(?:bot|robot|ia))(?![a-z])/,
];

function niegaIa(texto: string): string | null {
  const n = normalizar(texto);
  for (const re of NIEGA_IA) {
    const m = re.exec(n);
    if (m) return (m[1] ?? m[0]).trim();
  }
  return null;
}

/**
 * Todo lo que escribe Sofía pasa por acá antes de salir (crm-propuesta.md §3 y §13). Si
 * bloquea, al cliente no le llega nada y queda un aviso para la bandeja (`texto_bloqueado`).
 */
export function revisarSalida(texto: string): RevisionSalida {
  const plata = detectarPlata(texto);
  const hallazgos: HallazgoSalida[] = [...plata.hallazgos];
  const c = contacto(texto);
  if (c) hallazgos.push({ codigo: "contacto", motivo: "link, mail o teléfono", fragmento: c });
  const n = niegaIa(texto);
  if (n) hallazgos.push({ codigo: "niega_ia", motivo: "niega ser una IA", fragmento: n });
  // JS (09/12): «que en ningún momento diga soy el asistente digital de ABA».
  const ad = /asistente (?:digital|virtual)/i.exec(texto);
  if (ad) hallazgos.push({ codigo: "asistente_digital", motivo: "dice «asistente digital»", fragmento: ad[0] });
  const ni = notasInternas(texto);
  if (ni) hallazgos.push({ codigo: "notas_internas", motivo: "escribió sus notas internas", fragmento: ni });
  const bloquea = hallazgos.length > 0;
  return { bloquea, hallazgos, motivo: bloquea ? `texto bloqueado: ${hallazgos.map((h) => h.motivo).join(", ")}` : null };
}

/**
 * Tomás escribió lo que pensaba en vez del mensaje (17/12, un postulante: «Le pedí más detalles
 * sobre su experiencia y contestó «…». Ya lo guardé así en su ficha de postulante. Ahora le
 * pregunto…»). Sólo señales que nunca van en un mensaje al cliente: hablar de él en tercera
 * persona citándolo, su ficha, el dato pendiente o las instrucciones de las herramientas. De los
 * 1829 mensajes de Tomás hasta el 17/12, sólo frenaba ése.
 */
// Con «u» y \p{L}: \b no sirve después de una tilde («así», «contestó»).
const FIN = String.raw`(?![\p{L}\d])`;
const NOTAS_INTERNAS = [
  /(?:contestó|respondió|escribió|me dijo|dijo) «/iu,
  new RegExp(String.raw`\bya (?:lo|la) (?:guardé|anoté) así${FIN}`, "iu"),
  new RegExp(String.raw`\bsu ficha de (?:postulante|cliente)${FIN}`, "iu"),
  new RegExp(String.raw`\bla ficha del? (?:postulante|cliente)${FIN}`, "iu"),
  new RegExp(String.raw`\bdato pendiente${FIN}`, "iu"),
  new RegExp(String.raw`\bno le digas${FIN}`, "iu"),
  new RegExp(String.raw`\bel (?:cliente|postulante) (?:dijo|contestó|respondió|escribió|pidió|quiere|no)${FIN}`, "iu"),
  new RegExp(String.raw`\b(?:al|del) postulante${FIN}`, "iu"),
  new RegExp(String.raw`\ble faltan? a esa respuesta${FIN}`, "iu"),
];

function notasInternas(texto: string): string | null {
  for (const re of NOTAS_INTERNAS) {
    const m = re.exec(texto);
    if (m) return m[0];
  }
  return null;
}
