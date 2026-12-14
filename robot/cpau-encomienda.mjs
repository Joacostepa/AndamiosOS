// Robot del CPAU — completa la encomienda profesional (RETP) de un trámite de permiso.
//
// LO TOMA EL WORKER DE LA MAC (worker-tad.mjs) como tarea `cpau_encomienda` de pvp_tareas.
// El payload lo arma la app (src/lib/permisos-via-publica/encomienda.ts) con el titular del
// lote, el frente del catastro, la superficie y la descripción.
//
// SIN APROBACIÓN DESDE EL 16/09 (JS: "apenas aprieto el botón, que haga absolutamente todo"):
//   el pedido llega con payload.finalizar y el robot completa las 11 pantallas, compara el resumen
//   y finaliza en la misma pasada. Después sigue solo con el cierre (robot/cpau-cierre.mjs): baja y
//   firma el registro, paga, carga en la Plataforma y espera el mail con el certificado. Cada etapa
//   queda en resultado.cierre, así una vuelta que se corta sigue donde estaba.
//   Una tarea sin finalizar (las viejas o una prueba) frena en Confirmar como antes: queda
//   `esperando_aprobacion` y un trámite de prueba nunca finaliza.
//
// GARANTÍAS (aprendidas en el mapeo del 15/09, ver docs/modulo-gestoria-permisos.md):
//   - "Siguiente" sólo si el id termina en NextButton y el texto dice Siguiente. Desde la
//     pantalla 4 el botón de salir dice "Guardar Borrador": nunca se toca, se sale por URL.
//   - Finalizar se toca UNA vez y sólo en la segunda pasada. Si algo falla después, el error
//     lo dice (finalizado: true) y la tarea no se reintenta sola: duplicaría la encomienda.
//   - Antes de finalizar se compara el resumen del CPAU con el payload (CUIT, m², calle).
//   - Histórico antes y después contando por R.Nro (los intentos sin terminar no tienen
//     RETP Nro): en la primera pasada no puede aparecer ninguna fila.
import { chromium } from "playwright";
import { CierreFrenado, bajarRegistro, buscarCertificadoEnMail, cargarEnPlataforma, firmarRegistro, pagarEncomienda, PRECIO_ENCOMIENDA } from "./cpau-cierre.mjs";
import { mismoFrente, retpGuardado } from "../src/lib/permisos-via-publica/certificado-cpau.mjs";

const RETP = "https://retp.cpau.org";
const P = "#ContentPlaceHolder1_Wizard1_";
const BUCKET = "permisos-via-publica";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const MATRICULA = "12658";

// ABA como comitente, tal cual figura en las encomiendas presentadas (certificado de Trelles).
const COMITENTE = {
  ddlComTipoDocId: "Documento Unico",
  txtComNroDoc: "36684541",
  txtComNom: "Joaquin Stepansky",
  txtComDom: "Maturin 2570",
  txtComLoca: "CABA",
  txtComEmpresa: "Emprendimientos y Estructuras S.A.",
  ddlComTipoAcreID: "Reg.Insp.Gral.Just.",
  txtComAcreFecha: "08/10/2008",
  txtComAcreNro: "1809609",
  txtComTelefono: "08103621555",
  txtComCelular: "08103621555",
  txtComMail: "tam@andamiosbuenosaires.com.ar",
};

const PROHIBIDO = /finish|finalizar|guardar|borrador|save|confirmar|comprar|pagar|aceptar/i;
const RELLENO = new Set(["AV", "AVDA", "AVENIDA", "DR", "GRAL", "ING", "PJE", "PASAJE", "DE", "DEL", "LA", "LOS", "LAS"]);

/** Mayúsculas, sin tildes ni puntuación: "TRELLES, MANUEL R." → "TRELLES MANUEL R". */
const plano = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

// Grados y títulos: el catastro a veces los escribe enteros y el CPAU abreviados (Frías 228,
// 14/12: "FRIAS, EUSTOQUIO, TTE. GENERAL" contra "FRIAS EUSTOQUIO TTE.GRAL."). Los dos lados se
// comparan con la abreviatura, así "GENERAL" y "GRAL" cuentan como la misma palabra.
const ABREVIATURA = {
  AVENIDA: "AV", AVDA: "AV", PASAJE: "PJE", GENERAL: "GRAL", TENIENTE: "TTE", CORONEL: "CNEL",
  SARGENTO: "SGTO", ALMIRANTE: "ALTE", COMANDANTE: "CMTE", CAPITAN: "CAP", MARISCAL: "MCAL",
  DOCTOR: "DR", INGENIERO: "ING", PRESIDENTE: "PTE", PROFESOR: "PROF", MONSENOR: "MONS",
};
const comparable = (s) => plano(s).split(" ").filter(Boolean).map((p) => ABREVIATURA[p] ?? p);

/**
 * La palabra que se escribe en "Calle a Buscar": la primera que no sea "AV", "DR"… El
 * catastro y el CPAU empiezan igual ("TRELLES, MANUEL R." / "TRELLES MANUEL RICARDO"), así
 * que sirve aunque el buscador sea "empieza con".
 */
export function palabraParaBuscar(calle) {
  return plano(calle).split(" ").find((p) => p.length > 2 && !RELLENO.has(p)) ?? plano(calle);
}

/**
 * Elige la calle del catálogo del CPAU que corresponde al nombre del catastro. El catastro
 * abrevia ("TRELLES, MANUEL R.") y el CPAU no ("TRELLES MANUEL RICARDO"): cada palabra del
 * catastro tiene que ser el comienzo de alguna palabra de la opción. Entre varias que
 * cumplen gana la exacta o la de menos palabras; si sigue empatado, null (que decida una
 * persona: una calle equivocada es una encomienda equivocada).
 */
