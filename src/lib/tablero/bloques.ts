// Agrupación de asignaciones en "bloques" y colocación en la grilla semanal.
//
// Una obra de varias jornadas son N registros de asignación (uno por día). En el
// tablero se ven como UNA sola tarjeta que abarca las celdas contiguas: se arrastra
// completa y se mueven todos sus días juntos. Este módulo hace esa traducción.
//
// REGLA DE NEGOCIO: las obras se planifican en días corridos y el domingo no se
// trabaja, así que "el día siguiente" saltea el domingo. La discontinuidad real se
// registra después en los partes diarios, no acá.

import { addDays, format, parseISO } from "date-fns";
import type {
  AsignacionTablero,
  DatosTarea,
  EstadoAsignacion,
  OrigenAsignacion,
} from "./tipos";

export function esDomingo(fecha: string): boolean {
  return parseISO(fecha).getDay() === 0;
}

/** Día laboral siguiente (saltea domingo). */
export function siguienteDiaLaboral(fecha: string): string {
  const d = addDays(parseISO(fecha), 1);
  return format(d.getDay() === 0 ? addDays(d, 1) : d, "yyyy-MM-dd");
}

/**
 * ¿`b` sigue a `a` sin hueco? El domingo no cuenta como hueco —una obra de viernes a
 * lunes es continua— pero si ESE domingo se trabajó, tampoco lo corta: vale tanto el día
 * calendario siguiente como el día laboral siguiente.
 */
export function sonContiguas(a: string, b: string): boolean {
  return b === format(addDays(parseISO(a), 1), "yyyy-MM-dd") || b === siguienteDiaLaboral(a);
}

/**
 * Las N fechas corridas que ocuparía una obra que arranca en `inicio`.
 *
 * `permitirDomingo` sólo habilita ARRANCAR en domingo, y se pasa únicamente cuando el
 * drop cayó sobre una columna de domingo ya activa (la canaleta colapsada no acepta
 * drop). Los días siguientes siguen salteando el domingo: que a veces se trabaje el
 * domingo no lo vuelve un día laboral por defecto, y una obra de 4 jornadas soltada un
 * jueves no debería comerse el fin de semana sola.
 */
export function fechasDeJornadas(
  inicio: string,
  n: number,
  opts: { permitirDomingo?: boolean } = {},
): string[] {
  const fechas: string[] = [];
  // Si el drop cae en domingo, la obra arranca el lunes — salvo que se pida lo contrario.
  let f =
    esDomingo(inicio) && !opts.permitirDomingo
      ? format(addDays(parseISO(inicio), 1), "yyyy-MM-dd")
      : inicio;
  for (let i = 0; i < n; i++) {
    fechas.push(f);
    f = siguienteDiaLaboral(f);
  }
  return fechas;
}

export type Bloque = {
  /** Estable mientras no cambien los ids: sirve de key de React y de id de drag. */
  key: string;
  ids: number[];
  /**
   * De qué base salieron sus días. Un bloque es siempre homogéneo —la clave de
   * agrupación separa obras de tareas— así que alcanza con mirarlo una vez para saber
   * a qué backend mandar la escritura.
   */
  origen: OrigenAsignacion;
  /** 0 en un bloque de tarea. */
  otId: number;
  /** Presente sólo cuando `origen` es "tarea". */
  tarea?: DatosTarea;
  cuadrillaId: number | null;
  /** Fechas del bloque, ordenadas y corridas. */
  fechas: string[];
  /** Parte diario de cada día, en el mismo orden que `ids` y `fechas`. null = abierto. */
  partes: (number | null)[];
  /** Fracción que ocupa por día (un bloque multi-jornada ocupa 1,00 en cada día). */
  fraccion: number;
  /** La fracción real de cada día, que es la que se edita y la que suma capacidad. */
  fraccionesPorDia: number[];
  estado: EstadoAsignacion;
  ordenDia: number;
  notas: string | null;
  /**
   * Por qué el bloque no se desplaza, o null si se puede mover. Es el motivo del primer
   * día que lo tenga.
   *
   * NO CORTA EL BLOQUE, a diferencia de la fracción. Hoy se fija la tarjeta entera —el
   * menú no ofrece otra cosa— así que un bloque con unos días fijos y otros no todavía no
   * existe. Si mañana se fija un solo día (el campo lo soporta), la tarjeta entera queda
   * trabada: es el error seguro, no el peligroso, y se arregla cortando acá.
   */
  motivoFija: string | null;
  /**
   * Va a la tarde: en el casillero se dibuja ABAJO y deja libre el espacio de arriba para
   * otra obra (Sistemas #19, pedido de Juan). Sólo tiene sentido en una jornada parcial;
   * en una de día entero no cambia nada porque la tarjeta llena la celda. Un bloque es
   * "de tarde" si TODOS sus días lo son.
   */
  tarde: boolean;
  multiDia: boolean;
  /**
   * Es un tramo de APOYO a la principal de la obra (docs/tablero-planificacion/apoyo.md).
   * Un bloque es siempre homogéneo: la clave de agrupación separa apoyos de principales,
   * así que una tarjeta nunca mezcla días de una y de otra.
   */
  apoyo: boolean;
};

