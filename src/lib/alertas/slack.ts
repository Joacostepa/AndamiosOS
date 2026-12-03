// Espejo de los avisos en Slack.
//
// POR QUÉ SLACK ADEMÁS DE LA CAMPANITA. La campanita sólo le habla a quien ya está adentro
// de la app, y los dos destinatarios de estos avisos no viven adentro de la app: SyH
// trabaja sobre la documentación de obra y logística arma el día en el tablero, pero
// ninguno de los dos se queda mirando el header esperando que aparezca un número. El aviso
// tiene que ir a donde la gente ya está.
//
// LA IDEMPOTENCIA NO ES DE ACÁ. Este módulo postea lo que le den, sin preguntarse si ya lo
// mandó antes, y puede darse ese lujo porque su único llamador es crearAlertas(), que le
// pasa EXCLUSIVAMENTE las filas que el upsert insertó de verdad. Quién es "de verdad" lo
// decide el índice único de `alertas.clave` adentro de Postgres, no este código. Por eso el
// barrido diario puede correr diez veces por día, o dos veces en paralelo, sin repetir un
// mensaje: la deduplicación de Slack es exactamente la misma que la de la campanita, y no
// costó una línea.
//
// NO TIRA NUNCA. Misma regla que crearAlertas: un webhook caído no puede voltear la
// operación que originó el aviso —habilitar una obra, abrir la bandeja—. Loguea y sigue.

import type { NuevaAlerta, TipoAlerta } from "./servicio";

/** Los canales reales del workspace. Un Incoming Webhook está atado a UN canal. */
type Canal = "syh" | "logistica" | "permisos" | "panol" | "sistemas" | "planificacion";

const NOMBRE_CANAL: Record<Canal, string> = {
  syh: "#syh-documentacion-de-obra",
  logistica: "#logistica-operativa",
  permisos: "#permisos-de-andamio-",
  panol: "#pañol",
  sistemas: "#sistemas",
  planificacion: "#planificacion",
};

/**
 * A qué canal va cada aviso.
 *
 * `ot_nueva` va a los DOS: SyH necesita saber que hay una obra nueva para empezar a
 * juntarle los papeles, y logística para saber que hay trabajo entrando. Son dos lecturas
 * distintas del mismo hecho, no un reenvío.
 *
 * `ot_deshabilitada` está acá aunque no se haya pedido, y es a propósito: mandar
 * "habilitada" a logística sin mandar la vuelta atrás recrea en Slack el mismo bug que se
 * arregló en la campanita. Logística planifica jornadas apoyada en esa habilitación; si se
 * cae y el canal se queda mudo, la noticia llega el día que la cuadrilla no puede entrar a
 * la obra. Si sobra, se borra esta línea.
 */
const DESTINOS: Record<TipoAlerta, Canal[]> = {
  ot_nueva: ["syh", "logistica"],
  ot_habilitada: ["logistica"],
  ot_deshabilitada: ["logistica"],
  ot_urgente: ["logistica"],
  // Es de Habilitaciones para Habilitaciones: la obra que había pospuesto necesita que
  // alguien le mande los papeles. A logística no le cambia nada.
  hab_pospuesta: ["syh"],
  // Los permisos de vía pública tienen canal propio desde el 15/09 (JS): antes iban a #syh.
  permiso_novedad: ["permisos"],
  permiso_robot: ["permisos"],
  permiso_endoso: ["permisos"],
  // Del asistente comercial: sólo campanita, a propósito (ver servicio.ts).
  asistente_aviso: [],
  // El pañol tiene su canal: ahí están los encargados, que no son un rol (ver panol/avisos.ts).
  // Hoja del día: sólo campanita en la fase 1 (ver servicio.ts).
  hoja_dia: [],
  // Legajos desde Odoo: van a cada persona con Legajos en editar, no a un canal.
  personal_odoo: [],
  panol_ajuste: ["panol"],
  panol_stock: ["panol"],
  panol_vencida: ["panol"],
  panol_faltante: ["panol"],
  panol_inspeccion: ["panol"],
  panol_sin_alta: ["panol"],
  panol_resumen: ["panol"],
  panol_baja: ["panol"],
  // Sistemas: SÓLO los errores que frenan el trabajo van al canal (decisión 4 de JS, §5); el
  // resto es campanita. Una fila por revisor, pero sale una sola vez (espejoSlack).
  sistemas_bloqueante: ["sistemas"],
  sistemas_reporte: [],
  sistemas_novedad: [],
  sistemas_respuesta: [],
  // Guardias (guardias-contrato.md §1.2 y §1.3): al canal sólo lo que Planificación y JS
  // tienen que ver aunque no estén en la app —qué puso la corrida del viernes y un pedido que
  // espera a JS—. El relleno de las 13 h y la respuesta de JS son de la campanita: son de una
  // persona o se miran en el tablero. (`comodin_vencido` ya no se crea desde el 18/10: queda
  // para las alertas viejas.)
  guardia_puesta: ["planificacion"],
  guardia_solicitud: ["planificacion"],
  guardia_relleno: [],
  guardia_respuesta: [],
  comodin_vencido: [],
  guardia_problema: [],
  // Obra sumada a hoy: es de una persona (Agustina), va a su campanita.
  hab_obra_hoy: [],
};

