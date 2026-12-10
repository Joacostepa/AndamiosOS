// La única caja de IA del presupuesto: «Pegá, adjuntá o pedí un cambio» (rediseño de
// Comercial, etapa 5; propuesta §2.3).
//
// Antes, adentro de un presupuesto había tres cajas de IA que se comportaban distinto. Ahora hay
// una: lo que se escribe o se pega lo lee la IA del cotizador (interpretar.ts). Si es un dato o
// una corrección («poné 20 m, sin técnico de SyH»), llena los campos. Si es otra cosa (una
// tribuna, etapas con fechas, un plan de cuotas: lo que la IA anota en `nota` porque no entra en
// ningún campo), lo pasa escrito al cajón «Preguntale al asistente» y avisa. El chat no se manda
// solo: la persona lo lee y lo manda.

export type LoQueLeyo = {
  /** Datos que completó (campos vacíos). */
  completados: number;
  /** Cambios a datos que ya estaban (se muestran para aplicar o descartar). */
  cambios: number;
  /** Pidió abrir un S0. */
  s0: boolean;
  /** Lo que pidió y no entra en ningún campo. */
  nota: string | null;
};

export type DestinoCaja =
  /** Llenó campos (o propone cambios, o abre un S0). `aviso`: la nota, si no hay asistente. */
  | { a: "campos"; aviso: string | null }
  /** Es más que un dato: el texto va escrito al cajón del asistente. */
  | { a: "asistente"; texto: string; aviso: string }
  /** No encontró nada y no hay asistente para pasárselo. */
  | { a: "nada"; aviso: string };

export function destinoDeLaCaja(leyo: LoQueLeyo, o: { texto: string; puedeChat: boolean }): DestinoCaja {
  const texto = o.texto.trim();
  const hizoAlgo = leyo.completados > 0 || leyo.cambios > 0 || leyo.s0;
  // Sólo se pasa lo escrito: una captura o un PDF sin texto no es un pedido para el chat.
  if (o.puedeChat && texto && (leyo.nota || !hizoAlgo)) {
    return {
      a: "asistente",
      texto,
      aviso: hizoAlgo
        ? "Completé lo que era un dato. El resto es más que un dato: te lo dejé escrito en el asistente."
        : "Eso es más que un dato: te lo dejé escrito en el asistente.",
    };
  }
  if (hizoAlgo) return { a: "campos", aviso: leyo.nota };
  return { a: "nada", aviso: leyo.nota ?? "No encontré datos nuevos en lo que pegaste." };
}
