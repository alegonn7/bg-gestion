/**
 * Lectura de montos escritos a mano, como se escriben en Argentina:
 * punto = separador de miles, coma = decimales.
 *
 *   "24041"      → 24041
 *   "24.041"     → 24041        (antes, con <input type="number">, daba 24,041 → $24,04)
 *   "1.234.567"  → 1234567
 *   "24.041,50"  → 24041.5
 *   "10,5"       → 10.5
 *   "99.90"      → 99.9         (punto con 1 o 2 dígitos = decimales, como en dólares)
 *   "24000.041"  → null         (no se sabe qué quiso decir: mejor avisar que adivinar)
 *
 * Devuelve null si está vacío o si no se entiende.
 */
export function parseMonto(texto: string | null | undefined): number | null {
  const s = String(texto ?? '')
    .replace(/US\$|\$|\s/gi, '')
    .trim()
  if (!s) return null
  const negativo = s.startsWith('-')
  const t = negativo ? s.slice(1) : s
  let n: number | null = null
  if (/^\d+$/.test(t)) n = Number(t)
  else if (t.includes(',')) {
    if (/^(\d{1,3}(\.\d{3})+|\d+),\d+$/.test(t)) n = Number(t.replace(/\./g, '').replace(',', '.'))
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) n = Number(t.replace(/\./g, ''))
  else if (/^\d+\.\d{1,2}$/.test(t)) n = Number(t)
  if (n === null || !isFinite(n)) return null
  return negativo ? -n : n
}

/** Igual que parseMonto pero 0 cuando está vacío o no se entiende (para sumas y vueltos). */
export function montoOCero(texto: string | null | undefined): number {
  return parseMonto(texto) ?? 0
}

/** Un número listo para poner dentro de un campo de monto: 305040.959 → "305.040,96". */
export function montoParaCampo(valor: number): string {
  const n = Math.round((Number(valor) || 0) * 100) / 100
  return n.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

/** Deja escribir solo lo que puede formar parte de un monto: dígitos, punto, coma. */
export function limpiarMonto(texto: string): string {
  return texto.replace(/[^\d.,]/g, '')
}

export const MENSAJE_MONTO_INVALIDO =
  'No entendí el monto. Escribilo así: 24.041 o 24041 (y con coma los centavos: 24.041,50).'
