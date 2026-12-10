"use client";

import { memo, Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Bot, ClipboardCheck, Copy, Download, Hand, Link2, Loader2, Lock, MessageCircle, Trash2, TriangleAlert, Undo2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { useSeguirAbajo } from "@/components/asistente/hilo";
import { ListaCharlas } from "@/components/clientes/lista-charlas";
import { HiloCharla } from "@/components/clientes/hilo-charla";
import { CajaRespuesta } from "@/components/clientes/caja-respuesta";
import { BarraDecision, useModoPanel } from "@/components/clientes/tarjeta-aprobacion";
import { AsignarCharla, textoPareja } from "@/components/clientes/asignar-charla";
import { BotonNotificaciones } from "@/components/clientes/notificaciones";
import { CompartirLink } from "@/components/clientes/compartir-link";
import { FranjaPresupuesto } from "@/components/clientes/franja-presupuesto";
import { PastillaCanal, PastillaEstado, PastillaGamaAlta, PastillaInicio, PastillaVentana, useAhora } from "@/components/clientes/pastillas";
import { useAprobaciones, useBorrarCharla, useCambiarEstado, useCharla, useCharlas, usePrefetchCharla } from "@/hooks/use-clientes-whatsapp";
import { PLAZOS_INICIO, diaDe, telefonoLegible, type Filtro, type ItemHilo } from "@/lib/clientes/vista";

// Comercial → WhatsApp de clientes (docs/sofia/crm-propuesta.md §7, etapa 0).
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

function Bandeja() {
  const params = useSearchParams();
  const actual = params.get("c");
  const [filtro, setFiltro] = useState<Filtro>("vos");
  const ahora = useAhora();
  const [cerradas, setCerradas] = useState(60);
  const lista = useCharlas(cerradas);
  const yo = lista.data?.yo ?? "";

  // Cambiar de charla sólo cambia la URL en el navegador (replaceState, que Next sincroniza con
  // useSearchParams): router.replace le pedía la página de nuevo al servidor en cada clic
  // (JS, 25/11: tardaba en cambiar de charla).
  const elegir = useCallback((id: string | null) => {
    window.history.replaceState(null, "", id ? `/comercial/clientes?c=${id}` : "/comercial/clientes");
  }, []);
  const volver = useCallback(() => elegir(null), [elegir]);
  const prefetch = usePrefetchCharla();

  // Las que nadie abrió, en el título de la pestaña (avisa aunque la pestaña esté en el fondo
  // cuando vuelve a consultar).
  const sinLeer = (lista.data?.charlas ?? []).reduce((n, c) => n + (c.estado !== "cerrada" ? c.sinLeer : 0), 0);
  useEffect(() => {
    const antes = document.title;
    document.title = sinLeer ? `(${sinLeer}) WhatsApp de clientes` : "WhatsApp de clientes";
    return () => {
      document.title = antes;
    };
  }, [sinLeer]);

  const listaCharlas = lista.isLoading ? (
    <div className="flex h-full items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>
  ) : lista.error ? (
    <div className="flex h-full items-center justify-center gap-2 p-6 text-sm text-destructive">
      <TriangleAlert className="size-4" /> {lista.error.message}
    </div>
  ) : (
    <ListaCharlas
      charlas={lista.data?.charlas ?? []}
      seguimientos={lista.data?.seguimientos ?? []}
      yo={yo}
      filtro={filtro}
      onFiltro={setFiltro}
      actual={actual}
      onElegir={elegir}
      onAsomar={prefetch}
      ahora={ahora}
      totalCerradas={lista.data?.totalCerradas ?? 0}
      onMasCerradas={() => setCerradas((n) => n + 60)}
      cargandoMas={lista.isPlaceholderData}
    />
  );

  return (
    <div className="-m-6 flex h-[calc(100dvh-3.5rem-var(--sat))] min-h-0">
      <aside className={`${actual ? "hidden lg:flex" : "flex"} relative w-full shrink-0 flex-col border-r border-border lg:w-96`}>
        <header className="flex h-14 items-center gap-2 border-b border-border px-3">
          <MessageCircle className="size-5 text-hd-boton" />
          <h1 className="flex-1 text-[15px] font-semibold">WhatsApp de clientes</h1>
          {lista.isFetching && !lista.isLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Actualizando" />}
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
          <Charla key={actual} id={actual} ahora={ahora} onVolver={volver} />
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

// memo: cambiar de filtro o el refresco de la lista no vuelven a pintar el hilo entero.
const Charla = memo(function Charla({ id, ahora, onVolver }: { id: string; ahora: number; onVolver: () => void }) {
  const detalle = useCharla(id);
  // Las tarjetas se piden junto con el hilo, no después de que se pinta (mismo pedido que
  // usa BarraDecision: react-query no lo repite).
  useAprobaciones(id);
  // El detalle de la tarjeta: en la compu grande, un panel al costado de la charla (la barra lo
  // pone ahí por portal); si no, una hoja.
  const [detalleAbierto, setDetalleAbierto] = useState(false);
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  const modoPanel = useModoPanel();
  // «Tomarla igual» cuando la tiene otra persona: un renglón que queda hasta que se decide.
  const [confirmarToma, setConfirmarToma] = useState<string | null>(null);
  const cambiar = useCambiarEstado(id);
  const [cajaRef, contenidoRef] = useSeguirAbajo(id, cambiar.isPending);
  const d = detalle.data;
  // «Devolver a Sofía»: se abre un renglón para dejarle una nota (opcional).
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
  // «Cerrar» con algo para confirmar (una pregunta sin contestar, tarjetas que se vencen, un
  // WhatsApp de las 8): un renglón en el encabezado que queda hasta que se decide.
  const [confirmarCierre, setConfirmarCierre] = useState<string | null>(null);

  const accion = (a: "tomar" | "soltar" | "cerrar" | "devolver", forzar = false) =>
    cambiar.mutate(
      { accion: a, forzar, ...(a === "devolver" && nota.trim() ? { nota: nota.trim() } : {}) },
      {
        onSuccess: () => {
          if (a === "tomar") setConfirmarToma(null);
          if (a === "cerrar") {
            setConfirmarCierre(null);
            toast.success("Charla cerrada", { description: "Si el cliente vuelve a escribir, se reabre." });
          }
          if (a === "devolver") {
            setDevolviendo(false);
            setNota("");
            toast.success("La charla volvió a Tomás", { description: "Sigue él. Si la tomás de nuevo, se calla." });
          }
        },
        onError: (e) => {
          // La tiene otra persona: se pregunta antes de sacársela.
          if (a === "tomar" && e.status === 409 && e.message.startsWith("La tiene")) {
            setConfirmarToma(e.message);
          } else if (a === "cerrar" && e.status === 409 && e.codigo === "confirmar") {
            // Un WhatsApp esperando las 8 (JS, 09/12), una pregunta sin contestar o tarjetas que se
            // vencen: se pregunta antes de cerrarla.
            setConfirmarCierre(e.message);
          } else toast.error(e.message);
        },
      },
    );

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
            {d.puedeEditar && (
              <Button variant="outline" className="h-10 px-3" onClick={() => setCompartiendo((x) => !x)} title="Un link con la ficha, las fotos, los audios, los videos y la charla, por 30 días" aria-label="Compartir link">
                <Link2 /> <span className="hidden xl:inline">Compartir link</span>
              </Button>
            )}
            <Button variant="outline" className="h-10 px-3" onClick={copiar} disabled={copiando} title="Copia los datos, el servicio, los links de los archivos y la charla, para pegar en Slack" aria-label="Copiar para Slack">
              {copiando ? <Loader2 className="animate-spin" /> : <Copy />} <span className="hidden xl:inline">Copiar para Slack</span>
            </Button>
            {paraBajar.length > 0 && (
              <Button variant="outline" className="hidden h-10 px-3 sm:inline-flex" onClick={bajar} disabled={bajando} title={`Baja ${paraBajar.length === 1 ? "el archivo" : `los ${paraBajar.length} archivos`} de la charla, para arrastrarlos a Slack`} aria-label="Bajar los archivos">
                {bajando ? <Loader2 className="animate-spin" /> : <Download />} <span className="hidden xl:inline">Bajar {paraBajar.length === 1 ? "archivo" : `${paraBajar.length} archivos`}</span>
              </Button>
            )}
          </div>
          {d.puedeEditar && (
            <div className="flex shrink-0 items-center gap-1.5">
              {mia ? (
                <Button variant="outline" className="h-10 px-3" onClick={() => accion("soltar")} disabled={cambiar.isPending} title="Queda sin tomar, para cualquiera" aria-label="Soltar la charla">
                  <Undo2 /> <span className="hidden sm:inline">Soltar</span>
                </Button>
              ) : (
                <Button variant="outline" className="h-10 px-3" onClick={() => accion("tomar")} disabled={cambiar.isPending} aria-label="Tomar la charla">
                  <Hand /> Tomar
                </Button>
              )}
              <Button variant="outline" className="h-10 px-3" onClick={() => setAsignando((x) => !x)} title="Pasarle la charla a alguien o cambiar la pareja" aria-label="Asignar">
                <UserPlus /> <span className="hidden sm:inline">Asignar</span>
              </Button>
              {puedeDevolver && (
                <Button variant="outline" className="h-10 px-3" onClick={() => setDevolviendo((x) => !x)} disabled={cambiar.isPending} title="Que siga Tomás" aria-label="Devolver a Tomás">
                  <Bot /> <span className="hidden sm:inline">Devolver a Tomás</span>
                </Button>
              )}
              {c.estado !== "cerrada" && (
                <Button variant="outline" className="h-10 px-3" onClick={() => accion("cerrar")} disabled={cambiar.isPending} aria-label="Cerrar la charla">
                  <Lock /> <span className="hidden sm:inline">Cerrar</span>
                </Button>
              )}
              {d.esAdmin && (
                <Button variant="outline" className="h-10 px-3 text-destructive" onClick={() => setBorrando((x) => !x)} disabled={borrar.isPending} title="Borrar la charla para probar de cero" aria-label="Borrar la charla">
                  <Trash2 /> <span className="hidden sm:inline">Borrar</span>
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1 pb-0.5 lg:pl-0">
          <PastillaGamaAlta segmento={c.segmento} />
          <PastillaEstado charla={c} yo={d.yo} />
          <PastillaCanal canal={c.canal} />
          {c.estado !== "cerrada" && <PastillaInicio inicio={c.inicio} ahora={ahora} />}
          {c.estado !== "cerrada" && <PastillaVentana ultimoEntranteAt={c.ultimoEntranteAt} ahora={ahora} />}
        </div>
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
        {c.pareja && (
          <p className="truncate pb-0.5 text-[13px] text-muted-foreground">
            <span className="font-medium text-foreground">Pareja:</span> {textoPareja(c.pareja)}
          </p>
        )}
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
            <Button variant="outline" className="h-10" disabled={cambiar.isPending} onClick={() => accion("tomar", true)}>
              {cambiar.isPending ? <Loader2 className="animate-spin" /> : <Hand />} Tomarla igual
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setConfirmarToma(null)}>Cancelar</Button>
          </div>
        )}
        {confirmarCierre && d.puedeEditar && c.estado !== "cerrada" && (
          <div className="flex flex-wrap items-center gap-2 pt-1.5 pb-1 text-[13.5px]" role="alert">
            <span className="min-w-0 flex-1 text-hd-ambar">{confirmarCierre} Cerrarla igual?</span>
            <Button variant="outline" className="h-10" disabled={cambiar.isPending} onClick={() => accion("cerrar", true)}>
              {cambiar.isPending ? <Loader2 className="animate-spin" /> : <Lock />} Cerrarla igual
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setConfirmarCierre(null)}>Cancelar</Button>
          </div>
        )}
        {devolviendo && puedeDevolver && (
          <form
            className="flex flex-wrap items-center gap-2 pt-1.5 pb-1"
            onSubmit={(e) => {
              e.preventDefault();
              accion("devolver");
            }}
          >
            <input
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              maxLength={500}
              placeholder="Nota para Tomás (opcional): «ya le expliqué el permiso, que junte el CUIT»"
              aria-label="Nota para Tomás"
              className="h-10 min-w-0 flex-1 rounded-md border border-border bg-background px-3 text-[14px]"
            />
            <Button type="submit" className="h-10" disabled={cambiar.isPending}>
              {cambiar.isPending ? <Loader2 className="animate-spin" /> : <Bot />} Devolver
            </Button>
            <Button type="button" variant="ghost" className="h-10" onClick={() => setDevolviendo(false)}>Cancelar</Button>
          </form>
        )}
      </header>
      <FranjaPresupuesto charlaId={c.id} puedeEditar={d.puedeEditar} />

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
          <Button variant="outline" className="h-10" onClick={() => accion("tomar", true)} disabled={cambiar.isPending}>Tomarla igual</Button>
        </div>
      ) : (
        <CajaRespuesta charla={c} yo={d.yo} ahora={ahora} numeroConfigurado={d.numeroConfigurado} />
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