/**
 * Agrupa las asignaciones de una misma OT y cuadrilla en tramos de días corridos.
 * Dos tramos separados de la misma OT (p. ej. lunes y jueves) dan dos bloques: cada
 * uno se arrastra por su cuenta.
 */
export function agruparBloques(asignaciones: AsignacionTablero[]): Bloque[] {
  const porGrupo = new Map<string, AsignacionTablero[]>();
  for (const a of asignaciones) {
    // Una tarea operativa se agrupa por su grupo_id, no por otId —que en ella es 0—:
    // si no, TODAS las tareas de una cuadrilla caerían en el mismo grupo y se leerían
    // como una sola tarjeta de varios días. El prefijo mantiene los dos espacios de id
    // separados: la obra 7 y la tarea 7 no son lo mismo.
    const propietario = a.tarea ? `t${a.tarea.grupoId}` : `o${a.otId}`;
    // El apoyo va en la clave: los días de apoyo nunca se pegan a los de la principal en
    // la misma tarjeta, ni siquiera si alguien dejara las dos en la misma cuadrilla. Son
    // cosas distintas: una suma días a la obra y la otra no.
    const k = `${propietario}:${a.cuadrillaId ?? "sin"}:${a.apoyo === true ? "apoyo" : "principal"}`;
    const lista = porGrupo.get(k);
    if (lista) lista.push(a);
    else porGrupo.set(k, [a]);
  }

  const bloques: Bloque[] = [];
  for (const lista of porGrupo.values()) {
    const ordenadas = [...lista].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.id - b.id));
    let tramo: AsignacionTablero[] = [];

    const cerrar = () => {
      if (tramo.length === 0) return;
      const primera = tramo[0];
      bloques.push({
        // El prefijo va en la key porque es id de drag y key de React: sin él, la obra
        // y la tarea que compartieran número de id colisionarían en el DnD.
        key: `${primera.tarea ? "t" : "o"}${tramo.map((t) => t.id).join("-")}`,
        origen: (primera.origen ?? "ot") as OrigenAsignacion,
        tarea: primera.tarea,
        ids: tramo.map((t) => t.id),
        partes: tramo.map((t) => t.parteId),
        otId: primera.otId,
        cuadrillaId: primera.cuadrillaId,
        fechas: tramo.map((t) => t.fecha),
        fraccion: tramo.length > 1 ? 1 : primera.fraccion,
        fraccionesPorDia: tramo.map((t) => t.fraccion),
        // Un bloque es tentativo mientras alguno de sus días lo sea.
        estado: tramo.every((t) => t.estado === "confirmada") ? "confirmada" : "tentativa",
        ordenDia: primera.ordenDia,
        notas: primera.notas,
        // Alcanza con que UN día esté fijo para que la tarjeta no se arrastre: moverla
        // movería ese día también.
        motivoFija: tramo.find((t) => t.motivoFija)?.motivoFija ?? null,
        tarde: tramo.every((t) => t.tarde === true),
        multiDia: tramo.length > 1,
        apoyo: primera.apoyo === true,
      });
      tramo = [];
    };

    for (const a of ordenadas) {
      const previa = tramo[tramo.length - 1];
      // Corta por hueco en el calendario Y por cambio de fracción.
      //
      // Lo segundo es por la altura: una tarjeta es UN rectángulo, y desde que el alto
      // dice cuánto ocupa la jornada no puede medir alto el lunes y bajo el miércoles.
      // Una obra de 2,5 jornadas se guarda como [1, 1, ½] y ahora se ve como lo que es:
      // una tarjeta de dos días llena y otra de media. El costo es que esos dos tramos
      // se arrastran por separado; en cinco meses de datos hay UNA obra así.
      if (previa && (!sonContiguas(previa.fecha, a.fecha) || previa.fraccion !== a.fraccion)) {
        cerrar();
      }
      tramo.push(a);
    }
    cerrar();
  }

  return bloques;
}

