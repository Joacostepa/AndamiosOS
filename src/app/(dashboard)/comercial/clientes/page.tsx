"use client";

import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Archive, ArrowLeft, Bot, Calculator, ClipboardCheck, Copy, Download, Hand, Link2, Loader2, MessageCircle, MoreHorizontal, NotebookPen, Pencil, Trash2, TriangleAlert, Undo2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { useSeguirAbajo } from "@/components/asistente/hilo";
import { ListaCharlas, type Elegir } from "@/components/clientes/lista-charlas";
import { HiloCharla } from "@/components/clientes/hilo-charla";
import { CajaRespuesta } from "@/components/clientes/caja-respuesta";
import { BarraDecision, useModoPanel } from "@/components/clientes/tarjeta-aprobacion";
import { AsignarCharla } from "@/components/clientes/asignar-charla";
import { BotonNotificaciones } from "@/components/clientes/notificaciones";
import { BotonAsistente } from "@/components/asistente/cajon";
import { CompartirLink } from "@/components/clientes/compartir-link";
import { FranjaPresupuesto, useAbrirCotizador } from "@/components/clientes/franja-presupuesto";
import { FranjaSeguimiento } from "@/components/clientes/franja-seguimiento";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FranjaPareja, PastillaCanal, PastillaEstado, PastillaGamaAlta, PastillaInicio, PastillaVentana, useAhora } from "@/components/clientes/pastillas";
import { useAprobaciones, useArchivarSinPreguntas, useBorrarCharla, useCambiarEstado, useCambioAlInstante, useCharla, useCharlas, useEquipoBandeja, useFranjaPresupuesto, usePrefetchCharla } from "@/hooks/use-clientes-whatsapp";
import { PLAZOS_INICIO, diaDe, telefonoLegible, type ItemHilo } from "@/lib/clientes/vista";
import { cuantasNecesitan, leerVista, unirSeguimientos, type Persona, type Quien, type Vista } from "@/lib/clientes/vistas-bandeja";
import { enPestanaSeguimientos, type SeguimientoEnBandeja } from "@/lib/clientes/seguimiento/en-bandeja";

// Comercial → Bandeja (antes «WhatsApp de clientes»; docs/sofia/crm-propuesta.md §7, etapa 0).
//
// La bandeja del número de clientes: el número no está en ningún celular (sólo la Cloud API
// de Meta), así que ésta es LA forma de contestarlo, y tiene que andar bien en el teléfono.
// En el celular, la lista ocupa la pantalla y la charla se abre encima (con «Charlas» para
// volver); en la compu, lista a la izquierda y charla a la derecha.
//
// Sin Sofía (etapa 0, clientes_ia_activa = 0): lo nuevo entra «Sin tomar»; quien lo toma (o le
// escribe) pasa a tenerlo, y lo puede soltar o cerrar. Con Sofía (paso 5): lo nuevo entra con
// ella; lo que escribe se ve en celeste, distinto de lo que escribe una persona. Si alguien toma
// la charla (o le escribe), Sofía se calla; «Devolver a Sofía» se la devuelve, con una nota
// opcional para ella. Paso 6: lo que Sofía deja esperando el OK (un precio, un técnico, un texto
// que frenó el filtro) es una tarjeta de aprobación; desde el rediseño de Comercial (etapa 3,
// JS 10/12) va en una barra fija arriba de la caja de respuesta, no en el medio del hilo, con el
// detalle en un panel al costado (en la compu grande) o en una hoja. «Revisar charlas» (sólo
// admin) es el auditor.
//
// Etapa 4 del rediseño (propuesta §2.1): la lista en cuatro vistas (lista-charlas.tsx), con la
// vista en la dirección de la página (`?v=necesitan&c=…`) y el selector «Mías / Todo el equipo /
// por persona». El número del título cuenta sólo «Te necesitan». El encabezado de la charla tiene
// una sola acción principal («Tomar», «Pasar a Tomás» o ninguna si espera un OK) y el resto en el
// menú «⋯»; «Cerrar» pasa a ser «Archivar», con Deshacer. Para escribir, primero se toma.

const NADIE: Persona[] = [];

