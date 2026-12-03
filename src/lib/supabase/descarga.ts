// El nombre con que se baja un archivo de Storage (JS, 03/12: la propuesta de «G&S …» se bajó
// como «… S03209 - G», sin «.pdf», y después la bandeja no la dejaba adjuntar).
//
// storage-js pega `&download=<nombre>` a la URL firmada sin codificarlo (sólo le pasa encodeURI,
// que deja «&», «#», «?» y «+» como están), así que un «&» en el nombre del cliente corta el
// nombre ahí. Acá se firma sin `download` y el nombre se agrega codificado.

/** La URL firmada con el nombre de descarga bien codificado. */
export function conNombreDeDescarga(urlFirmada: string, nombre: string): string {
  return `${urlFirmada}${urlFirmada.includes("?") ? "&" : "?"}download=${encodeURIComponent(nombre)}`;
}