/**
 * Cómo se ve cada tipo en el canal.
 *
 * `destacado` es lo que separa a las urgencias del resto: van con un bloque de encabezado
 * —el texto grande de Slack— en vez de una línea más del feed. Un canal donde todo grita no
 * dice nada, así que grita uno solo.
 *
 * `prefijos` es la pelusa que hay que sacarle al título. Los avisos vienen titulados
 * "Urgente — Armado · S01933 · Granz SRL" porque en la campanita el prefijo es lo ÚNICO
 * que distingue un tipo de otro: es una lista de texto plano. Acá el emoji, el rótulo y la
 * barra de color ya lo dicen tres veces, así que dejarlo escribe "🔴 URGENTE / Urgente —
 * Armado…" y encima roba el ancho que necesita el nombre del cliente.
 */
const ESTILO: Record<
  TipoAlerta,
  { color: string; emoji: string; rotulo: string; plural: string; destacado: boolean; prefijos: string[] }
> = {
  ot_nueva: {
    color: "#64748b",
    emoji: "🆕",
    rotulo: "OT nueva",
    plural: "OTs nuevas",
    destacado: false,
    prefijos: [],
  },
  ot_habilitada: {
    color: "#16a34a",
    emoji: "✅",
    rotulo: "Habilitada",
    plural: "obras habilitadas",
    destacado: false,
    prefijos: ["Habilitada"],
  },
  ot_deshabilitada: {
    color: "#dc2626",
    emoji: "⛔",
    rotulo: "Se cayó la habilitación",
    plural: "habilitaciones caídas",
    destacado: true,
    prefijos: ["Se revirtió la habilitación"],
  },
  ot_urgente: {
    color: "#dc2626",
    emoji: "🔴",
    rotulo: "URGENTE",
    plural: "OTs urgentes",
    destacado: true,
    prefijos: ["Urgente"],
  },
  hab_pospuesta: {
    color: "#d97706",
    emoji: "⏰",
    rotulo: "Pospuesta",
    plural: "obras pospuestas con novedades",
    destacado: false,
    prefijos: ["Volvió a la bandeja", "Planificaron una obra pospuesta"],
  },
  permiso_novedad: {
    color: "#2563eb",
    emoji: "🏛️",
    rotulo: "Permiso de andamio",
    plural: "novedades de permisos",
    destacado: false,
    prefijos: [],
  },
  permiso_robot: {
    color: "#d97706",
    emoji: "🤖",
    rotulo: "Robot de TAD",
    plural: "avisos del robot de TAD",
    destacado: false,
    prefijos: [],
  },
  permiso_endoso: {
    color: "#0891b2",
    emoji: "📄",
    rotulo: "Póliza",
    plural: "novedades de pólizas",
    destacado: false,
    prefijos: [],
  },
  asistente_aviso: {
    color: "#7c3aed",
    emoji: "🤖",
    rotulo: "Asistente comercial",
    plural: "avisos del asistente comercial",
    destacado: false,
    prefijos: [],
  },
  // Pañol. Ninguno grita: van todos juntos en el barrido de la mañana, y una inspección
  // que vence en 15 días no puede sonar igual que una OT urgente.
  panol_ajuste: {
    color: "#d97706",
    emoji: "⚖️",
    rotulo: "Ajuste por aprobar",
    plural: "ajustes de conteo por aprobar",
    destacado: false,
    prefijos: [],
  },
  panol_stock: {
    color: "#64748b",
    emoji: "📦",
    rotulo: "Stock",
    plural: "artículos para reponer o revisar",
    destacado: false,
    prefijos: ["Reponer", "Stock negativo"],
  },
  panol_vencida: {
    color: "#d97706",
    emoji: "⏰",
    rotulo: "Préstamo vencido",
    plural: "préstamos vencidos o que no volvieron",
    destacado: false,
    prefijos: ["Préstamo vencido"],
  },
  panol_faltante: {
    color: "#dc2626",
    emoji: "❓",
    rotulo: "Faltante para pasar a pérdida",
    plural: "faltantes para pasar a pérdida",
    destacado: false,
    prefijos: [],
  },
  panol_inspeccion: {
    color: "#dc2626",
    emoji: "🦺",
    rotulo: "Inspección de seguridad",
    plural: "inspecciones de seguridad que vencen",
    destacado: false,
    prefijos: [],
  },
  panol_sin_alta: {
    color: "#64748b",
    emoji: "🏷️",
    rotulo: "Sin alta",
    plural: "artículos sin alta",
    destacado: false,
    prefijos: ["Sin alta"],
  },
  panol_resumen: {
    color: "#2563eb",
    emoji: "🌙",
    rotulo: "Movido sin nadie a cargo",
    plural: "resúmenes de autoservicio",
    destacado: false,
    prefijos: ["Movido sin nadie a cargo"],
  },
  panol_baja: {
    color: "#d97706",
    emoji: "👤",
    rotulo: "Baja con cosas a cargo",
    plural: "bajas con cosas a cargo",
    destacado: false,
    prefijos: [],
  },
  hoja_dia: {
    color: "#dc2626",
    emoji: "🚚",
    rotulo: "Hoja del día",
    plural: "avisos de la hoja del día",
    destacado: false,
    prefijos: [],
  },
  personal_odoo: {
    color: "#64748b",
    emoji: "🪪",
    rotulo: "Legajos",
    plural: "avisos de Legajos",
    destacado: false,
    prefijos: ["Legajos"],
  },
  // El único de Sistemas que llega al canal: alguien no puede seguir trabajando.
  sistemas_bloqueante: {
    color: "#dc2626",
    emoji: "🚨",
    rotulo: "Frena el trabajo",
    plural: "reportes que frenan el trabajo",
    destacado: true,
    prefijos: ["Frena el trabajo:"],
  },
  // Los otros tres son sólo campanita (DESTINOS vacío); el estilo queda por si algún día van.
  sistemas_reporte: {
    color: "#64748b",
    emoji: "📣",
    rotulo: "Reporte a Sistemas",
    plural: "reportes a Sistemas",
    destacado: false,
    prefijos: [],
  },
  sistemas_novedad: {
    color: "#2563eb",
    emoji: "🛟",
    rotulo: "Sistemas",
    plural: "novedades de Sistemas",
    destacado: false,
    prefijos: [],
  },
  sistemas_respuesta: {
    color: "#2563eb",
    emoji: "💬",
    rotulo: "Respuesta a Sistemas",
    plural: "respuestas a Sistemas",
    destacado: false,
    prefijos: [],
  },
  // Guardias. Ámbar como la tarjeta del tablero, nunca rojo: una guardia es lugar guardado,
  // no un problema. El único destacado es el pedido a JS, que espera una respuesta.
  guardia_puesta: {
    color: "#d97706",
    emoji: "🛡️",
    rotulo: "Guardias de la semana",
    plural: "avisos de guardias",
    destacado: false,
    prefijos: [],
  },
  guardia_relleno: {
    color: "#d97706",
    emoji: "🛡️",
    rotulo: "Guardia libre mañana",
    plural: "guardias libres mañana",
    destacado: false,
    prefijos: [],
  },
  guardia_solicitud: {
    color: "#d97706",
    emoji: "✋",
    rotulo: "Pedido de autorización",
    plural: "pedidos de autorización",
    destacado: true,
    prefijos: ["Pedido de autorización:"],
  },
  guardia_respuesta: {
    color: "#2563eb",
    emoji: "💬",
    rotulo: "Respuesta de JS",
    plural: "respuestas de JS",
    destacado: false,
    prefijos: [],
  },
  comodin_vencido: {
    color: "#dc2626",
    emoji: "🃏",
    rotulo: "Desarme esperando",
    plural: "desarmes que esperan demasiado",
    destacado: false,
    prefijos: [],
  },
  guardia_problema: {
    color: "#d97706",
    emoji: "🛡️",
    rotulo: "Guardia para revisar",
    plural: "guardias para revisar",
    destacado: false,
    prefijos: [],
  },
  // No sale a Slack (DESTINOS vacío); está porque el mapa tiene que cubrir todos los tipos.
  hab_obra_hoy: {
    color: "#ea580c",
    emoji: "📋",
    rotulo: "Obra sumada a hoy",
    plural: "obras sumadas a hoy",
    destacado: false,
    prefijos: ["Se sumó una obra para hoy: "],
  },
};

