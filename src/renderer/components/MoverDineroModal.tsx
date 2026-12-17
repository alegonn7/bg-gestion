import { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, ArrowDownUp, XCircle, Vault, Landmark, Wallet, Info } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import { useTransferAccounts } from '@/store/transfer-accounts'
import {
  cajasAbiertasDeOtrasSucursales,
  claveLugar,
  registrarMovimientoInterno,
  type LugarDinero,
} from '@/lib/movimientosInternos'

/**
 * "Mover dinero": registra un movimiento interno (caja → caja fuerte, depósito en el banco,
 * efectivo a otra caja...). No es venta ni gasto, pero el arqueo y los saldos lo reflejan.
 * Se abre desde Arqueo de Caja (con la caja abierta) y desde Contabilidad → Cuentas.
 */
export default function MoverDineroModal({
  cajaActualId,
  onClose,
  onSaved,
}: {
  /** Caja abierta de la sucursal actual, si hay */
  cajaActualId?: string | null
  onClose: () => void
  onSaved?: () => void
}) {
  const { user, organization, selectedBranch, branch } = useAuthStore()
  const { accounts, fetchAccounts } = useTransferAccounts()
  const [otrasCajas, setOtrasCajas] = useState<{ registerId: string; branchName: string }[]>([])
  const sucursalActual = selectedBranch || branch

  useEffect(() => {
    fetchAccounts()
    if (organization) {
      cajasAbiertasDeOtrasSucursales(organization.id, sucursalActual?.id).then(setOtrasCajas).catch(() => setOtrasCajas([]))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organization?.id, sucursalActual?.id])

  const lugares = useMemo(() => {
    const l: LugarDinero[] = []
    if (cajaActualId) l.push({ tipo: 'caja', registerId: cajaActualId, nombre: 'Caja' + (sucursalActual ? ` (${sucursalActual.name})` : '') })
    l.push({ tipo: 'caja_fuerte', nombre: 'Caja fuerte' })
    accounts.forEach(a => l.push({
      tipo: 'banco',
      accountId: a.generica ? null : a.id,
      nombre: a.generica ? 'Banco / transferencia' : a.nombre,
    }))
    otrasCajas.forEach(c => l.push({ tipo: 'caja', registerId: c.registerId, nombre: `Caja (${c.branchName})` }))
    return l
  }, [cajaActualId, sucursalActual?.name, accounts, otrasCajas])

  const caja = lugares.find(l => l.tipo === 'caja' && l.registerId === cajaActualId)
  const fuerte = lugares.find(l => l.tipo === 'caja_fuerte')!
  const banco = lugares.find(l => l.tipo === 'banco')

  const [desde, setDesde] = useState<string>(cajaActualId ? `caja:${cajaActualId}` : 'caja_fuerte')
  const [hacia, setHacia] = useState<string>(cajaActualId ? 'caja_fuerte' : (banco ? claveLugar(banco) : ''))
  const [monto, setMonto] = useState('')
  const [detalle, setDetalle] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  // Si el destino elegido por defecto (banco) aparece después de cargar las cuentas
  useEffect(() => {
    if (!hacia && banco) setHacia(claveLugar(banco))
  }, [banco, hacia])

  const atajos: { label: string; icon: typeof Vault; de?: LugarDinero; a?: LugarDinero }[] = [
    { label: 'Guardar en caja fuerte', icon: Vault, de: caja, a: fuerte },
    { label: 'Traer de caja fuerte', icon: Wallet, de: fuerte, a: caja },
    { label: 'Depositar en el banco', icon: Landmark, de: caja || fuerte, a: banco },
    { label: 'Retirar del banco', icon: Landmark, de: banco, a: caja || fuerte },
  ].filter(a => a.de && a.a)

  const lugarDe = lugares.find(l => claveLugar(l) === desde)
  const lugarA = lugares.find(l => claveLugar(l) === hacia)
  const valor = parseFloat(monto.replace(',', '.'))

  const guardar = async () => {
    if (!user || !organization) return
    if (!lugarDe || !lugarA) { setError('Elegí de dónde sale y a dónde va la plata'); return }
    if (isNaN(valor) || valor <= 0) { setError('Ingresá un monto válido'); return }
    setGuardando(true)
    setError('')
    try {
      await registrarMovimientoInterno({
        organizationId: organization.id,
        userId: user.id,
        userName: user.full_name,
        desde: lugarDe,
        hacia: lugarA,
        monto: valor,
        detalle,
      })
      onSaved?.()
      onClose()
    } catch (e: any) {
      setError(e.message || 'No se pudo registrar el movimiento')
    } finally {
      setGuardando(false)
    }
  }

  const select = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white'

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-lg max-w-md w-full p-4 md:p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0">
              <ArrowLeftRight className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <h3 className="text-xl font-bold text-gray-900">Mover dinero</h3>
              <p className="text-sm text-gray-500">Pasar plata de un lugar a otro del negocio</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-700 flex-shrink-0" aria-label="Cerrar">
            <XCircle className="w-6 h-6" />
          </button>
        </div>

        {atajos.length > 0 && (
          <div className="grid grid-cols-2 gap-2 mb-4">
            {atajos.map(a => {
              const activo = desde === claveLugar(a.de!) && hacia === claveLugar(a.a!)
              const Icon = a.icon
              return (
                <button
                  key={a.label}
                  type="button"
                  onClick={() => { setDesde(claveLugar(a.de!)); setHacia(claveLugar(a.a!)); setError('') }}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors ${
                    activo ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700 hover:border-gray-300'
                  }`}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span>{a.label}</span>
                </button>
              )
            })}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Sale de</label>
            <select value={desde} onChange={e => setDesde(e.target.value)} className={select}>
              {lugares.map(l => <option key={claveLugar(l)} value={claveLugar(l)}>{l.nombre}</option>)}
            </select>
          </div>
          <div className="flex justify-center -my-1">
            <button
              type="button"
              onClick={() => { setDesde(hacia); setHacia(desde) }}
              className="p-1.5 rounded-full border border-gray-200 text-gray-500 hover:bg-gray-50"
              aria-label="Invertir"
              title="Invertir"
            >
              <ArrowDownUp className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Va a</label>
            <select value={hacia} onChange={e => setHacia(e.target.value)} className={select}>
              {lugares.map(l => <option key={claveLugar(l)} value={claveLugar(l)}>{l.nombre}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Monto *</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">$</span>
              <input
                type="text" inputMode="decimal" value={monto}
                onChange={e => setMonto(e.target.value.replace(/[^0-9.,]/g, ''))}
                className="w-full pl-8 pr-4 py-3 border border-gray-300 rounded-lg text-lg font-semibold focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                placeholder="0.00" autoFocus
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Detalle (opcional)</label>
            <input
              type="text" value={detalle} onChange={e => setDetalle(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="Ej: depósito del fin de semana"
            />
          </div>
          <div className="flex items-start gap-2 text-xs text-gray-500 bg-gray-50 rounded-lg p-3">
            <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-gray-400" />
            <span>
              No cuenta como venta ni como gasto. {lugarDe?.tipo === 'caja' && 'Se descuenta del efectivo esperado de la caja. '}
              {lugarA?.tipo === 'caja' && 'Se suma al efectivo esperado de la caja. '}
              Lo vas a ver en Contabilidad → Cuentas.
            </span>
          </div>
          {error && <p className="text-sm text-red-600 bg-red-50 p-2 rounded">{error}</p>}
        </div>

        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 px-4 py-2.5 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium">Cancelar</button>
          <button onClick={guardar} disabled={guardando} className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 font-medium disabled:opacity-50">
            {guardando ? 'Guardando...' : 'Registrar'}
          </button>
        </div>
      </div>
    </div>
  )
}
