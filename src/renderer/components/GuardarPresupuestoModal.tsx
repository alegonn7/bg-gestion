import { useState } from 'react'
import { X, FileSignature, Info, Loader2, CheckCircle2 } from 'lucide-react'
import { usePOSStore } from '@/store/pos'
import { usePresupuestosStore } from '@/store/presupuestos'
import {
  DIAS_VALIDEZ, DIAS_VALIDEZ_DEFAULT, fechaCorta, formatoMonto, hoyAR, numeroPresupuesto, sumarDias,
  type Presupuesto,
} from '@/lib/presupuestos'
import CompartirPresupuesto from './CompartirPresupuesto'

const input = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent'

/** Guarda el carrito del Punto de Venta como presupuesto y ofrece mandarlo */
export default function GuardarPresupuestoModal({ onClose }: { onClose: () => void }) {
  const { getTotal, getTotalItems, priceMode, clearCart } = usePOSStore()
  const { crearDesdeCarrito } = usePresupuestosStore()
  const [cliente, setCliente] = useState('')
  const [telefono, setTelefono] = useState('')
  const [email, setEmail] = useState('')
  const [doc, setDoc] = useState('')
  const [dias, setDias] = useState(DIAS_VALIDEZ_DEFAULT)
  const [observaciones, setObservaciones] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [guardado, setGuardado] = useState<Presupuesto | null>(null)

  const hoy = hoyAR()

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cliente.trim()) { setError('Poné el nombre del cliente'); return }
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) { setError('El email no parece válido'); return }
    setGuardando(true)
    setError('')
    try {
      const p = await crearDesdeCarrito({
        clienteNombre: cliente, clienteTelefono: telefono, clienteEmail: email, clienteDocNro: doc,
        diasValidez: dias, observaciones,
      })
      clearCart()
      setGuardado(p)
    } catch (err: any) {
      setError(err.message || 'No se pudo guardar el presupuesto')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-50 md:p-4">
      <div className="bg-white rounded-t-2xl md:rounded-xl shadow-xl w-full md:max-w-lg max-h-[92dvh] flex flex-col">
        <div className="flex items-start justify-between p-5 border-b">
          <div>
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <FileSignature className="w-5 h-5 text-blue-600" />
              {guardado ? 'Presupuesto guardado' : 'Guardar presupuesto'}
            </h2>
            {!guardado && (
              <p className="text-sm text-gray-500 mt-0.5">
                {getTotalItems()} {getTotalItems() === 1 ? 'unidad' : 'unidades'} · Total {formatoMonto(getTotal(), priceMode)}
              </p>
            )}
          </div>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>

        {guardado ? (
          <div className="p-5 space-y-4 overflow-y-auto">
            <div className="flex items-start gap-3 p-4 bg-green-50 rounded-lg">
              <CheckCircle2 className="w-6 h-6 text-green-600 flex-shrink-0" />
              <div className="text-sm text-green-900">
                <p className="font-semibold">{numeroPresupuesto(guardado.numero)} · {guardado.cliente_nombre}</p>
                <p>Total {formatoMonto(guardado.total, guardado.price_mode)} · válido hasta el {fechaCorta(guardado.valido_hasta)}</p>
              </div>
            </div>
            <CompartirPresupuesto presupuesto={guardado} />
            <p className="text-xs text-gray-500">
              Lo encontrás en <b>Presupuestos</b>. Cuando el cliente confirme, tocá <b>Pasar a venta</b>.
            </p>
            <div className="flex justify-end">
              <button onClick={onClose} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold">Listo</button>
            </div>
          </div>
        ) : (
          <form onSubmit={guardar} className="flex flex-col min-h-0">
            <div className="p-5 space-y-3 overflow-y-auto">
              <label className="block text-sm font-medium text-gray-700">Cliente *
                <input autoFocus className={`${input} mt-1`} value={cliente} onChange={e => setCliente(e.target.value)} placeholder="Nombre o razón social" />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-sm font-medium text-gray-700">WhatsApp
                  <input type="tel" className={`${input} mt-1`} value={telefono} onChange={e => setTelefono(e.target.value)} placeholder="Ej. 11 5555-1234" />
                </label>
                <label className="block text-sm font-medium text-gray-700">Email
                  <input type="email" className={`${input} mt-1`} value={email} onChange={e => setEmail(e.target.value)} placeholder="Opcional" />
                </label>
                <label className="block text-sm font-medium text-gray-700">CUIT / DNI
                  <input inputMode="numeric" className={`${input} mt-1`} value={doc} onChange={e => setDoc(e.target.value)} placeholder="Opcional" />
                </label>
                <label className="block text-sm font-medium text-gray-700">Válido por
                  <select className={`${input} mt-1`} value={dias} onChange={e => setDias(Number(e.target.value))}>
                    {DIAS_VALIDEZ.map(d => (
                      <option key={d} value={d}>{d} días (hasta {fechaCorta(sumarDias(hoy, d))})</option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block text-sm font-medium text-gray-700">Observaciones <span className="font-normal text-gray-400">(salen en el PDF)</span>
                <textarea rows={2} className={`${input} mt-1`} value={observaciones} onChange={e => setObservaciones(e.target.value)} placeholder="Ej. Entrega en 48 hs. Forma de pago a convenir." />
              </label>
              <div className="flex gap-2 p-3 bg-blue-50 text-blue-800 rounded-lg text-sm">
                <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <p>No descuenta stock ni entra en la caja. Cuando el cliente confirma, lo abrís en <b>Presupuestos</b> y tocás <b>Pasar a venta</b>.</p>
              </div>
              {error && <p className="text-sm text-red-600">{error}</p>}
            </div>
            <div className="flex justify-end gap-2 p-5 border-t">
              <button type="button" onClick={onClose} className="px-4 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium">Cancelar</button>
              <button type="submit" disabled={guardando} className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg text-sm font-semibold flex items-center gap-2">
                {guardando && <Loader2 className="w-4 h-4 animate-spin" />}
                Guardar presupuesto
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
