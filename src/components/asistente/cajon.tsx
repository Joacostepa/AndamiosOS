"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Bot, Calculator, Loader2, Maximize2, Plus, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hilo, useSeguirAbajo } from "@/components/asistente/hilo";
import { Compositor, type CompositorApi } from "@/components/asistente/compositor";
import { TarjetaAccion } from "@/components/asistente/tarjetas";
import { useAcceso } from "@/components/providers/acceso-provider";
import { puedeAbrir } from "@/lib/auth/acceso";
import { useChat, useConversacion, useCrearConversacion } from "@/hooks/use-asistente";
import { cn } from "@/lib/utils";

// El cajón «Preguntale al asistente» (rediseño de Comercial, etapa 5; propuesta §2.3).
//
// El chat del asistente deja de ser una pantalla aparte y pasa a ser un ayudante que se abre al
// costado, sin tapar lo que se está haciendo (no es una ventana: la bandeja o el formulario
// siguen andando al lado). Se abre desde la Bandeja, desde Presupuestos, desde el cotizador y
// desde «Asistente» en el menú.
//   · CON UN PRESUPUESTO ABIERTO (el cotizador), trabaja sobre ese: «armá un plan de pagos en 3
//     cuotas», «sumá una tribuna». Es la misma conversación del presupuesto (editor.tsx).
//   · SIN PRESUPUESTO, contesta consultas (pendientes, deudas, estado de obra) en una
//     conversación propia del cajón, que se recuerda en este navegador hasta tocar «Nueva».
//
// EN EL CELULAR (decisión 9 de JS, 10/12): Gabriel y Jorge usan el asistente desde el teléfono,
// así que ahí sigue la pantalla completa (/comercial/asistente). Los botones del cajón son links
// a esa pantalla en el celular, y sólo abren el cajón en la compu. Lo ve sólo quien tiene el
// asistente (el chat es de ese módulo).

type Abridor = (texto?: string) => void;
type Contexto = {
  /** Tiene el asistente (el chat es de ese módulo). */
  disponible: boolean;
  /** Abre el cajón (el del presupuesto si hay uno a la vista), con un texto escrito si se pasa. */
  abrir: Abridor;
  /** El cotizador registra el suyo: «Asistente» en el menú abre el del presupuesto. */
  registrar: (fn: Abridor | null) => void;
};

const CajonContext = createContext<Contexto>({ disponible: false, abrir: () => {}, registrar: () => {} });

export function useCajonAsistente() {
  return useContext(CajonContext);
}

const CLAVE = "asistente-cajon";
function leerGuardada(): string | null {
  try {
    return window.localStorage.getItem(CLAVE);
  } catch {
    return null;
  }
}
function guardar(id: string | null) {
  try {
    if (id) window.localStorage.setItem(CLAVE, id);
    else window.localStorage.removeItem(CLAVE);
  } catch {
    // Sin almacenamiento (ventana privada): el cajón arranca de cero cada vez.
  }
}

export function CajonAsistenteProvider({ children }: { children: ReactNode }) {
  const acceso = useAcceso();
  const disponible = puedeAbrir(acceso, "/comercial/asistente");
  const [abierto, setAbierto] = useState(false);
  // Se monta la primera vez que se abre: nadie paga la consulta si no lo usa.
  const [montado, setMontado] = useState(false);
  const [semilla, setSemilla] = useState<{ texto: string; n: number } | null>(null);
  const local = useRef<Abridor | null>(null);

  const abrir = useCallback<Abridor>((texto) => {
    if (local.current) return local.current(texto);
    if (texto) setSemilla({ texto, n: Date.now() });
    setMontado(true);
    setAbierto(true);
  }, []);
  const registrar = useCallback((fn: Abridor | null) => {
    local.current = fn;
    // El del presupuesto reemplaza al general: no quedan dos abiertos.
    if (fn) setAbierto(false);
  }, []);
  const valor = useMemo(() => ({ disponible, abrir, registrar }), [disponible, abrir, registrar]);

  return (
    <CajonContext.Provider value={valor}>
      {children}
      {disponible && montado && (
        <PanelCajon abierto={abierto} onCerrar={() => setAbierto(false)} contexto={null}>
          <ChatGeneral key={semilla?.n ?? 0} semilla={semilla} />
        </PanelCajon>
      )}
    </CajonContext.Provider>
  );
}

/**
 * El botón «Preguntale al asistente». En la compu abre el cajón; en el celular lleva a la
 * pantalla completa. Sin el asistente no aparece.
 */
