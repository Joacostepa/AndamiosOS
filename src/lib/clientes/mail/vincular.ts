// Un WhatsApp nuevo que es de una consulta que llegó por mail sin celular (JS, 15/12). Puro, con
// tests (vincular.test.ts).
//
// Cuando el mail no trae celular, Tomás contesta el mail pidiéndolo y dejando el WhatsApp. Muchas
// veces el cliente no contesta el mail: escribe directo por WhatsApp, desde un celular que no
// estaba en ningún lado. El 15/12, Ezequiel (Arq., Subcontratos de CRIBA) mandó un mail con el
// alcance en PDF; a los dos minutos escribió «Hola Tomas, soy Ezequiel de Compras de Criba», con el
// perfil «Subcontratos CRIBA», y Tomás le preguntó qué necesitaba como a un cliente nuevo.
//
// Se reconoce sólo con algo que lo identifique: el mail escrito; el nombre y la empresa; el nombre
// y el apellido; la empresa y que hable del mail. O, si habla del mail («me llegó un mail de
// ustedes») y hay una sola consulta esperando del último día, ésa. Si dos consultas encajan, no se
// elige ninguna (lo ve una persona).

export type MailPendiente = {
  id: string;
  /** Cuándo llegó el mail (ISO). */
  recibido: string;
  /** Quién lo mandó (la dirección). */
  de: string;
  /** Lo que leyó la clasificación: el nombre de pila, la empresa y el mail para contestar. */
  nombre: string | null;
  empresa: string | null;
  mailCliente: string | null;
};

const DIA_MS = 24 * 3_600_000;

/** Lo que no identifica a nadie: casillas genéricas, dominios de correo gratuito y palabras sueltas. */
const GENERICAS = new Set([
  "info", "ventas", "compras", "admin", "administracion", "contacto", "obras", "obra", "consultas", "presupuestos", "subcontratos",
  "gmail", "hotmail", "yahoo", "outlook", "live", "icloud", "fibertel", "arnet", "speedy", "com", "net", "org", "gob", "edu",
  "srl", "sas", "sa", "constructora", "construcciones", "arquitectura", "estudio", "empresa", "grupo", "hola", "buen", "dia",
]);

const normal = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palabras = (s: string | null | undefined) => normal(s).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 3 && !GENERICAS.has(w));

/** Las señales de una consulta: el nombre, el apellido (del mail) y la empresa (o el dominio). */
function senales(m: MailPendiente): { nombres: string[]; apellidos: string[]; empresa: string[]; mails: string[] } {
  const direcciones = [m.mailCliente, m.de].filter((x): x is string => !!x && x.includes("@")).map(normal);
  const [local = "", dominio = ""] = (direcciones[0] ?? "").split("@");
  const deLocal = palabras(local);
  const nombres = [...new Set([...palabras(m.nombre), ...deLocal.slice(0, 1)])];
  const apellidos = [...new Set([...palabras(m.nombre).slice(1), ...deLocal.slice(1)])].filter((x) => !nombres.slice(0, 1).includes(x));
  const empresa = [...new Set([...palabras(m.empresa), ...palabras(dominio.split(".")[0])])];
  return { nombres, apellidos, empresa, mails: [...new Set(direcciones)] };
}

const tiene = (texto: string, ws: readonly string[]) => ws.some((w) => new RegExp(`(^|[^a-z0-9ñ])${w}([^a-z0-9ñ]|$)`).test(texto));

/** Habla del mail que nos mandó o del que le mandamos («me llegó un mail de ustedes», «les mandé un correo»). */
export const hablaDelMail = (texto: string) => /\b(e-?mail|mail|correo|casilla)\b/.test(normal(texto));

/**
 * La consulta por mail de este WhatsApp, si se puede saber sin dudas. `perfil`: el nombre del
 * perfil de WhatsApp. `textos`: lo que escribió el cliente por WhatsApp. `ahora`: para «del último
 * día». `charlaNueva`: sin algo que lo identifique, sólo en una charla que empezó hace poco (un
 * cliente de antes que dice «te mandé un mail» puede hablar de otra cosa).
 */
export function mailDeEsteWhatsapp(p: { perfil: string | null; textos: readonly string[]; pendientes: readonly MailPendiente[]; ahora: Date; charlaNueva?: boolean }): MailPendiente | null {
  const texto = normal([p.perfil ?? "", ...p.textos].join(" \n "));
  if (!texto.trim() || !p.pendientes.length) return null;
  const delMail = hablaDelMail(texto);
  const fuertes = p.pendientes.filter((m) => {
    const s = senales(m);
    if (s.mails.some((x) => texto.includes(x))) return true;
    const nombre = tiene(texto, s.nombres);
    const apellido = tiene(texto, s.apellidos);
    const empresa = tiene(texto, s.empresa);
    return (nombre && (empresa || apellido)) || (empresa && delMail);
  });
  if (fuertes.length === 1) return fuertes[0];
  if (fuertes.length > 1) return null;
  // Sólo «me llegó un mail de ustedes»: si hay una sola consulta esperando del último día, es ésa.
  const recientes = p.pendientes.filter((m) => p.ahora.getTime() - Date.parse(m.recibido) < DIA_MS);
  return p.charlaNueva !== false && delMail && recientes.length === 1 && p.pendientes.length === 1 ? recientes[0] : null;
}
