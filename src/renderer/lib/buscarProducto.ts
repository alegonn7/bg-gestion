/**
 * Búsqueda de ventas por producto (Historial de Ventas).
 *
 * La búsqueda se hace en el servidor (en todas las fechas) con `ilike`, que no ignora tildes:
 * "cafe" no encontraría "Café". Por eso al servidor se le manda cada palabra con las vocales
 * como comodín (`caf_`), que trae de más, y acá se afina con `coincideProducto`, que compara
 * sin tildes ni mayúsculas.
 */

/** Minúsculas y sin tildes ("Café Ñandú" → "cafe nandu"). */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/** Palabras de la búsqueda, ya normalizadas. */
export function palabrasDeBusqueda(busqueda: string): string[] {
  return normalizarTexto(busqueda).split(/\s+/).filter(Boolean)
}

/** Patrón para `ilike` de una palabra: vocales (y ñ/n) como comodín de un carácter. */
export function patronIlike(palabra: string): string {
  const escapada = palabra.replace(/[\\%_]/g, (c) => `\\${c}`)
  // Las comas y paréntesis rompen el filtro de PostgREST: se vuelven comodín también
  return `%${escapada.replace(/[aeioun,()]/g, '_')}%`
}

/** Si la búsqueda puede ser un código de barras (una sola "palabra" con algún número). */
export function pareceCodigo(busqueda: string): boolean {
  const limpia = busqueda.trim()
  return /^\S+$/.test(limpia) && /\d/.test(limpia)
}

/** Si un producto vendido coincide con lo buscado: todas las palabras en el nombre, o el código. */
export function coincideProducto(nombre: string, codigo: string | null | undefined, busqueda: string): boolean {
  const palabras = palabrasDeBusqueda(busqueda)
  if (palabras.length === 0) return false
  const nombreNormal = normalizarTexto(nombre || '')
  if (palabras.every((p) => nombreNormal.includes(p))) return true
  if (codigo && pareceCodigo(busqueda)) {
    return normalizarTexto(codigo).includes(normalizarTexto(busqueda.trim()))
  }
  return false
}

/** Mínimo de letras para buscar (con una sola letra aparece todo). */
export const MINIMO_BUSQUEDA = 2
