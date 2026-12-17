/**
 * Precio en pesos con separador de miles argentino: 248000 → "$248.000", 1234.5 → "$1.234,50".
 * Sin decimales cuando el monto es entero, para que entre en tarjetas y grillas chicas.
 */
export function formatPesos(value: number | null | undefined): string {
  const n = Number(value) || 0
  const entero = Math.abs(n - Math.round(n)) < 0.005
  const abs = Math.abs(n).toLocaleString('es-AR', {
    minimumFractionDigits: entero ? 0 : 2,
    maximumFractionDigits: entero ? 0 : 2,
  })
  return `${n < 0 ? '-' : ''}$${abs}`
}
