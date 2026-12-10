import { useEffect, useState } from 'react'
import {
  FileSignature, Plus, Search, ChevronLeft, ChevronRight, Loader2, ShoppingCart, RefreshCw, XCircle, X, AlertTriangle,
} from 'lucide-react'
import {
  usePresupuestosStore, PRESUPUESTOS_POR_PAGINA,
  type AvisoCarga, type FiltroEstado, type FiltrosPresupuestos,
} from '@/store/presupuestos'
import {
  ESTADOS_VISIBLES, estadoVisible, etiquetaEstado, fechaCorta, formatoMonto, hoyAR, numeroPresupuesto,
  type Presupuesto,
} from '@/lib/presupuestos'
import CompartirPresupuesto from '@/components/CompartirPresupuesto'

const FILTROS_INICIALES: FiltrosPresupuestos = { texto: '', estado: '', desde: '', hasta: '', pagina: 1 }

const inputClass = 'px-3 py-2 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-white'

const FILTROS_ESTADO: { valor: FiltroEstado; label: string }[] = [
  { valor: '', label: 'Todos' },
  { valor: 'vigente', label: 'Vigentes' },
  { valor: 'vendido', label: 'Vendidos' },
  { valor: 'vencido', label: 'Vencidos' },
  { valor: 'anulado', label: 'Anulados' },
]

