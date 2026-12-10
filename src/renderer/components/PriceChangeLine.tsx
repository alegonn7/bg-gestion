import { ArrowRight, AlertTriangle, TrendingDown } from 'lucide-react'
import { PRICE_FIELD_LABELS, type PriceChange, type PriceField } from '@/lib/excelPriceImport'

export function formatPrice(value: number | null | undefined, field: PriceField): string {
  if (value == null) return '—'
  const prefix = field.endsWith('_usd') ? 'US$ ' : '$ '
  return prefix + value.toLocaleString('es-AR', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

/** Porcentaje que baja un precio (null si no baja) */
export function dropPercent(before: number | null, after: number): number | null {
  if (before == null || before <= 0 || after >= before) return null
  return Math.round(((before - after) / before) * 100)
}

export function countDrops(changes: PriceChange[]): number {
  return changes.filter(c => dropPercent(c.before, c.after) != null).length
}

/** Aviso chico al lado de un precio que baja; más fuerte si baja a la mitad o más, o queda en 0 */
export function DropBadge({ before, after }: { before: number | null; after: number }) {
  const pct = dropPercent(before, after)
  if (pct == null) return null
  const strong = after === 0 || pct >= 50
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] font-semibold ${
        strong ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
      }`}
      title="Este precio baja: revisá que sea correcto"
    >
      {strong ? <AlertTriangle className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      {after === 0 ? 'Queda en $0' : `Baja ${pct}%`}
    </span>
  )
}

export function PriceChangeLine({ change }: { change: PriceChange }) {
  const { field, before, after } = change
  const drops = dropPercent(before, after) != null
  return (
    <p className="text-xs text-gray-600 flex items-center gap-1.5 flex-wrap">
      <span className="text-gray-400">{PRICE_FIELD_LABELS[field]}:</span>
      <span className="line-through text-gray-400">{formatPrice(before, field)}</span>
      <ArrowRight className="w-3 h-3 text-gray-400" />
      <span className={`font-semibold ${drops ? 'text-red-600' : 'text-green-700'}`}>{formatPrice(after, field)}</span>
      <DropBadge before={before} after={after} />
    </p>
  )
}

/** Resumen arriba de la lista cuando hay precios que bajan */
export function DropsNotice({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2 text-sm">
      <TrendingDown className="w-4 h-4 mt-0.5 flex-shrink-0" />
      <span>
        <strong>{count} precio{count === 1 ? ' baja' : 's bajan'}.</strong> Están marcados en la lista: revisá que sea correcto antes de aplicar.
      </span>
    </div>
  )
}

/** Cartel "¿Estás seguro?" antes de aplicar cuando hay precios que bajan */
export function ConfirmDropsDialog({
  count,
  total,
  onConfirm,
  onCancel,
}: {
  count: number
  total: number
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center flex-shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-gray-900">¿Estás seguro?</h3>
            <p className="text-sm text-gray-600 mt-1">
              Tenés <strong>{count} precio{count === 1 ? '' : 's'}</strong> que {count === 1 ? 'baja' : 'bajan'}.
              Revisá que no haya un error de tipeo antes de aplicar los {total} cambio{total === 1 ? '' : 's'}.
            </p>
          </div>
        </div>
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          <button
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-800 font-medium transition"
          >
            Volver a revisar
          </button>
          <button
            onClick={onConfirm}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium transition"
          >
            Sí, aplicar
          </button>
        </div>
      </div>
    </div>
  )
}
