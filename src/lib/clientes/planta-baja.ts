// La planta baja en la foto de la fachada (JS, 08/12): «hay veces que se cotiza estándar y termina
// siendo doble altura; si el primer balcón está alto, ya sabemos que es doble altura». La
// bandeja estándar va entre 2,5 y 3,5 m (la altura exacta la define oficina técnica); con la
// planta baja de doble altura, la bandeja va más alta y el metro lineal es otro.
//
// La IA mira la foto de Street View con el frente marcado en naranja y dice cómo es la planta
// baja de ESE edificio. Tomás lo usa para no preguntarle la altura al cliente cuando se ve clara.

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { anotarGasto } from "../ia/gasto.ts";

const MODELO = "claude-opus-5-5";

export const PLANTAS_BAJAS = ["normal", "doble", "no_se_ve"] as const;
export type PlantaBaja = (typeof PLANTAS_BAJAS)[number];

export const SISTEMA_PLANTA_BAJA = `Mirás fotos de Street View de edificios de Buenos Aires para una empresa que arma bandejas de protección peatonal: la estructura que va sobre la vereda, a lo largo del frente, a la altura del primer piso, para que no le caiga nada a la gente que pasa.

En la foto hay una franja marcada con una línea naranja punteada. Se calculó con el plano del catastro y apunta al edificio de la obra (o casa, o local), pero puede estar corrida o ser un poco más ancha o angosta (hasta unos 60 píxeles), porque el plano y la foto no coinciden exacto. El edificio de la obra es el que más se superpone con la franja: nunca elijas otro.

1. Los bordes: dónde están, en la foto, el borde izquierdo y el borde derecho de la fachada de ese edificio a la altura de la vereda (donde termina y empieza el vecino: la medianera, un cambio de material, de color o de altura, el límite del portón o de la reja). En píxeles horizontales, de 0 (izquierda) al ancho de la imagen (derecha). Si la franja ya coincide con un borde, dejalo igual. Si un borde no se distingue (está tapado o sigue fuera de la foto), devolvé el de la franja tal cual.

2. La planta baja de ese edificio:
- normal: la planta baja tiene la altura de un piso común (unos 2,5 a 4 m). El primer balcón, la primera losa, la marquesina o las ventanas del primer piso están apenas arriba de las puertas y vidrieras de la planta baja. Una casa de dos plantas, un edificio de departamentos con hall de entrada común o un local con vidriera de un piso son «normal».
- doble: la planta baja es de doble altura, como de dos pisos: el primer balcón o la primera losa están bastante más arriba de lo común (unos 5 m o más). Pasa en locales con vidrieras o portones muy altos, entrepisos a la vista, halls de entrada altos, galpones, bancos, cocheras altas y edificios con un basamento alto.
- no_se_ve: el edificio marcado está tapado (árboles, camiones, un andamio, una lona), la foto no lo muestra bien, la franja no cae sobre un edificio, o no se puede distinguir con seguridad. Ante la duda, no_se_ve.

En «detalle», una frase corta para el equipo técnico sobre ese edificio, en castellano rioplatense, con lo que se ve («Planta baja con locales de un piso; el primer balcón está a la altura común.», «El local de planta baja tiene vidriera de doble altura con entrepiso.»). No inventes medidas exactas.`;

const Lectura = z.object({ izquierda: z.number(), derecha: z.number(), planta_baja: z.enum(PLANTAS_BAJAS), detalle: z.string() });

export type LecturaFachada = { plantaBaja: PlantaBaja; detalle: string; bordes: [number, number] | null };

/**
 * Lo que la IA ve en la foto con la franja punteada (JS, 08/12): los bordes reales del edificio
 * (para corregir el desfasaje entre el catastro y la foto) y cómo es la planta baja. `franja`: los
 * bordes calculados, que van en el pedido. Puede tirar (red, API).
 */
export async function leerFachada(jpg: Buffer, franja: [number, number] | null): Promise<LecturaFachada> {
  const respuesta = await new Anthropic().messages.parse({
    model: MODELO,
    max_tokens: 4000,
    system: SISTEMA_PLANTA_BAJA,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpg.toString("base64") } },
        {
          type: "text",
          text: franja
            ? `La franja calculada va de x=${Math.round(franja[0])} a x=${Math.round(franja[1])} a la altura de la vereda (la imagen mide 640 de ancho). Dónde están los bordes reales del edificio al que apunta, y cómo es su planta baja?`
            : "No hay franja: el edificio de la obra es el del centro de la foto. Devolvé izquierda 0 y derecha 0, y decí cómo es su planta baja.",
        },
      ],
    }],
    // Ubicar dos bordes y elegir entre tres: con un pensamiento medio alcanza (~3 s).
    output_config: { effort: "medium", format: zodOutputFormat(Lectura) },
  });
  await anotarGasto({ origen: "fachada", modelo: MODELO, uso: respuesta.usage });
  const l = respuesta.parsed_output;
  if (respuesta.stop_reason === "refusal" || !l) return { plantaBaja: "no_se_ve", detalle: "No se pudo leer la foto.", bordes: null };
  return { plantaBaja: l.planta_baja, detalle: l.detalle.trim().slice(0, 300), bordes: franja ? [l.izquierda, l.derecha] : null };
}
