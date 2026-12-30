import type { Product } from '@/store/products'

export type OrdenProductos = 'recientes' | 'nombre-asc' | 'nombre-desc' | 'precio-asc' | 'precio-desc'

export const OPCIONES_ORDEN: { value: OrdenProductos; label: string }[] = [
  { value: 'recientes', label: 'Más nuevos primero' },
  { value: 'nombre-asc', label: 'Nombre: A → Z' },
  { value: 'nombre-desc', label: 'Nombre: Z → A' },
  { value: 'precio-asc', label: 'Precio: menor a mayor' },
  { value: 'precio-desc', label: 'Precio: mayor a menor' },
]

const ORDEN_KEY = 'bg:productos:orden'

export function leerOrdenGuardado(): OrdenProductos {
  try {
    const v = localStorage.getItem(ORDEN_KEY)
    if (OPCIONES_ORDEN.some(o => o.value === v)) return v as OrdenProductos
  } catch { /* sin almacenamiento */ }
  return 'recientes'
}

export function guardarOrden(orden: OrdenProductos) {
  try { localStorage.setItem(ORDEN_KEY, orden) } catch { /* sin almacenamiento */ }
}

const comparaNombre = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

/** Devuelve una copia ordenada. 'recientes' respeta el orden en que llegan (más nuevos primero). */
export function ordenarProductos(lista: Product[], orden: OrdenProductos): Product[] {
  if (orden === 'recientes') return lista
  const nombre = (p: Product) => (p.product?.name || '').trim()
  const copia = [...lista]
  if (orden === 'nombre-asc' || orden === 'nombre-desc') {
    const signo = orden === 'nombre-asc' ? 1 : -1
    copia.sort((a, b) => {
      const na = nombre(a), nb = nombre(b)
      // Sin nombre siempre al final
      if (!na !== !nb) return na ? -1 : 1
      return signo * comparaNombre.compare(na, nb)
    })
  } else {
    const signo = orden === 'precio-asc' ? 1 : -1
    copia.sort((a, b) => {
      const pa = Number(a.price_sale) || 0, pb = Number(b.price_sale) || 0
      // Sin precio (0) siempre al final
      if ((pa > 0) !== (pb > 0)) return pa > 0 ? -1 : 1
      return signo * (pa - pb) || comparaNombre.compare(nombre(a), nombre(b))
    })
  }
  return copia
}
