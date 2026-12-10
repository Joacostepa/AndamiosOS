"use client";

import { useCallback, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import type { AccionVista, BorradorVista, Evento, PdfVista } from "@/lib/asistente/eventos";
import type { ItemChat } from "@/lib/asistente/vista";
import type { ConversacionListada } from "@/lib/asistente/datos";
import type { VinculoCharla } from "@/lib/cotizador-rapido/charla";

// El asistente comercial del lado de la pantalla.
//
// La charla guardada viene de la API (useConversacion). Mientras el asistente responde, lo que
// llega por el stream (texto, herramientas, borrador, acciones, PDFs) se muestra en vivo; al
// terminar el turno se vuelve a leer la conversación y lo guardado reemplaza a lo provisorio.

async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Error ${res.status}`);
  }
  return (await res.json()) as T;
}

const BASE = "/api/comercial/asistente";

export type DetalleConversacion = {
  /** trabajando: hay un turno corriendo en el servidor (puede no ser el de esta pantalla). */
  /** chat: puede usar el chat del asistente (el cotizador lo abre también quien sólo tiene la bandeja). */
  conversacion: { id: string; titulo: string | null; modelo: string; propia: boolean; trabajando: boolean; chat?: boolean };
  /** La charla de la que salió el presupuesto y lo que se precargó de ella (rediseño de Comercial, etapa 1). */
  charla?: VinculoCharla["charla"];
  precarga?: VinculoCharla["precarga"];
  items: ItemChat[];
  borrador: BorradorVista | null;
  acciones: AccionVista[];
  pdfs: PdfVista[];
  /** El último mensaje para el cliente: en vivo llega por el stream, al recargar sale de acá. */
  whatsapp: string | null;
};

export function useConversaciones() {
  return useQuery({
    queryKey: ["asistente-conversaciones"],
    queryFn: async () => (await pedir<{ conversaciones: ConversacionListada[] }>(`${BASE}/conversaciones`)).conversaciones,
    staleTime: 30_000,
  });
}

export function useCrearConversacion() {
  const qc = useQueryClient();
  return useMutation<{ conversacion: { id: string } }, Error, void>({
    mutationFn: () => pedir(`${BASE}/conversaciones`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["asistente-conversaciones"] }),
  });
}

/** Buscar en título, cliente, obra, número de Odoo y mensajes (también las archivadas). */
export function useBuscarConversaciones(q: string) {
  const texto = q.trim();
  return useQuery({
    queryKey: ["asistente-buscar", texto],
    queryFn: async () => (await pedir<{ conversaciones: ConversacionListada[] }>(`${BASE}/conversaciones?q=${encodeURIComponent(texto)}`)).conversaciones,
    enabled: texto.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

function refrescarListas(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: ["asistente-conversaciones"] });
  void qc.invalidateQueries({ queryKey: ["asistente-buscar"] });
}

export function useArchivarConversacion() {
  const qc = useQueryClient();
  return useMutation<{ ok: true }, Error, { id: string; archivar: boolean }>({
    mutationFn: ({ id, archivar }) => pedir(`${BASE}/conversaciones/${id}`, { method: "PATCH", body: JSON.stringify({ archivar }) }),
    onSuccess: () => refrescarListas(qc),
  });
}

/** Sólo las que no tienen mensajes; las demás se archivan. */
export function useEliminarConversacion() {
  const qc = useQueryClient();
  return useMutation<{ ok: true }, Error, string>({
    mutationFn: (id) => pedir(`${BASE}/conversaciones/${id}`, { method: "DELETE" }),
    onSuccess: () => refrescarListas(qc),
  });
}

/**
 * seguirTurno: si el servidor está en medio de un turno que esta pantalla no recibe por el
 * stream (se recargó la página a mitad de una respuesta), consulta cada 2,5 s hasta que termine.
 * Mientras esta pantalla recibe el stream va en false: lo guardado se mezclaría con lo en vivo.
 */
export function useConversacion(id: string | null, { seguirTurno = false } = {}) {
  return useQuery({
    queryKey: ["asistente-conversacion", id],
    queryFn: () => pedir<DetalleConversacion>(`${BASE}/conversaciones/${id}`),
    enabled: !!id,
    staleTime: 10_000,
    refetchInterval: (q) => (seguirTurno && q.state.data?.conversacion.trabajando ? 2500 : false),
  });
}

export type Adjunto = { path: string; tipo: string; nombre: string; vista?: string };

/** Achica una foto del celular antes de subirla (el modelo no necesita 12 MP y el 4G agradece). */
async function achicar(archivo: File, lado = 1600): Promise<Blob> {
  if (!archivo.type.startsWith("image/") || archivo.type === "image/gif") return archivo;
  const bmp = await createImageBitmap(archivo).catch(() => null);
  if (!bmp) return archivo;
  const escala = Math.min(1, lado / Math.max(bmp.width, bmp.height));
  if (escala === 1 && archivo.size < 1_500_000) return archivo;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * escala);
  canvas.height = Math.round(bmp.height * escala);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b ?? archivo), "image/jpeg", 0.85));
}

export async function subirAdjunto(conversacionId: string, archivo: File): Promise<Adjunto> {
  const cuerpo = await achicar(archivo);
  const tipo = cuerpo === archivo ? archivo.type : "image/jpeg";
  const destino = await pedir<{ path: string; token: string }>(`${BASE}/adjuntos`, {
    method: "POST",
    body: JSON.stringify({ conversacionId, tipo }),
  });
  const { error } = await createClient().storage.from("comercial").uploadToSignedUrl(destino.path, destino.token, cuerpo, { contentType: tipo });
  if (error) throw new Error(`No se pudo subir ${archivo.name}: ${error.message}`);
  return { path: destino.path, tipo, nombre: archivo.name, vista: tipo.startsWith("image/") ? URL.createObjectURL(cuerpo) : undefined };
}

/** Lo que se ve mientras el asistente responde (antes de que se guarde). */
export type EnVivo = {
  vendedor: { texto: string; adjuntos: Adjunto[] } | null;
  texto: string;
  herramientas: { id: string; etiqueta: string; estado: "inicio" | "ok" | "error" }[];
  pensando: boolean;
  /** El paso en curso según el servidor (evento `progreso`), si lo manda. */
  progreso?: string | null;
  /** Pasó una herramienta desde el último texto: lo que sigue es otra tanda y va en otro párrafo. */
  corte?: boolean;
};

const VACIO: EnVivo = { vendedor: null, texto: "", herramientas: [], pensando: false };

export function useChat(conversacionId: string | null, opciones: { onEvento?: (e: Evento) => void } = {}) {
  const qc = useQueryClient();
  const [enVivo, setEnVivo] = useState<EnVivo>(VACIO);
  const [respondiendo, setRespondiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<BorradorVista | null>(null);
  const [acciones, setAcciones] = useState<AccionVista[]>([]);
  const [pdfs, setPdfs] = useState<PdfVista[]>([]);
  const [whatsapp, setWhatsapp] = useState<string | null>(null);
  const corte = useRef<AbortController | null>(null);
  const onEvento = useRef(opciones.onEvento);
  onEvento.current = opciones.onEvento;

  const procesar = useCallback((e: Evento): boolean => {
    onEvento.current?.(e);
    switch (e.t) {
      case "texto":
        // Cada vuelta del modelo trae su texto sin separador: sin esto se leía "…que viene.Según…".
        setEnVivo((v) => ({
          ...v,
          texto: v.texto + (v.corte && v.texto && !/\s$/.test(v.texto) ? "\n\n" : "") + e.d,
          pensando: false,
          progreso: null,
          corte: false,
        }));
        break;
      case "pensando":
        setEnVivo((v) => ({ ...v, pensando: e.on }));
        break;
      case "herramienta":
        setEnVivo((v) => {
          const otras = v.herramientas.filter((h) => h.id !== e.id);
          return { ...v, herramientas: [...otras, { id: e.id, etiqueta: e.etiqueta, estado: e.estado }], corte: true };
        });
        break;
      case "borrador":
        setBorrador(e.borrador);
        break;
      case "accion":
        setAcciones((a) => [e.accion, ...a.filter((x) => x.id !== e.accion.id)]);
        break;
      case "pdf":
        setPdfs((p) => [e.pdf, ...p.filter((x) => x.id !== e.pdf.id)]);
        break;
      case "whatsapp":
        setWhatsapp(e.texto);
        break;
      case "error":
        setError(e.mensaje);
        break;
      case "continuar":
        return true;
      case "progreso":
        // Lo que el modelo dice que está haciendo (sólo algunos modelos lo mandan).
        setEnVivo((v) => ({ ...v, progreso: e.texto }));
        break;
    }
    return false;
  }, []);

  const correr = useCallback(
    /** Devuelve si el turno llegó a arrancar (si no, quien lo mandó recupera su texto). */
    async (url: string, cuerpo: unknown, vendedor: EnVivo["vendedor"], seguidas = 0): Promise<boolean> => {
      if (!conversacionId) return false;
      let llego = false;
      setError(null);
      setRespondiendo(true);
      setEnVivo({ ...VACIO, vendedor });
      const controlador = new AbortController();
      corte.current = controlador;
      let seguir = false;
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cuerpo),
          signal: controlador.signal,
        });
        if (!res.ok || !res.body) {
          const b = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(b?.error ?? `Error ${res.status}`);
        }
        const lector = res.body.getReader();
        const decodificador = new TextDecoder();
        let resto = "";
        for (;;) {
          const { value, done } = await lector.read();
          if (done) break;
          resto += decodificador.decode(value, { stream: true });
          const partes = resto.split("\n\n");
          resto = partes.pop() ?? "";
          for (const parte of partes) {
            const linea = parte.split("\n").find((l) => l.startsWith("data: "));
            if (!linea) continue;
            try {
              const ev = JSON.parse(linea.slice(6)) as Evento;
              if (ev.t !== "inicio" && ev.t !== "error") llego = true;
              if (procesar(ev)) seguir = true;
            } catch {
              // una línea rota no corta el resto
            }
          }
        }
      } catch (e) {
        if (!controlador.signal.aborted) setError(e instanceof Error ? e.message : "Se cortó la conexión.");
      } finally {
        corte.current = null;
        await qc.invalidateQueries({ queryKey: ["asistente-conversacion", conversacionId] });
        qc.invalidateQueries({ queryKey: ["asistente-conversaciones"] });
        setEnVivo(VACIO);
        setRespondiendo(false);
      }
      // El turno se cortó por tiempo en medio de muchas herramientas: sigue solo, hasta dos
      // veces seguidas (cada vuelta cuesta; sin tope, sólo lo frenaba el gasto del día).
      if (seguir && seguidas < 2) await correr(`${BASE}/chat`, { conversacionId, continuar: true }, null, seguidas + 1);
      else if (seguir) setError("Se cortó por tiempo varias veces seguidas. Escribí «seguí» para que continúe.");
      return llego;
    },
    [conversacionId, procesar, qc],
  );

  const enviar = useCallback(
    (texto: string, adjuntos: Adjunto[] = [], canal: "web" | "voz" = "web") =>
      correr(`${BASE}/chat`, { conversacionId, texto, adjuntos: adjuntos.map(({ path, tipo, nombre }) => ({ path, tipo, nombre })), canal }, { texto, adjuntos }),
    [correr, conversacionId],
  );

  const decidir = useCallback(
    (accionId: string, decision: "confirmar" | "rechazar" | "reintentar") => correr(`${BASE}/acciones/${accionId}`, { decision }, null),
    [correr],
  );

  const parar = useCallback(() => corte.current?.abort(), []);

  /** Al cambiar de conversación, lo en vivo se descarta. */
  const reiniciar = useCallback(() => {
    setBorrador(null);
    setAcciones([]);
    setPdfs([]);
    setWhatsapp(null);
    setError(null);
  }, []);

  return { enVivo, respondiendo, error, borrador, acciones, pdfs, whatsapp, enviar, decidir, parar, reiniciar, setWhatsapp };
}
