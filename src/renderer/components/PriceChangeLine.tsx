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