function Bandeja() {
  const params = useSearchParams();
  const actual = params.get("c");
  const vista = leerVista(params.get("v"));
  const ahora = useAhora();
  const [cerradas, setCerradas] = useState(60);
  const lista = useCharlas(cerradas);
  const yo = lista.data?.yo ?? "";
  const yoPersona = useMemo<Persona>(() => ({ id: yo, nombre: lista.data?.yoNombre ?? "" }), [yo, lista.data?.yoNombre]);
  const equipo = useEquipoBandeja(!!lista.data);
  const personas = equipo.data?.personas ?? NADIE;
  // El selector arranca según el rol (decisión 1: vendedoras «Mías», socios «Todo el equipo»).
  const [quienElegido, setQuien] = useState<Quien | null>(null);
  const quien: Quien = quienElegido ?? lista.data?.quienInicial ?? "mias";
  // Al tocar una fila de «Para aprobar», en la compu se abren la charla y el detalle juntos.
  const [detalleDe, setDetalleDe] = useState<string | null>(null);

  // Cambiar de charla o de vista sólo cambia la URL en el navegador (replaceState, que Next
  // sincroniza con useSearchParams): router.replace le pedía la página de nuevo al servidor en
  // cada clic (JS, 25/11: tardaba en cambiar de charla). La vista queda en la URL (?v=).
  const ir = useCallback((v: Vista, c: string | null) => {
    const q = new URLSearchParams({ v });
    if (c) q.set("c", c);
    window.history.replaceState(null, "", `/comercial/clientes?${q}`);
  }, []);
  const elegir = useCallback<Elegir>((id, o) => {
    setDetalleDe(o?.detalle ? id : null);
    ir(vista, id);
  }, [ir, vista]);
  const volver = useCallback(() => ir(vista, null), [ir, vista]);
  const cambiarVista = useCallback((v: Vista) => ir(v, actual), [ir, actual]);
  const prefetch = usePrefetchCharla();

  // El número del título de la pestaña cuenta sólo «Te necesitan» (avisa aunque la pestaña esté
  // en el fondo cuando vuelve a consultar).
  // Con las mismas charlas que la lista (también las archivadas que sólo vienen en «Seguimientos»).
  const seguimientos = lista.data?.seguimientos;
  const unidas = useMemo(
    () => unirSeguimientos(lista.data?.charlas ?? [], seguimientos ?? [], (c) => enPestanaSeguimientos(c.seguimiento)),
    [lista.data?.charlas, seguimientos],
  );
  const necesitan = lista.data ? cuantasNecesitan(unidas.todas, { quien, yo: yoPersona, personas, enSeguimiento: unidas.enSeguimiento, ahora }) : 0;
  useEffect(() => {
    const antes = document.title;
    document.title = necesitan ? `(${necesitan}) Bandeja` : "Bandeja";
    return () => {
      document.title = antes;
    };
  }, [necesitan]);

  // El seguimiento de la charla abierta (para la franja «Seguimiento»), estable entre consultas
  // para no volver a pintar el hilo cada 8 s.
  const segActual = (seguimientos ?? []).find((c) => c.id === actual)?.seguimiento ?? null;
  const segClave = segActual ? JSON.stringify(segActual) : null;
  const seguimiento = useMemo(() => (segClave ? (JSON.parse(segClave) as SeguimientoEnBandeja) : null), [segClave]);

  const listaCharlas = lista.isLoading ? (
    <div className="flex h-full items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
  ) : lista.error ? (
    <div className="flex h-full items-center justify-center gap-2 p-6 text-sm text-destructive">
      <TriangleAlert className="size-4" /> {lista.error.message}
    </div>
  ) : (
    <ListaCharlas
      charlas={lista.data?.charlas ?? []}
      seguimientos={seguimientos ?? []}
      yo={yoPersona}
      personas={personas}
      vista={vista}
      onVista={cambiarVista}
      quien={quien}
      onQuien={setQuien}
      actual={actual}
      onElegir={elegir}
      onAsomar={prefetch}
      ahora={ahora}
      totalCerradas={lista.data?.totalCerradas ?? 0}
      onMasCerradas={() => setCerradas((n) => n + 60)}
      cargandoMas={lista.isPlaceholderData}
      puedeEditar={!!lista.data?.puedeEditar}
    />
  );

  return (
    <div className="-m-6 flex h-[calc(100dvh-3.5rem-var(--sat))] min-h-0">
      <aside className={`${actual ? "hidden lg:flex" : "flex"} relative w-full shrink-0 flex-col border-r border-border lg:w-96`}>
        <header className="flex h-14 items-center gap-2 border-b border-border px-3">
          <MessageCircle className="size-5 text-hd-boton" />
          <h1 className="flex-1 text-[15px] font-semibold">Bandeja</h1>
          {lista.isFetching && !lista.isLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Actualizando" />}
          {/* «Preguntale al asistente» (etapa 5): el cajón en la compu, la pantalla completa en el celular. */}
          <BotonAsistente corto />
          <BotonNotificaciones />
          {lista.data?.esAdmin && (
            <Link href="/comercial/clientes/revisar" className={buttonVariants({ variant: "ghost", className: "h-10 gap-1.5 px-2.5 text-[13.5px]" })} title="Revisar charlas: el auditor">
              <ClipboardCheck className="size-4" /> Revisar
            </Link>
          )}
        </header>
        {lista.data && !lista.data.numeroConfigurado && (
          <p className="border-b border-border bg-hd-ambar-bg px-3 py-2 text-[13px] text-hd-ambar">
            El número de clientes todavía no está configurado: se ve lo que llegó, pero no se puede contestar.
          </p>
        )}
        <div className="min-h-0 flex-1">{listaCharlas}</div>
      </aside>

      <section className={`${actual ? "flex" : "hidden lg:flex"} min-w-0 flex-1 flex-col`}>
        {actual ? (
          <Charla key={actual} id={actual} ahora={ahora} onVolver={volver} seguimiento={seguimiento} abrirDetalle={detalleDe === actual} miNombre={lista.data?.yoNombre ?? ""} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <MessageCircle className="size-10 opacity-50" />
            <p className="text-[15px]">Elegí una charla de la lista.</p>
          </div>
        )}
      </section>
    </div>
  );
}

// «Copiar para Slack» (JS, 16/11): el texto lo arma el servidor (firma los links de los archivos
// por 30 días). Se copia con ClipboardItem y una promesa: Safari no deja copiar después de
// esperar un fetch si no es así (pierde el «gesto» del clic). Si el navegador no deja, se
// muestra el texto para copiarlo a mano.
async function copiarParaSlack(id: string): Promise<string | null> {
  const pedir = fetch(`/api/comercial/clientes/conversaciones/${id}/slack`).then(async (r) => {
    const body = (await r.json().catch(() => null)) as { texto?: string; error?: string } | null;
    if (!r.ok || !body?.texto) throw new Error(body?.error ?? `Error ${r.status}`);
    return body.texto;
  });
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": pedir.then((t) => new Blob([t], { type: "text/plain" })) })]);
    } else {
      await navigator.clipboard.writeText(await pedir);
    }
    return null;
  } catch (e) {
    // Si falló el pedido, el error es ése; si falló el portapapeles, se muestra el texto.
    const texto = await pedir;
    if (!texto) throw e;
    return texto;
  }
}