export function elegirCalle(opciones, calle) {
  const palabras = comparable(calle);
  const cumple = (req) => opciones.filter((o) => {
    const t = comparable(o.text);
    return req.every((q) => t.some((x) => x.startsWith(q)));
  });
  let candidatas = cumple(palabras);
  if (!candidatas.length) candidatas = cumple(palabras.filter((p) => !RELLENO.has(p)));
  if (candidatas.length <= 1) return candidatas[0] ?? null;
  const exacta = candidatas.filter((o) => comparable(o.text).join(" ") === palabras.join(" "));
  if (exacta.length === 1) return exacta[0];
  const largo = (o) => comparable(o.text).length;
  const menor = Math.min(...candidatas.map(largo));
  const cortas = candidatas.filter((o) => largo(o) === menor);
  return cortas.length === 1 ? cortas[0] : null;
}

const texto = (page) => page.locator("body").innerText();

async function tituloPantalla(page) {
  return ((await texto(page)).match(/Nuevo RETP\s*\n\s*([^\n]+)/)?.[1] ?? "").trim();
}

async function postback(page, accion) {
  await Promise.all([page.waitForLoadState("domcontentloaded").catch(() => {}), accion()]);
  await page.waitForTimeout(2000);
}

async function entrar(page) {
  await page.goto(`${RETP}/FrmMain.aspx?ReturnUrl=/`, { waitUntil: "domcontentloaded" });
  await page.fill("#ctl05_usernameTextBox", process.env.CPAU_USUARIO);
  await page.fill("#ctl05_passwordTextBox", process.env.CPAU_CLAVE);
  await postback(page, () => page.click("#ctl05_loginButton"));
  if (!(await page.locator("a", { hasText: /Logout/i }).count())) throw new Error("No se pudo entrar al CPAU con la cuenta del matriculado");
}

/** Los R.Nro de la primera página del Histórico (los más nuevos). */
async function filasHistorico(page) {
  await page.goto(`${RETP}/FrmHisto.aspx`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  const filas = await page.locator("tr").evaluateAll((trs) => trs.map((t) => t.innerText.replace(/\s+/g, " ").trim()));
  return filas.map((t) => t.match(/^(\d{11}) /)?.[1]).filter(Boolean);
}

async function siguiente(page) {
  const boton = page.locator("input[id$='NextButton']").first();
  if (!(await boton.count())) throw new Error("No hay botón Siguiente en esta pantalla");
  const id = (await boton.getAttribute("id")) ?? "";
  const valor = (await boton.getAttribute("value")) ?? "";
  if (PROHIBIDO.test(id) || PROHIBIDO.test(valor) || !/siguiente/i.test(valor)) {
    throw new Error(`Se evitó tocar el botón ${id} "${valor.trim()}"`);
  }
  await postback(page, () => boton.click());
}

async function completar(page, titulo, p) {
  switch (titulo) {
    case "Datos Básicos":
      await postback(page, () => page.selectOption(`${P}ddlTipoRetpId`, { label: "Habilitación" }));
      await page.selectOption(`${P}ddlTipoEncoId`, { label: "Habilitación Estructura Transitoria" });
      return;
    case "Datos Matrícula": {
      const mat = await page.inputValue(`${P}txtMatNro`);
      if (mat.trim() !== MATRICULA) throw new Error(`La cuenta del CPAU no es la de Hougassian (matrícula "${mat}")`);
      return;
    }
    case "Datos Comitente":
      for (const [campo, valor] of Object.entries(COMITENTE)) {
        if (campo.startsWith("ddl")) await page.selectOption(`${P}${campo}`, { label: valor });
        else await page.fill(`${P}${campo}`, valor);
      }
      return;
    case "Otros Comitentes":
    case "Otros Propietarios":
      return;
    case "Datos Inmueble":
      await page.selectOption(`${P}ddlPropietarioTipoDocId`, { label: "CUIT/CUIL" });
      await page.fill(`${P}txtPropietarioNroDoc`, p.propietario.cuit);
      await page.fill(`${P}txtPropietarioNombre`, p.propietario.nombre);
      // Así va en las encomiendas presentadas: el CPAU lo pide y el lote no tiene uno propio.
      await page.fill(`${P}txtInmCP`, "0");
      return;
    case "Frentes": {
      if ((await texto(page)).includes("A.Desde")) return; // ya tiene la fila
      await page.fill(`${P}txttexttofindcalles`, palabraParaBuscar(p.frente.calle));
      await postback(page, () => page.click(`${P}cmdFindCalle`));
      const opciones = await page.locator(`${P}ddlCalleId option`).evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent.trim() })).filter((o) => o.value));
      const calle = elegirCalle(opciones, p.frente.calle);
      if (!calle) {
        throw new Error(`La calle "${p.frente.calle}" no aparece o hay más de una en el catálogo del CPAU (${opciones.map((o) => o.text).join(" · ") || "sin resultados"})`);
      }
      await page.selectOption(`${P}ddlCalleId`, calle.value);
      await page.fill(`${P}txtAlturaDesde`, String(p.frente.desde));
      await page.fill(`${P}txtAlturaHasta`, String(p.frente.hasta));
      await postback(page, () => page.click(`${P}cmdAddCalle`));
      if (!(await texto(page)).includes("A.Desde")) throw new Error("El CPAU no agregó el frente");
      p.frente.calle_cpau = calle.text;
      return;
    }
    case "Clasificación":
      await page.selectOption(`${P}ddlDestinoObraId`, { label: "Administrativo" });
      await page.selectOption(`${P}ddlClaseObraId`, { label: "Habilitación" });
      await page.selectOption(`${P}ddlZonaId`, { label: "Corredor alto" });
      await page.fill(`${P}txtSuperficie`, p.superficie);
      return;
    case "Actividades":
      if ((await texto(page)).includes("Det.Serv.Nombre")) return; // ya tiene la fila
      await page.fill(`${P}txtValor`, p.superficie);
      await postback(page, () => page.click(`${P}cmdAddActividades`));
      if (!(await texto(page)).includes("Det.Serv.Nombre")) throw new Error("El CPAU no agregó la actividad");
      return;
    case "Descripción Tareas":
      await page.fill(`${P}txtTareasDes`, p.descripcion);
      return;
    default:
      throw new Error(`Pantalla desconocida en el asistente del CPAU: "${titulo}"`);
  }
}