/**
 * El título sin el prefijo que ya dice el rótulo.
 *
 * Se saca sólo si coincide con uno conocido: si mañana alguien cambia el texto del aviso,
 * lo peor que pasa es que vuelva a verse el prefijo duplicado. Nunca se come parte de un
 * título real —hay clientes con guión largo en el nombre—.
 */
function tituloLimpio(a: NuevaAlerta): string {
  let t = a.titulo;
  for (const p of ESTILO[a.tipo].prefijos) {
    if (t.startsWith(`${p} — `)) t = t.slice(p.length + 3);
    // «Frena el trabajo: reporte #12…» no lleva guion largo: el prefijo ya trae los dos puntos.
    else if (t.startsWith(`${p} `)) t = t.slice(p.length + 1);
  }
  return t;
}

/** Cuántas se listan cuando entran muchas juntas. El resto se resume en una línea. */
const MAX_EN_LISTA = 8;

function webhookDe(canal: Canal): string | undefined {
  // #sistemas NO cae a otro canal: un error que frena el trabajo de alguien no se le cuela a
  // logística. Sin SLACK_WEBHOOK_SISTEMAS no sale nada (queda la campanita de los revisores).
  if (canal === "sistemas") return process.env.SLACK_WEBHOOK_SISTEMAS || undefined;
  // #planificacion tampoco cae a otro canal (guardias-contrato.md: "si hay un canal de Slack
  // configurado"): sin SLACK_WEBHOOK_PLANIFICACION no sale nada y queda la campanita.
  if (canal === "planificacion") return process.env.SLACK_WEBHOOK_PLANIFICACION || undefined;
  // Sin el webhook propio de permisos todavía configurado, siguen yendo a #syh como antes.
  if (canal === "permisos") return process.env.SLACK_WEBHOOK_PERMISOS || process.env.SLACK_WEBHOOK_SYH;
  // Mientras no exista #pañol (10/10: no hay canal ni webhook), el depósito es de logística:
  // van a #logistica-operativa. Con SLACK_WEBHOOK_PANOL cargado, pasan a su canal solos.
  if (canal === "panol") return process.env.SLACK_WEBHOOK_PANOL || process.env.SLACK_WEBHOOK_LOGISTICA;
  return canal === "syh" ? process.env.SLACK_WEBHOOK_SYH : process.env.SLACK_WEBHOOK_LOGISTICA;
}