/**
 * Lo planificado de una obra, sumando todos sus tramos.
 *
 * `ultimoDia` es lo que hace falta para el techo: el cliente pide el trabajo TERMINADO,
 * así que la fecha contra la que se mide es la del último día, no la del bloque que se
 * está tocando. Ver src/lib/tablero/ventana.ts.
 */
export type PlanObra = {
  /** Días DISTINTOS con principal: la obra de 3 días con un apoyo el martes sigue en 3. */
  dias: number;
  /** Tarjetas de la principal (tramos separados). Los apoyos no parten la obra. */
  tramos: number;
  primerDia: string | null;
  ultimoDia: string | null;
};

/**
 * Cuántos días y cuántos tramos tiene planificada cada obra, a partir de sus bloques.
 *
 * SIN APOYOS Y POR DÍAS DISTINTOS (apoyo.md). Antes sumaba `fechas.length` de cada bloque:
 * con un apoyo la obra de 3 días se leía "4 d" y "partida en 2", y el aviso de obra partida
 * saltaba por una tarjeta que no es un tramo de la obra. Contar días distintos protege
 * además del caso de dos principales el mismo día (edición a mano en Odoo).
 *
 * Las tareas operativas tampoco entran: no son obras (su otId es 0).
 */
export function planDeObras(bloques: Iterable<Bloque>): Map<number, PlanObra> {
  const dias = new Map<number, Set<string>>();
  const mapa = new Map<number, PlanObra>();
  for (const b of bloques) {
    if (b.apoyo || b.origen === "tarea" || !b.otId) continue;
    const set = dias.get(b.otId) ?? new Set<string>();
    for (const f of b.fechas) set.add(f);
    dias.set(b.otId, set);
    const actual = mapa.get(b.otId) ?? { dias: 0, tramos: 0, primerDia: null, ultimoDia: null };
    const fechas = [...b.fechas].sort();
    mapa.set(b.otId, {
      dias: set.size,
      tramos: actual.tramos + 1,
      // El primero y el último de la obra ENTERA, no del tramo: una obra partida en dos
      // tramos termina cuando termina el segundo, y el techo se mide contra eso.
      primerDia: actual.primerDia && actual.primerDia < fechas[0] ? actual.primerDia : fechas[0],
      ultimoDia:
        actual.ultimoDia && actual.ultimoDia > fechas[fechas.length - 1] ? actual.ultimoDia : fechas[fechas.length - 1],
    });
  }
  return mapa;
}

/**
 * La primera tarjeta PRINCIPAL de una obra: la que abre la ficha cuando se llega a la obra
 * por su id y no por una tarjeta (buscador, "seguir"). Un apoyo nunca: la ficha de la obra
 * es la de quien la lleva.
 */
export function primerBloqueDeObra(bloques: Iterable<Bloque>, otId: number): Bloque | null {
  let primero: Bloque | null = null;
  for (const b of bloques) {
    if (b.otId !== otId || b.origen === "tarea" || b.apoyo) continue;
    if (!primero || b.fechas[0].localeCompare(primero.fechas[0]) < 0) primero = b;
  }
  return primero;
}

export type Colocacion = {
  /** Índice (0-based) de la primera columna visible que ocupa el bloque. */
  colInicio: number;
  /** Cantidad de columnas visibles que abarca. */
  span: number;
  /** El bloque empieza antes / termina después del rango visible. */
  vieneDeAntes: boolean;
  sigueDespues: boolean;
};

/**
 * Ubica un bloque sobre las columnas visibles. Si el domingo está oculto, un bloque
 * de viernes a lunes abarca tres columnas contiguas (vie, sáb, lun): el span se mide
 * sobre lo que se ve, no sobre el calendario.
 * Devuelve null si el bloque no toca el rango visible.
 */
export function colocarBloque(fechas: string[], fechasVisibles: string[]): Colocacion | null {
  const indices = fechas
    .map((f) => fechasVisibles.indexOf(f))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
  if (indices.length === 0) return null;

  const colInicio = indices[0];
  const colFin = indices[indices.length - 1];
  return {
    colInicio,
    span: colFin - colInicio + 1,
    vieneDeAntes: fechas[0] < fechasVisibles[0],
    sigueDespues: fechas[fechas.length - 1] > fechasVisibles[fechasVisibles.length - 1],
  };
}

/**
 * Alto mínimo de una tarjeta, en fracción de jornada.
 *
 * La escala de fracciones va de 0,10 a 1: diez veces. Proporcional puro, con la celda en
 * 96px, una jornada "mín" mediría 9px y no entraría ni la dirección — y el 16% de las
 * jornadas son de ¼ o menos. Por debajo de este piso la altura deja de ser proporcional
 * y el glifo (¼, mín) es el que distingue. Vale un cuarto de celda a propósito:
 * así las cuatro tarjetas del día más cargado que existe en los datos entran justas sin
 * comprimir nada. Es una mentira consciente y acotada: sin ella
 * el 16% de las tarjetas serían ilegibles, que es peor que no poder distinguir ¼ de mín.
 */