export default function PresupuestosPage({ onIrAPuntoDeVenta }: { onIrAPuntoDeVenta: () => void }) {
  const { presupuestos, total, isLoading, error, buscar, anular, pasarAVenta, renovar } = usePresupuestosStore()
  const [filtros, setFiltros] = useState<FiltrosPresupuestos>(FILTROS_INICIALES)
  const [texto, setTexto] = useState('')
  const [detalle, setDetalle] = useState<Presupuesto | null>(null)
  const [cargando, setCargando] = useState<string | null>(null)
  const [avisos, setAvisos] = useState<{ avisos: AvisoCarga[]; renovado: boolean } | null>(null)
  const [errorAccion, setErrorAccion] = useState('')
  const hoy = hoyAR()

  useEffect(() => { buscar(filtros) }, [filtros])

  // La búsqueda por texto se aplica medio segundo después de dejar de escribir
  useEffect(() => {
    const id = setTimeout(() => setFiltros(f => (f.texto === texto ? f : { ...f, texto, pagina: 1 })), 500)
    return () => clearTimeout(id)
  }, [texto])

  const paginas = Math.max(1, Math.ceil(total / PRESUPUESTOS_POR_PAGINA))
  const filtrar = (cambios: Partial<FiltrosPresupuestos>) => setFiltros(f => ({ ...f, ...cambios, pagina: 1 }))

  // Pasar a venta (precios del presupuesto) o renovar (precios de hoy): arma el carrito y va al
  // Punto de Venta. Si algo no entró igual (sin stock, borrado), lo muestra antes de ir.
  const cargar = async (p: Presupuesto, conPrecios: boolean) => {
    setCargando(p.id)
    setErrorAccion('')
    try {
      const resultado = conPrecios ? await pasarAVenta(p) : await renovar(p)
      setDetalle(null)
      if (resultado.length) setAvisos({ avisos: resultado, renovado: !conPrecios })
      else onIrAPuntoDeVenta()
    } catch (err: any) {
      setErrorAccion(err.message || 'No se pudo cargar el presupuesto')
    } finally {
      setCargando(null)
    }
  }

  const botonPrincipal = (p: Presupuesto) => {
    const e = estadoVisible(p, hoy)
    if (e === 'vigente' || e === 'por_vencer') {
      return (
        <button
          onClick={() => cargar(p, true)}
          disabled={cargando === p.id}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60"
        >
          {cargando === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShoppingCart className="w-3.5 h-3.5" />}
          Pasar a venta
        </button>
      )
    }
    if (e === 'vencido') {
      return (
        <button
          onClick={() => cargar(p, false)}
          disabled={cargando === p.id}
          title="Arma el carrito con los mismos productos y los precios de hoy, para venderlo o guardarlo como presupuesto nuevo"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-60"
        >
          {cargando === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          Renovar con precios de hoy
        </button>
      )
    }
    return null
  }

  const estadoBadge = (p: Presupuesto) => {
    const e = estadoVisible(p, hoy)
    return (
      <span className={`px-2 py-0.5 text-xs font-medium rounded-full whitespace-nowrap ${ESTADOS_VISIBLES[e].clase}`}>
        {etiquetaEstado(p, hoy)}
      </span>
    )
  }

  const unidades = (p: Presupuesto) => p.items.reduce((s, i) => s + i.cantidad, 0)

  return (
    <div className="h-full overflow-y-auto bg-gray-50 p-4 md:p-6 space-y-5">
      <div className="flex flex-col items-start md:flex-row md:items-center md:justify-between gap-3 md:gap-0">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Presupuestos</h1>
          <p className="text-sm text-gray-500 mt-1">Cotizaciones para clientes · no descuentan stock ni entran en la caja hasta que se venden</p>
        </div>
        <button
          onClick={onIrAPuntoDeVenta}
          title="Armá el carrito en el Punto de Venta y tocá Guardar como presupuesto"
          className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
        >
          <Plus className="w-4 h-4" />Nuevo presupuesto
        </button>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {FILTROS_ESTADO.map(f => (
            <button
              key={f.valor}
              onClick={() => filtrar({ estado: f.valor })}
              className={`px-3 py-1.5 text-sm rounded-full border ${filtros.estado === f.valor ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-3 items-end">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
            <input
              value={texto}
              onChange={e => setTexto(e.target.value)}
              placeholder="Número, cliente o teléfono"
              className={`${inputClass} w-full pl-9`}
            />
          </div>
          <div className="flex gap-3 w-full md:w-auto">
            <label className="flex-1 md:flex-none text-xs text-gray-500">Desde
              <input type="date" value={filtros.desde} onChange={e => filtrar({ desde: e.target.value })} className={`${inputClass} block w-full`} />
            </label>
            <label className="flex-1 md:flex-none text-xs text-gray-500">Hasta
              <input type="date" value={filtros.hasta} onChange={e => filtrar({ hasta: e.target.value })} className={`${inputClass} block w-full`} />
            </label>
          </div>
          <button onClick={() => { setTexto(''); setFiltros(FILTROS_INICIALES) }} className="px-3 py-2 text-sm text-gray-600 hover:text-gray-900">
            Limpiar
          </button>
        </div>
      </div>

      {(error || errorAccion) && <p className="text-sm text-red-600">{errorAccion || error}</p>}

      {/* Lista */}
      <div className="bg-white rounded-xl border border-gray-200">
        {isLoading ? (
          <div className="p-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>
        ) : presupuestos.length === 0 ? (
          <div className="p-10 text-center text-gray-400">
            <FileSignature className="w-10 h-10 mx-auto mb-3 opacity-30" />
            <p className="text-sm">No hay presupuestos para mostrar.</p>
            <p className="text-xs mt-1">Armá el carrito en el Punto de Venta y tocá <b>Guardar como presupuesto</b>.</p>
          </div>
        ) : (
          <>
          {/* Celular: tarjetas (la tabla no entra) */}
          <ul className="md:hidden divide-y divide-gray-100">
            {presupuestos.map(p => (
              <li key={p.id} className="p-4 space-y-2">
                <button onClick={() => setDetalle(p)} className="w-full text-left">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-gray-500">{numeroPresupuesto(p.numero)}</p>
                      <p className="text-sm font-medium text-gray-900 break-words">{p.cliente_nombre}</p>
                      <p className="text-xs text-gray-500">
                        {fechaCorta(p.fecha)} · vence {fechaCorta(p.valido_hasta)} · {unidades(p)} u.
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0 space-y-1">
                      <p className="text-sm font-bold text-gray-900">{formatoMonto(p.total, p.price_mode)}</p>
                      {estadoBadge(p)}
                    </div>
                  </div>
                </button>
                <div className="flex flex-wrap gap-1.5">
                  {p.estado !== 'anulado' && <CompartirPresupuesto presupuesto={p} compacto />}
                  {botonPrincipal(p)}
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-gray-50 text-left text-xs text-gray-500 uppercase tracking-wide">
                  <th className="px-4 py-3">Número</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Vence</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Hecho por</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {presupuestos.map(p => (
                  <tr key={p.id} className="hover:bg-gray-50 cursor-pointer" onClick={() => setDetalle(p)}>
                    <td className="px-4 py-3 font-mono text-xs text-gray-700 whitespace-nowrap">{numeroPresupuesto(p.numero)}</td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{fechaCorta(p.fecha)}</td>
                    <td className="px-4 py-3 text-gray-900">
                      {p.cliente_nombre}
                      {p.cliente_telefono && <p className="text-xs text-gray-400">{p.cliente_telefono}</p>}
                    </td>
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{fechaCorta(p.valido_hasta)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-gray-900 whitespace-nowrap">{formatoMonto(p.total, p.price_mode)}</td>
                    <td className="px-4 py-3 text-gray-600">{p.created_by_name || <span className="text-gray-400">—</span>}</td>
                    <td className="px-4 py-3">
                      {estadoBadge(p)}
                      {p.estado === 'vendido' && p.sale_id && <p className="text-xs text-gray-400 mt-1">venta #{p.sale_id.slice(0, 8)}</p>}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap" onClick={e => e.stopPropagation()}>
                      <div className="inline-flex gap-1.5 items-center">
                        {p.estado !== 'anulado' && <CompartirPresupuesto presupuesto={p} compacto />}
                        {botonPrincipal(p)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}

        {/* Paginación */}
        <div className="flex items-center justify-between px-4 py-3 border-t text-sm text-gray-500">
          <span>{total} {total === 1 ? 'presupuesto' : 'presupuestos'}</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setFiltros(f => ({ ...f, pagina: f.pagina - 1 }))}
              disabled={filtros.pagina <= 1}
              className="p-1.5 rounded-lg hover:bg-gray-100 disabled:opacity-30"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span>Página {filtros.pagina} de {paginas}</span>
            <button
              onClick={() => setFiltros(f => ({ ...f, pagina: f.pagina + 1 }))}
              disabled={filtros.pagina >= paginas}
              className="p-1.5 rounded-lg hover:bg-gray-100 disabled:opacity-30"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {detalle && (
        <DetallePresupuesto
          presupuesto={detalle}
          onClose={() => setDetalle(null)}
          acciones={botonPrincipal(detalle)}
          onAnular={async () => {
            await anular(detalle.id)
            setDetalle(d => (d ? { ...d, estado: 'anulado' } : d))
          }}
        />
      )}

      {avisos && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-500 flex-shrink-0" />
              <div>
                <h2 className="text-lg font-bold text-gray-900">Algunos productos no se cargaron igual</h2>
                <p className="text-sm text-gray-500 mt-0.5">
                  El resto ya está en el carrito{avisos.renovado ? ' con los precios de hoy' : ' con los precios del presupuesto'}.
                </p>
              </div>
            </div>
            <ul className="text-sm space-y-1.5">
              {avisos.avisos.map((a, i) => (
                <li key={i} className="p-2 bg-amber-50 rounded-lg"><b>{a.descripcion}</b>: {a.motivo}</li>
              ))}
            </ul>
            <div className="flex justify-end">
              <button
                onClick={() => { setAvisos(null); onIrAPuntoDeVenta() }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-semibold"
              >
                Ir al Punto de Venta
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function DetallePresupuesto({ presupuesto: p, onClose, acciones, onAnular }: {
  presupuesto: Presupuesto
  onClose: () => void
  acciones: React.ReactNode
  onAnular: () => Promise<void>
}) {
  const [confirmar, setConfirmar] = useState(false)
  const [anulando, setAnulando] = useState(false)
  const [error, setError] = useState('')
  const e = estadoVisible(p)

  return (
    <div className="fixed inset-0 bg-black/50 flex items-end md:items-center justify-center z-50 md:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-2xl md:rounded-xl shadow-xl w-full md:max-w-2xl max-h-[92dvh] flex flex-col" onClick={ev => ev.stopPropagation()}>
        <div className="flex items-start justify-between p-5 border-b gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs text-gray-500">{numeroPresupuesto(p.numero)}</p>
            <h2 className="text-xl font-bold text-gray-900 break-words">{p.cliente_nombre}</h2>
            <p className="text-sm text-gray-500">
              {fechaCorta(p.fecha)} · válido hasta el {fechaCorta(p.valido_hasta)}
              {p.created_by_name && ` · ${p.created_by_name}`}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${ESTADOS_VISIBLES[e].clase}`}>{etiquetaEstado(p)}</span>
            <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {(p.cliente_telefono || p.cliente_email || p.cliente_doc_nro) && (
            <p className="text-sm text-gray-600">
              {[p.cliente_telefono && `Tel. ${p.cliente_telefono}`, p.cliente_email, p.cliente_doc_nro && `${p.cliente_doc_tipo === 80 ? 'CUIT' : 'DNI'} ${p.cliente_doc_nro}`].filter(Boolean).join(' · ')}
            </p>
          )}
          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 text-left text-xs text-gray-500 uppercase">
                  <th className="px-3 py-2">Producto</th>
                  <th className="px-3 py-2 text-right">Cant.</th>
                  <th className="px-3 py-2 text-right hidden sm:table-cell">Precio</th>
                  <th className="px-3 py-2 text-right">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {p.items.map((i, n) => (
                  <tr key={n}>
                    <td className="px-3 py-2">{i.descripcion}{i.codigo && <p className="text-xs text-gray-400 font-mono">{i.codigo}</p>}</td>
                    <td className="px-3 py-2 text-right">{i.cantidad}</td>
                    <td className="px-3 py-2 text-right hidden sm:table-cell whitespace-nowrap">{formatoMonto(i.precio, p.price_mode)}</td>
                    <td className="px-3 py-2 text-right font-medium whitespace-nowrap">{formatoMonto(i.subtotal, p.price_mode)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t bg-gray-50 px-3 py-2 text-sm space-y-1">
              {p.descuento > 0 && (
                <>
                  <div className="flex justify-between text-gray-600"><span>Subtotal</span><span>{formatoMonto(p.subtotal, p.price_mode)}</span></div>
                  <div className="flex justify-between text-green-700"><span>Descuento</span><span>−{formatoMonto(p.descuento, p.price_mode)}</span></div>
                </>
              )}
              <div className="flex justify-between font-bold text-gray-900 text-base"><span>Total</span><span>{formatoMonto(p.total, p.price_mode)}</span></div>
            </div>
          </div>
          {p.observaciones && <p className="text-sm text-gray-600 whitespace-pre-line"><b>Observaciones:</b> {p.observaciones}</p>}
          {p.estado === 'vendido' && p.sale_id && (
            <p className="text-sm text-blue-700">Se vendió{p.vendido_en && ` el ${new Date(p.vendido_en).toLocaleDateString('es-AR')}`} · venta #{p.sale_id.slice(0, 8)} (Historial de Ventas)</p>
          )}
          {p.estado === 'anulado' && (
            <p className="text-sm text-red-600">Anulado{p.anulado_por_nombre && ` por ${p.anulado_por_nombre}`}{p.anulado_en && ` el ${new Date(p.anulado_en).toLocaleDateString('es-AR')}`}</p>
          )}
          {p.estado !== 'anulado' && <CompartirPresupuesto presupuesto={p} />}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 p-5 border-t">
          {p.estado === 'abierto' ? (
            confirmar ? (
              <span className="inline-flex items-center gap-2 text-sm">
                ¿Anular este presupuesto?
                <button
                  disabled={anulando}
                  onClick={async () => {
                    setAnulando(true)
                    try { await onAnular(); setConfirmar(false) } catch (err: any) { setError(err.message) }
                    setAnulando(false)
                  }}
                  className="px-3 py-1.5 text-xs bg-red-600 text-white rounded-lg"
                >Sí, anular</button>
                <button onClick={() => setConfirmar(false)} className="px-3 py-1.5 text-xs bg-gray-100 rounded-lg">No</button>
              </span>
            ) : (
              <button onClick={() => setConfirmar(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 rounded-lg border border-red-200">
                <XCircle className="w-3.5 h-3.5" />Anular
              </button>
            )
          ) : <span />}
          <div>{acciones}</div>
        </div>
      </div>
    </div>
  )
}
