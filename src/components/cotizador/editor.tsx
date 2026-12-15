"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bot, Check, ExternalLink, FileText, Loader2, MessageCircle, Paperclip, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { CompositorApi } from "@/components/asistente/compositor";
import { CuerpoChat, PanelCajon, useCajonAsistente } from "@/components/asistente/cajon";
import { TarjetaPdf } from "@/components/asistente/tarjetas";
import { subirAdjunto, useChat, useConversacion, type Adjunto } from "@/hooks/use-asistente";
import {
  decidirAccion, ErrorConBorrador, guardarFormulario, interpretar, leerCharla, llamarHerramienta, mandarConTomas, mejorarAlcance, resolverPropuestasIa, tomarPropuesta,
  useContextoCotizador, useNuevosDeCharla,
} from "@/hooks/use-cotizador";
import { recalcular, type ResultadoBorrador } from "@/lib/asistente/borrador";
import type { AccionVista, BorradorVista, PdfVista } from "@/lib/asistente/eventos";
import {
  aQuienSale, comoReintentar, errorDeGuardado, loQueSeCrea, loQueSeCreaCorto, nombreCorto, ocupado as panelOcupado, textosBotones, vuelveAListo, type PasoPanel,
} from "@/lib/cotizador-rapido/guardar";
import { avisoRecorte } from "@/lib/cotizador-rapido/pegado";
import { destinoDeLaCaja } from "@/lib/cotizador-rapido/caja";
import type { ClienteResumen } from "@/lib/odoo/comercial";
import type { Vecina } from "@/lib/catastro/caba";
import { agregarRender, aplicarFormulario, formularioDesdeBorrador, seccionDeFaltante, type Formulario } from "@/lib/cotizador-rapido/formulario";
import { aplicarPropuesta, ETIQUETAS, type Cambio } from "@/lib/cotizador-rapido/propuesta";
import type { PropuestaIA } from "@/lib/cotizador-rapido/interpretar";
import { cn } from "@/lib/utils";
import { FaltasContext, OrigenesContext, pesos } from "./campos";
import { AvisosCharla, BandaCharla, LineaLectura, NuevosCharla, PropuestasIa, TiraCharla, type EstadoLectura } from "./de-la-charla";
import {
  ajustarAlTipo, alternarParaIa, horaCorta, leeSola, sumarCambios, mismasFotos, paraIaPorDefecto, sirveParaPdf, textoLectura, textoNuevos, textoTraido, type LecturaCharla,
} from "@/lib/cotizador-rapido/leer-charla";
import type { ModoLectura } from "@/lib/cotizador-rapido/charla";
import { EstadoCorto, PanelGuardar, PieGuardar, type AccionesPanel, type DatosPanel } from "./panel-guardar";
import { etiquetasVigentes, valorDe } from "@/lib/cotizador-rapido/origenes";
import {
  loteVigente, SeccionCliente, SeccionCondiciones, SeccionJornadas, SeccionObra, SeccionTextos, SeccionTipo, setTarifasPlantillas, type EstadoCatastro,
} from "./secciones";

// El cotizador rápido sobre una conversación del asistente (docs/asistente-comercial/cotizador-rapido.md).
//
// La pantalla trabaja con una copia del formulario: cada cambio se ve al instante (el motor corre
// en el navegador) y se guarda en el servidor a los 0,7 s, que lo vuelve a calcular y es el que
// manda. Si el chat cambia el borrador, la pantalla lo vuelve a leer cuando no hay nada sin guardar.

const hoy = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });

type Faltante = { texto: string; seccion: string };

/** El nombre de un dato que completó la IA, para el aviso y la lista de lo que falta. */
function etiquetaIa(clave: string): string {
  return (ETIQUETAS as Record<string, string>)[clave] ?? (clave.startsWith("fila:") ? "un renglón" : clave);
}

