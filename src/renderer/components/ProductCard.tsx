import { Barcode, TrendingUp, TrendingDown, DollarSign, Calendar } from 'lucide-react'
import type { Product } from '@/store/products'
import { useDollarStore } from '@/store/dollar'
import { gananciaSobreCosto } from '@/lib/ganancia'
import { formatPesos } from '@/lib/money'
import { nombreCortable } from '@/lib/nombreCortable'

interface ProductCardProps {
  product: Product
  onClick?: () => void
}

export default function ProductCard({ product, onClick }: ProductCardProps) {
  const { convertUsdToArs } = useDollarStore()
  
  // Determinar nombre y código según si es del maestro o propio
  const displayName = product.product?.name

  const displayBarcode =  product.barcode

  // Ganancia sobre el costo (el mismo porcentaje que se carga al ponerle precio)
  const ganancia = gananciaSobreCosto(product.price_cost, product.price_sale)

  // Determinar si stock es bajo
  const isLowStock = product.stock_quantity < product.stock_min

  // Conversión USD a ARS
  const costUsdToArs = product.price_cost_usd ? convertUsdToArs(product.price_cost_usd) : null
  const saleUsdToArs = product.price_sale_usd ? convertUsdToArs(product.price_sale_usd) : null

  return (
    <div
      onClick={onClick}
      className="bg-white rounded-lg border border-gray-200 p-4 hover:shadow-md transition-shadow cursor-pointer"
    >
      {/* Header */}
      <div className="flex flex-wrap-reverse items-end justify-between gap-2 mb-3">
        <div className="grow basis-36 min-w-0">
          <h3 className="font-semibold text-gray-900 text-lg mb-1 [overflow-wrap:anywhere]">
            {nombreCortable(displayName) || 'Sin nombre'}
          </h3>

          {displayBarcode && (
            <div className="flex items-center gap-2 text-sm text-gray-600 min-w-0">
              <Barcode className="w-4 h-4 shrink-0" />
              <span className="font-mono truncate">{displayBarcode}</span>
            </div>
          )}

        </div>

        {product.category && (
          <div 
            className="max-w-full truncate px-3 py-1 rounded-full text-xs font-medium"
            title={product.category.name}
            style={{ 
              backgroundColor: `${product.category.color}20`,
              color: product.category.color 
            }}
          >
            {product.category.name}
          </div>
        )}
      </div>

      {/* Stock */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1">
          <span className="text-sm text-gray-600">Stock</span>
          <span className={`font-semibold ${isLowStock ? 'text-red-600' : 'text-gray-900'}`}>
            {product.stock_quantity} unidades
          </span>
        </div>
        
        {isLowStock && (
          <div className="flex items-center gap-1 text-xs text-red-600">
            <TrendingDown className="w-3 h-3" />
            <span>Stock bajo (mín: {product.stock_min})</span>
          </div>
        )}

        {product.expiration_date && (
          <div className="flex items-center gap-1 text-xs text-gray-500 mt-1">
            <Calendar className="w-3 h-3" />
            <span>Vence: {new Date(product.expiration_date + 'T00:00:00').toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
          </div>
        )}
      </div>

      {/* Precios y Margen: una fila por dato (como Stock) para que los montos grandes nunca se pisen */}
      <div className="pt-3 border-t border-gray-100 space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-gray-600">Costo</span>
          <span className="font-semibold text-gray-900 tabular-nums">{formatPesos(product.price_cost)}</span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-gray-600">Venta ARS</span>
          <span className="font-semibold text-green-600 tabular-nums">{formatPesos(product.price_sale)}</span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-gray-600">Ganancia</span>
          {ganancia === null ? (
            <span className="font-semibold text-gray-400">—</span>
          ) : (
            <span className={`font-semibold flex items-center gap-1 tabular-nums ${ganancia > 0 ? 'text-green-600' : 'text-red-600'}`}>
              {ganancia > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              {ganancia.toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      {/* Conversión USD → ARS */}
      {((product.price_cost_usd && product.price_cost_usd > 0) || (product.price_sale_usd && product.price_sale_usd > 0)) && (
        <div className="mt-3 pt-3 border-t border-purple-200 bg-purple-50 -mx-4 px-4 -mb-4 pb-4 rounded-b-lg text-center">
          <div className="flex items-center justify-center gap-1.5 mb-2">
            <DollarSign className="w-3.5 h-3.5 text-purple-500" />
            <span className="text-xs font-medium text-purple-500">Conversión Blue</span>
          </div>
          <div className={`grid ${(product.price_cost_usd ?? 0) > 0 && (product.price_sale_usd ?? 0) > 0 ? 'grid-cols-[repeat(auto-fit,minmax(6rem,1fr))] gap-2' : 'grid-cols-1'}`}>
            {product.price_cost_usd && product.price_cost_usd > 0 && (
              <div className="text-center min-w-0">
                <div className="text-[11px] text-purple-400 uppercase tracking-wide">Costo</div>
                {costUsdToArs ? (
                  <div className="font-bold text-purple-700 text-base leading-tight tabular-nums [overflow-wrap:anywhere]">
                    ${costUsdToArs.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </div>
                ) : (
                  <div className="text-sm text-gray-400">—</div>
                )}
                <div className="text-[10px] text-gray-400 mt-0.5">US$ {product.price_cost_usd.toFixed(2)}</div>
              </div>
            )}
            {product.price_sale_usd && product.price_sale_usd > 0 && (
              <div className="text-center min-w-0">
                <div className="text-[11px] text-purple-400 uppercase tracking-wide">Venta</div>
                {saleUsdToArs ? (
                  <div className="font-bold text-purple-700 text-base leading-tight tabular-nums [overflow-wrap:anywhere]">
                    ${saleUsdToArs.toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </div>
                ) : (
                  <div className="text-sm text-gray-400">—</div>
                )}
                <div className="text-[10px] text-gray-400 mt-0.5">US$ {product.price_sale_usd.toFixed(2)}</div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}