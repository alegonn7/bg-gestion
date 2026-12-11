import { useEffect, useState } from 'react'
import { CreditCard, Plus, Trash2, Save, Loader2, Check, Info } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import { supabase } from '@/lib/supabase'
import { normalizarPlan, calcularCuota, PLAN_EJEMPLO, type PlanCuota } from '@/lib/cuotas'

const EJEMPLO = 10000

const pesos = (n: number) =>
  new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(n)

type Fila = { cuotas: string; interes: string }

const aFilas = (plan: PlanCuota[]): Fila[] => plan.map((p) => ({ cuotas: String(p.cuotas), interes: String(p.interes) }))

/** Configuración → Tarjeta de crédito: plan de cuotas con interés de la empresa (lo usa la caja y BG Tienda) */
export default function CuotasTarjetaSection() {
  const { organization } = useAuthStore()
  const [filas, setFilas] = useState<Fila[]>(() => aFilas(normalizarPlan(organization?.credit_installments)))
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setFilas(aFilas(normalizarPlan(organization?.credit_installments)))
  }, [organization?.id])

  const cambiar = (i: number, campo: keyof Fila, valor: string) => {
    setGuardado(false)
    setFilas((f) => f.map((fila, j) => (j === i ? { ...fila, [campo]: valor } : fila)))
  }

  const agregar = () => {
    setGuardado(false)
    const maximo = Math.max(1, ...filas.map((f) => Number(f.cuotas) || 0))
    const siguiente = [3, 6, 9, 12, 18, 24].find((n) => n > maximo) ?? maximo + 1
    setFilas((f) => [...f, { cuotas: String(siguiente), interes: '' }])
  }

  const quitar = (i: number) => {
    setGuardado(false)
    setFilas((f) => f.filter((_, j) => j !== i))
  }

  const repetidas = (() => {
    const vistas = new Set<string>()
    for (const f of filas) {
      if (vistas.has(f.cuotas)) return true
      vistas.add(f.cuotas)
    }
    return false
  })()

  const guardar = async () => {
    if (!organization) return
    if (repetidas) {
      setError('Hay cuotas repetidas: dejá una sola fila por cantidad de cuotas.')
      return
    }
    const plan = normalizarPlan(filas.map((f) => ({ cuotas: Number(f.cuotas), interes: Number(f.interes || 0) })))
    setGuardando(true)
    setError(null)
    const { error } = await supabase.from('organizations').update({ credit_installments: plan }).eq('id', organization.id)
    setGuardando(false)
    if (error) {
      setError('No se pudo guardar. Revisá tu conexión e intentá de nuevo.')
      return
    }
    useAuthStore.setState((s) => ({ organization: s.organization ? { ...s.organization, credit_installments: plan } : null }))
    setFilas(aFilas(plan))
    setGuardado(true)
    setTimeout(() => setGuardado(false), 3000)
  }

  const soloUnPago = filas.length <= 1

  return (
    <section className="bg-white rounded-xl border border-gray-200 p-4 md:p-6 mb-6">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center">
          <CreditCard className="w-5 h-5 text-indigo-600" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Tarjeta de crédito</h2>
          <p className="text-sm text-gray-500">Cuotas e interés, iguales para todos los productos</p>
        </div>
      </div>

      <div className="border border-gray-200 rounded-lg overflow-hidden">
        <div className="grid grid-cols-[1fr_1fr_auto] md:grid-cols-[1fr_1fr_1.4fr_auto] gap-3 px-3 py-2 bg-gray-50 text-xs font-medium text-gray-500">
          <span>Cuotas</span>
          <span>Interés</span>
          <span className="hidden md:block">Ejemplo con {pesos(EJEMPLO)}</span>
          <span className="w-8" />
        </div>
        {filas.map((f, i) => {
          const cuotas = Number(f.cuotas) || 1
          const interes = Number(f.interes || 0)
          const c = calcularCuota(EJEMPLO, { cuotas, interes })
          const esUnPago = cuotas === 1 && i === 0
          return (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] md:grid-cols-[1fr_1fr_1.4fr_auto] gap-3 px-3 py-2.5 border-t border-gray-100 items-center">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={48}
                  value={f.cuotas}
                  disabled={esUnPago}
                  onChange={(e) => cambiar(i, 'cuotas', e.target.value)}
                  className="w-16 px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent disabled:bg-gray-50 disabled:text-gray-500"
                />
                <span className="text-sm text-gray-500">{cuotas === 1 ? 'pago' : 'cuotas'}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-500">+</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={f.interes}
                  placeholder="0"
                  onChange={(e) => cambiar(i, 'interes', e.target.value)}
                  className="w-20 px-2 py-1.5 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                <span className="text-sm text-gray-500">%</span>
              </div>
              <div className="hidden md:block text-sm">
                {cuotas === 1 ? (
                  <span className="text-gray-700">{pesos(c.total)}</span>
                ) : (
                  <span className="text-gray-700">
                    {cuotas} × {pesos(c.cuota)} <span className="text-gray-400">· total {pesos(c.total)}</span>
                  </span>
                )}
                {interes === 0 && cuotas > 1 && <span className="ml-2 text-xs font-medium text-green-700 bg-green-50 px-1.5 py-0.5 rounded">Sin interés</span>}
              </div>
              <button
                type="button"
                onClick={() => quitar(i)}
                disabled={esUnPago}
                className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 disabled:invisible"
                aria-label="Quitar"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" onClick={agregar} className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-blue-600 hover:bg-blue-50 rounded-lg">
          <Plus className="w-4 h-4" /> Agregar cuotas
        </button>
        {soloUnPago && (
          <button type="button" onClick={() => setFilas(aFilas(PLAN_EJEMPLO))} className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">
            Cargar un ejemplo (3, 6 y 12 cuotas)
          </button>
        )}
      </div>

      <div className="flex items-start gap-2 mt-4 p-3 bg-blue-50 border border-blue-100 rounded-lg text-sm text-blue-800">
        <Info className="w-4 h-4 mt-0.5 shrink-0" />
        <span>
          La caja lo ofrece al cobrar con <b>Crédito</b>. Si tenés BG Tienda, también se usa para mostrar las cuotas en la tienda
          (se activa en BG Tienda → Medios de pago).
        </span>
      </div>

      {error && <p className="text-sm text-red-600 mt-3">{error}</p>}

      <div className="flex justify-end mt-4">
        <button
          onClick={guardar}
          disabled={guardando}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition text-sm font-medium"
        >
          {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : guardado ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          {guardado ? 'Guardado' : 'Guardar cuotas'}
        </button>
      </div>
    </section>
  )
}
