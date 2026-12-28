// Reintentar lo que Meta rechaza por un problema suyo de unos segundos (28/12: a una clienta
// no le llegó la respuesta de Tomás ni el texto fijo de disculpa, los dos con «(#2) Service
// temporarily unavailable» en el mismo segundo). Puro, con tests.

/**
 * Los errores de Meta que se van solos: el pedido no se aceptó y conviene probar de nuevo.
 *   2       API Service: caído o saturado un momento
 *   133004  Server temporarily unavailable
 *   131000  Something went wrong (falla desconocida al mandar)
 *   130429  Rate limit hit (demasiados mensajes por segundo desde el número)
 * Lo demás (fuera de las 24 h, número inválido, plantilla mal…) no cambia con reintentar.
 */
const CODIGOS_PASAJEROS = new Set([2, 133004, 131000, 130429]);

export function esErrorPasajero(status: number, codigo: number | null): boolean {
  if (codigo != null) return CODIGOS_PASAJEROS.has(codigo);
  return status === 503;
}

/** Cuánto esperar antes de cada reintento: dos más, unos 7 s en total. */
export const ESPERAS_REINTENTO_MS = [2_000, 5_000];

/**
 * Corre `intento` y, si tira un error pasajero según `pasajero`, lo repite después de cada espera.
 * Un error que no es pasajero (o el último) sale tal cual. Si la conexión se corta (fetch tira),
 * `pasajero` tiene que dar false: el mensaje pudo haber salido y se mandaría dos veces.
 */
export async function conReintento<T>(
  intento: () => Promise<T>,
  pasajero: (e: unknown) => boolean,
  esperar: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  esperas: readonly number[] = ESPERAS_REINTENTO_MS,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await intento();
    } catch (e) {
      if (i >= esperas.length || !pasajero(e)) throw e;
      await esperar(esperas[i]);
    }
  }
}