/** El resumen de Confirmar tiene que decir lo que se quiso cargar. */
function verificarResumen(resumen, p) {
  const fallas = [];
  if (!resumen.includes(p.propietario.cuit)) fallas.push(`CUIT del propietario ${p.propietario.cuit}`);
  const sup = resumen.match(/Superficie M2\s+([\d.,]+)/)?.[1];
  if (sup !== p.superficie) fallas.push(`superficie ${p.superficie} (dice ${sup ?? "nada"})`);
  const frente = new RegExp(`${p.frente.desde}\\s+${p.frente.hasta}`);
  if (!frente.test(resumen)) fallas.push(`frente ${p.frente.desde}–${p.frente.hasta}`);
  if (!plano(resumen).includes(plano(p.descripcion))) fallas.push("descripción");
  if (fallas.length) throw new Error(`El resumen del CPAU no coincide con lo pedido: ${fallas.join(", ")}`);
}

const recortar = (t) => t.replace(/^[\s\S]*?\nConfirmar\n/, "").replace(/©[\s\S]*$/, "").trim().slice(0, 4000);

export async function hacerEncomienda({ db, tarea, log }) {
  const p = structuredClone(tarea.payload);
  const finalizar = !!p.finalizar && !p.es_prueba;
  const capturas = [];
  let n = 0;
  let finalizado = false;

  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ locale: "es-AR", viewport: { width: 1366, height: 900 }, userAgent: UA })).newPage();
  const foto = async (nombre) => {
    n += 1;
    const slug = plano(nombre).toLowerCase().replace(/ /g, "-") || "pantalla";
    const path = `tramites/${tarea.tramite_id}/cpau/${tarea.id}-${finalizar ? "f" : "c"}${String(n).padStart(2, "0")}-${slug}.png`;
    const buffer = await page.screenshot({ fullPage: true });
    const { error } = await db.storage.from(BUCKET).upload(path, buffer, { contentType: "image/png", upsert: true });
    if (error) log("!! captura del CPAU", error.message);
    else capturas.push(path);
  };

  try {
    await entrar(page);
    const antes = await filasHistorico(page);
    await page.goto(`${RETP}/FrmNewRetp.aspx`, { waitUntil: "domcontentloaded" });

    let resumen = null;
    for (let vuelta = 0; vuelta < 16 && !resumen; vuelta++) {
      await page.waitForTimeout(1000);
      if (await page.locator("input[id$='FinishButton']").count()) {
        resumen = await texto(page);
        await foto("confirmar");
        break;
      }
      const titulo = await tituloPantalla(page);
      await completar(page, titulo, p);
      await foto(titulo);
      await siguiente(page);
      // Una validación deja la misma pantalla con el aviso.
      const aviso = (await texto(page)).match(/El (Dato|Campo) es Obligatorio|La encomienda requiere[^\n]*|debe ingresar[^\n]*/i);
      if (aviso && (await tituloPantalla(page)) === titulo) {
        await foto(`${titulo} validacion`);
        throw new Error(`El CPAU no dejó pasar "${titulo}": ${aviso[0]}`);
      }
    }
    if (!resumen) throw new Error("El asistente del CPAU no llegó a la pantalla Confirmar");
    verificarResumen(resumen, p);
    log(`CPAU: resumen OK (${p.superficie} m², ${p.frente.calle_cpau ?? p.frente.calle} ${p.frente.desde}-${p.frente.hasta})`);

    if (!finalizar) {
      const despues = await filasHistorico(page); // salir sin tocar "Guardar Borrador"
      const nuevas = despues.filter((r) => !antes.includes(r));
      if (nuevas.length) throw new Error(`Aparecieron filas en el Histórico del CPAU sin haber finalizado (${nuevas.join(", ")}): revisar retp.cpau.org`);
      return { etapa: "confirmar", resumen: recortar(resumen), calle_cpau: p.frente.calle_cpau ?? null, capturas };
    }

    finalizado = true;
    await postback(page, () => page.locator("input[id$='FinishButton']").first().click());
    await page.waitForTimeout(3000);
    const textoFinal = await texto(page);
    await foto("despues de finalizar");
    const despues = await filasHistorico(page);
    await foto("historico");
    const nuevas = despues.filter((r) => !antes.includes(r));
    return {
      etapa: "finalizada", resumen: recortar(resumen), calle_cpau: p.frente.calle_cpau ?? null,
      texto_final: textoFinal.replace(/©[\s\S]*$/, "").trim().slice(0, 4000),
      registro: nuevas[0] ?? null, historico_nuevas: nuevas, capturas,
    };
  } catch (e) {
    await foto("error").catch(() => {});
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { finalizado, capturas });
  } finally {
    await page.locator("a", { hasText: /Logout/i }).first().click().catch(() => {});
    await browser.close().catch(() => {});
  }
}