/**
 * La ruta interna convertida en algo clickeable desde Slack.
 *
 * Si no hay dominio configurado el mensaje sale igual, sin link: un aviso sin link sigue
 * sirviendo, y quedarse sin aviso porque falta una variable de entorno no.
 */
function urlAbsoluta(enlace: string | null | undefined): string | null {
  if (!enlace) return null;
  const base =
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : null);
  if (!base) return null;
  return `${base.replace(/\/$/, "")}${enlace}`;
}

/** Slack corta en 3000 y un texto cortado a la mitad se lee peor que uno corto. */
function recortar(texto: string, max = 280): string {
  return texto.length <= max ? texto : `${texto.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Lo que escribió una persona (el motivo de un pedido, el título de una OT) va a Slack COMO
 * TEXTO. En mrkdwn `<!channel>` arroba a todo el canal y `<https://x|Aprobar>` muestra un link
 * disfrazado: un motivo así se colaba tal cual en #planificacion (revisión de seguridad del
 * 18/10). Slack pide escapar estos tres y nada más; los muestra como el carácter original.
 */
function escaparSlack(texto: string): string {
  return texto.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** `*negrita*` y `<url|texto>` son mrkdwn de Slack, no Markdown. */
function linea(a: NuevaAlerta): string {
  const url = urlAbsoluta(a.enlace);
  const texto = escaparSlack(recortar(tituloLimpio(a), 150));
  const titulo = url ? `<${url}|${texto}>` : texto;
  return a.descripcion ? `*${titulo}*\n${escaparSlack(recortar(a.descripcion))}` : `*${titulo}*`;
}

type Bloque = Record<string, unknown>;

function seccion(texto: string): Bloque {
  return { type: "section", text: { type: "mrkdwn", text: texto } };
}

/**
 * Un mensaje por tipo, no uno por OT.
 *
 * Cuando el barrido de las 8:00 encuentra ocho OTs nuevas de un lunes, esto manda UN
 * mensaje con las ocho. La alternativa —ocho mensajes seguidos— es la forma más rápida de
 * que el equipo silencie el canal en la primera semana, y ahí el sistema entero deja de
 * servir aunque cada aviso individual sea correcto.
 */
function armarMensaje(tipo: TipoAlerta, alertas: NuevaAlerta[]): Record<string, unknown> {
  const estilo = ESTILO[tipo];
  const bloques: Bloque[] = [];

  if (alertas.length === 1) {
    const [a] = alertas;
    if (estilo.destacado) {
      // El header es el texto grande de Slack. No acepta mrkdwn ni links: es un cartel.
      bloques.push({
        type: "header",
        text: { type: "plain_text", text: `${estilo.emoji} ${estilo.rotulo}`, emoji: true },
      });
      bloques.push(seccion(linea(a)));
    } else {
      bloques.push(seccion(`${estilo.emoji} *${estilo.rotulo}*\n${linea(a)}`));
    }
  } else {
    const encabezado = `${estilo.emoji} ${alertas.length} ${estilo.plural}`;
    bloques.push(
      estilo.destacado
        ? { type: "header", text: { type: "plain_text", text: encabezado, emoji: true } }
        : seccion(`*${encabezado}*`),
    );
    for (const a of alertas.slice(0, MAX_EN_LISTA)) {
      bloques.push(seccion(`• ${linea(a)}`));
    }
    if (alertas.length > MAX_EN_LISTA) {
      bloques.push({
        type: "context",
        elements: [
          { type: "mrkdwn", text: `_y ${alertas.length - MAX_EN_LISTA} más en la app_` },
        ],
      });
    }
  }

  return {
    // `text` es el fallback: es lo que se ve en la notificación del celular y en la lista
    // de canales, donde los blocks no se renderizan. Sin esto Slack muestra un mensaje vacío.
    text:
      alertas.length === 1
        ? `${estilo.emoji} ${estilo.rotulo} — ${escaparSlack(tituloLimpio(alertas[0]))}`
        : `${estilo.emoji} ${alertas.length} ${estilo.plural}`,
    // La barra de color es de attachments, no de blocks. Sigue siendo la única manera de
    // que un aviso rojo se distinga de uno gris de un vistazo, scrolleando el canal.
    attachments: [{ color: estilo.color, blocks: bloques }],
  };
}

async function postear(canal: Canal, cuerpo: Record<string, unknown>): Promise<void> {
  const url = webhookDe(canal);
  // Sin webhook configurado no es un error: es una app corriendo en local, o Slack todavía
  // no conectado. Se calla y sigue.
  if (!url) return;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cuerpo),
      // Slack a veces se queda colgado. Cinco segundos y listo: esto corre después de
      // haber respondido, pero la función serverless igual sigue viva mientras espera.
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      // El webhook contesta el motivo en texto plano ("no_service", "channel_not_found").
      const detalle = await res.text().catch(() => "");
      console.error(
        `[slack] ${NOMBRE_CANAL[canal]} rechazó el mensaje (${res.status}) ${detalle}`.trim(),
      );
    }
  } catch (e) {
    console.error(`[slack] no se pudo postear en ${NOMBRE_CANAL[canal]}`, e);
  }
}

/**
 * Manda a Slack los avisos que se acaban de crear.
 *
 * Recibe SÓLO los que la base insertó de verdad — ver el comentario de arriba. Agrupa por
 * canal y por tipo, y manda un mensaje por grupo.
 */
export async function enviarASlack(alertas: NuevaAlerta[]): Promise<void> {
  if (alertas.length === 0) return;

  const grupos = new Map<string, { canal: Canal; tipo: TipoAlerta; items: NuevaAlerta[] }>();
  for (const a of alertas) {
    for (const canal of DESTINOS[a.tipo] ?? []) {
      const k = `${canal}:${a.tipo}`;
      const g = grupos.get(k) ?? { canal, tipo: a.tipo, items: [] };
      g.items.push(a);
      grupos.set(k, g);
    }
  }

  // En paralelo: son dos canales como mucho y cada webhook tarda lo suyo. allSettled
  // porque postear() ya no tira, pero si algún día tira no se lleva puestos a los otros.
  await Promise.allSettled(
    [...grupos.values()].map((g) => postear(g.canal, armarMensaje(g.tipo, g.items))),
  );
}