const PISO_ALTO = 0.25;

export type Ubicacion = {
  bloque: Bloque;
  colocacion: Colocacion;
  /** Desde dónde arranca, en fracción de jornada (0 = borde de arriba de la celda). */
  top: number;
  /** Cuánto mide, en fracción de jornada. */
  alto: number;
};

/**
 * Ubica los bloques de una fila con ALTURA PROPORCIONAL A LA FRACCIÓN.
 *
 * LA CELDA VALE 1,00 JORNADA y las tarjetas se reparten adentro: una jornada completa la
 * llena, media ocupa la mitad, y el hueco que queda se ve. Antes todas medían lo mismo y
 * la única diferencia era un glifo de 9px en la esquina — el canal más débil que hay para
 * un dato que se mira todo el tiempo, y una de cada cuatro jornadas es parcial.
 *
 * El orden de apilado sigue representando el orden previsto del día (x_orden_dia), igual
 * que cuando esto repartía carriles.
 *
 * La fila NO CRECE cuando un día se pasa de 1,00 (pasa en el 20% de las celdas, con un
 * máximo visto de 3,00): las tarjetas se comprimen para entrar y la celda ya se marca en
 * rojo. Es el mismo criterio que el riel de ocupación —"pasado el 100% importa QUE se
 * pasó, no cuánto"— y mantiene todas las filas de la misma altura, que es lo que permite
 * comparar cuadrillas sin scrollear.
 *
 * Y CUANDO ALGO NO ENTRA, lo que se achica es el grupo de tarjetas encadenadas entre sí,
 * nunca la fila entera: un día mal encajado no puede cambiarle el tamaño a otro día que
 * está perfecto. Ver el paso 5.
 *
 * Devuelve todo en fracciones de jornada, no en píxeles: cuánto mide una jornada en
 * pantalla lo decide la grilla.
 */
