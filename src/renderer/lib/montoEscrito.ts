/**
 * Montos mientras se escriben: el campo muestra "248.000,50" y el resto de la app
 * recibe "248000.50" (el mismo texto que daba un <input type="number">), así que
 * parseFloat/Number siguen funcionando igual que antes.
 *
 * Reglas al escribir:
 *  - Los puntos de miles los pone el campo solo; los que ya están no cuentan.
 *  - La coma es el decimal. Si la persona aprieta "." (por ejemplo el punto del
 *    teclado numérico) y todavía no hay coma, ese punto se toma como coma.
 *  - Al pegar: "1.234.567" o "12.500" son miles; "1234.5" o "99.99" son decimales.
 */

/** "1234.5" → "1.234,5"; "1234." → "1.234,"; "" → "" */
export function mostrarMonto(raw: string): string {
  if (!raw) return ''
  const neg = raw.startsWith('-')
  const sinSigno = neg ? raw.slice(1) : raw
  const punto = sinSigno.indexOf('.')
  const entero = (punto === -1 ? sinSigno : sinSigno.slice(0, punto)).replace(/\D/g, '')
  const conMiles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const texto = punto === -1 ? conMiles : `${conMiles || '0'},${sinSigno.slice(punto + 1).replace(/\D/g, '')}`
  return (neg ? '-' : '') + texto
}

/** Cualquier valor que reciba el campo (número, "1234.5", null) → texto crudo "1234.5" */
export function montoACrudo(value: string | number | null | undefined): string {
  if (value == null || value === '') return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  return value.replace(/[^\d.-]/g, '')
}

export interface LecturaOpciones {
  /** Posición en `texto` de un "." que la persona acaba de tipear (se toma como coma) */
  puntoTipeado?: number
  /** El texto viene de pegar: los puntos se interpretan como en una planilla */
  pegado?: boolean
  maxDecimales?: number
}

/** Texto del campo (con puntos de miles y coma decimal) → crudo "1234.5" */
export function leerMonto(texto: string, opciones: LecturaOpciones = {}): string {
  const { puntoTipeado = -1, pegado = false, maxDecimales = 2 } = opciones
  let s = texto.replace(/[^\d.,]/g, '')
  if (pegado) s = normalizarPegado(s)
  else if (puntoTipeado >= 0 && texto[puntoTipeado] === '.' && !texto.includes(',')) {
    // Contar en `s` la posición equivalente (sin los caracteres que se descartaron)
    const pos = texto.slice(0, puntoTipeado).replace(/[^\d.,]/g, '').length
    s = s.slice(0, pos) + ',' + s.slice(pos + 1)
  }
  const coma = s.indexOf(',')
  let entero = (coma === -1 ? s : s.slice(0, coma)).replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  if (coma === -1) return entero
  if (maxDecimales <= 0) return entero
  const decimales = s.slice(coma + 1).replace(/\D/g, '').slice(0, maxDecimales)
  if (!entero) entero = '0'
  return `${entero}.${decimales}`
}

/** Pegado: deja una sola coma decimal y saca los separadores de miles */
function normalizarPegado(s: string): string {
  const ultimaComa = s.lastIndexOf(',')
  const ultimoPunto = s.lastIndexOf('.')
  if (ultimaComa !== -1 && ultimoPunto !== -1) {
    // El separador que aparece último es el decimal
    return ultimaComa > ultimoPunto
      ? s.replace(/\./g, '')
      : s.replace(/,/g, '').replace(/\.(?=[^.]*$)/, ',').replace(/\./g, '')
  }
  if (ultimaComa !== -1) {
    // "1,234,567" son miles; "1,5" es decimal
    return /^\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s
  }
  if (ultimoPunto !== -1) {
    // "1.234" o "12.500" son miles (lo habitual acá); "1234.5" o "99.99" son decimales
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) return s.replace(/\./g, '')
    return s.replace(/\.(?=[^.]*$)/, ',').replace(/\./g, '')
  }
  return s
}

/** Cuántos dígitos y comas hay antes de `pos` (para no perder el cursor al reformatear) */
export function significativosAntes(texto: string, pos: number): number {
  return texto.slice(0, pos).replace(/[^\d,]/g, '').length
}

/** Posición en `texto` justo después del n-ésimo dígito o coma */
export function posicionTras(texto: string, n: number): number {
  if (n <= 0) return 0
  let vistos = 0
  for (let i = 0; i < texto.length; i++) {
    if (/[\d,]/.test(texto[i])) vistos++
    if (vistos === n) return i + 1
  }
  return texto.length
}