export function Editor({ id }: { id: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const contexto = useContextoCotizador();
  const tarifas = contexto.data?.tarifas ?? null;
  const chat = useChat(id);
  const detalle = useConversacion(id, { seguirTurno: !chat.respondiendo });
  const chatOcupado = chat.respondiendo || !!detalle.data?.conversacion.trabajando;
  // La charla de la que salió (rediseño de Comercial, etapa 1) y lo que se precargó de ella.
  const vinculo = detalle.data?.charla ?? null;
  const precarga = detalle.data?.precarga ?? null;
  const puedeChat = detalle.data?.conversacion.chat !== false;
  // Las fotos de la tira con tilde para la IA (decisión 19): hasta que se toque una, las de por
  // defecto (la fachada de Tomás primero, 6 como mucho).
  const [paraIaElegidas, setParaIa] = useState<string[] | null>(null);
  const paraIa = useMemo(() => paraIaElegidas ?? paraIaPorDefecto(precarga?.archivos ?? []), [paraIaElegidas, precarga?.archivos]);

  // ── El cajón «Preguntale al asistente» (etapa 5): la misma conversación del presupuesto ────
  // Trabaja sobre este presupuesto («armá un plan de pagos en 3 cuotas»). Va al costado sin tapar
  // el formulario; en el celular ocupa la pantalla. «Asistente» en el menú abre éste y no el
  // general mientras el presupuesto está a la vista.
  const [verChat, setVerChat] = useState(false);
  const compositorChat = useRef<CompositorApi>(null);
  const cajon = useCajonAsistente();
  const abrirChat = useCallback((texto?: string) => {
    setVerChat(true);
    if (texto) setTimeout(() => compositorChat.current?.poner(texto), 0);
  }, []);
  const { registrar } = cajon;
  useEffect(() => {
    if (!puedeChat) return;
    registrar(abrirChat);
    return () => registrar(null);
  }, [puedeChat, registrar, abrirChat]);

  const [servidor, setServidor] = useState<BorradorVista | null>(null);
  const [form, setForm] = useState<Formulario | null>(null);
  const formRef = useRef<Formulario | null>(null);
  const versionRef = useRef(0);
  const pendiente = useRef(false);
  const enCurso = useRef<Promise<void> | null>(null);
  const otraVez = useRef(false);
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [guardandoForm, setGuardandoForm] = useState(false);

  // El panel de guardar (etapa 2): en qué paso está, la acción de guardar en curso (para
  // «Reintentar») y el PDF final con el texto para mandarlo desde el WhatsApp propio.
  const [paso, setPaso] = useState<PasoPanel>({ paso: "listo" });
  const pasoRef = useRef<PasoPanel>(paso);
  const accionRef = useRef<AccionVista | null>(null);
  const [final, setFinal] = useState<{ pdf: PdfVista | null; whatsapp: string | null } | null>(null);
  // El borrador lo cambió otro (el chat, otra pestaña: 409 al guardar lo de la pantalla) mientras
  // se preparaba el guardado: lo que vio la persona arriba del botón ya no es lo que se guardaría.
  const cambioAjeno = useRef(false);
  const ponerPaso = useCallback((p: PasoPanel) => {
    pasoRef.current = p;
    setPaso(p);
  }, []);

  useEffect(() => {
    if (tarifas) setTarifasPlantillas(tarifas);
  }, [tarifas]);

  const adoptar = useCallback((b: BorradorVista, forzar = false) => {
    setServidor(b);
    versionRef.current = b.version;
    if (forzar || !pendiente.current) {
      const f = formularioDesdeBorrador(b.datos);
      formRef.current = f;
      setForm(f);
    }
    qc.setQueryData(["asistente-conversacion", id], (old: unknown) => (old && typeof old === "object" ? { ...(old as object), borrador: b } : old));
  }, [id, qc]);

  // El borrador de la conversación (al abrir, y cuando lo cambia el chat).
  const delServidor = detalle.data?.borrador ?? null;
  useEffect(() => {
    if (!delServidor) return;
    if (!servidor || delServidor.id !== servidor.id || delServidor.version > versionRef.current) {
      if (!pendiente.current || delServidor.id !== servidor?.id) {
        adoptar(delServidor, delServidor.id !== servidor?.id);
        // Lo cambió el chat u otra pestaña con un error a la vista: «Reintentar» no puede guardar
        // (y mandar) algo que la persona no vio. Vuelve a «Guardar y mandar» con lo nuevo arriba.
        if (servidor && pasoRef.current.paso === "error") {
          accionRef.current = null;
          ponerPaso({ paso: "listo" });
        }
      }
    }
  }, [delServidor, servidor, adoptar, ponerPaso]);

  const persistir = useCallback((): Promise<void> => {
    if (enCurso.current) {
      otraVez.current = true;
      return enCurso.current;
    }
    const correr = async () => {
      setGuardandoForm(true);
      do {
        otraVez.current = false;
        const f = formRef.current;
        if (!f) break;
        try {
          const r = await guardarFormulario(id, versionRef.current, f);
          versionRef.current = r.borrador.version;
          setServidor(r.borrador);
          qc.setQueryData(["asistente-conversacion", id], (old: unknown) => (old && typeof old === "object" ? { ...(old as object), borrador: r.borrador } : old));
        } catch (e) {
          if (e instanceof ErrorConBorrador && e.status === 409 && e.borrador) {
            pendiente.current = false;
            cambioAjeno.current = true;
            toast.warning(e.message);
            adoptar(e.borrador, true);
          } else {
            // Lo de la pantalla sigue sin guardar: queda pendiente, para que el borrador que llegue
            // del servidor (el chat, el catastro, un botón) no lo pise, y se reintenta con el próximo
            // cambio (JS, 19/11: un guardado rechazado y lo que siguió se perdió todo).
            toast.error(`No se guardó: ${e instanceof Error ? e.message : "falló la conexión"}. Lo cargado sigue en pantalla; no recargues la página.`, { id: "cotizador-guardado", duration: 15_000 });
          }
          setGuardandoForm(false);
          return;
        }
      } while (otraVez.current);
      pendiente.current = false;
      setGuardandoForm(false);
    };
    enCurso.current = correr().finally(() => {
      enCurso.current = null;
    });
    return enCurso.current;
  }, [id, qc, adoptar]);

  const cambiar = useCallback((fn: (f: Formulario) => Formulario) => {
    const actual = formRef.current;
    if (!actual) return;
    const nuevo = fn(actual);
    formRef.current = nuevo;
    setForm(nuevo);
    pendiente.current = true;
    // Lo guardado (o mandado) ya no es lo de la pantalla: el panel vuelve a «Guardar y mandar».
    if (vuelveAListo(pasoRef.current)) {
      accionRef.current = null;
      ponerPaso({ paso: "listo" });
    }
    if (enCurso.current) otraVez.current = true;
    if (reloj.current) clearTimeout(reloj.current);
    reloj.current = setTimeout(() => void persistir(), 700);
  }, [persistir, ponerPaso]);

  /** Antes de llamar al servidor por otra cosa: lo cargado tiene que estar guardado. */
  const alDia = useCallback(async () => {
    if (reloj.current) clearTimeout(reloj.current);
    if (pendiente.current || enCurso.current) await persistir();
    if (enCurso.current) await enCurso.current;
  }, [persistir]);

  // Guardar al salir de la pestaña, y avisar si queda algo sin guardar (recargar lo perdería).
  useEffect(() => {
    const salir = () => { if (pendiente.current) void persistir(); };
    const avisar = (e: BeforeUnloadEvent) => {
      if (!pendiente.current) return;
      void persistir();
      e.preventDefault();
    };
    window.addEventListener("pagehide", salir);
    window.addEventListener("beforeunload", avisar);
    return () => {
      window.removeEventListener("pagehide", salir);
      window.removeEventListener("beforeunload", avisar);
    };
  }, [persistir]);

  /** Respuesta de una herramienta: el borrador nuevo (sin pisar lo que se esté escribiendo). */
  const tomarBorrador = useCallback((b: BorradorVista) => {
    if (b.id !== servidor?.id) return adoptar(b, true);
    setServidor(b);
    versionRef.current = b.version;
    if (!pendiente.current) {
      const f = formularioDesdeBorrador(b.datos);
      formRef.current = f;
      setForm(f);
    }
  }, [servidor?.id, adoptar]);

  // ── La vista previa: el motor en el navegador, con lo que hay en pantalla ─────────────
  const vista = useMemo<{ b: BorradorVista; r: ResultadoBorrador | null } | null>(() => {
    if (!servidor || !form) return null;
    if (!tarifas || servidor.datos.calculos.alquiler) return { b: servidor, r: servidor.resultado };
    const datos = aplicarFormulario(servidor.datos, form, { tarifas });
    const r = recalcular(datos, { tarifas, lista: null, hoy: hoy() });
    return { b: { ...servidor, datos, resultado: r }, r };
  }, [servidor, form, tarifas]);

  // Lo que leyó la IA de la charla (etapa 6; más abajo, «La IA lee la charla sola al abrir»).
  const [lectura, setLectura] = useState<EstadoLectura>({ estado: "nada" });
  const leyoLaCharla = lectura.estado !== "nada" || !!precarga?.ia;

  const faltantes: Faltante[] = useMemo(() => {
    const out: Faltante[] = (vista?.r?.faltantes ?? []).map((x) => ({ texto: x.texto.replace(/\s*\((verificar_frente_lote|usar_foto_como_render)[^)]*\)/g, "").replace(/con usar_foto_como_render/g, "con «Subir foto»"), seccion: `s-${seccionDeFaltante(x)}` }));
    // La fecha y la duración van sólo a la oportunidad del CRM: no frenan el guardado (09/12).
    const deducidos = Object.entries(form?.ia ?? {}).filter(([k, v]) => v.deducido && k !== "fechaNecesidad" && k !== "duracion").map(([k]) => etiquetaIa(k));
    // Lleva al aviso de arriba, que tiene cada dato con su ✓ y «Confirmar todo» (JS, 12/11: antes
    // llevaba a la sección del tipo, y un dato deducido de otra sección no tenía botón).
    if (deducidos.length) out.unshift({ texto: `${leyoLaCharla ? "Aceptá lo que propuso la IA" : "Confirmá lo que dedujo la IA"}: ${deducidos.join(", ")}`, seccion: "ia-confirmar" });
    return out;
  }, [vista, form?.ia, leyoLaCharla]);
  const seccionesConFalta = new Set(faltantes.map((x) => x.seccion));
  // Lo que falta, por sección, para pintarla en rojo (Seccion lo lee de FaltasContext). El render
  // está en la sección de las jornadas.
  const faltasPorSeccion = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const x of faltantes) {
      const id = x.seccion === "s-render" ? "s-jornadas" : x.seccion;
      m.set(id, [...(m.get(id) ?? []), x.texto]);
    }
    return m;
  }, [faltantes]);

  // ── Catastro y conflicto de canal, al salir de la dirección ────────────────────────────
  const [catastro, setCatastro] = useState<EstadoCatastro>({ estado: "nada" });
  const ultimaDir = useRef<string | null>(null);
  // Mientras dura todo (guardar lo pendiente, el catastro y el conflicto de canal): la pantalla
  // lo muestra desde el primer toque (JS, 12/11: «el botón queda como si nada»).
  const [verificando, setVerificando] = useState(false);
  const verificarDireccion = useCallback(async (forzar = false) => {
    const f = formRef.current;
    const dir = f?.obra.direccion.trim();
    if (!f || !dir) return;
    if (!forzar && ultimaDir.current === dir) return;
    ultimaDir.current = dir;
    setVerificando(true);
    try {
      await verificarAhora(f, dir);
    } finally {
      setVerificando(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, servidor, alDia, tomarBorrador, cambiar]);
  const verificarAhora = async (f: Formulario, dir: string) => {
    await alDia();
    if (f.obra.enCaba !== false && !loteVigente(servidor, dir)) {
      setCatastro({ estado: "cargando" });
      try {
        const r = await llamarHerramienta(id, "verificar_frente_lote", { direccion: dir });
        tomarBorrador(r.borrador);
        const c = r.contenido as { estado?: string; direccion?: string; vecinas?: Vecina[]; motivo?: string } | string;
        if (typeof c === "object" && c?.estado === "puerta_no_oficial") setCatastro({ estado: "vecinas", direccion: c.direccion ?? dir, vecinas: c.vecinas ?? [] });
        else if (typeof c === "object" && c?.estado === "fuera_de_caba") {
          setCatastro({ estado: "nada" });
          cambiar((x) => ({ ...x, obra: { ...x.obra, enCaba: false } }));
        } else if (r.esError) setCatastro({ estado: "error", mensaje: typeof c === "string" ? c : c?.motivo ?? "No se pudo verificar el frente." });
        else {
          setCatastro({ estado: "nada" });
          if (formRef.current?.obra.enCaba === null) cambiar((x) => ({ ...x, obra: { ...x.obra, enCaba: true } }));
        }
      } catch (e) {
        setCatastro({ estado: "error", mensaje: e instanceof Error ? e.message : "El catastro no respondió." });
      }
    }
    try {
      const r = await llamarHerramienta(id, "verificar_conflicto_canal", { direccion: formRef.current?.obra.direccion.trim() || dir });
      tomarBorrador(r.borrador);
    } catch {
      // Queda el faltante «revisar si otro vendedor…»: se reintenta al guardar.
    }
  };

  const elegirVecina = async (smp: string) => {
    setCatastro({ estado: "cargando" });
    await alDia();
    try {
      const r = await llamarHerramienta(id, "verificar_frente_lote", { smp });
      tomarBorrador(r.borrador);
      setCatastro(r.esError ? { estado: "error", mensaje: String(r.contenido) } : { estado: "nada" });
    } catch (e) {
      setCatastro({ estado: "error", mensaje: e instanceof Error ? e.message : "No se pudo." });
    }
  };
  const declararFrente = async (metros: number, origen: string) => {
    await alDia();
    try {
      const r = await llamarHerramienta(id, "verificar_frente_lote", { frenteConfirmado: metros, origen });
      tomarBorrador(r.borrador);
      if (r.esError) toast.error(String(r.contenido));
      else setCatastro({ estado: "nada" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo.");
    }
  };

  const buscarClientes = useCallback(async (texto: string) => {
    const r = await llamarHerramienta(id, "buscar_clientes", { texto });
    return (Array.isArray(r.contenido) ? r.contenido : []) as ClienteResumen[];
  }, [id]);

  // ── Pegar e interpretar ────────────────────────────────────────────────────────────────
  const [pegado, setPegado] = useState("");
  const [adjuntos, setAdjuntos] = useState<Adjunto[]>([]);
  const [leyendo, setLeyendo] = useState(false);
  const [cambiosIa, setCambiosIa] = useState<Cambio[] | null>(null);
  const [subiendo, setSubiendo] = useState(false);

  /**
   * Lo que leyó la IA. `escrito`: el texto de la caja «Pegá, adjuntá o pedí un cambio» (sin él,
   * la propuesta que se leyó en la entrada de Presupuestos). Lo que es un dato llena los campos;
   * lo que no entra en ningún campo (una tribuna, un plan de cuotas) va escrito al cajón del
   * asistente, que no lo manda solo (caja.ts).
   */
  const usarPropuesta = useCallback((p: PropuestaIA, escrito?: string) => {
    const f = formRef.current;
    if (!f) return;
    const r = aplicarPropuesta(f, p, Date.now().toString(36));
    if (r.completados) cambiar(() => r.formulario);
    if (r.cambios.length) setCambiosIa(r.cambios);
    if (r.completados) toast.success(`La IA completó ${r.completados} dato${r.completados === 1 ? "" : "s"}.`);
    const destino = destinoDeLaCaja(
      { completados: r.completados, cambios: r.cambios.length, s0: !!p.s0, nota: p.nota },
      { texto: escrito ?? "", puedeChat: puedeChat && escrito !== undefined },
    );
    if (destino.a === "asistente") {
      abrirChat(destino.texto);
      toast.info(destino.aviso, { duration: 8000 });
    } else if (destino.aviso) toast.info(destino.aviso);
    // Con la dirección nueva, al catastro.
    if (r.formulario.obra.direccion && r.formulario.obra.direccion !== f.obra.direccion) setTimeout(() => void verificarDireccion(true), 50);
    if (p.s0) void abrirS0(p.s0, "editar");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cambiar, verificarDireccion, puedeChat, abrirChat]);

  // La propuesta que se leyó en la pantalla de inicio, una vez.
  const propuestaInicial = useRef(false);
  useEffect(() => {
    if (!form || propuestaInicial.current) return;
    propuestaInicial.current = true;
    const p = tomarPropuesta(id);
    if (p) usarPropuesta(p);
  }, [form, id, usarPropuesta]);

  const adjuntar = async (archivos: File[]) => {
    if (!archivos.length) return;
    setSubiendo(true);
    try {
      const subidos = await Promise.all(archivos.slice(0, 6).map((a) => subirAdjunto(id, a)));
      setAdjuntos((xs) => [...xs, ...subidos].slice(0, 6));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo subir");
    } finally {
      setSubiendo(false);
    }
  };

  const leer = async () => {
    if (!pegado.trim() && !adjuntos.length) return;
    setLeyendo(true);
    try {
      const todos = adjuntos.map(({ path, tipo, nombre }) => ({ path, tipo, nombre })).slice(0, 6);
      const escrito = pegado;
      const r = await interpretar(id, pegado, todos);
      if (r.recortado) toast.info(avisoRecorte(r.original), { duration: 10_000 });
      setPegado("");
      setAdjuntos([]);
      usarPropuesta(r.propuesta, escrito);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo leer");
    } finally {
      setLeyendo(false);
    }
  };

  // ── La IA lee la charla sola al abrir (etapa 6, decisión 14 de JS) ──────────────────────
  // Sólo propone, nunca pisa: lo vacío se llena marcado «IA» para aceptar con un clic (✓) y lo
  // que choca con lo que juntó Tomás va a «La IA propone cambiar», de a uno. Una vez por
  // presupuesto: lo leído queda guardado y al recargar vuelve lo que falta resolver.
  const [propuestasIa, setPropuestasIa] = useState<Cambio[]>([]);
  /** Las fotos que leyó la última vez: si el tilde cambia, «Leer con estas fotos». */
  const [leidas, setLeidas] = useState<string[] | null>(null);
  const resueltos = useRef<Set<string>>(new Set());

  const tomarLectura = useCallback((prop: PropuestaIA, l: LecturaCharla, o: { modo: ModoLectura; archivos: number; ya: boolean }) => {
    const f = formRef.current;
    if (!f) return;
    for (const k of l.resueltos) resueltos.current.add(k);
    // Al recargar (ya leída) y con «Traer lo nuevo», todo es propuesta: lo vacío también.
    const soloCambios = o.ya || o.modo === "traer";
    const p = ajustarAlTipo(prop, f.tipo);
    // El alcance y el «para qué» que precargó la charla, mientras nadie los toque: los reemplaza
    // la redacción de la IA (JS, 15/12: «el alcance que pone la IA en una primera instancia es muy básico»).
    const reemplazables = new Set((precarga?.origenes ?? [])
      .filter((o) => (o.clave === "trabajo" || o.clave === "finalidad") && o.origen === "charla" && valorDe(f, o.clave) === o.valor)
      .map((o) => o.clave as "trabajo" | "finalidad"));
    const r = aplicarPropuesta(f, p, `charla-${Date.now().toString(36)}`, { paraAceptar: true, filasComoCambio: true, soloCambios, resueltos: resueltos.current, reemplazables });
    if (r.completados) cambiar(() => r.formulario);
    if (r.llenados.length) {
      for (const k of r.llenados) resueltos.current.add(k);
      void resolverPropuestasIa(id, r.llenados);
    }
    setPropuestasIa((xs) => sumarCambios(xs, r.cambios));
    const texto = o.modo === "traer" ? textoTraido(r.cambios.length)
      : o.ya ? `La IA leyó la charla${l.archivos ? ` y ${l.archivos} foto${l.archivos === 1 ? "" : "s"}` : ""} el ${horaCorta(l.at)}: lo que propuso está marcado «IA». No pisó nada de lo que juntó Tomás.`
      : textoLectura({ archivos: o.archivos, completados: r.completados, cambios: r.cambios.length });
    setLectura({ estado: "listo", texto, nota: p.nota });
    if (r.formulario.obra.direccion && r.formulario.obra.direccion !== f.obra.direccion) setTimeout(() => void verificarDireccion(true), 50);
  }, [cambiar, id, verificarDireccion, precarga]);

  const correrLectura = useCallback(async (modo: ModoLectura, paths: string[]) => {
    setLectura({ estado: "leyendo", archivos: modo === "traer" ? 0 : paths.length, que: modo });
    try {
      // Lo cargado, guardado: la IA lo ve como «lo que ya está» y no lo repite.
      await alDia();
      const r = await leerCharla(id, modo, modo === "traer" ? [] : paths);
      if (modo !== "traer") setLeidas(paths);
      tomarLectura(r.propuesta, r.lectura, { modo, archivos: r.archivos, ya: r.ya });
      // Las fotos nuevas que trajo aparecen en la tira (con su link).
      if (r.copiados) void qc.invalidateQueries({ queryKey: ["asistente-conversacion", id] });
      void qc.invalidateQueries({ queryKey: ["cotizador-charla-nuevos", id] });
    } catch (e) {
      setLectura({ estado: "error", mensaje: e instanceof Error ? e.message : "falló la conexión." });
    }
  }, [alDia, id, qc, tomarLectura]);

  const lecturaIniciada = useRef(false);
  useEffect(() => {
    if (!form || !servidor || !precarga || lecturaIniciada.current) return;
    const porDefecto = paraIaPorDefecto(precarga.archivos);
    // Lo ya leído vuelve siempre (también si se leyó con «Leer la charla» en un S0 o un alquiler
    // simple); sola, la primera vez, lee sólo desde la ficha o la tarjeta.
    if (precarga.ia) {
      lecturaIniciada.current = true;
      setLeidas(porDefecto);
      tomarLectura(precarga.ia.propuesta, precarga.ia, { modo: "inicial", archivos: precarga.ia.archivos, ya: true });
    } else if (leeSola(precarga)) {
      lecturaIniciada.current = true;
      void correrLectura("inicial", porDefecto);
    }
  }, [form, servidor, precarga, tomarLectura, correrLectura]);

  /** Aplicar o descartar lo que propuso la IA: queda resuelto (no vuelve a aparecer). */
  const resolverIa = (cs: readonly Cambio[], aplicar: boolean) => {
    const antes = formRef.current?.obra.direccion;
    if (aplicar) cambiar((f) => cs.reduce((x, c) => c.aplicar(x), f));
    // Con la dirección nueva, al catastro (como lo pegado).
    if (aplicar && formRef.current?.obra.direccion && formRef.current.obra.direccion !== antes) setTimeout(() => void verificarDireccion(true), 50);
    const claves = cs.map((c) => c.clave);
    for (const k of claves) resueltos.current.add(k);
    setPropuestasIa((xs) => xs.filter((x) => !claves.includes(x.clave)));
    void resolverPropuestasIa(id, claves);
  };

  // «Traer lo nuevo»: lo que el cliente dijo después de la lectura.
  const lecturaLista = lectura.estado === "listo";
  const nuevos = useNuevosDeCharla(id, !!precarga && lecturaLista);
  const avisoNuevos = nuevos.data && vinculo ? textoNuevos(nuevos.data, vinculo.nombre) : null;

  // ── Abrir un S0 ────────────────────────────────────────────────────────────────────────
  const [ventaVieja, setVentaVieja] = useState<{ venta: string; lineas: { descripcion: string; subtotal?: number }[] } | null>(null);
  const abrirS0 = async (venta: string, modo: "editar" | "reemitir") => {
    await alDia();
    try {
      const r = await llamarHerramienta(id, modo === "editar" ? "editar_presupuesto" : "nuevo_borrador", modo === "editar" ? { venta } : { desdeVenta: venta });
      if (r.esError) return void toast.error(typeof r.contenido === "string" ? r.contenido : "No se pudo abrir.");
      adoptar(r.borrador, true);
      const c = r.contenido as { ventaVieja?: { venta: string; lineas: { descripcion: string; subtotal?: number }[] } };
      setVentaVieja(modo === "reemitir" && c.ventaVieja ? c.ventaVieja : null);
      void qc.invalidateQueries({ queryKey: ["asistente-conversacion", id] });
      toast.success(modo === "editar" ? `Abrí ${venta}: al guardar se actualiza la misma orden.` : `Re-emisión de ${venta}: al guardar se cancela la vieja.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo abrir.");
    }
  };

  // «Editar el S0» desde la charla: el presupuesto se abre en Odoo apenas carga, una vez.
  const s0Abierto = useRef(false);
  useEffect(() => {
    if (!form || !servidor || s0Abierto.current || precarga?.desde !== "s0" || !precarga.s0) return;
    s0Abierto.current = true;
    if (servidor.odooVentaNombre !== precarga.s0) void abrirS0(precarga.s0, "editar");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, servidor, precarga]);

  // ── Render propio ──────────────────────────────────────────────────────────────────────
  // Varias (JS, 19/11): cada foto subida o pegada se suma al final de las elegidas.
  const [vistasPropias, setVistasPropias] = useState<Record<string, string>>({});
  const [subiendoRender, setSubiendoRender] = useState(0);
  const subirRender = async (archivo: File) => {
    setSubiendoRender((n) => n + 1);
    try {
      const a = await subirAdjunto(id, archivo);
      if (a.vista) setVistasPropias((v) => ({ ...v, [a.path]: a.vista! }));
      cambiar((x) => ({ ...x, render: agregarRender(x.render, { renderId: null, path: a.path }) }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo subir");
    } finally {
      setSubiendoRender((n) => n - 1);
    }
  };

  // ── PDF y guardar en Odoo ──────────────────────────────────────────────────────────────
  const [pdf, setPdf] = useState<PdfVista | null>(null);
  const [haciendoPdf, setHaciendoPdf] = useState(false);
  const vistaPrevia = async () => {
    setHaciendoPdf(true);
    await alDia();
    try {
      const r = await llamarHerramienta(id, "generar_pdf");
      const e = r.eventos.find((x) => x.t === "pdf");
      if (e && e.t === "pdf") setPdf(e.pdf);
      else toast.error(typeof r.contenido === "string" ? r.contenido : "No se pudo generar el PDF.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo generar el PDF.");
    } finally {
      setHaciendoPdf(false);
    }
  };

  const [intento, setIntento] = useState(false);
  const irA = (seccion: string) => document.getElementById(seccion)?.scrollIntoView({ behavior: "smooth", block: "start" });

  // «Guardar y mandar con Tomás» en un clic (etapa 2, decisión 15): sin «Lo guardo en Odoo?» ni
  // «Quedó como S0…» encima. La acción de guardar se propone y se confirma en el mismo clic (la
  // persona que toca el botón es el OK), y cada paso se ve en el panel Resumen.
  const guardarEnOdoo = async (mandar: boolean, modo: "proponer" | "confirmar" | "reintentar" = "proponer") => {
    if (panelOcupado(pasoRef.current)) return;
    if (faltantes.length) {
      setIntento(true);
      irA(faltantes[0].seccion);
      return void toast.warning(`Falta: ${faltantes[0].texto}`);
    }
    ponerPaso({ paso: "guardando", mandar });
    cambioAjeno.current = false;
    try {
      await alDia();
      if (cambioAjeno.current) {
        // Lo de la pantalla se reemplazó por la versión del servidor: que lo vea antes de guardar.
        accionRef.current = null;
        ponerPaso({ paso: "listo" });
        return void toast.warning("El presupuesto cambió mientras guardabas (el asistente u otra pestaña). Revisá lo que va a crearse y volvé a tocar.", { duration: 10_000 });
      }
      if (pendiente.current) {
        return ponerPaso({ paso: "error", mandar, mensaje: "No se guardó en Odoo", detalle: "Lo último que cargaste todavía no se guardó acá (falló la conexión). Reintentá: no se perdió nada." });
      }
      let accion = accionRef.current;
      if (modo === "proponer" || !accion) {
        // El conflicto de canal se revisa siempre; si no se pudo al salir de la dirección, ahora.
        if (!servidor?.datos.conflictoCanal.revisado && formRef.current?.obra.direccion) {
          const c = await llamarHerramienta(id, "verificar_conflicto_canal", { direccion: formRef.current.obra.direccion });
          tomarBorrador(c.borrador);
        }
        const r = await llamarHerramienta(id, "guardar_presupuesto_odoo");
        tomarBorrador(r.borrador);
        const e = r.eventos.find((x) => x.t === "accion");
        if (r.esError || !e || e.t !== "accion") {
          const c = r.contenido as { faltan?: string[] } | string;
          const motivo = typeof c === "string" ? c : c?.faltan?.join(" · ") ?? "No se pudo preparar el guardado.";
          return ponerPaso({ paso: "error", mandar, ...errorDeGuardado({ mensaje: motivo }) });
        }
        accion = e.accion;
        accionRef.current = accion;
      }
      const r = await decidirAccion(accion.id, modo === "reintentar" ? "reintentar" : "confirmar");
      accionRef.current = r.accion;
      if (r.borrador) adoptar(r.borrador, true);
      if (!r.ok) {
        return ponerPaso({ paso: "error", mandar, ...errorDeGuardado({ mensaje: r.motivo ?? r.accion.error ?? "No se pudo guardar en Odoo.", estadoAccion: r.accion.estado }) });
      }
      accionRef.current = null;
      setFinal({ pdf: r.pdf, whatsapp: r.whatsapp });
      void qc.invalidateQueries({ queryKey: ["asistente-conversaciones"] });
      void qc.invalidateQueries({ queryKey: ["presupuestos"] });
      const numero = r.borrador?.odooVentaNombre ?? null;
      if (!mandar) return ponerPaso({ paso: "guardado", numero });
      await mandarAhora(numero);
    } catch (e) {
      ponerPaso({ paso: "error", mandar, ...errorDeGuardado({ mensaje: e instanceof Error ? e.message : "No se pudo guardar en Odoo." }) });
    }
  };

  /** «Mandar con Tomás»: la propuesta ya guardada (con su PDF en la orden), por WhatsApp. */
  const mandarAhora = async (numero: string | null) => {
    ponerPaso({ paso: "mandando", numero });
    try {
      const r = await mandarConTomas(id);
      if (r.ok) {
        void qc.invalidateQueries({ queryKey: ["asistente-conversacion", id] });
        void qc.invalidateQueries({ queryKey: ["presupuestos"] });
        ponerPaso({ paso: "enviado", numero, detalle: [r.etapa, r.extra].filter(Boolean).join(" ") || null, charlaId: r.conversacionId ?? null });
      } else {
        ponerPaso({ paso: "no_salio", numero, mensaje: r.texto });
      }
    } catch (e) {
      ponerPaso({ paso: "no_salio", numero, mensaje: e instanceof Error ? e.message : "No se pudo mandar por WhatsApp." });
    }
  };

  const reintentar = () => {
    const p = pasoRef.current;
    if (p.paso !== "error") return;
    const como = comoReintentar(accionRef.current);
    void guardarEnOdoo(p.mandar, como === "de_nuevo" ? "proponer" : como);
  };

  const [verResumen, setVerResumen] = useState(false);

  if (detalle.error) {
    return <p className="p-6 text-destructive">{detalle.error instanceof Error ? detalle.error.message : "No se pudo abrir el presupuesto."}</p>;
  }
  if (!form || !servidor || !tarifas || !vista) {
    return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  }

  const r = vista.r;
  const titulo = [form.cliente.razonSocial, form.obra.direccion].filter(Boolean).join(" · ") || "Presupuesto nuevo";
  const iaLlenos = Object.keys(form.ia).length;
  const deducidosIa = Object.entries(form.ia).filter(([, v]) => v.deducido);
  const deducidos = deducidosIa.length;
  /** Saca la marca «deducido» de un dato, o de todos (null). Lo que dedujo la IA se confirma acá. */
  const confirmarDeducidos = (clave: string | null) =>
    cambiar((x) => ({ ...x, ia: Object.fromEntries(Object.entries(x.ia).map(([k, v]) => [k, clave === null || k === clave ? { ...v, deducido: false } : v])) }));
  const bloqueado = chatOcupado;
  const origenes = precarga ? etiquetasVigentes(form, precarga.origenes) : new Map();
  // La foto de la fachada que marcó Tomás se ofrece para el PDF (decisión 19), como opción.
  const fachadaParaPdf = (precarga?.archivos ?? []).filter((a) => a.fachada && a.url && sirveParaPdf(a.mime)).map((a) => ({ path: a.path, nombre: "Foto de la fachada (de la charla)", url: a.url! }));
  // Las fotos de la charla elegidas para el PDF se ven en la sección del render como las subidas.
  const vistasConCharla = precarga?.archivos.length
    ? { ...Object.fromEntries(precarga.archivos.filter((a) => a.url).map((a) => [a.path, a.url!])), ...vistasPropias }
    : vistasPropias;

  // El panel de guardar y mandar: lo que se va a crear, a quién sale y el paso en que está.
  const cliente = vista.b.datos.cliente;
  const botones = textosBotones({ odooVentaNombre: servidor.odooVentaNombre, faltan: faltantes.length });
  const congelado = bloqueado || panelOcupado(paso);
  const paraResumen = {
    odooVentaNombre: servidor.odooVentaNombre, odooVentaId: servidor.odooVentaId, origenVentaId: servidor.origenVentaId,
    cliente: { razonSocial: cliente.razonSocial, esNuevo: cliente.esNuevo, partnerId: cliente.partnerId },
    renglones: r?.lineas.filter((l) => l.seccion === "base").length ?? 0, neto: r?.totales.subtotal ?? 0,
  };
  const seCreaCorto = loQueSeCreaCorto(paraResumen);
  const datosPanel: DatosPanel = {
    paso,
    seCrea: loQueSeCrea(paraResumen),
    destino: aQuienSale({ charla: vinculo, contacto: cliente.contacto, celular: cliente.celular }),
    nombre: nombreCorto({ charla: vinculo, contacto: cliente.contacto }),
    principal: botones.principal, secundario: botones.secundario, faltan: faltantes.length,
    total: `${pesos(r?.totales.subtotal ?? 0)} + IVA`,
    odooUrl: servidor.odooVentaUrl, final, telefono: cliente.celular, contacto: cliente.contacto,
    bloqueado,
  };
  const accionesPanel: AccionesPanel = {
    onGuardar: (mandar) => void guardarEnOdoo(mandar),
    onMandar: () => {
      if (panelOcupado(pasoRef.current)) return;
      const p = pasoRef.current;
      void mandarAhora(p.paso === "guardado" || p.paso === "no_salio" ? p.numero : servidor.odooVentaNombre);
    },
    onReintentar: reintentar,
    onCharla: (c) => router.push(`/comercial/clientes?c=${c}`),
    onOtro: () => router.push("/comercial/presupuestos"),
    onFaltan: () => void guardarEnOdoo(true),
  };

  const resumen = (
    <Resumen r={r} faltantes={faltantes} intento={intento} onIr={(s) => { setVerResumen(false); irA(s); }}
      panel={<PanelGuardar d={datosPanel} a={accionesPanel} />} onPdf={vistaPrevia} haciendoPdf={haciendoPdf} pdf={pdf} />
  );

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-4 pb-28 xl:pb-6">
      <header className="flex flex-wrap items-center gap-2">
        {vinculo ? (
          <BandaCharla charla={vinculo} onVolver={async () => { await alDia(); router.push(`/comercial/clientes?c=${vinculo.id}`); }} />
        ) : (
          <Button variant="ghost" size="icon" className="size-11" onClick={async () => { await alDia(); router.push("/comercial/presupuestos"); }} aria-label="Volver a Presupuestos">
            <ArrowLeft />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold">{titulo}</h1>
          <p className="truncate text-[13px] text-muted-foreground">
            {servidor.odooVentaNombre ? `Editando ${servidor.odooVentaNombre} en Odoo` : "Borrador sin guardar en Odoo"}
            {guardandoForm ? " · guardando…" : ""}
          </p>
        </div>
        {servidor.odooVentaUrl && (
          <a href={servidor.odooVentaUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 px-2 text-[14px] text-primary hover:underline">Ver en Odoo <ExternalLink className="size-3.5" /></a>
        )}
        {servidor.odooVentaNombre && paso.paso === "listo" && (
          <Button variant="outline" className="h-11 gap-2" onClick={accionesPanel.onMandar} disabled={congelado}
            title={`Manda ${servidor.odooVentaNombre} como está guardada en Odoo. Si cambiaste algo, usá «Guardar y mandar con Tomás».`}>
            <MessageCircle className="size-4" /> Mandar con Tomás
          </Button>
        )}
        {puedeChat && (
          <Button variant={verChat ? "default" : "outline"} className="h-11 gap-2" onClick={() => (verChat ? setVerChat(false) : abrirChat())} title="Preguntale al asistente: trabaja sobre este presupuesto">
            <Bot className="size-4" /> <span className="hidden sm:inline">Preguntale al asistente</span><span className="sm:hidden">Asistente</span>
          </Button>
        )}
      </header>

      {bloqueado && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-[14px]">
          <Loader2 className="size-4 animate-spin text-primary" /> El asistente está trabajando en este presupuesto: el formulario se actualiza cuando termine.
        </div>
      )}
      {!bloqueado && congelado && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-[14px]">
          <Loader2 className="size-4 animate-spin text-muted-foreground" /> {paso.paso === "mandando" ? "Mandando con Tomás…" : "Guardando en Odoo…"} El formulario se puede tocar cuando termine.
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
        <div className={cn("flex min-w-0 flex-col gap-4", congelado && "pointer-events-none opacity-60")}>
          {precarga && <AvisosCharla precarga={precarga} f={form} cambiar={cambiar} />}
          {avisoNuevos && lecturaLista && <NuevosCharla texto={avisoNuevos} onTraer={() => void correrLectura("traer", [])} trayendo={false} />}
          <LineaLectura lectura={lectura} ocupado={lectura.estado === "leyendo"} cambiaronFotos={!!leidas && !mismasFotos(leidas, paraIa)}
            puedeLeer={!!precarga && !leeSola(precarga)} fotos={paraIa.length} onDeNuevo={() => { lecturaIniciada.current = true; void correrLectura("de_nuevo", paraIa); }} />
          <PropuestasIa cambios={propuestasIa} onAplicar={(c) => resolverIa([c], true)} onDescartar={(c) => resolverIa([c], false)} onTodo={() => resolverIa(propuestasIa, true)} />

          {/* La única caja de IA del presupuesto (etapa 5): un dato o una corrección llena los
              campos; lo que es más que un dato va escrito al cajón del asistente (caja.ts). */}
          <section className="rounded-xl border border-border bg-card p-4">
            <label htmlFor="pegar" className="mb-2 flex items-center gap-2 text-[15px] font-semibold"><Sparkles className="size-4 text-primary" /> Pegá, adjuntá o pedí un cambio</label>
            <textarea id="pegar" value={pegado} onChange={(e) => setPegado(e.target.value)}
              onPaste={(e) => { const fs = Array.from(e.clipboardData.files ?? []); if (fs.length) { e.preventDefault(); void adjuntar(fs); } }}
              placeholder="El formulario de alta, el WhatsApp del cliente, tu lista de precios, o «finalmente quiere sólo 20 m y sin técnico»…"
              className="min-h-20 w-full resize-y rounded-lg border border-input bg-background p-3 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            {adjuntos.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {adjuntos.map((a, i) => (
                  <span key={a.path} className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[13px]">
                    {a.nombre}
                    <button type="button" aria-label="Quitar adjunto" onClick={() => setAdjuntos((xs) => xs.filter((_, j) => j !== i))}><X className="size-3.5" /></button>
                  </span>
                ))}
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-[14px] hover:bg-muted">
                {subiendo ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />} Adjuntar
                <input type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { void adjuntar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
              </label>
              <Button className="h-11 bg-hd-boton px-5 text-white hover:bg-hd-boton-hover" disabled={leyendo || subiendo || (!pegado.trim() && !adjuntos.length)} onClick={leer}>
                {leyendo ? <><Loader2 className="animate-spin" /> Leyendo…</> : "Completar"}
              </Button>
            </div>
          </section>

          {cambiosIa && cambiosIa.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-primary bg-card">
              <div className="border-b border-border bg-muted/40 px-4 py-2.5 text-[14px] font-semibold">Lo que pegaste cambia esto</div>
              <div className="flex flex-col gap-1 p-4">
                {cambiosIa.map((c, i) => (
                  <div key={i} className="flex flex-wrap justify-between gap-2 border-b border-border py-1.5 text-[14px] last:border-0">
                    <span>{c.campo}</span>
                    <span className="font-mono"><span className="text-muted-foreground line-through">{c.de}</span> → <span className="font-semibold text-primary">{c.a}</span></span>
                  </div>
                ))}
                <div className="mt-2 flex justify-end gap-2">
                  <Button variant="outline" className="h-11" onClick={() => setCambiosIa(null)}>Descartar</Button>
                  <Button className="h-11 bg-hd-boton text-white hover:bg-hd-boton-hover" onClick={() => { const cs = cambiosIa; setCambiosIa(null); cambiar((f) => cs.reduce((x, c) => c.aplicar(x), f)); }}>Aplicar</Button>
                </div>
              </div>
            </section>
          )}

          {iaLlenos > 0 && (
            <div id="ia-confirmar" className={cn("flex scroll-mt-4 flex-col gap-2 rounded-lg border px-3.5 py-2.5 text-[14px]", deducidos > 0 ? "border-amber-500/60 bg-amber-500/5" : "border-border bg-primary/5")}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <b>La IA completó {iaLlenos} dato{iaLlenos === 1 ? "" : "s"}</b>
                {deducidos > 0 && <span className="text-amber-700 dark:text-amber-300">· {deducidos} para confirmar</span>}
                <span className="text-muted-foreground">· pasá el mouse por la marca <span className="rounded-full bg-primary/10 px-1.5 text-[11px] font-semibold text-primary">IA</span> para ver de dónde salió</span>
              </div>
              {deducidos > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {deducidosIa.map(([k, v]) => (
                    <button key={k} type="button" title={`De: «${v.cita}». Tocá para confirmarlo.`} onClick={() => confirmarDeducidos(k)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-amber-500/60 px-3 text-[13px] font-medium text-amber-800 hover:bg-amber-500/10 dark:text-amber-200">
                      <Check className="size-3.5" /> {etiquetaIa(k)}
                    </button>
                  ))}
                  <Button className="h-9 bg-hd-boton text-white hover:bg-hd-boton-hover" onClick={() => confirmarDeducidos(null)}>
                    <Check /> Confirmar todo
                  </Button>
                </div>
              )}
            </div>
          )}

          {ventaVieja && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-[14px]">
              <p className="mb-1 font-semibold">Re-emisión de {ventaVieja.venta}: así estaba (cotizalo de nuevo a valor de hoy)</p>
              {ventaVieja.lineas.slice(0, 12).map((l, i) => <p key={i} className="text-muted-foreground">· {l.descripcion}{l.subtotal ? ` — ${pesos(l.subtotal)}` : ""}</p>)}
            </div>
          )}

          <OrigenesContext.Provider value={origenes}>
          <FaltasContext.Provider value={faltasPorSeccion}>
          <SeccionCliente f={form} cambiar={cambiar} buscar={buscarClientes} alerta={intento && seccionesConFalta.has("s-cliente")} />
          <SeccionObra f={form} cambiar={cambiar} borrador={vista.b} catastro={catastro} verificando={verificando} alerta={intento && seccionesConFalta.has("s-obra")}
            onDireccion={() => void verificarDireccion(true)} onVecina={elegirVecina} onFrente={declararFrente} />
          <SeccionTipo f={form} cambiar={cambiar} tarifas={tarifas} borrador={vista.b} alerta={intento && seccionesConFalta.has("s-tipo")}
            onMejorarAlcance={async (texto) => { await alDia(); return (await mejorarAlcance(id, texto)).texto; }} />
          {precarga && (
            <TiraCharla precarga={precarga} f={form} cambiar={cambiar} paraIa={paraIa}
              onIa={(path, si) => setParaIa(alternarParaIa(paraIa, path, si))} />
          )}
          <SeccionJornadas f={form} cambiar={cambiar} renders={contexto.data?.renders ?? []} alertaJornadas={intento && seccionesConFalta.has("s-jornadas")}
            alertaRender={intento && seccionesConFalta.has("s-render")} onSubir={subirRender} subiendo={subiendoRender > 0} vistas={vistasConCharla} ofrecidas={fachadaParaPdf}
            onDespues={async () => { await alDia(); toast.success("Quedó en Presupuestos, en curso."); router.push("/comercial/presupuestos"); }} />
          <SeccionCondiciones f={form} cambiar={cambiar} tarifas={tarifas} alerta={intento && seccionesConFalta.has("s-condiciones")} />
          <SeccionTextos f={form} cambiar={cambiar} borrador={vista.b} alerta={intento && seccionesConFalta.has("s-textos")} />
          </FaltasContext.Provider>
          </OrigenesContext.Provider>
        </div>

        <aside className="hidden xl:sticky xl:top-4 xl:block">{resumen}</aside>
      </div>

      {/* Celular: el total y «Guardar y mandar» en la zona del pulgar; el resumen (con lo que se
          va a crear y el detalle de cada paso) sube en una hoja. */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-border bg-background/95 px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur xl:hidden">
        <button type="button" onClick={() => setVerResumen(true)} className="flex min-h-12 min-w-0 flex-1 flex-col items-start justify-center rounded-lg border border-border px-3 text-left">
          {paso.paso === "listo" && !faltantes.length ? <span className="truncate text-[12px] text-muted-foreground">{seCreaCorto}</span>
            : paso.paso === "listo" || panelOcupado(paso) ? <span className="text-[12px] text-muted-foreground">Total con IVA · ver</span> : <EstadoCorto paso={paso} />}
          <span className="font-mono text-[15px] font-semibold tabular-nums">{pesos(r?.totales.total ?? 0)}</span>
        </button>
        <div className="min-w-0 flex-1"><PieGuardar d={datosPanel} a={accionesPanel} /></div>
      </div>
      <Sheet open={verResumen} onOpenChange={setVerResumen}>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <SheetTitle className="sr-only">Resumen</SheetTitle>
          {resumen}
        </SheetContent>
      </Sheet>

      {puedeChat && (
        <PanelCajon abierto={verChat} onCerrar={() => setVerChat(false)} contexto={servidor.odooVentaNombre ? `${servidor.odooVentaNombre}${form.cliente.razonSocial ? ` · ${form.cliente.razonSocial}` : ""}` : titulo}>
          <CuerpoChat id={id} chat={chat} detalle={detalle.data ?? null} antes={alDia} compositor={compositorChat}
            vacio={<p className="text-[14px] text-muted-foreground">Trabaja sobre este mismo presupuesto: pedile una torre por piezas, etapas, un plan de cuotas, o consultas de Odoo y del tablero. Lo que cambie se ve en el formulario cuando termina.</p>} />
        </PanelCajon>
      )}

    </div>
  );
}

function Resumen({ r, faltantes, intento, onIr, panel, onPdf, haciendoPdf, pdf }: {
  r: ResultadoBorrador | null; faltantes: Faltante[]; intento: boolean; onIr: (s: string) => void;
  /** El pie con «Guardar y mandar con Tomás» y el paso en que está (panel-guardar.tsx). */
  panel: ReactNode; onPdf: () => void; haciendoPdf: boolean; pdf: PdfVista | null;
}) {
  const base = r?.lineas.filter((l) => l.seccion === "base") ?? [];
  const otras = r?.lineas.filter((l) => l.seccion !== "base") ?? [];
  const avisos = (r?.avisos ?? []).filter((a) => a.nivel === "advertencia" && !["frente_mayor", "frente_menor", "esquina"].includes(a.codigo));
  const fila = (l: { id: string; descripcion: string; calculo: string; importe: number }, gris?: boolean) => (
    <div key={l.id} className={cn("flex justify-between gap-3 border-b border-border py-2 text-[14px]", gris && "text-muted-foreground")}>
      <div className="min-w-0"><p className="leading-snug">{l.descripcion.split(" — ")[0]}</p><p className="font-mono text-[12px] text-muted-foreground">{l.calculo}</p></div>
      <span className="shrink-0 font-mono tabular-nums">{pesos(l.importe)}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2.5"><h2 className="text-[14px] font-semibold">Resumen</h2><span className="text-[12px] text-muted-foreground">se recalcula solo</span></div>
        <div className="px-4 pb-3">
          <p className="pt-3 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">Base · va a Odoo</p>
          {base.length ? base.map((l) => fila(l)) : <p className="py-2 text-[14px] text-muted-foreground">Todavía no hay base.</p>}
          {otras.length > 0 && <><p className="pt-3 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">Sólo en el PDF</p>{otras.map((l) => fila(l, true))}</>}
          <div className="flex justify-between pt-3 text-[14px]"><span>Subtotal neto</span><span className="font-mono tabular-nums">{pesos(r?.totales.subtotal ?? 0)}</span></div>
          <div className="flex justify-between text-[13px] text-muted-foreground"><span>IVA</span><span className="font-mono tabular-nums">{pesos(r?.totales.iva ?? 0)}</span></div>
          <div className="flex justify-between pt-1 text-[18px] font-bold"><span>Total con IVA</span><span className="font-mono tabular-nums">{pesos(r?.totales.total ?? 0)}</span></div>
          {r?.totales.renovacion && <p className="text-[13px] text-muted-foreground">Renovación ({r.totales.renovacion.pct} %): <span className="font-mono">{pesos(r.totales.renovacion.monto)}</span> por período</p>}
        </div>
      </section>
      {avisos.length > 0 && (
        <div className="flex flex-col gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-[13px] text-amber-800 dark:text-amber-200">
          {avisos.map((a) => <p key={a.codigo}>{a.texto}</p>)}
        </div>
      )}
      {faltantes.length > 0 && (
        <section className={cn("rounded-xl border bg-card", intento ? "border-destructive/60" : "border-amber-500/50")}>
          <div className="border-b border-border px-4 py-2.5 text-[14px] font-semibold">Faltan {faltantes.length} para guardar</div>
          <div className="flex flex-col px-4 py-2">
            {faltantes.map((x, i) => (
              <button key={i} type="button" onClick={() => onIr(x.seccion)} className="min-h-10 py-1 text-left text-[14px] text-primary underline-offset-2 hover:underline">{x.texto}</button>
            ))}
          </div>
        </section>
      )}
      {panel}
      <Button variant="outline" className="h-11 w-full gap-2" onClick={onPdf} disabled={haciendoPdf}>
        {haciendoPdf ? <Loader2 className="animate-spin" /> : <FileText className="size-4" />} Vista previa del PDF
      </Button>
      {pdf && <TarjetaPdf key={pdf.id} pdf={pdf} />}
    </div>
  );
}
