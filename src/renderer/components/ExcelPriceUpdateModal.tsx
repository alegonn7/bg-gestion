import { useEffect, useMemo, useState } from 'react'
import type * as ExcelJS from 'exceljs'
import { X, Loader2, CheckCircle, AlertTriangle, FileSpreadsheet, ArrowRight } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import type { Product } from '@/store/products'
import { PriceChangeLine, DropsNotice, countDrops, ConfirmDropsDialog } from './PriceChangeLine'
import { useVerMas, BotonVerMas } from './VerMas'
import {
  buildPricePlan,
  applyPricePlan,
  readPriceFile,
  PRICE_FIELD_LABELS,
  type PriceField,
  type ApplyResult,
} from '@/lib/excelPriceImport'

interface Props {
  /** Archivo elegido en "Importar"; null cierra el modal */
  file: File | null
  /** Todos los productos cargados (sucursal elegida, o todas si se ven todas) */
  products: Product[]
  onClose: () => void
  onComplete: () => void
}

const ALL_FIELDS: PriceField[] = ['price_sale', 'price_cost', 'price_sale_usd', 'price_cost_usd']

function money(value: number | null, field: PriceField): string {
  if (value == null) return '—'
  const prefix = field.endsWith('_usd') ? 'US$ ' : '$ '
  return prefix + value.toLocaleString('es-AR', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })
}

