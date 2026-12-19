import { useMemo, useRef, useState } from 'react'
import { Search, Loader2, CheckCircle, ArrowRight, ArrowLeft, RotateCcw } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import type { Product } from '@/store/products'
import { PriceChangeLine, DropBadge, DropsNotice, countDrops, ConfirmDropsDialog } from './PriceChangeLine'
import { useVerMas, BotonVerMas } from './VerMas'
import {
  applyPricePlan,
  parsePrice,
  PRICE_FIELD_LABELS,
  type PriceField,
  type PriceUpdateItem,
  type ApplyResult,
} from '@/lib/excelPriceImport'
import MoneyInput from './MoneyInput'
import { mostrarMonto } from '../lib/montoEscrito'

// ============================================================
// EDITAR PRECIOS UNO POR UNO
// Tabla con todos los productos y un casillero por producto para
// escribir el precio nuevo. Solo cambia precios: nunca el stock.
// ============================================================

interface Props {
  products: Product[]
  categories: { id: string; name: string; color: string }[]
  onClose: () => void
  onComplete: () => void
}

const FIELDS: PriceField[] = ['price_sale', 'price_cost', 'price_sale_usd', 'price_cost_usd']

function money(value: number | null | undefined, field: PriceField): string {
  if (value == null) return '—'
  const prefix = field.endsWith('_usd') ? 'US$ ' : '$ '
  return prefix + value.toLocaleString('es-AR', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

/** Nombres cortos para los botones: dejan claro si es pesos o dólares, costo o venta */
const FIELD_TABS: Record<PriceField, string> = {
  price_sale: 'Venta $',
  price_cost: 'Costo $',
  price_sale_usd: 'Venta US$',
  price_cost_usd: 'Costo US$',
}

const editKey = (id: string, field: PriceField) => `${id}:${field}`

export default function ManualPriceEditor({ products, categories, onClose, onComplete }: Props) {
  const [field, setField] = useState<PriceField>('price_sale')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [onlyChanged, setOnlyChanged] = useState(false)
  /** Lo que el usuario escribió, por producto y campo (se conserva al cambiar de campo o de filtro) */
  const [edits, setEdits] = useState<Map<string, string>>(new Map())
  const [step, setStep] = useState<'edit' | 'review'>('edit')
  const [isSaving, setIsSaving] = useState(false)
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null)
  const [result, setResult] = useState<ApplyResult | null>(null)
  const [confirmDrops, setConfirmDrops] = useState(false)
  const inputsRef = useRef<Map<string, HTMLInputElement>>(new Map())

  const showBranch = useMemo(() => new Set(products.map(p => p.branch_id)).size > 1, [products])

  // Cambios válidos (distintos del precio actual), agrupados por producto
  const { updates, invalidKeys } = useMemo(() => {
    const byProduct = new Map<string, PriceUpdateItem>()
    const invalid = new Set<string>()
    const productById = new Map(products.map(p => [p.id, p]))
    edits.forEach((raw, key) => {
      const [id, f] = key.split(':') as [string, PriceField]
      const p = productById.get(id)
      if (!p) return
      const value = parsePrice(raw)
      if (value == null) return
      if (Number.isNaN(value) || value < 0) { invalid.add(key); return }
      const after = Math.round(value * 100) / 100
      const before = (p[f] as number | null) ?? null
      if (before != null && Math.round(before * 100) / 100 === after) return
      const item = byProduct.get(id) || {
        targets: [p], name: p.product?.name || '(sin nombre)', barcode: p.barcode || '', sheet: '', row: 0, changes: [],
      }
      item.changes.push({ field: f, before, after })
      byProduct.set(id, item)
    })
    return { updates: Array.from(byProduct.values()), invalidKeys: invalid }
  }, [edits, products])

  const countByField = useMemo(() => {
    const counts: Partial<Record<PriceField, number>> = {}
    updates.forEach(u => u.changes.forEach(c => { counts[c.field] = (counts[c.field] || 0) + 1 }))
    return counts
  }, [updates])

  const changedIds = useMemo(() => new Set(updates.map(u => u.targets[0].id)), [updates])
  const changeCount = updates.reduce((s, u) => s + u.changes.length, 0)

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products
      .filter(p => !category || p.product?.category_id === category)
      .filter(p => !q || p.product?.name?.toLowerCase().includes(q) || p.barcode?.includes(q) || p.product?.sku?.toLowerCase().includes(q))
      .filter(p => !onlyChanged || changedIds.has(p.id))
      .sort((a, b) => (a.product?.name || '').localeCompare(b.product?.name || '', 'es'))
  }, [products, search, category, onlyChanged, changedIds])

  const setEdit = (id: string, value: string) => {
    setEdits(prev => {
      const next = new Map(prev)
      if (value.trim() === '') next.delete(editKey(id, field))
      else next.set(editKey(id, field), value)
      return next
    })
  }

  // Sin lista eterna: de a 30 productos (Enter en el último muestra los siguientes)
  const lista = useVerMas(visible, 30, `${search}|${category}|${onlyChanged}|${field}`)
  const listaRevisar = useVerMas(updates, 30, step)

  /** Enter o flecha abajo pasan al producto siguiente; flecha arriba, al anterior */
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    let target = -1
    if (e.key === 'Enter' || e.key === 'ArrowDown') target = index + 1
    else if (e.key === 'ArrowUp') target = index - 1
    if (target < 0 || target >= visible.length) return
    e.preventDefault()
    const focus = () => {
      const el = inputsRef.current.get(visible[target].id)
      el?.focus()
      el?.select()
    }
    if (target >= lista.cantidad) {
      lista.verMas()
      setTimeout(focus, 0)
    } else focus()
  }

  const drops = countDrops(updates.flatMap(u => u.changes))

  /** Si hay precios que bajan, primero pregunta "¿Estás seguro?" */
  const handleSaveClick = () => {
    if (drops > 0) setConfirmDrops(true)
    else handleSave()
  }

  const handleSave = async () => {
    setConfirmDrops(false)
    const { user } = useAuthStore.getState()
    if (!user || updates.length === 0) return
    setIsSaving(true)
    try {
      const res = await applyPricePlan(updates, user.id, (current, total) => setProgress({ current, total }))
      setResult(res)
      if (res.updated > 0) onComplete()
    } catch (err: any) {
      setResult({ updated: 0, failed: [{ name: '', error: err?.message || 'Error al guardar' }] })
    } finally {
      setIsSaving(false)
    }
  }

  // ---------- Resultado ----------
  if (result) {
    return (
      <>
        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-3">
          <div className="flex items-center gap-2 text-green-700 bg-green-50 rounded-lg px-3 py-3">
            <CheckCircle className="w-5 h-5" />
            <span className="font-medium">
              {result.updated} producto{result.updated === 1 ? '' : 's'} con precio actualizado
            </span>
          </div>
          {result.failed.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-700">
              <p className="font-medium mb-1">No se pudieron guardar {result.failed.length}:</p>
              {result.failed.map((f, i) => <p key={i} className="text-xs">{f.name}{f.name ? ': ' : ''}{f.error}</p>)}
            </div>
          )}
        </div>
        <div className="px-4 md:px-6 py-4 border-t flex justify-end">
          <button onClick={onClose} className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg transition font-medium">
            Cerrar
          </button>
        </div>
      </>
    )
  }

  // ---------- Revisar antes de guardar ----------
  if (step === 'review') {
    return (
      <>
        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 space-y-3">
          <p className="text-sm text-gray-600">
            Revisá los cambios. Se guardan solo los precios: el stock no se toca.
          </p>
          <DropsNotice count={drops} />
          <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
            {listaRevisar.visibles.map(item => (
              <div key={item.targets[0].id} className="px-3 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-gray-900 truncate">{item.name}</p>
                  <p className="text-xs text-gray-400 flex-shrink-0">
                    {item.barcode}{showBranch && item.targets[0].branch?.name ? ` · ${item.targets[0].branch.name}` : ''}
                  </p>
                </div>
                {item.changes.map(c => (
                          <PriceChangeLine key={c.field} change={c} />
                ))}
              </div>
            ))}
            <BotonVerMas restantes={listaRevisar.restantes} paso={listaRevisar.paso} onClick={listaRevisar.verMas} className="rounded-b-lg" />
          </div>
          {isSaving && progress && (
            <div>
              <p className="text-sm text-gray-600 mb-1">Guardando {progress.current} de {progress.total}...</p>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div className="bg-blue-600 h-2 rounded-full transition-all" style={{ width: `${(progress.current / progress.total) * 100}%` }} />
              </div>
            </div>
          )}
        </div>
        <div className="px-4 md:px-6 py-4 border-t flex flex-col-reverse sm:flex-row gap-2 sm:justify-between">
          <button
            onClick={() => setStep('edit')}
            disabled={isSaving}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-gray-200 hover:bg-gray-300 disabled:opacity-50 text-gray-800 rounded-lg transition font-medium"
          >
            <ArrowLeft className="w-4 h-4" /> Volver a editar
          </button>
          <button
            onClick={handleSaveClick}
            disabled={isSaving}
            className="flex items-center justify-center gap-2 px-4 md:px-6 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium transition"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            Aplicar todo ({changeCount})
          </button>
        </div>
        {confirmDrops && (
          <ConfirmDropsDialog count={drops} total={changeCount} onConfirm={handleSave} onCancel={() => setConfirmDrops(false)} />
        )}
      </>
    )
  }

  // ---------- Editar ----------
  return (
    <>
      <div className="px-4 md:px-6 pt-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar por nombre o código..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <select
              value={category || ''}
              onChange={e => setCategory(e.target.value || null)}
              className="min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas las categorías</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
        </div>

        {/* Qué precio se está editando */}
        <div>
          <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide mb-1.5">¿Qué precio querés cambiar?</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {FIELDS.map(f => {
              const count = countByField[f] || 0
              const active = f === field
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setField(f)}
                  className={`flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg border-2 text-sm font-medium transition ${
                    active ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-200 text-gray-600 hover:border-gray-300'
                  }`}
                >
                  {FIELD_TABS[f]}
                  {count > 0 && (
                    <span className={`text-xs px-1.5 rounded-full ${active ? 'bg-white text-blue-700' : 'bg-blue-100 text-blue-700'}`}>{count}</span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 text-xs text-gray-500">
          <span>Escribí el precio nuevo y apretá Enter para pasar al siguiente. Lo que dejes vacío no cambia.</span>
          <label className="flex items-center gap-1.5 flex-shrink-0 cursor-pointer">
            <input type="checkbox" checked={onlyChanged} onChange={e => setOnlyChanged(e.target.checked)} className="w-3.5 h-3.5 rounded" />
            Solo cambiados
          </label>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-3">
        <div className="border border-gray-200 rounded-lg divide-y divide-gray-100">
          <div className="hidden md:flex items-center gap-3 px-3 py-2 bg-gray-50 text-xs font-medium text-gray-500 uppercase tracking-wide rounded-t-lg">
            <span className="flex-1">Producto</span>
            <span className="w-32 text-right">{PRICE_FIELD_LABELS[field]} actual</span>
            <span className="w-36 text-right">{PRICE_FIELD_LABELS[field]} nuevo</span>
          </div>
          {visible.length === 0 && <p className="text-sm text-gray-400 text-center py-6">No hay productos</p>}
          {lista.visibles.map((p, index) => {
            const key = editKey(p.id, field)
            const raw = edits.get(key) ?? ''
            const invalid = invalidKeys.has(key)
            const changed = updates.some(u => u.targets[0].id === p.id && u.changes.some(c => c.field === field))
            const current = p[field] as number | null
            return (
              <div
                key={p.id}
                className={`flex flex-wrap md:flex-nowrap items-center gap-x-3 gap-y-1 px-3 py-2 ${changed ? 'bg-blue-50/60' : ''}`}
              >
                <div className="w-full md:w-auto md:flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{p.product?.name || '(sin nombre)'}</p>
                  <p className="text-xs text-gray-400 truncate">
                    {p.barcode || 'Sin código'}
                    {p.category?.name ? ` · ${p.category.name}` : ''}
                    {showBranch && p.branch?.name ? ` · ${p.branch.name}` : ''}
                  </p>
                </div>
                <span className="flex-1 md:flex-none md:w-32 text-sm text-gray-500 md:text-right">
                  <span className="md:hidden block text-xs text-gray-400">{FIELD_TABS[field]} actual</span><span className="whitespace-nowrap">{money(current, field)}</span>
                </span>
                <div className="w-36 flex flex-col items-end gap-1">
                <div className="relative w-full">
                  <MoneyInput
                    ref={el => { if (el) inputsRef.current.set(p.id, el); else inputsRef.current.delete(p.id) }}
                    enterKeyHint="next"
                    placeholder={current != null ? mostrarMonto(String(current)) : 'Nuevo'}
                    value={raw}
                    onValueChange={v => setEdit(p.id, v)}
                    onKeyDown={e => handleKeyDown(e, index)}
                    onFocus={e => e.target.select()}
                    className={`w-full pl-3 pr-8 py-1.5 border rounded-lg text-sm text-right focus:outline-none focus:ring-2 ${
                      invalid ? 'border-red-400 focus:ring-red-400 bg-red-50'
                        : changed ? 'border-blue-400 focus:ring-blue-500 font-semibold text-blue-800'
                          : 'border-gray-300 focus:ring-blue-500'
                    }`}
                  />
                  {raw && (
                    <button
                      type="button"
                      onClick={() => setEdit(p.id, '')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      title="Deshacer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {changed && (() => {
                  const c = updates.find(u => u.targets[0].id === p.id)?.changes.find(ch => ch.field === field)
                  return c ? <DropBadge before={c.before} after={c.after} /> : null
                })()}
                </div>
              </div>
            )
          })}
          <BotonVerMas restantes={lista.restantes} paso={lista.paso} onClick={lista.verMas} className="rounded-b-lg" />
        </div>
      </div>

      <div className="px-4 md:px-6 py-4 border-t flex flex-col-reverse sm:flex-row gap-2 sm:items-center sm:justify-between">
        <p className="text-sm text-gray-500 text-center sm:text-left">
          {changeCount === 0 ? 'Todavía no cambiaste ningún precio'
            : `${changeCount} precio${changeCount === 1 ? '' : 's'} cambiado${changeCount === 1 ? '' : 's'} en ${updates.length} producto${updates.length === 1 ? '' : 's'}`}
          {invalidKeys.size > 0 && <span className="text-red-600"> · {invalidKeys.size} con número inválido</span>}
        </p>
        <div className="flex flex-col-reverse sm:flex-row gap-2">
          <button onClick={onClose} className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg transition font-medium">
            Cancelar
          </button>
          <button
            onClick={() => setStep('review')}
            disabled={updates.length === 0 || invalidKeys.size > 0}
            className="flex items-center justify-center gap-2 px-4 md:px-6 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium transition"
          >
            Revisar cambios <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  )
}