export function BotonAsistente({ className, corto, texto }: { className?: string; corto?: boolean; texto?: string }) {
  const { disponible, abrir } = useCajonAsistente();
  if (!disponible) return null;
  const clase = "h-10 gap-1.5 px-2.5 text-[13.5px]";
  return (
    <>
      <Link href="/comercial/asistente" className={cn("inline-flex items-center rounded-lg hover:bg-muted md:hidden", clase, className)} aria-label="Preguntale al asistente">
        <Bot className="size-4" />{!corto && " Asistente"}
      </Link>
      <Button variant="ghost" className={cn("hidden md:inline-flex", clase, className)} onClick={() => abrir(texto)} title="Preguntale al asistente">
        <Bot className="size-4" />{corto ? " Asistente" : " Preguntale al asistente"}
      </Button>
    </>
  );
}

/**
 * El cajón: al costado en la compu (no tapa la pantalla ni la bloquea), la pantalla entera en el
 * celular. `contexto`: sobre qué trabaja («S09230 · Consorcio Los Tilos»); null, consultas.
 */
export function PanelCajon({ abierto, onCerrar, contexto, children }: {
  abierto: boolean;
  onCerrar: () => void;
  contexto: string | null;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!abierto) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [abierto, onCerrar]);
  // Cerrado queda montado (escondido): el chat que está respondiendo no se corta.
  return (
    <aside
      aria-label="Preguntale al asistente"
      hidden={!abierto}
      className={cn(
        "fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)]",
        "md:inset-auto md:top-0 md:right-0 md:bottom-0 md:w-[400px] md:border-l md:border-border md:pt-0 md:shadow-2xl",
        !abierto && "hidden",
      )}
    >
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-border px-3">
        <Bot className="size-5 text-primary" />
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">Preguntale al asistente</h2>
        <Button variant="ghost" size="icon" className="size-10" onClick={onCerrar} aria-label="Cerrar el asistente"><X /></Button>
      </div>
      <p className="shrink-0 border-b border-border px-3 py-2 text-[12.5px] text-muted-foreground">
        {contexto ? <>Trabaja sobre: <b className="text-foreground">{contexto}</b></> : "Sin presupuesto abierto: contesta consultas (pendientes, deudas, obras)."}
      </p>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </aside>
  );
}

type Chat = ReturnType<typeof useChat>;
type Detalle = NonNullable<ReturnType<typeof useConversacion>["data"]>;

/**
 * El chat adentro del cajón: el hilo, lo que espera confirmación y el cuadro de escribir. Lo
 * usan el cajón general y el del presupuesto (que le pasa su propio `chat`, porque el formulario
 * se frena mientras el asistente trabaja).
 */