export default function ExcelPriceUpdateModal({ file, products, onClose, onComplete }: Props) {
  const { selectedBranch } = useAuthStore()
  const [workbook, setWorkbook] = useState<ExcelJS.Workbook | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [fields, setFields] = useState<Set<PriceField>>(new Set(['price_sale']))
  const [isApplying, setIsApplying] = useState(false)
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null)
  const [result, setResult] = useState<ApplyResult | null>(null)
  /** Aplicar también los precios que cambiaron en la app después de exportar */
  const [includeStale, setIncludeStale] = useState(false)
  /** Productos que el usuario destildó en la vista previa (por código de barras) */
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const [confirmDrops, setConfirmDrops] = useState(false)

  useEffect(() => {
    setWorkbook(null)
    setReadError(null)
    setResult(null)
    setProgress(null)
    setFields(new Set(['price_sale']))
    setIncludeStale(false)
    setExcluded(new Set())
    if (!file) return
    readPriceFile(file)
      .then(setWorkbook)
      .catch(() => setReadError('No se pudo leer el archivo. Tiene que ser un Excel (.xlsx), por ejemplo el que baja "Exportar Excel".'))
  }, [file])

  const plan = useMemo(
    () => (workbook ? buildPricePlan(workbook, products, fields) : null),
    [workbook, products, fields]
  )

  const branchCount = useMemo(() => new Set(products.map(p => p.branch_id)).size, [products])
  const scopeLabel = selectedBranch?.name
    ? `Sucursal ${selectedBranch.name}`
    : branchCount > 1 ? `Todas las sucursales (${branchCount})` : 'Tu sucursal'

  const toApply = plan
    ? [...plan.updates.filter(u => !excluded.has(u.barcode)), ...(includeStale ? plan.stale : [])]
    : []
  const allIncluded = excluded.size === 0
  const toggleExcluded = (barcode: string) => {
    setExcluded(prev => {
      const next = new Set(prev)
      if (next.has(barcode)) next.delete(barcode)
      else next.add(barcode)
      return next
    })
  }
  const drops = countDrops(toApply.flatMap(u => u.changes))
  const exportAgeDays = plan?.exportedAt ? (Date.now() - plan.exportedAt.getTime()) / 86_400_000 : null

  // Listas sin cajas con scroll: de a 20 (lo que no se ve igual se aplica)
  const listaUpdates = useVerMas(plan?.updates ?? [], 20, plan)
  const listaStale = useVerMas(plan?.stale ?? [], 10, plan)
  const listaIssues = useVerMas(plan ? [...plan.invalid, ...plan.notFound] : [], 10, plan)

  if (!file) return null

  const toggleField = (f: PriceField) => {
    setFields(prev => {
      const next = new Set(prev)
      if (next.has(f)) next.delete(f)
      else next.add(f)
      return next
    })
  }

  /** Si hay precios que bajan, primero pregunta "¿Estás seguro?" */
  const handleApplyClick = () => {
    if (drops > 0) setConfirmDrops(true)
    else handleApply()
  }

  const handleApply = async () => {
    setConfirmDrops(false)
    const { user } = useAuthStore.getState()
    if (!plan || !user || toApply.length === 0) return
    setIsApplying(true)
    try {
      const res = await applyPricePlan(toApply, user.id, (current, total) => setProgress({ current, total }))
      setResult(res)
      if (res.updated > 0) onComplete()
    } catch (err: any) {
      setResult({ updated: 0, failed: [{ name: '', error: err?.message || 'Error al guardar' }] })
    } finally {
      setIsApplying(false)
    }
  }

  const handleClose = () => {
    if (isApplying) return
    onClose()
  }

  const issues = plan ? [...plan.invalid, ...plan.notFound] : []
  const noColumns = plan && plan.sheetsRead === 0

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-xl max-w-3xl w-full max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 md:px-6 py-4 border-b">
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-gray-900">Actualizar precios desde Excel</h2>
            <p className="text-sm text-gray-500 mt-1 flex items-center gap-1.5 min-w-0">
              <FileSpreadsheet className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{file.name}</span>
              <span className="flex-shrink-0">· {scopeLabel}</span>
            </p>
          </div>
          <button onClick={handleClose} className="text-gray-400 hover:text-gray-600 transition flex-shrink-0">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-5">
          <div className="bg-blue-50 border border-blue-200 text-blue-800 rounded-lg px-3 py-2 text-sm">
            Busca cada producto por su <strong>código de barras</strong> y cambia solo los precios.
            No crea productos ni modifica el stock. Las celdas de precio vacías se dejan como están.
          </div>

          {readError && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm">{readError}</div>
          )}

          {!workbook && !readError && (
            <div className="flex items-center justify-center gap-2 py-10 text-gray-500">
              <Loader2 className="w-5 h-5 animate-spin" /> Leyendo el archivo...
            </div>
          )}

          {noColumns && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm">
              No encontré las columnas <strong>Código de barras</strong> y <strong>Precio venta</strong> en ninguna hoja.
              Usá el Excel que baja el botón "Exportar Excel" y cambiá solo los precios.
            </div>
          )}

          {plan && !noColumns && !result && (
            <>
              {/* Fecha del archivo */}
              {plan.exportedAt && (
                <div className={`rounded-lg px-3 py-2 text-sm border ${
                  exportAgeDays != null && exportAgeDays > 2 ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-gray-50 border-gray-200 text-gray-600'
                }`}>
                  Este Excel se exportó el <strong>{plan.exportedAt.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}</strong>
                  {exportAgeDays != null && exportAgeDays > 2 && <> (hace {Math.floor(exportAgeDays)} días). Si no es el último que bajaste, cancelá y exportá uno nuevo.</>}
                </div>
              )}
              {!plan.hasOriginals && (
                <p className="text-xs text-gray-500">
                  Este archivo no lo generó esta versión de "Exportar Excel", así que no se puede saber si es viejo. Revisá bien la vista previa antes de confirmar.
                </p>
              )}

              {/* Qué precios actualizar */}
              <div>
                <h3 className="text-sm font-semibold text-gray-700 mb-2 uppercase tracking-wide">Precios a actualizar</h3>
                <div className="flex flex-wrap gap-2">
                  {ALL_FIELDS.filter(f => plan.columnsFound.includes(f)).map(f => (
                    <label
                      key={f}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border-2 text-sm font-medium cursor-pointer transition ${
                        fields.has(f) ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={fields.has(f)}
                        onChange={() => toggleField(f)}
                        className="w-4 h-4 rounded border-gray-300 text-blue-600"
                      />
                      {PRICE_FIELD_LABELS[f]}
                    </label>
                  ))}
                </div>
              </div>

              {/* Resumen */}
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-green-50 rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-green-700">{plan.updates.length}</p>
                  <p className="text-xs text-green-600">Cambian de precio</p>
                </div>
                <div className="bg-gray-50 rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-gray-700">{plan.unchanged}</p>
                  <p className="text-xs text-gray-500">Sin cambios</p>
                </div>
                <div className="bg-amber-50 rounded-lg p-3 text-center">
                  <p className="text-2xl font-bold text-amber-700">{issues.length}</p>
                  <p className="text-xs text-amber-600">No se actualizan</p>
                </div>
              </div>

              {/* Vista previa */}
              {plan.updates.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Vista previa</h3>
                    {excluded.size > 0 && (
                      <button onClick={() => setExcluded(new Set())} className="text-xs font-medium text-blue-600 hover:text-blue-800">
                        Volver a tildar todos
                      </button>
                    )}
                  </div>
                  <div className="mb-2"><DropsNotice count={drops} /></div>
                  <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
                    {listaUpdates.visibles.map(item => (
                      <label
                        key={item.barcode}
                        className={`flex items-start gap-3 px-3 py-2 cursor-pointer ${excluded.has(item.barcode) ? 'opacity-50' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={!excluded.has(item.barcode)}
                          onChange={() => toggleExcluded(item.barcode)}
                          className="w-4 h-4 mt-0.5 rounded border-gray-300 text-blue-600 flex-shrink-0"
                          title="Destildá para no cambiar este producto"
                        />
                        <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-sm font-medium text-gray-900 truncate">{item.name}</p>
                          <p className="text-xs text-gray-400 flex-shrink-0">
                            {item.barcode}{item.targets.length > 1 ? ` · ${item.targets.length} sucursales` : ''}
                          </p>
                        </div>
                        {item.changes.map(c => (
                          <PriceChangeLine key={c.field} change={c} />
                        ))}
                        </div>
                      </label>
                    ))}
                    <BotonVerMas restantes={listaUpdates.restantes} paso={listaUpdates.paso} onClick={listaUpdates.verMas} className="rounded-b-lg" />
                  </div>
                </div>
              )}

              {/* Excel viejo: precios que cambiaron en la app después de exportar */}
              {plan.stale.length > 0 && (
                <div className="border-2 border-amber-300 bg-amber-50 rounded-lg p-3 space-y-2">
                  <p className="text-sm font-semibold text-amber-800 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    {plan.stale.length} producto{plan.stale.length === 1 ? ' cambió' : 's cambiaron'} de precio en la app después de exportar este Excel
                  </p>
                  <p className="text-xs text-amber-800">
                    Para no volver a un precio viejo, estos no se actualizan. Si igual querés usar el precio del Excel, tildá la opción de abajo.
                  </p>
                  <div className="bg-white border border-amber-200 rounded-lg divide-y divide-amber-100">
                    {listaStale.visibles.map(item => (
                      <div key={item.barcode} className="px-3 py-1.5">
                        <p className="text-xs font-medium text-gray-800 truncate">{item.name}</p>
                        {item.changes.map(c => (
                          <p key={c.field} className="text-xs text-gray-600">
                            {PRICE_FIELD_LABELS[c.field]}: hoy {money(c.before, c.field)} · en el Excel {money(c.after, c.field)}
                          </p>
                        ))}
                      </div>
                    ))}
                    <BotonVerMas restantes={listaStale.restantes} paso={listaStale.paso} onClick={listaStale.verMas} className="rounded-b-lg" />
                  </div>
                  <label className="flex items-center gap-2 text-sm text-amber-900 cursor-pointer">
                    <input type="checkbox" checked={includeStale} onChange={e => setIncludeStale(e.target.checked)} className="w-4 h-4 rounded" />
                    Usar igual el precio del Excel para estos productos
                  </label>
                </div>
              )}

              {/* Filas que no se usan */}
              {issues.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-gray-700 mb-2 uppercase tracking-wide flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-500" /> No se actualizan
                  </h3>
                  <div className="border border-amber-200 rounded-lg divide-y divide-amber-100">
                    {listaIssues.visibles.map(i => (
                      <div key={`${i.sheet}-${i.row}`} className="px-3 py-1.5 text-xs">
                        <span className="font-medium text-gray-800">{i.name}</span>
                        {i.barcode && <span className="text-gray-400"> · {i.barcode}</span>}
                        <span className="text-gray-400"> · {i.sheet}, fila {i.row}</span>
                        <p className="text-amber-700">{i.reason}</p>
                      </div>
                    ))}
                    <BotonVerMas restantes={listaIssues.restantes} paso={listaIssues.paso} onClick={listaIssues.verMas} className="rounded-b-lg" />
                  </div>
                </div>
              )}

              {plan.updates.length === 0 && plan.stale.length === 0 && issues.length === 0 && (
                <p className="text-sm text-gray-500 text-center py-2">{plan.hasOriginals ? 'No se cambió ningún precio en el Excel.' : 'Todos los precios del archivo ya son iguales a los actuales.'}</p>
              )}
            </>
          )}

          {/* Progreso */}
          {isApplying && progress && (
            <div>
              <p className="text-sm text-gray-600 mb-1">Guardando {progress.current} de {progress.total}...</p>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div className="bg-blue-600 h-2 rounded-full transition-all" style={{ width: `${(progress.current / progress.total) * 100}%` }} />
              </div>
            </div>
          )}

          {/* Resultado */}
          {result && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-green-700 bg-green-50 rounded-lg px-3 py-3">
                <CheckCircle className="w-5 h-5" />
                <span className="font-medium">
                  {result.updated} producto{result.updated === 1 ? '' : 's'} con precio actualizado
                </span>
              </div>
              {result.failed.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
                  <p className="font-medium mb-1">No se pudieron guardar {result.failed.length}:</p>
                  {result.failed.map((f, idx) => (
                    <p key={idx} className="text-xs">{f.name}{f.name ? ': ' : ''}{f.error}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end px-4 md:px-6 py-4 border-t">
          <button
            onClick={handleClose}
            disabled={isApplying}
            className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 font-medium transition disabled:opacity-50"
          >
            {result ? 'Cerrar' : 'Cancelar'}
          </button>
          {!result && (
            <button
              onClick={handleApplyClick}
              disabled={toApply.length === 0 || isApplying}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isApplying && <Loader2 className="w-4 h-4 animate-spin" />}
              {allIncluded ? `Aplicar todo (${toApply.length})` : `Aplicar ${toApply.length} seleccionado${toApply.length === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>
      {confirmDrops && (
        <ConfirmDropsDialog count={drops} total={toApply.length} onConfirm={handleApply} onCancel={() => setConfirmDrops(false)} />
      )}
    </div>
  )
}
