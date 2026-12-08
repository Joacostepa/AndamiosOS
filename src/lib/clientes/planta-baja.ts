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

const MODELO = "claude-opus-5-5";

export const PLANTAS_BAJAS = ["normal", "doble", "no_se_ve"] as const;
export type PlantaBaja = (typeof PLANTAS_BAJAS)[number];

export const SISTEMA_PLANTA_BAJA = `Mirás fotos de Street View de edificios de Buenos Aires para una empresa que arma bandejas de protección peatonal: la estructura que va sobre la vereda, a lo largo del frente, a la altura del primer piso, para que no le caiga nada a la gente que pasa.

En la foto, el frente del edificio de la obra está marcado con un rayado naranja. Mirá SÓLO ese edificio y decí cómo es su planta baja:
- normal: la planta baja tiene la altura de un piso común (unos 2,5 a 4 m). El primer balcón, la primera losa, la marquesina o las ventanas del primer piso están apenas arriba de las puertas y vidrieras de la planta baja. Una casa de dos plantas, un edificio de departamentos con hall de entrada común o un local con vidriera de un piso son «normal».
- doble: la planta baja es de doble altura, como de dos pisos: el primer balcón o la primera losa están bastante más arriba de lo común (unos 5 m o más). Pasa en locales con vidrieras o portones muy altos, entrepisos a la vista, halls de entrada altos, galpones, bancos, cocheras altas y edificios con un basamento alto.
- no_se_ve: el edificio marcado está tapado (árboles, camiones, un andamio, una lona), la foto no lo muestra bien, el rayado no cae sobre un edificio, o no se puede distinguir con seguridad. Ante la duda, no_se_ve.

En «detalle», una frase corta para el equipo técnico, en castellano rioplatense, con lo que se ve («Planta baja con locales de un piso; el primer balcón está a la altura común.», «El local de planta baja tiene vidriera de doble altura con entrepiso.»). No inventes medidas exactas.`;

const Lectura = z.object({ planta_baja: z.enum(PLANTAS_BAJAS), detalle: z.string() });

/** Cómo es la planta baja del edificio marcado en la foto. Puede tirar (red, API). */
export async function leerPlantaBaja(jpg: Buffer): Promise<{ plantaBaja: PlantaBaja; detalle: string }> {
  const respuesta = await new Anthropic().messages.parse({
    model: MODELO,
    max_tokens: 2000,
    system: SISTEMA_PLANTA_BAJA,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpg.toString("base64") } },
        { type: "text", text: "Cómo es la planta baja del edificio marcado en naranja?" },
      ],
    }],
    // Es mirar una foto y elegir entre tres: con poco pensamiento alcanza.
    output_config: { effort: "low", format: zodOutputFormat(Lectura) },
  });
  const l = respuesta.parsed_output;
  if (respuesta.stop_reason === "refusal" || !l) return { plantaBaja: "no_se_ve", detalle: "No se pudo leer la foto." };
  return { plantaBaja: l.planta_baja, detalle: l.detalle.trim().slice(0, 300) };
}