export function repartirPorAltura(bloques: Bloque[], fechasVisibles: string[]): Ubicacion[] {
  const ubicados = bloques
    .map((bloque) => ({ bloque, colocacion: colocarBloque(bloque.fechas, fechasVisibles) }))
    .filter((x): x is { bloque: Bloque; colocacion: Colocacion } => x.colocacion !== null)
    .sort(
      (a, b) =>
        a.colocacion.colInicio - b.colocacion.colInicio ||
        a.bloque.ordenDia - b.bloque.ordenDia ||
        a.bloque.ids[0] - b.bloque.ids[0],
    );

  const columnasDe = (c: Colocacion) =>
    Array.from({ length: c.span }, (_, i) => c.colInicio + i);

  // 1. Alto que le tocaría a cada uno por su fracción, con el piso aplicado.
  const natural = ubicados.map(({ bloque }) => Math.max(bloque.fraccion, PISO_ALTO));

  // 2. Cuánto se pide en cada columna. Si un día pide más de una jornada, todo lo de ESE
  //    día se comprime por igual. Se calcula por columna y no por fila entera para que un
  //    lunes sobreasignado no achique también la tarjeta del viernes.
  const pedido = new Map<number, number>();
  ubicados.forEach(({ colocacion }, i) => {
    for (const c of columnasDe(colocacion)) pedido.set(c, (pedido.get(c) ?? 0) + natural[i]);
  });

  // 3. Un bloque de varios días toma la compresión MÁS FUERTE de los días que toca: tiene
  //    que entrar en todos, y es un solo rectángulo.
  const alto = ubicados.map(({ colocacion }, i) => {
    const escala = Math.min(
      1,
      ...columnasDe(colocacion).map((c) => 1 / Math.max(1, pedido.get(c) ?? 1)),
    );
    return natural[i] * escala;
  });

  // 4. Apilado: cada bloque baja hasta el primer hueco libre entre los que comparten
  //    alguna columna con él. Es lo mismo que hacían los carriles, pero con alturas
  //    distintas en vez de con casilleros iguales.
  const puestos: { columnas: number[]; top: number; alto: number }[] = [];
  const tops = ubicados.map(({ colocacion }, i) => {
    const columnas = columnasDe(colocacion);
    const vecinos = puestos.filter((p) => p.columnas.some((c) => columnas.includes(c)));
    // Candidatos: el borde de arriba y el pie de cada vecino. Gana el primero donde entre.
    const candidatos = [0, ...vecinos.map((v) => v.top + v.alto)].sort((a, b) => a - b);
    const libre = (top: number) =>
      vecinos.every((v) => top + alto[i] <= v.top + 1e-6 || top >= v.top + v.alto - 1e-6);
    // LA DE LA TARDE VA AL FONDO (Sistemas #19): prueba desde abajo —pegada al piso de la
    // celda o justo arriba de un vecino— y se queda con el hueco más bajo donde entre. Si
    // no entra en ninguno (el día está lleno), se apila como cualquier otra.
    const deTarde = ubicados[i].bloque.tarde && alto[i] < 1 - 1e-6
      ? [1 - alto[i], ...vecinos.map((v) => v.top - alto[i])]
          .filter((t) => t >= -1e-6)
          .sort((a, b) => b - a)
          .find(libre)
      : undefined;
    const top = deTarde !== undefined ? Math.max(0, deTarde) : candidatos.find(libre) ?? candidatos[candidatos.length - 1];
    puestos.push({ columnas, top, alto: alto[i] });
    return top;
  });

  // 5. Red de seguridad, ACOTADA AL GRUPO QUE NO ENTRA.
  //
  // El apilado puede pasarse del alto de la celda aunque las alturas sumen 1,00, porque un
  // bloque de varios días lleva UN solo `top` a todos sus días: hereda el del día más
  // cargado y en otro día ese desplazamiento deja abajo menos lugar del que hace falta.
  //
  // ESTO ANTES ESCALABA LA FILA ENTERA y era el bug: un día mal encajado achicaba semanas
  // de esa cuadrilla, en días que no tenían nada que ver. Medido en el tablero real —
  // cuadrilla 2, obra del 12 al 14 de septiembre— dejaba el 8 de septiembre dibujado al
  // 75% sin ninguna señal. Invisible desde adentro: sólo se detectó midiendo píxeles.
  //
  // Ahora el ajuste va por GRUPO CONECTADO: dos bloques están en el mismo grupo si
  // comparten una columna, directa o transitivamente. Un bloque de varios días es
  // justamente lo que encadena días vecinos, así que el grupo es exactamente el conjunto
  // de tarjetas que se empujan entre sí. Lo que no está encadenado no se entera.
  //
  // NO SE REORDENA para hacerlo entrar. Colocar los multi-día primero resolvería más
  // casos, pero cambiaría qué tarjeta va arriba de cuál, y ese orden es el orden previsto
  // del día: es información, no acomodo. Antes que mentir sobre el orden, se achica.
  const padre = ubicados.map((_, i) => i);
  const raiz = (i: number): number => {
    while (padre[i] !== i) {
      padre[i] = padre[padre[i]];
      i = padre[i];
    }
    return i;
  };
  const primeroEnColumna = new Map<number, number>();
  ubicados.forEach(({ colocacion }, i) => {
    for (const c of columnasDe(colocacion)) {
      const otro = primeroEnColumna.get(c);
      if (otro === undefined) primeroEnColumna.set(c, i);
      else {
        const a = raiz(i);
        const b = raiz(otro);
        if (a !== b) padre[a] = b;
      }
    }
  });

  const fondoDe = new Map<number, number>();
  ubicados.forEach((_, i) => {
    const r = raiz(i);
    fondoDe.set(r, Math.max(fondoDe.get(r) ?? 1, tops[i] + alto[i]));
  });

  // Que quede dicho. Hasta ahora esto fallaba en silencio y se manifestaba como tarjetas
  // más chicas de lo que decían, que es de las cosas más difíciles de ver que hay.
  for (const [r, fondo] of fondoDe) {
    if (fondo <= 1 + 1e-6) continue;
    const delGrupo = ubicados.filter((_, i) => raiz(i) === r);
    console.warn(
      `[tablero] el apilado de la cuadrilla ${delGrupo[0]?.bloque.cuadrillaId ?? "?"} no entra en la celda ` +
        `(pide ${fondo.toFixed(2)} jornadas): se achica al ${Math.round((100 / fondo))}% el grupo de ` +
        `${delGrupo.length} tarjeta(s) entre ${delGrupo[0]?.bloque.fechas[0]} y ` +
        `${delGrupo[delGrupo.length - 1]?.bloque.fechas.at(-1)}. El resto de la fila no se toca.`,
    );
  }

  return ubicados.map(({ bloque, colocacion }, i) => {
    const fondo = fondoDe.get(raiz(i)) ?? 1;
    const ajuste = fondo > 1 ? 1 / fondo : 1;
    return {
      bloque,
      colocacion,
      top: tops[i] * ajuste,
      alto: alto[i] * ajuste,
    };
  });
}