/** Los archivos que se pueden bajar (fotos, PDF, videos; los audios ya están transcriptos). */
function archivosParaBajar(items: ItemHilo[]) {
  return items.flatMap((it) => {
    const a = it.adjunto;
    if (a?.tipo !== "archivo" || !a.url || it.tipo === "audio" || it.tipo === "sticker" || a.mime?.startsWith("audio/")) return [];
    return [{ url: `${a.url}?descargar=1`, nombre: a.nombre }];
  });
}

/** Uno por uno, con un respiro: el navegador pregunta una vez si deja bajar varios. */
async function bajarArchivos(archivos: { url: string; nombre: string }[]) {
  for (const f of archivos) {
    const a = document.createElement("a");
    a.href = f.url;
    a.download = f.nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    await new Promise((r) => setTimeout(r, 600));
  }
}

// memo: cambiar de vista o el refresco de la lista no vuelven a pintar el hilo entero.
const Charla = memo(function Charla({ id, ahora, onVolver, seguimiento, abrirDetalle, miNombre }: {
  id: string;
  /** Mi nombre de pila: la pareja en verde si es mía, en rojo si es de otra (JS, 28/12). */
  miNombre: string;
  ahora: number;
  onVolver: () => void;
  /** El seguimiento de Tomás de esta charla, si está en «Seguimientos» (etapa 4b). */
  seguimiento: SeguimientoEnBandeja | null;
  /** Se abrió desde «Para aprobar»: en la compu grande, con el detalle de la tarjeta al costado. */
  abrirDetalle: boolean;
}) {
  const detalle = useCharla(id);
  // Las tarjetas se piden junto con el hilo, no después de que se pinta (mismo pedido que
  // usa BarraDecision: react-query no lo repite).
  const aprobaciones = useAprobaciones(id);
  // El detalle de la tarjeta: en la compu grande, un panel al costado de la charla (la barra lo
  // pone ahí por portal); si no, una hoja. Desde «Para aprobar», abierto de entrada (sólo en la
  // compu grande: en el celular la hoja taparía la charla).
  const [detalleAbierto, setDetalleAbierto] = useState(() => abrirDetalle && typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches);
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  const modoPanel = useModoPanel();
  // «Tomarla igual» cuando la tiene otra persona: un renglón que queda hasta que se decide.
  const [confirmarToma, setConfirmarToma] = useState<string | null>(null);
  const cambiar = useCambiarEstado(id);
  const cambioAlInstante = useCambioAlInstante(id);
  const archivarSinPreguntas = useArchivarSinPreguntas(id);
  const [cajaRef, contenidoRef] = useSeguirAbajo(id, cambiar.isPending);
  const d = detalle.data;
  // «Pasar a Tomás» con una nota (opcional): un renglón para dejársela.
  const [devolviendo, setDevolviendo] = useState(false);
  const [nota, setNota] = useState("");
  // Borrar la charla (sólo admin, para pruebas): se confirma en un renglón, no con confirm().
  const borrar = useBorrarCharla(id);
  const [borrando, setBorrando] = useState(false);
  // Copiar para Slack y bajar los archivos (cualquiera que ve la bandeja).
  const [copiando, setCopiando] = useState(false);
  const [textoACopiar, setTextoACopiar] = useState<string | null>(null);
  const [bajando, setBajando] = useState(false);
  // «Asignar»: pasarle la charla a alguien y cambiar la pareja (JS, 16/11).
  const [asignando, setAsignando] = useState(false);
  // «Compartir link»: la página pública de la charla, por 30 días (JS, 16/11).
  const [compartiendo, setCompartiendo] = useState(false);
  // «Archivar» con algo para confirmar (una pregunta sin contestar, tarjetas que se vencen, un
  // WhatsApp de las 8): un renglón en el encabezado que queda hasta que se decide.
  const [confirmarArchivo, setConfirmarArchivo] = useState<string | null>(null);
  // «Datos» en el celular: la ficha corta (trabajo, para cuándo, pareja) se abre con el menú.
  const [verDatos, setVerDatos] = useState(false);
  // «Contestar» en una charla que no es tuya: la toma y después pone el foco en la caja.
  const enfocar = useRef(false);
  const cajaEl = useRef<HTMLDivElement>(null);
  // «Cotizar con estos datos» también desde el menú «⋯» (la franja «Presupuesto» es su casa).
  const franja = useFranjaPresupuesto(id);
  const cotizador = useAbrirCotizador(id);

  const c0 = d?.charla;
  const mia0 = c0?.estado === "humano" && c0.asistente?.id === d?.yo;
  useEffect(() => {
    if (!mia0 || !enfocar.current) return;
    enfocar.current = false;
    cajaEl.current?.querySelector("textarea")?.focus();
  }, [mia0]);

  const accion = (a: "tomar" | "soltar" | "cerrar" | "devolver", forzar = false, o: { conNota?: boolean } = {}) => {
    // Cómo estaba antes de archivar, para «Deshacer».
    const antes = a === "cerrar" && c0 && c0.estado !== "cerrada" ? { estado: c0.estado, asistenteId: c0.asistente?.id ?? null, motivo: c0.motivo } : null;
    const notaQueVa = a === "devolver" && o.conNota && nota.trim() ? nota.trim() : null;
    // Al instante (interfaz optimista, JS 10/12), salvo cuando el servidor puede pedir una
    // confirmación: tomar una que tiene otra persona o archivar con algo pendiente.
    const deOtra = c0?.estado === "humano" && !!c0.asistente && c0.asistente.id !== d?.yo;
    const sinEsperar = a === "soltar" || a === "devolver" || (a === "tomar" && (forzar || !deOtra)) || (a === "cerrar" && (forzar || archivarSinPreguntas()));
    const alToque = sinEsperar ? cambioAlInstante({ accion: a, forzar }) : null;
    let avisoArchivada: string | number | null = null;
    const listo = () => {
      if (a === "tomar") setConfirmarToma(null);
      if (a === "cerrar") {
        setConfirmarArchivo(null);
        avisoArchivada = toast.success("Archivada. Si el cliente escribe, vuelve.", {
          duration: 8000,
          action: antes
            ? {
                label: "Deshacer",
                onClick: () =>
                  cambiar.mutate(
                    { accion: "desarchivar", antes, alInstante: cambioAlInstante({ accion: "desarchivar", antes }) },
                    { onSuccess: () => toast.success("Listo: la charla volvió como estaba.") }, // si falla, avisa useCambiarEstado
                  ),
              }
            : undefined,
        });
      }
      if (a === "devolver") {
        setDevolviendo(false);
        setNota("");
        toast.success("La charla pasó a Tomás", { description: "La sigue él. Si la tomás de nuevo, se calla." });
      }
    };
    if (alToque) listo();
    cambiar.mutate(
      { accion: a, forzar, ...(notaQueVa ? { nota: notaQueVa } : {}), alInstante: alToque },
      {
        onSuccess: () => {
          if (!alToque) listo();
        },
        onError: (e) => {
          enfocar.current = false;
          // Se había mostrado «Archivada» y el servidor pidió confirmar: ese aviso (y su Deshacer)
          // ya no corresponde.
          if (avisoArchivada !== null) toast.dismiss(avisoArchivada);
          if (alToque && a === "devolver" && notaQueVa) {
            setNota(notaQueVa);
            setDevolviendo(true);
          }
          // La tiene otra persona: se pregunta antes de sacársela.
          if (a === "tomar" && e.status === 409 && e.message.startsWith("La tiene")) {
            setConfirmarToma(e.message);
          } else if (a === "cerrar" && e.status === 409 && e.codigo === "confirmar") {
            // Un WhatsApp esperando las 8 (JS, 09/12), una pregunta sin contestar o tarjetas que se
            // vencen: se pregunta antes de archivarla.
            setConfirmarArchivo(e.message);
          } else if (!alToque) toast.error(e.message); // al instante: avisa useCambiarEstado
        },
      },
    );
  };

  if (detalle.isLoading) return <div className="flex flex-1 items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;
  if (detalle.error || !d) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-sm text-destructive">
        <span className="flex items-center gap-2"><TriangleAlert className="size-4" /> {detalle.error?.message ?? "No se pudo abrir la charla."}</span>
        <Button variant="outline" onClick={onVolver}>Volver a las charlas</Button>
      </div>
    );
  }

  const c = d.charla;
  const nombre = c.nombre || telefonoLegible(c.telefono);
  const mia = c.estado === "humano" && c.asistente?.id === d.yo;
  const deOtro = c.estado === "humano" && !!c.asistente && c.asistente.id !== d.yo;
  const paraBajar = archivosParaBajar(d.items);
  // Espera un OK: la decisión está sólo en la barra de abajo (el encabezado no tiene acción principal).
  const esperaOk = c.estado === "espera_ok" || (aprobaciones.data?.tarjetas ?? []).some((t) => t.estado === "pendiente");

  const copiar = () => {
    setCopiando(true);
    copiarParaSlack(id)
      .then((manual) => {
        if (manual) setTextoACopiar(manual);
        else toast.success("Copiado para Slack", { description: "Pegalo en el canal o al compañero. Los links de los archivos andan 30 días." });
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setCopiando(false));
  };
  const bajar = () => {
    setBajando(true);
    bajarArchivos(paraBajar).finally(() => setBajando(false));
  };

  const puedeDevolver = !!d.iaActiva && d.puedeEditar && !deOtro && (c.estado === "humano" || c.estado === "derivada" || c.estado === "espera_ok");
  // Una sola acción principal (§2.1): «Pasar a Tomás» si es tuya, «Tomar» si no tiene dueño (o es
  // de otra persona, con confirmación) y ninguna si espera un OK.
  const principal: "pasar" | "tomar" | null = !d.puedeEditar || esperaOk ? null : mia ? (puedeDevolver ? "pasar" : null) : "tomar";
  const puedeCotizar = !!franja.data?.puedeCotizar && d.puedeEditar;
  const ocupado = cambiar.isPending;

  return (
    <>
      <header className="border-b border-border px-2 py-1.5 sm:px-3">
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" className="h-11 gap-1 px-2 text-[15px] lg:hidden" onClick={onVolver} aria-label="Volver a las charlas">
            <ArrowLeft className="size-5" /> <span className="sr-only sm:not-sr-only">Charlas</span>
          </Button>
          <div className="min-w-0 flex-1 py-0.5">
            <h2 className="truncate text-[15px] font-semibold">{nombre}</h2>
            <p className="truncate text-[13px] text-muted-foreground tabular-nums">
              <a href={`tel:+${c.telefono}`} className="hover:underline">{telefonoLegible(c.telefono)}</a>
              {c.perfil && c.perfil !== c.nombre && <span title="El nombre de su perfil de WhatsApp"> · WhatsApp: {c.perfil}</span>}
              {c.optOut && " · pidió la baja de los seguimientos"}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {principal === "pasar" && (
              <Button className="h-10 gap-1.5 bg-hd-boton px-3 text-white hover:bg-hd-boton-hover" onClick={() => accion("devolver")} disabled={ocupado} title="Sale de «Te necesitan» y la sigue Tomás">
                {ocupado ? <Loader2 className="animate-spin" /> : <Bot />} Pasar a Tomás
              </Button>
            )}
            {principal === "tomar" && (
              <Button className="h-10 gap-1.5 bg-hd-boton px-3 text-white hover:bg-hd-boton-hover" onClick={() => accion("tomar")} disabled={ocupado} title="Te hace dueño de la charla">
                {ocupado ? <Loader2 className="animate-spin" /> : <Hand />} Tomar
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" className="h-10 px-2.5" aria-label="Más acciones" />}>
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem className="min-h-10 sm:hidden" onClick={() => setVerDatos((x) => !x)}><NotebookPen /> {verDatos ? "Ocultar los datos" : "Datos"}</DropdownMenuItem>
                {d.puedeEditar && principal !== "tomar" && !mia && (
                  <DropdownMenuItem className="min-h-10" onClick={() => accion("tomar")} disabled={ocupado}><Hand /> Tomar</DropdownMenuItem>
                )}
                {d.puedeEditar && (
                  <DropdownMenuItem className="min-h-10" onClick={() => setAsignando((x) => !x)}><UserPlus /> Asignar</DropdownMenuItem>
                )}
                {puedeDevolver && principal !== "pasar" && (
                  <DropdownMenuItem className="min-h-10" onClick={() => accion("devolver")} disabled={ocupado}><Bot /> Pasar a Tomás</DropdownMenuItem>
                )}
                {puedeDevolver && (
                  <DropdownMenuItem className="min-h-10" onClick={() => setDevolviendo(true)}><Pencil /> Pasar a Tomás con una nota</DropdownMenuItem>
                )}
                {mia && d.puedeEditar && (
                  <DropdownMenuItem className="min-h-10" onClick={() => accion("soltar")} disabled={ocupado}><Undo2 /> Soltar (queda sin tomar)</DropdownMenuItem>
                )}
                {puedeCotizar && (
                  <DropdownMenuItem className="min-h-10" onClick={() => cotizador.abrir({ accion: "cotizar" })} disabled={cotizador.pendiente}><Calculator /> Cotizar con estos datos</DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="min-h-10" onClick={copiar} disabled={copiando}><Copy /> Copiar para Slack</DropdownMenuItem>
                {d.puedeEditar && (
                  <DropdownMenuItem className="min-h-10" onClick={() => setCompartiendo((x) => !x)}><Link2 /> Compartir link</DropdownMenuItem>
                )}
                {paraBajar.length > 0 && (
                  <DropdownMenuItem className="min-h-10" onClick={bajar} disabled={bajando}><Download /> Bajar {paraBajar.length === 1 ? "el archivo" : `los ${paraBajar.length} archivos`}</DropdownMenuItem>
                )}
                {d.puedeEditar && c.estado !== "cerrada" && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="min-h-10" onClick={() => accion("cerrar")} disabled={ocupado}><Archive /> Archivar</DropdownMenuItem>
                  </>
                )}
                {d.esAdmin && (
                  <DropdownMenuItem className="min-h-10" variant="destructive" onClick={() => setBorrando((x) => !x)} disabled={borrar.isPending}><Trash2 /> Borrar la charla</DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1 pb-0.5 lg:pl-0">
          <PastillaGamaAlta segmento={c.segmento} />
          <PastillaEstado charla={c} yo={d.yo} />
          <PastillaCanal canal={c.canal} />
          {c.estado !== "cerrada" && <PastillaInicio inicio={c.inicio} ahora={ahora} />}
          {c.estado !== "cerrada" && <PastillaVentana ultimoEntranteAt={c.ultimoEntranteAt} ahora={ahora} />}
          {(copiando || bajando) && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Preparando" />}
        </div>
        {/* La pareja, siempre a la vista (también en el celular): de quién es la charla (JS, 28/12). */}
        <FranjaPareja pareja={c.pareja} miNombre={miNombre} />
        <div className={verDatos ? "" : "max-sm:hidden"}>
          {c.tarea && (
            <p className="truncate pb-0.5 text-[13px] text-muted-foreground" title={c.tarea}>
              <span className="font-medium text-foreground">Trabajo:</span> {c.tarea}
            </p>
          )}
          {c.inicio && (
            <p className="truncate pb-0.5 text-[13px] text-muted-foreground" title={c.inicio.cuando}>
              <span className="font-medium text-foreground">Arranca:</span> {c.inicio.cuando}{" "}
              <span className="opacity-80">({PLAZOS_INICIO[c.inicio.plazo]}, dicho el {diaDe(c.inicio.at)})</span>
            </p>
          )}
        </div>
        {compartiendo && d.puedeEditar && <CompartirLink charlaId={c.id} onCerrar={() => setCompartiendo(false)} />}
        {asignando && d.puedeEditar && <AsignarCharla charla={c} yo={d.yo} onListo={() => setAsignando(false)} />}
        {textoACopiar !== null && (
          <div className="space-y-1.5 pt-1.5 pb-1 text-[13.5px]">
            <p className="text-muted-foreground">El navegador no dejó copiar solo: el texto ya está seleccionado, copialo con Cmd+C (o Ctrl+C).</p>
            <textarea
              readOnly
              value={textoACopiar}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              aria-label="Texto para Slack"
              className="h-40 w-full rounded-md border border-border bg-background p-2 font-mono text-[12.5px]"
            />
            <Button type="button" variant="ghost" className="h-10" onClick={() => setTextoACopiar(null)}>Cerrar</Button>
          </div>
        )}
        {borrando && d.esAdmin && (
          <div className="flex flex-wrap items-center gap-2 pt-1.5 pb-1 text-[13.5px]">
            <span className="min-w-0 flex-1 text-muted-foreground">
              Se borra toda la charla de la app (mensajes, memoria de Tomás y aprobaciones) y el próximo mensaje arranca de cero. No borra lo que ya llegó al WhatsApp del cliente ni las órdenes de Odoo.
            </span>
            <Button
              variant="destructive"
              className="h-10"
              disabled={borrar.isPending}
              onClick={() =>
                borrar.mutate(undefined, {
                  onSuccess: () => {
                    toast.success("Charla borrada", { description: "El próximo mensaje de ese número arranca de cero." });
                    onVolver();
                  },
                  onError: (e) => toast.error(e.message),
                })
              }
            >
              {borrar.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Borrar todo
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setBorrando(false)}>Cancelar</Button>
          </div>
        )}
        {confirmarToma && d.puedeEditar && (
          <div className="flex flex-wrap items-center gap-2 pt-1.5 pb-1 text-[13.5px]" role="alert">
            <span className="min-w-0 flex-1 text-hd-ambar">{confirmarToma} Tomarla igual?</span>
            <Button variant="outline" className="h-10" disabled={ocupado} onClick={() => accion("tomar", true)}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Hand />} Tomarla igual
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setConfirmarToma(null)}>Cancelar</Button>
          </div>
        )}
        {confirmarArchivo && d.puedeEditar && c.estado !== "cerrada" && (
          <div className="flex flex-wrap items-center gap-2 pt-1.5 pb-1 text-[13.5px]" role="alert">
            <span className="min-w-0 flex-1 text-hd-ambar">{confirmarArchivo} Archivar igual?</span>
            <Button variant="outline" className="h-10" disabled={ocupado} onClick={() => accion("cerrar", true)}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Archive />} Archivar igual
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setConfirmarArchivo(null)}>Cancelar</Button>
          </div>
        )}
        {devolviendo && puedeDevolver && (
          <form
            className="flex flex-wrap items-center gap-2 pt-1.5 pb-1"
            onSubmit={(e) => {
              e.preventDefault();
              accion("devolver", false, { conNota: true });
            }}
          >
            <input
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              maxLength={500}
              autoFocus
              placeholder="Nota para Tomás (opcional): «ya le expliqué el permiso, que junte el CUIT»"
              aria-label="Nota para Tomás"
              className="h-10 min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-[14px]"
            />
            <Button type="submit" className="h-10" disabled={ocupado}>
              {ocupado ? <Loader2 className="animate-spin" /> : <Bot />} Pasar a Tomás
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setDevolviendo(false)}>Cancelar</Button>
          </form>
        )}
      </header>
      <FranjaPresupuesto charlaId={c.id} puedeEditar={d.puedeEditar} />
      {seguimiento && <FranjaSeguimiento charlaId={c.id} s={seguimiento} puedeEditar={d.puedeEditar} ahora={ahora} />}

      <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
      <div ref={cajaRef} className="min-h-0 flex-1 overflow-y-auto bg-muted/30 px-3 py-4 sm:px-6">
        <div ref={contenidoRef} className="mx-auto max-w-3xl">
          <HiloCharla items={d.items} nombreCliente={c.nombre?.split(" ")[0] || "Cliente"} />
        </div>
      </div>

      <BarraDecision charla={c} items={d.items} ahora={ahora} puedeEditar={d.puedeEditar} detalle={detalleAbierto} onDetalle={setDetalleAbierto} panelEl={panelEl} />

      {!d.puedeEditar ? (
        <p className="border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-[13px] text-muted-foreground">Tenés la bandeja en sólo lectura.</p>
      ) : deOtro ? (
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-[13.5px] text-muted-foreground">
          La tiene {c.asistente!.nombre}: la ves en sólo lectura.
          <Button variant="outline" className="h-10" onClick={() => accion("tomar", true)} disabled={ocupado}>Tomarla igual</Button>
        </div>
      ) : mia ? (
        <div ref={cajaEl} className="contents">
          <CajaRespuesta charla={c} yo={d.yo} ahora={ahora} numeroConfigurado={d.numeroConfigurado} />
        </div>
      ) : (
        // La misma regla para escribir en todos los estados (§2.1): si no es tuya, primero se toma.
        // Con una tarjeta pendiente, tomarla no la manda: sigue esperando el OK.
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-center text-[13.5px] text-muted-foreground">
          {c.estado === "bot"
            ? "La atiende Tomás. Para escribirle, tomala: Tomás se calla."
            : c.estado === "cerrada"
              ? "Está archivada. Para escribirle, tomala."
              : esperaOk
                ? "Nadie la tomó todavía. Tomala para contestar: la tarjeta sigue esperando tu OK."
                : "Nadie la tomó todavía. Tomala para contestar."}
          <Button
            className="h-10 gap-1.5"
            disabled={ocupado}
            onClick={() => {
              enfocar.current = true;
              accion("tomar");
            }}
          >
            {ocupado ? <Loader2 className="animate-spin" /> : <Hand />} Contestar
          </Button>
        </div>
      )}
      </div>
      {detalleAbierto && modoPanel === "costado" && (
        <aside ref={setPanelEl} aria-label="Detalle de la tarjeta" className="flex w-[420px] shrink-0 flex-col border-l border-border bg-card 2xl:w-[460px]" />
      )}
      </div>
    </>
  );
});

export default function ClientesWhatsappPage() {
  return (
    <Suspense>
      <Bandeja />
    </Suspense>
  );
}
