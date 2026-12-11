import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'

/**
 * Listas largas sin cajas con scroll adentro: se muestran los primeros `paso` elementos y un botón
 * "Ver N más" agrega otro tramo. `reinicio` vuelve al primer tramo cuando cambia (ej. la búsqueda).
 */
export function useVerMas<T>(items: T[], paso = 20, reinicio?: unknown) {
  const [cantidad, setCantidad] = useState(paso)
  useEffect(() => setCantidad(paso), [reinicio, paso])
  return {
    visibles: items.slice(0, cantidad),
    restantes: Math.max(0, items.length - cantidad),
    cantidad,
    verMas: () => setCantidad((c) => c + paso),
    verTodo: () => setCantidad(items.length),
    paso,
  }
}

export function BotonVerMas({
  restantes,
  paso,
  onClick,
  className = '',
}: {
  restantes: number
  paso: number
  onClick: () => void
  className?: string
}) {
  if (restantes <= 0) return null
  const n = Math.min(paso, restantes)
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium text-blue-600 hover:bg-blue-50 transition ${className}`}
    >
      <ChevronDown className="w-4 h-4" />
      Ver {n} más{restantes > n ? ` (quedan ${restantes})` : ''}
    </button>
  )
}