const ESPERA_CERTIFICADO_MIN = 15;
const ESPERA_CERTIFICADO_DIAS = 5;
const REINTENTOS_CIERRE = 3;
const REINTENTOS_ARMADO = 3;

/**
 * Las demás encomiendas, para no asignar un certificado nuevo (sin R.Nro) a la que no es:
 *   retps:     RETP de un certificado ya cargado → de quién es (otra tarea, o el documento de otro
 *              trámite subido a mano).
 *   esperando: las que pueden estar esperando un certificado, con su frente: etapa «cargada» (en la
 *              cola o frenadas) y también «pagada» con la carga en la Plataforma intentada y sin
 *              confirmar (pudo haber llegado al CPAU igual). Quedan afuera las de trámites que ya
 *              tienen el certificado cargado (estado ok) o que se presentaron, cancelaron o cerraron:
 *              esas no esperan nada, y si contaran frenarían para siempre a cualquier encomienda
 *              nueva del mismo frente.
 */
async function otrasEncomiendas(db, tarea) {
  const [{ data: tareas, error: e1 }, { data: docs, error: e2 }] = await Promise.all([
    db.from("pvp_tareas")
      .select("id, tramite_id, estado, frente:payload->frente, calle_cpau:resultado->>calle_cpau, etapa:resultado->cierre->>etapa, carga_intentada:resultado->cierre->plataforma->>intentado_at, certificado:resultado->cierre->certificado")
      .eq("tipo", "cpau_encomienda").neq("id", tarea.id),
    db.from("pvp_documentos")
      .select("tramite_id, retp:revision->leido->>retp")
      .eq("clave", "encomienda_cpau").neq("tramite_id", tarea.tramite_id).not("revision->leido->>retp", "is", null),
  ]);
  if (e1 || e2) throw new Error(`No se pudieron leer las otras encomiendas para controlar el certificado: ${(e1 ?? e2).message}`);
  const retps = new Map();
  for (const o of tareas ?? []) {
    const retp = retpGuardado(o.certificado);
    if (retp) retps.set(retp, `la tarea ${o.id}`);
  }
  for (const d of docs ?? []) if (d.retp && !retps.has(String(d.retp))) retps.set(String(d.retp), `otro trámite (${d.tramite_id})`);

  const candidatas = (tareas ?? []).filter((o) =>
    ["pendiente", "tomada", "error"].includes(o.estado) && o.frente
    && (o.etapa === "cargada" || (o.etapa === "pagada" && !!o.carga_intentada)));
  const ids = [...new Set(candidatas.map((o) => o.tramite_id))];
  const resueltos = new Set();
  if (ids.length) {
    const [{ data: tramites, error: e3 }, { data: conCertificado, error: e4 }] = await Promise.all([
      db.from("pvp_tramites").select("id").in("id", ids).in("estado", ["presentado", "cancelado", "cerrado"]),
      db.from("pvp_documentos").select("tramite_id").in("tramite_id", ids).eq("clave", "encomienda_cpau").eq("estado", "ok"),
    ]);
    if (e3 || e4) throw new Error(`No se pudieron leer las otras encomiendas para controlar el certificado: ${(e3 ?? e4).message}`);
    for (const x of [...(tramites ?? []).map((t) => t.id), ...(conCertificado ?? []).map((d) => d.tramite_id)]) resueltos.add(x);
  }
  const esperando = candidatas
    .filter((o) => !resueltos.has(o.tramite_id))
    .map((o) => ({ id: o.id, etapa: o.etapa, frente: { ...o.frente, calle_cpau: o.calle_cpau ?? null } }));
  return { retps, esperando };
}

/**
 * Timeouts y cortes de red: el CPAU no contestó. Los errores propios (calle que no está, resumen
 * que no coincide, login rechazado, matrícula ajena) no se arreglan reintentando.
 */
function esFallaDelCpau(e) {
  return e?.name === "TimeoutError" || /Timeout \d+ms exceeded|net::ERR_|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|Navigation failed/i.test(e?.message ?? "");
}

/**
 * Atiende una tarea `cpau_encomienda` de punta a punta: la encomienda en el RETP y, si se finalizó,
 * el cierre (firma, pago, Plataforma, certificado). Deja el resultado en la tarea, el documento
 * `encomienda_cpau` del trámite, el historial y los avisos.
 */
