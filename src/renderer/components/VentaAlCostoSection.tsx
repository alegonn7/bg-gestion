import { useState } from 'react'
import { Tag, Loader2 } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import { ventaAlCostoActiva, guardarVentaAlCosto } from '@/lib/ventaAlCosto'

/** Configuración → Vender al costo. Solo aparece si el superadmin se la habilitó a la empresa. */
export default function VentaAlCostoSection() {
  const { organization } = useAuthStore()
  const activa = ventaAlCostoActiva(organization)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const cambiar = async (valor: boolean) => {
    setGuardando(true)
    setError(null)
    const err = await guardarVentaAlCosto(valor)
    setGuardando(false)
    if (err) setError(err)
  }

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-4 md:p-6 mb-6">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 bg-amber-100 rounded-lg flex items-center justify-center">
          <Tag className="w-5 h-5 text-amber-600" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Vender al costo</h2>
          <p className="text-sm text-gray-500">Para cuando alguien se lleva productos y paga solo el costo</p>
        </div>
      </div>
      <label className="flex items-start gap-3 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={activa}
          disabled={guardando}
          onChange={e => cambiar(e.target.checked)}
          className="form-checkbox h-5 w-5 text-blue-600 mt-0.5"
        />
        <span className="text-sm text-gray-700">
          <span className="font-medium">Mostrar "Vender al costo" en el Punto de venta</span>
          {guardando && <Loader2 className="inline w-4 h-4 ml-2 animate-spin text-gray-400" />}
          <span className="block text-xs text-gray-500 mt-0.5">
            Lo ven el dueño y los administradores. Prendido, cada producto se cobra a su costo: baja el stock, entra el costo en la caja y la ganancia queda en $0. En el Historial la venta queda marcada "Al costo".
          </span>
        </span>
      </label>
      {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
    </section>
  )
}