export function CuerpoChat({ id, chat, detalle, antes, vacio, compositor, textoInicial }: {
  id: string;
  chat: Chat;
  detalle: Detalle | null;
  /** Antes de mandar (el cotizador guarda lo que está en pantalla). */
  antes?: () => Promise<void>;
  vacio: ReactNode;
  compositor?: React.Ref<CompositorApi>;
  textoInicial?: string;
}) {
  const ocupado = chat.respondiendo || !!detalle?.conversacion.trabajando;
  const [cajaRef, contenidoRef] = useSeguirAbajo(id, ocupado);
  const acciones = useMemo(() => {
    const porId = new Map(chat.acciones.map((a) => [a.id, a]));
    for (const a of detalle?.acciones ?? []) porId.set(a.id, a);
    return [...porId.values()].filter((a) => ["propuesta", "presentada", "ejecutando"].includes(a.estado)).sort((a, b) => b.numero - a.numero).slice(0, 2);
  }, [chat.acciones, detalle?.acciones]);
  useEffect(() => {
    if (chat.error) toast.error(chat.error);
  }, [chat.error]);
  const propia = detalle?.conversacion.propia ?? true;
  return (
    <>
      <div ref={cajaRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        <div ref={contenidoRef} className="space-y-4">
          {(detalle?.items.length ?? 0) === 0 && !ocupado && vacio}
          <Hilo items={detalle?.items ?? []} enVivo={chat.enVivo} respondiendo={ocupado} />
          {!ocupado && acciones.map((a) => <TarjetaAccion key={a.id} accion={a} onDecidir={(aid, d) => void chat.decidir(aid, d)} ocupado={chat.respondiendo} />)}
        </div>
      </div>
      {propia ? (
        <Compositor
          ref={compositor}
          key={id}
          conversacionId={id}
          textoInicial={textoInicial}
          respondiendo={ocupado}
          onEnviar={async (texto, adjuntos) => { if (antes) await antes(); return chat.enviar(texto, adjuntos); }}
          onParar={chat.respondiendo ? chat.parar : undefined}
          transcripcionDisponible
        />
      ) : (
        <p className="border-t border-border p-3 text-center text-[13px] text-muted-foreground">Conversación de otra persona: sólo lectura.</p>
      )}
    </>
  );
}

const SUGERENCIAS = ["Qué tengo pendiente hoy?", "Cuánto nos debe ", "En qué quedó la obra de "];

/** Las consultas sin presupuesto: una conversación propia del cajón, que se crea al mandar. */
// Un texto que llega de afuera (abrir con un texto) va escrito, no se manda solo: el cajón se
// vuelve a montar con él (`key` en el proveedor) y la conversación recordada se relee.
function ChatGeneral({ semilla }: { semilla: { texto: string; n: number } | null }) {
  const [guardada, setId] = useState<string | null>(() => (typeof window === "undefined" ? null : leerGuardada()));
  const detalle = useConversacion(guardada);
  // La conversación recordada ya no se puede abrir (se archivó o se borró): se empieza otra.
  const id = guardada && !detalle.error ? guardada : null;
  const chat = useChat(id);
  const crear = useCrearConversacion();
  const compositor = useRef<CompositorApi>(null);
  // Lo escrito antes de que exista la conversación: se manda apenas se crea (con el id nuevo).
  const pendiente = useRef<string | null>(null);
  const [borrador, setBorrador] = useState(semilla?.texto ?? "");
  const { reiniciar, enviar } = chat;

  useEffect(() => {
    if (guardada && detalle.error) guardar(null);
  }, [guardada, detalle.error]);
  useEffect(() => {
    if (!id || !pendiente.current) return;
    const texto = pendiente.current;
    pendiente.current = null;
    void enviar(texto);
  }, [id, enviar]);

  const empezar = (texto: string) => {
    const t = texto.trim();
    if (!t || crear.isPending) return;
    crear.mutate(undefined, {
      onSuccess: ({ conversacion }) => {
        guardar(conversacion.id);
        pendiente.current = t;
        reiniciar();
        setBorrador("");
        setId(conversacion.id);
      },
      onError: (e) => toast.error(e.message),
    });
  };
  const nueva = () => {
    guardar(null);
    reiniciar();
    setId(null);
    setBorrador("");
  };

  const b = detalle.data?.borrador ?? null;
  const conPresupuesto = !!(b && (b.odooVentaNombre || b.datos.cliente.razonSocial || b.datos.obra.direccion));
  const sugerencias = (
    <div className="flex flex-wrap gap-1.5">
      {SUGERENCIAS.map((s) => (
        <Button key={s} variant="outline" className="h-9 rounded-full px-3 text-[13px]" onClick={() => (id ? compositor.current?.poner(s) : setBorrador(s))}>{s.trim()}</Button>
      ))}
    </div>
  );

  return (
    <>
      <div className="flex shrink-0 items-center justify-end gap-1 border-b border-border px-2 py-1 text-[13px]">
        {id && conPresupuesto && (
          <Link href={`/comercial/presupuestos?c=${id}`} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 hover:bg-muted"><Calculator className="size-3.5" /> Abrir en Presupuestos</Link>
        )}
        {id && (
          <Link href={`/comercial/asistente?c=${id}`} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 hover:bg-muted"><Maximize2 className="size-3.5" /> Pantalla completa</Link>
        )}
        <Button variant="ghost" className="h-9 gap-1 px-2 text-[13px]" onClick={nueva} disabled={!id}><Plus className="size-3.5" /> Nueva</Button>
      </div>
      {id ? (
        <CuerpoChat id={id} chat={chat} detalle={detalle.data ?? null} compositor={compositor} textoInicial={semilla?.texto}
          vacio={<div className="flex flex-col gap-2 text-[14px] text-muted-foreground"><p>Preguntale por un cliente, un presupuesto o lo pendiente del día.</p>{sugerencias}</div>} />
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <div className="flex flex-col gap-3 text-[14px] text-muted-foreground">
              <p>Preguntale por un cliente, un presupuesto o lo pendiente del día. Para trabajar sobre un presupuesto, abrilo en Presupuestos y tocá «Preguntale al asistente» ahí.</p>
              {sugerencias}
            </div>
          </div>
          <form className="flex items-end gap-2 border-t border-border p-3" onSubmit={(e) => { e.preventDefault(); empezar(borrador); }}>
            <textarea value={borrador} onChange={(e) => setBorrador(e.target.value)} placeholder="Preguntale algo…" rows={2} aria-label="Preguntale algo"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); empezar(borrador); } }}
              className="min-h-11 flex-1 resize-none rounded-lg border border-input bg-background p-2.5 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            <Button type="submit" size="icon" className="size-11 bg-hd-boton text-white hover:bg-hd-boton-hover" disabled={!borrador.trim() || crear.isPending} aria-label="Mandar">
              {crear.isPending ? <Loader2 className="animate-spin" /> : <Send />}
            </Button>
          </form>
        </>
      )}
    </>
  );
}