export async function atenderEncomienda({ db, tarea, log, avisar }) {
  const p = tarea.payload ?? {};
  const ahora = () => new Date().toISOString();
  const enlace = `/permisos-via-publica/tramites/${tarea.tramite_id}`;
  const obra = p.direccion ?? "trámite";
  const doc = (cambios) => db.from("pvp_documentos").update({ ...cambios, updated_at: ahora() }).eq("tramite_id", tarea.tramite_id).eq("clave", "encomienda_cpau");
  const evento = async (detalle, datos = {}) => {
    const { error } = await db.from("pvp_eventos").insert({ tramite_id: tarea.tramite_id, tipo: "encomienda_cpau", detalle, datos, actor: "robot" });
    if (error) log("!! evento de la encomienda", error.message);
  };
  const aviso = (a) => (p.es_prueba ? Promise.resolve() : avisar([{ enlace, ...a }]));
  const ctx = { db, tarea, log, avisar, p, ahora, obra, doc, evento, aviso };

  // La tarea que toma el worker no trae el resultado: una vuelta anterior pudo dejar el cierre a medias.
  const { data: fresca } = await db.from("pvp_tareas").select("resultado").eq("id", tarea.id).maybeSingle();
  if (fresca?.resultado?.cierre) return continuarCierre({ ...ctx, resultado: fresca.resultado });

  log(`CPAU: encomienda de ${obra}${p.finalizar && !p.es_prueba ? " — FINALIZAR" : ""}${p.es_prueba ? " (prueba)" : ""}`);
  try {
    const r = await hacerEncomienda({ db, tarea, log });
    if (r.etapa === "confirmar") {
      await db.from("pvp_tareas").update({ estado: "esperando_aprobacion", resultado: r }).eq("id", tarea.id);
      await doc({
        estado: "pedido",
        observacion: p.es_prueba
          ? "Prueba: el robot completó la encomienda hasta Confirmar. En una prueba nunca se finaliza."
          : "Completa en el CPAU: falta que alguien revise el resumen y toque «Finalizar en el CPAU».",
      });
      await evento(`El robot completó la encomienda hasta Confirmar: ${p.superficie} m², ${r.calle_cpau ?? p.frente?.calle} ${p.frente?.desde}–${p.frente?.hasta}.`, { tarea_id: tarea.id });
      await aviso({
        tipo: "permiso_novedad",
        clave: `permiso_novedad:tramite:${tarea.tramite_id}:encomienda:${tarea.id}`,
        titulo: `Encomienda del CPAU lista para finalizar — ${obra}`,
        descripcion: `${p.superficie} m² · ${r.calle_cpau ?? p.frente?.calle} ${p.frente?.desde}–${p.frente?.hasta}. Revisá el resumen en la ficha y tocá Finalizar.`,
      });
      log("CPAU: esperando aprobación");
      return;
    }

    // "se ha generado el Registro Web nro …" por si la fila nueva no apareció en el Histórico.
    const registro = r.registro ?? r.texto_final?.match(/Registro Web\s*(?:nro\.?|n[°º])?\s*:?\s*(\d{6,11})/i)?.[1]?.padStart(11, "0") ?? null;
    if (!registro) throw Object.assign(new Error("Se finalizó en el CPAU pero no apareció el R.Nro: revisar el Histórico"), { finalizado: true, capturas: r.capturas });
    const resultado = { ...r, registro, cierre: { etapa: "finalizada", finalizada_at: ahora() } };
    await db.from("pvp_tareas").update({ resultado }).eq("id", tarea.id);
    await doc({ estado: "pedido", observacion: `Registrada en el CPAU (R.Nro ${registro}). El robot sigue solo: firma, pago y carga en la Plataforma.` });
    await evento(`Encomienda finalizada en el CPAU (R.Nro ${registro}).`, { tarea_id: tarea.id, registro });
    log(`CPAU: finalizada ${registro}`);
    return continuarCierre({ ...ctx, resultado });
  } catch (e) {
    const msg = (e?.message ?? String(e)).slice(0, 500);
    const despuesDeFinalizar = !!e?.finalizado;
    log("!! CPAU", msg);
    // El CPAU lento o caído antes de Finalizar no dejó nada hecho: vuelve sola a la cola.
    const reintentos = fresca?.resultado?.reintentos_armado ?? 0;
    if (!despuesDeFinalizar && !p.es_prueba && esFallaDelCpau(e) && reintentos < REINTENTOS_ARMADO) {
      const cuando = new Date(Date.now() + 10 * 60_000).toISOString();
      await db.from("pvp_tareas").update({
        estado: "pendiente", reintentar_desde: cuando, error: null,
        resultado: { capturas: e?.capturas ?? [], finalizado: false, reintentos_armado: reintentos + 1, ultimo_error: msg },
      }).eq("id", tarea.id);
      await doc({ estado: "pedido", observacion: `El CPAU no respondió; el robot vuelve a intentar solo en 10 minutos (${reintentos + 1} de ${REINTENTOS_ARMADO}).` });
      await evento(`El CPAU no respondió antes de empezar la encomienda; se reintenta sola en 10 minutos (${reintentos + 1} de ${REINTENTOS_ARMADO}): ${msg}`, { tarea_id: tarea.id });
      return;
    }
    await db.from("pvp_tareas").update({
      estado: "error", error: msg, terminada_at: ahora(),
      resultado: { capturas: e?.capturas ?? [], finalizado: despuesDeFinalizar },
    }).eq("id", tarea.id);
    const cartel = despuesDeFinalizar ? "Falló DESPUÉS de tocar Finalizar: revisar el Histórico del CPAU antes de volver a pedirla. " : "";
    await doc({ estado: "observado", observacion: `${cartel}${msg}` });
    await evento(`La encomienda del CPAU no se pudo completar: ${cartel}${msg}`, { tarea_id: tarea.id, finalizado: despuesDeFinalizar });
    await aviso({
      tipo: "permiso_robot",
      clave: `permiso_robot:tramite:${tarea.tramite_id}:encomienda:${tarea.id}`,
      titulo: `${despuesDeFinalizar ? "⚠️ " : ""}No se pudo completar la encomienda del CPAU — ${obra}`,
      descripcion: `${cartel}${msg}`,
      prioridad: "alta",
    });
  }
}

