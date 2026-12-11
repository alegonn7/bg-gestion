import { useEffect, useState } from 'react'
import { Sparkles, X } from 'lucide-react'
import { marcarNovedadesVistas, novedadesSinVer, type Novedad } from '@/lib/novedades'

/**
 * Aviso chico de "novedades" en la web (abajo a la derecha; en el celular, abajo de lado a lado).
 * Se ve una sola vez por dispositivo por cada novedad. No aparece en la app de escritorio,
 * que tiene su propio aviso al actualizarse.
 */
export default function NovedadesWeb() {
  const [novedades, setNovedades] = useState<Novedad[]>([])
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (window.electron) return
    const pendientes = novedadesSinVer()
    if (pendientes.length === 0) return
    setNovedades(pendientes)
    // Un segundo después de entrar, para no taparse con la carga inicial
    const t = setTimeout(() => setVisible(true), 1000)
    return () => clearTimeout(t)
  }, [])

  if (!visible || novedades.length === 0) return null

  const cerrar = () => {
    marcarNovedadesVistas()
    setVisible(false)
  }

  const items = novedades.flatMap((n) => n.items)

  return (
    <div
      role="status"
      className="fixed z-40 bottom-3 inset-x-3 md:inset-x-auto md:right-5 md:bottom-5 md:w-96 bg-white border border-blue-100 rounded-xl shadow-lg p-3.5 md:p-4"
    >
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
          <Sparkles className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900">Novedades en BG Gestión</p>
          <ul className="mt-1 space-y-1 max-h-40 overflow-y-auto">
            {items.map((txt, i) => (
              <li key={i} className="text-sm text-gray-600 leading-snug">
                {items.length > 1 && <span className="text-blue-500 mr-1">•</span>}
                {txt}
              </li>
            ))}
          </ul>
        </div>
        <button
          onClick={cerrar}
          className="p-1 -m-1 text-gray-400 hover:text-gray-600 flex-shrink-0"
          aria-label="Cerrar novedades"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="mt-2.5 flex justify-end">
        <button
          onClick={cerrar}
          className="px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 rounded-lg transition"
        >
          Entendido
        </button>
      </div>
    </div>
  )
}