/**
 * El cierre de una encomienda finalizada, etapa por etapa (resultado.cierre.etapa):
 *   finalizada → firmada → pagada → cargada → certificado.
 * Pago y carga se anotan ANTES de tocar el botón y nunca se repiten solos. Mientras se espera el
 * mail con el certificado la tarea vuelve a la cola cada 15 minutos (hasta 5 días). Un error antes
 * de pagar o de cargar se reintenta solo hasta 3 veces.
 */
async function continuarCierre({ db, tarea, log, p, ahora, obra, doc, evento, aviso, resultado }) {
  const cierre = { ...resultado.cierre };
  const registro = resultado.registro;
  resultado.capturas = resultado.capturas ?? [];
  const guardar = async (cambios, extra = {}) => {
    Object.assign(cierre, cambios);
    resultado.cierre = cierre;
    const { error } = await db.from("pvp_tareas").update({ resultado, ...extra }).eq("id", tarea.id);
    if (error) throw new CierreFrenado(`No se pudo anotar la etapa del cierre en Supabase (${error.message}): se frena para no repetir pasos`);
  };
  const subir = async (path, bytes) => {
    const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: true });
    if (error) throw new Error(`No se pudo guardar ${path}: ${error.message}`);
    return path;
  };
  const bajar = async (path) => {
    const { data, error } = await db.storage.from(BUCKET).download(path);
    if (error || !data) throw new Error(`No se pudo bajar ${path}: ${error?.message ?? "sin datos"}`);
    return Buffer.from(await data.arrayBuffer());
  };
  const base = `tramites/${tarea.tramite_id}/cpau`;

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ locale: "es-AR", viewport: { width: 1366, height: 900 }, userAgent: UA, acceptDownloads: true });
  let n = resultado.capturas.length;
  const foto = async (nombre) => {
    const page = context.pages().at(-1);
    if (!page) return;
    n += 1;
    const slug = plano(nombre).toLowerCase().replace(/ /g, "-") || "pantalla";
    const path = `${base}/${tarea.id}-k${String(n).padStart(2, "0")}-${slug}.png`;
    const { error } = await db.storage.from(BUCKET).upload(path, await page.screenshot({ fullPage: true }), { contentType: "image/png", upsert: true });
    if (!error) resultado.capturas.push(path);
  };

  try {
    if (cierre.etapa === "finalizada") {
      log(`CPAU: bajando y firmando el registro ${registro}`);
      const page = await context.newPage();
      await entrar(page);
      const sinFirmas = await bajarRegistro({ page, registro, cuitPropietario: p.propietario?.cuit });
      const firmado = await firmarRegistro({ db, registro: sinFirmas });
      await subir(`${base}/registro-${registro}.pdf`, sinFirmas);
      await guardar({ etapa: "firmada", registro_firmado: await subir(`${base}/registro-${registro}-firmado.pdf`, firmado), firmada_at: ahora() });
      await page.locator("a", { hasText: /Logout/i }).first().click().catch(() => {});
      await page.close();
      await evento("Se bajó el registro de la encomienda y se firmó (comitente: JS; matriculado: Hougassian).", { tarea_id: tarea.id, registro });
    }

    if (cierre.etapa === "firmada") {
      if (cierre.pago?.intentado_at) {
        throw new CierreFrenado(`El pago ya se había intentado (operación ${cierre.pago.operacion}) y no quedó confirmado: revisar la compra en perfil.cpau.org y el resumen de la tarjeta antes de seguir`);
      }
      log("CPAU: pagando la encomienda en la tienda");
      const r = await pagarEncomienda({
        context, foto, log,
        alIntentar: ({ operacion }) => guardar({ pago: { operacion, intentado_at: ahora() } }),
        // Antes de saber si se aprobó: si la pantalla es dudosa y frena, el PDF ya está en el bucket.
        alComprobante: async (bytes) => guardar({ pago: { ...cierre.pago, comprobante: await subir(`${base}/comprobante-${cierre.pago.operacion}.pdf`, bytes) } }),
      });
      if (!r.aprobado) {
        // Rechazado no cobra: se limpia el intento para poder reanudar después de revisar la tarjeta.
        await guardar({ pago: { operacion: r.operacion, intentado_at: null, rechazado_at: ahora(), texto: r.texto } });
        throw new CierreFrenado(`El pago de la encomienda fue rechazado (operación ${r.operacion}): ${r.texto.slice(0, 200)}`);
      }
      if (!r.comprobante || !cierre.pago?.comprobante) throw new CierreFrenado(`La encomienda se pagó (operación ${r.operacion}) pero no se pudo guardar el comprobante: conseguirlo en perfil.cpau.org`);
      const comprobante = cierre.pago.comprobante;
      await guardar({ etapa: "pagada", pago: { ...cierre.pago, aprobado_at: ahora(), comprobante, texto: r.texto, url: r.url } });
      await evento(`Encomienda pagada en la tienda del CPAU: ${PRECIO_ENCOMIENDA}, operación ${r.operacion}.`, { tarea_id: tarea.id, operacion: r.operacion });
      await aviso({
        tipo: "permiso_novedad",
        clave: `permiso_novedad:tramite:${tarea.tramite_id}:encomienda-pagada:${tarea.id}`,
        titulo: `Encomienda del CPAU pagada — ${obra}`,
        descripcion: `${PRECIO_ENCOMIENDA} con la tarjeta del robot · operación ${r.operacion} · R.Nro ${registro}.`,
      });
    }

    if (cierre.etapa === "pagada") {
      if (cierre.plataforma?.intentado_at) {
        throw new CierreFrenado("La carga en la Plataforma del CPAU ya se había intentado y no quedó confirmada: revisar antes de volver a cargarla");
      }
      log("CPAU: cargando la encomienda en la Plataforma");
      const r = await cargarEnPlataforma({
        context, foto, registro,
        registroFirmado: await bajar(cierre.registro_firmado),
        operacion: cierre.pago.operacion,
        comprobante: await bajar(cierre.pago.comprobante),
        alIntentar: () => guardar({ plataforma: { intentado_at: ahora() } }),
      });
      await guardar({ etapa: "cargada", plataforma: { ...cierre.plataforma, enviada_at: ahora(), texto: r.texto } });
      await doc({ estado: "pedido", observacion: `Cargada en el CPAU (R.Nro ${registro}, pago ${cierre.pago.operacion}). Falta que la vise y llegue el certificado por mail a permisos-andamio@.` });
      await evento("Encomienda cargada en la Plataforma del CPAU: queda esperar el visado y el mail con el certificado.", { tarea_id: tarea.id });
      await aviso({
        tipo: "permiso_novedad",
        clave: `permiso_novedad:tramite:${tarea.tramite_id}:encomienda-cargada:${tarea.id}`,
        titulo: `Encomienda cargada en el CPAU — ${obra}`,
        descripcion: `R.Nro ${registro}. El CPAU la visa en 30-40 min (en horario de oficina) y Hougassian reenvía el PDF a permisos-andamio@: el robot lo toma solo.`,
      });
    }

    if (cierre.etapa === "cargada") {
      // Si mientras tanto alguien subió el certificado a mano desde la ficha (y la ficha no pudo cerrar
      // la tarea porque el robot la tenía tomada), se cierra con ese: no se busca el mail ni se pisa.
      const { data: cargado } = await db.from("pvp_documentos")
        .select("estado, archivo_path, archivo_nombre, subido_por, subido_at, revision")
        .eq("tramite_id", tarea.tramite_id).eq("clave", "encomienda_cpau").maybeSingle();
      if (cargado?.estado === "ok" && cargado.subido_por === "persona" && cargado.subido_at && Date.parse(cargado.subido_at) >= Date.parse(cierre.plataforma.enviada_at)) {
        const leido = cargado.revision?.leido ?? {};
        const certificado = { path: cargado.archivo_path, nombre: cargado.archivo_nombre, recibido_at: cargado.subido_at, formato: leido.formato ?? null, retp: leido.retp ?? null, inmueble: leido.inmueble ?? null, a_mano: true };
        await guardar({ etapa: "certificado", certificado }, { estado: "ok", terminada_at: ahora(), reintentar_desde: null, error: null });
        await evento(`El certificado del CPAU ya se había subido a mano desde la ficha (${cargado.archivo_nombre}): la encomienda queda cerrada con ese y el robot deja de buscar el mail.`, { tarea_id: tarea.id, path: cargado.archivo_path });
        log(`CPAU: certificado de ${registro} ya subido a mano`);
        return;
      }

      // El certificado nuevo (noviembre de 2026) no trae el R.Nro: se reconoce por el frente que se
      // cargó en el CPAU. Para no darle a este trámite el certificado de otro, se miran las demás
      // encomiendas: un RETP que ya es de otra se saltea y, si otra espera el certificado del mismo
      // frente, frena para que decida una persona.
      const encomienda = { registro, frente: p.frente, calle_cpau: resultado.calle_cpau ?? null };
      const otras = await otrasEncomiendas(db, tarea);
      const llego = await buscarCertificadoEnMail({
        encomienda, desde: cierre.plataforma.enviada_at, log,
        descartar: async (r) => {
          const otra = r.retp && otras.retps.get(r.retp);
          return otra ? `el RETP ${r.retp} ya está cargado en ${otra}` : null;
        },
      });
      if (!llego) {
        // "Reanudar el cierre" vuelve a contar los días desde que se reanudó (cierre.espera_desde); el
        // mail se sigue buscando desde la carga.
        const dias = (Date.now() - Date.parse(cierre.espera_desde ?? cierre.plataforma.enviada_at)) / 86_400_000;
        if (dias > ESPERA_CERTIFICADO_DIAS) {
          throw new CierreFrenado(`Pasaron ${ESPERA_CERTIFICADO_DIAS} días y no llegó a permisos-andamio@ el mail del CPAU con el certificado: pedirle a Hougassian que lo reenvíe y tocar «Reanudar el cierre» (vuelve a esperar ${ESPERA_CERTIFICADO_DIAS} días), o subirlo a mano en la ficha`);
        }
        const cuando = new Date(Date.now() + ESPERA_CERTIFICADO_MIN * 60_000).toISOString();
        await guardar({ ultima_busqueda_at: ahora() }, { estado: "pendiente", reintentar_desde: cuando });
        return;
      }
      const inmueble = llego.inmueble ? `${llego.inmueble.calle} (${llego.inmueble.desde} - ${llego.inmueble.hasta})` : "sin inmueble";
      if (llego.formato === "nuevo") {
        const gemelas = otras.esperando.filter((o) => mismoFrente(o.frente, encomienda.frente ? { ...encomienda.frente, calle_cpau: encomienda.calle_cpau } : null));
        if (gemelas.length) {
          const cuales = gemelas.map((o) => `${o.id}${o.etapa === "pagada" ? " (con la carga en la Plataforma sin confirmar)" : ""}`).join(", ");
          throw new CierreFrenado(`Llegó el certificado del CPAU de ${inmueble} (RETP ${llego.retp ?? "?"}), pero la tarea ${cuales} puede estar esperando uno del mismo frente y el certificado no trae el R.Nro: no se sabe de cuál es. Buscar el RETP en el Histórico del CPAU, ver de qué R.Nro es y subirlo a mano en la ficha de ese trámite`);
        }
      }
      const fallas = llego.chequeos.filter((c) => !c.ok && c.bloquea);
      if (fallas.length) {
        const queHacer = llego.formato === "nuevo"
          ? "Revisarlo y, si está bien, subirlo a mano en la ficha: si el inmueble coincide con el frente, ahí se carga igual y queda como aviso"
          : "Revisarlo y, si está bien, subirlo a mano en la ficha";
        throw new CierreFrenado(`Llegó un PDF del CPAU para el R.Nro ${registro} (${llego.nombre}) pero no se puede cargar: ${fallas.map((c) => c.detalle).join(" ")} ${queHacer}`);
      }
      // Los bytes tal cual llegaron: el certificado nuevo viene firmado digitalmente.
      const path = await subir(`tramites/${tarea.tramite_id}/encomienda_cpau-${Date.now()}.pdf`, llego.pdf);
      const { data: previo } = await db.from("pvp_documentos").select("id, version").eq("tramite_id", tarea.tramite_id).eq("clave", "encomienda_cpau").maybeSingle();
      const valores = {
        estado: "ok", archivo_path: path, archivo_nombre: llego.nombre, version: (previo?.version ?? 0) + 1,
        subido_por: "robot", subido_at: ahora(), revisado_at: ahora(), updated_at: ahora(), observacion: null,
        revision: { modelo: null, leido: { mail: llego.mail, registro, formato: llego.formato, retp: llego.retp, inmueble: llego.inmueble }, chequeos: llego.chequeos },
      };
      const { error } = previo
        ? await db.from("pvp_documentos").update(valores).eq("id", previo.id)
        : await db.from("pvp_documentos").insert({ ...valores, tramite_id: tarea.tramite_id, clave: "encomienda_cpau", origen: "aba" });
      if (error) throw new Error(`No se pudo guardar el certificado del CPAU: ${error.message}`);
      const certificado = { path, nombre: llego.nombre, mail: llego.mail, recibido_at: ahora(), formato: llego.formato, retp: llego.retp, inmueble: llego.inmueble };
      await guardar({ etapa: "certificado", certificado }, { estado: "ok", terminada_at: ahora(), reintentar_desde: null, error: null });
      const retp = llego.retp ? `RETP ${llego.retp}, ` : "";
      await evento(`Llegó el certificado del CPAU por mail (${llego.nombre}, ${retp}${inmueble}) y quedó cargado: se presenta en TAD en el horario de presentación.`, { tarea_id: tarea.id, path, mail: llego.mail, formato: llego.formato, retp: llego.retp, inmueble: llego.inmueble });
      await aviso({
        tipo: "permiso_novedad",
        clave: `permiso_novedad:tramite:${tarea.tramite_id}:encomienda-certificado:${tarea.id}`,
        titulo: `Certificado del CPAU recibido — ${obra}`,
        descripcion: `${llego.nombre} · ${retp}R.Nro ${registro} · ${inmueble}. Con esto el trámite queda listo para presentar en TAD (de 19 a 7).${llego.mail.en_spam ? " El mail había caído en Spam de permisos-andamio@: marcarlo como «No es spam»." : ""}`,
      });
      log(`CPAU: certificado de ${registro} cargado`);
    }
  } catch (e) {
    const msg = (e?.message ?? String(e)).slice(0, 500);
    const frenado = e instanceof CierreFrenado;
    const reintentos = cierre.reintentos ?? 0;
    log(`!! CPAU cierre (${cierre.etapa})`, msg);
    if (!frenado && reintentos < REINTENTOS_CIERRE) {
      await guardar({ reintentos: reintentos + 1, ultimo_error: msg }, { estado: "pendiente", reintentar_desde: new Date(Date.now() + 10 * 60_000).toISOString() }).catch(() => {});
      await evento(`El cierre de la encomienda se frenó en «${cierre.etapa}» y se reintenta solo en 10 minutos (${reintentos + 1} de ${REINTENTOS_CIERRE}): ${msg}`, { tarea_id: tarea.id });
      return;
    }
    await db.from("pvp_tareas").update({ estado: "error", error: msg, terminada_at: ahora(), resultado: { ...resultado, cierre } }).eq("id", tarea.id);
    // Un certificado que ya está bien (subido a mano mientras el robot esperaba) no se baja a
    // observado: el trámite sigue listo para presentar; el freno queda en la tarea y en el aviso.
    await doc({ estado: "observado", observacion: `El cierre de la encomienda se frenó en «${cierre.etapa}»: ${msg}` }).neq("estado", "ok");
    await evento(`El cierre de la encomienda del CPAU se frenó en «${cierre.etapa}»: ${msg}`, { tarea_id: tarea.id, etapa: cierre.etapa });
    await aviso({
      tipo: "permiso_robot",
      clave: `permiso_robot:tramite:${tarea.tramite_id}:encomienda-cierre:${tarea.id}:${cierre.etapa}`,
      titulo: `⚠️ Se frenó el cierre de la encomienda del CPAU — ${obra}`,
      descripcion: `Etapa «${cierre.etapa}». ${msg}`,
      prioridad: "alta",
    });
  } finally {
    await browser.close().catch(() => {});
  }
}
