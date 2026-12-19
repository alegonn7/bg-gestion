import { useState, useEffect } from 'react'
import { X, Scan, DollarSign } from 'lucide-react'
import { useProductsStore } from '@/store/products'
import { useSuppliersStore } from '@/store/suppliers'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/store/auth'
import { useDollarStore } from '@/store/dollar'
import { gananciaSobreCosto } from '@/lib/ganancia'
import ProductImagesField from './ProductImagesField'
import { CameraScanButton } from './CameraScanner'
import { playScanSuccess } from '@/lib/scan-sound'
import MoneyInput from './MoneyInput'

interface CreateProductModalProps {
  isOpen: boolean
  onClose: () => void
  initialBarcode?: string
  duplicateFrom?: {
    name: string
    description?: string
    category_id?: string
    barcode?: string
    sku?: string
    price_cost: number
    price_sale: number
    price_cost_usd?: number | null
    price_sale_usd?: number | null
    stock_min: number
  }
}

interface Category {
  id: string
  name: string
  color: string
}

export default function CreateProductModal({ isOpen, onClose, initialBarcode, duplicateFrom }: CreateProductModalProps) {
  const { createProduct } = useProductsStore()
  const { organization } = useAuthStore()
  const { blueRate, manualMode, manualBlueRate, fetchBlueRate, convertUsdToArs, lastUpdated } = useDollarStore()
  const effectiveBlueRate = manualMode ? manualBlueRate : blueRate
  const { suppliers, fetchSuppliers, isLoading: loadingSuppliers } = useSuppliersStore()
  const [selectedSupplier, setSelectedSupplier] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [uploadingImages, setUploadingImages] = useState(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [categories, setCategories] = useState<Category[]>([])
  
  const [formData, setFormData] = useState({
    barcode: '',
    sku: '',
    name: '',
    description: '',
    category_id: '',
    price_cost: '',
    price_sale: '',
    price_cost_usd: '',
    price_sale_usd: '',
    stock_quantity: '',
    stock_min: '1',
    expiration_date: '',
  })

  const [markupArs, setMarkupArs] = useState('')
  const [markupUsd, setMarkupUsd] = useState('')
  const [autofillCost, setAutofillCost] = useState(true)
  const [alicuotaIva, setAlicuotaIva] = useState(5)  // 5=21% por defecto

  useEffect(() => {
    if (isOpen && organization) {
      loadCategories()
      fetchBlueRate()
      fetchSuppliers()
    }
  }, [isOpen, organization])

  useEffect(() => {
    if (isOpen && initialBarcode) {
      setFormData(prev => ({ ...prev, barcode: initialBarcode }))
    }
  }, [isOpen, initialBarcode])

  // Pre-llenar datos al duplicar
  useEffect(() => {
    if (isOpen && duplicateFrom) {
      setFormData({
        barcode: '',  // No copiar barcode, debe ser único
        sku: '',
        name: duplicateFrom.name + ' (copia)',
        description: duplicateFrom.description || '',
        category_id: duplicateFrom.category_id || '',
        price_cost: duplicateFrom.price_cost.toString(),
        price_sale: duplicateFrom.price_sale.toString(),
        price_cost_usd: duplicateFrom.price_cost_usd ? duplicateFrom.price_cost_usd.toString() : '',
        price_sale_usd: duplicateFrom.price_sale_usd ? duplicateFrom.price_sale_usd.toString() : '',
        stock_quantity: '0',
        stock_min: duplicateFrom.stock_min.toString(),
        expiration_date: '',
      })
      // Calcular markup ARS
      if (duplicateFrom.price_cost > 0 && duplicateFrom.price_sale > 0) {
        const m = ((duplicateFrom.price_sale - duplicateFrom.price_cost) / duplicateFrom.price_cost) * 100
        setMarkupArs(m.toFixed(1))
      }
      // Calcular markup USD
      if (duplicateFrom.price_cost_usd && duplicateFrom.price_sale_usd && duplicateFrom.price_cost_usd > 0) {
        const m = ((duplicateFrom.price_sale_usd - duplicateFrom.price_cost_usd) / duplicateFrom.price_cost_usd) * 100
        setMarkupUsd(m.toFixed(1))
      }
    }
  }, [isOpen, duplicateFrom])

  useEffect(() => {
    if (!isOpen) {
      setFormData({
        barcode: '',
        sku: '',
        name: '',
        description: '',
        category_id: '',
        price_cost: '',
        price_sale: '',
        price_cost_usd: '',
        price_sale_usd: '',
        stock_quantity: '',
        stock_min: '1',
        expiration_date: '',
      })
      setMarkupArs('')
      setMarkupUsd('')
      setAlicuotaIva(5)
      setSelectedSupplier('')
      setImages([])
      setError('')
    }
  }, [isOpen])

  const loadCategories = async () => {
    try {
      const { data, error } = await supabase
        .from('categories')
        .select('id, name, color')
        .eq('organization_id', organization!.id)
        .eq('is_active', true)
        .order('name')
      if (error) throw error
      setCategories(data || [])
    } catch (err) {
      console.error('Error loading categories:', err)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      if (!formData.name.trim()) throw new Error('El nombre es obligatorio')
      if (!formData.barcode.trim()) throw new Error('El código de barras es obligatorio')
      if (formData.barcode.trim().length > 13) throw new Error('El código de barras no puede tener más de 13 dígitos')

      // Verificar barcode duplicado en la organización
      const { data: existing } = await supabase
        .from('products')
        .select('id, name')
        .eq('organization_id', organization!.id)
        .eq('barcode', formData.barcode.trim())
        .maybeSingle()
      if (existing) throw new Error(`El código ${formData.barcode.trim()} ya está asignado a "${existing.name}"`)

      const priceCost = parseFloat(formData.price_cost) || 0
      const priceSale = parseFloat(formData.price_sale) || 0

      if (priceSale > 0 && priceCost > priceSale) {
        const confirm = window.confirm('⚠️ El precio de venta es menor al precio de costo. ¿Continuar de todos modos?')
        if (!confirm) { setLoading(false); return }
      }

      await createProduct({
        barcode: formData.barcode.trim() || undefined,
        sku: formData.sku.trim() || undefined,
        name: formData.name.trim(),
        description: formData.description.trim() || undefined,
        category_id: formData.category_id || undefined,
        supplier_id: selectedSupplier || null,
        images,
        price_cost: priceCost,
        price_sale: priceSale,
        price_cost_usd: parseFloat(formData.price_cost_usd) || null,
        price_sale_usd: parseFloat(formData.price_sale_usd) || null,
        stock_quantity: parseInt(formData.stock_quantity) || 0,
        stock_min: parseInt(formData.stock_min) || 0,
        expiration_date: formData.expiration_date || null,
        alicuota_iva: alicuotaIva,
      })

      setFormData({
        barcode: '',
        sku: '',
        name: '',
        description: '',
        category_id: '',
        price_cost: '',
        price_sale: '',
        price_cost_usd: '',
        price_sale_usd: '',
        stock_quantity: '',
        stock_min: '1',
        expiration_date: '',
      })
      onClose()
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const cambiarPrecio = (name: string) => (value: string) =>
    handleChange({ target: { name, value } } as React.ChangeEvent<HTMLInputElement>)

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target
    setFormData(prev => {
      let next = { ...prev, [name]: value }

      // --- AUTOFILL COSTOS ---
      if (autofillCost && effectiveBlueRate) {
        if (name === 'price_cost') {
          // Si se edita costo ARS, autocompletar USD
          const costArs = parseFloat(value)
          if (!isNaN(costArs) && costArs > 0) {
            next.price_cost_usd = (costArs / effectiveBlueRate).toFixed(2)
          } else {
            next.price_cost_usd = ''
          }
        }
        if (name === 'price_cost_usd') {
          // Si se edita costo USD, autocompletar ARS
          const costUsd = parseFloat(value)
          if (!isNaN(costUsd) && costUsd > 0) {
            next.price_cost = Math.round(costUsd * effectiveBlueRate).toString()
          } else {
            next.price_cost = ''
          }
        }
      }

      // Si cambia precio costo ARS y hay margen, recalcular venta ARS
      if (name === 'price_cost' && markupArs) {
        const cost = parseFloat(value)
        const pct = parseFloat(markupArs)
        if (!isNaN(cost) && !isNaN(pct) && cost > 0) {
          next.price_sale = Math.round(cost * (1 + pct / 100)).toString()
        }
      }

      // Si cambia precio venta ARS, recalcular margen ARS
      if (name === 'price_sale') {
        const cost = parseFloat(prev.price_cost)
        const sale = parseFloat(value)
        if (!isNaN(cost) && !isNaN(sale) && cost > 0) {
          setMarkupArs(((sale - cost) / cost * 100).toFixed(1))
        } else {
          setMarkupArs('')
        }
      }

      // Si cambia precio costo USD y hay margen, recalcular venta USD
      if (name === 'price_cost_usd' && markupUsd) {
        const cost = parseFloat(value)
        const pct = parseFloat(markupUsd)
        if (!isNaN(cost) && !isNaN(pct) && cost > 0) {
          next.price_sale_usd = (Math.round(cost * (1 + pct / 100) * 100) / 100).toString()
        }
      }

      // Si cambia precio venta USD, recalcular margen USD
      if (name === 'price_sale_usd') {
        const cost = parseFloat(prev.price_cost_usd)
        const sale = parseFloat(value)
        if (!isNaN(cost) && !isNaN(sale) && cost > 0) {
          setMarkupUsd(((sale - cost) / cost * 100).toFixed(1))
        } else {
          setMarkupUsd('')
        }
      }

      return next
    })
  }

  const handleMarkupArsChange = (value: string) => {
    setMarkupArs(value)
    const cost = parseFloat(formData.price_cost)
    const pct = parseFloat(value)
    if (!isNaN(cost) && !isNaN(pct) && cost > 0) {
      setFormData(prev => ({ ...prev, price_sale: Math.round(cost * (1 + pct / 100)).toString() }))
    }
  }

  const handleMarkupUsdChange = (value: string) => {
    setMarkupUsd(value)
    const cost = parseFloat(formData.price_cost_usd)
    const pct = parseFloat(value)
    if (!isNaN(cost) && !isNaN(pct) && cost > 0) {
      setFormData(prev => ({ ...prev, price_sale_usd: (Math.round(cost * (1 + pct / 100) * 100) / 100).toString() }))
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-lg max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between p-4 md:p-6 border-b border-gray-200">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Nuevo Producto</h2>
            {initialBarcode && (
              <p className="text-sm text-green-600 flex items-center gap-1 mt-1">
                <Scan className="h-4 w-4" />
                Código escaneado: <span className="font-mono font-bold">{initialBarcode}</span>
              </p>
            )}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition">
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 md:p-6 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">{error}</div>
          )}

          {/* Código de Barras */}
          <div>
            <label htmlFor="barcode" className="block text-sm font-medium text-gray-700 mb-2">
              Código de Barras
            </label>
            <div className="flex gap-2">
              <input
                type="text" id="barcode" name="barcode"
                value={formData.barcode} onChange={handleChange}
                placeholder="7790123456789"
                autoFocus={!initialBarcode}
                readOnly={!!initialBarcode}
                className={`w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none ${
                  initialBarcode ? 'border-green-300 bg-green-50 text-green-800 font-mono' : 'border-gray-300'
                }`}
                pattern="[0-9]*" maxLength={13}
              />
              {!initialBarcode && (
                <CameraScanButton
                  title="Leer código del producto"
                  onScan={(code) => {
                    setFormData(prev => ({ ...prev, barcode: code }))
                    playScanSuccess()
                  }}
                />
              )}
            </div>
            <p className="mt-1 text-xs text-gray-500">
              {initialBarcode ? 'Código prellenado desde el scanner' : 'Mínimo 1 dígito, máximo 13.'}
            </p>
          </div>

          {/* Nombre */}
          <div>
            <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-2">
              Nombre del Producto *
            </label>
            <input
              type="text" id="name" name="name"
              value={formData.name} onChange={handleChange}
              placeholder="Ej: Coca Cola 500ml"
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              required
              autoFocus={!!initialBarcode}
            />
          </div>

          {/* Descripción */}
          <div>
            <label htmlFor="description" className="block text-sm font-medium text-gray-700 mb-2">Descripción (opcional)</label>
            <textarea id="description" name="description" value={formData.description} onChange={handleChange}
              placeholder="Descripción del producto..." rows={3}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none resize-none"
            />
          </div>

          {/* Categoría y Proveedor */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="category_id" className="block text-sm font-medium text-gray-700 mb-2">Categoría (opcional)</label>
              <select id="category_id" name="category_id" value={formData.category_id} onChange={handleChange}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              >
                <option value="">Sin categoría</option>
                {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="supplier_id" className="block text-sm font-medium text-gray-700 mb-2">Proveedor (opcional)</label>
              <select id="supplier_id" name="supplier_id" value={selectedSupplier} onChange={e => setSelectedSupplier(e.target.value)}
                disabled={loadingSuppliers}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
              >
                <option value="">Sin proveedor</option>
                {suppliers.map(sup => <option key={sup.id} value={sup.id}>{sup.name}</option>)}
              </select>
            </div>
          </div>

          {/* Imágenes (tienda online) */}
          <ProductImagesField images={images} onChange={setImages} onUploadingChange={setUploadingImages} />

          {/* Precios */}
          <div>
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Precios</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <div>
                <label htmlFor="price_cost" className="block text-sm font-medium text-gray-700 mb-2">Costo (ARS)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500">$</span>
                  <MoneyInput id="price_cost" name="price_cost"
                    value={formData.price_cost} onValueChange={cambiarPrecio('price_cost')}
                    placeholder="0"
                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Ganancia %</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={markupArs}
                    onChange={(e) => handleMarkupArsChange(e.target.value)}
                    placeholder="Ej: 30"
                    className="w-full pl-4 pr-8 py-2 border border-amber-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent outline-none bg-amber-50"
                  />
                  <span className="absolute right-3 top-1/2 transform -translate-y-1/2 text-amber-600 font-medium">%</span>
                </div>
                {markupArs && formData.price_cost && (
                  <p className="text-xs text-amber-600 mt-1">
                    +${(parseFloat(formData.price_sale || '0') - parseFloat(formData.price_cost)).toFixed(0)} ganancia
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="price_sale" className="block text-sm font-medium text-gray-700 mb-2">Venta (ARS)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500">$</span>
                  <MoneyInput id="price_sale" name="price_sale"
                    value={formData.price_sale} onValueChange={cambiarPrecio('price_sale')}
                    placeholder="0"
                    className="w-full pl-8 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none" />
                </div>
              </div>
            </div>
          </div>

          {/* Precios en USD */}
          <div>
            <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-green-600" />
              Precios en Dólares (USD)
              <label className="flex items-center gap-1 text-xs select-none cursor-pointer">
                <input type="checkbox" checked={autofillCost} onChange={e => setAutofillCost(e.target.checked)} className="accent-blue-600" />
                Autofill
              </label>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <div>
                <label htmlFor="price_cost_usd" className="block text-sm font-medium text-gray-700 mb-2">Costo (USD)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-green-600 font-medium">US$</span>
                  <MoneyInput id="price_cost_usd" name="price_cost_usd"
                    value={formData.price_cost_usd} onValueChange={cambiarPrecio('price_cost_usd')}
                    placeholder="0"
                    className="w-full pl-14 pr-4 py-2 border border-green-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent outline-none bg-green-50" />
                </div>
                {formData.price_cost_usd && effectiveBlueRate && (
                  <p className="text-xs text-green-700 mt-1">
                    ≈ ${(parseFloat(formData.price_cost_usd) * effectiveBlueRate).toLocaleString('es-AR', { minimumFractionDigits: 2 })} ARS
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Ganancia %</label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={markupUsd}
                    onChange={(e) => handleMarkupUsdChange(e.target.value)}
                    placeholder="Ej: 30"
                    className="w-full pl-4 pr-8 py-2 border border-amber-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-transparent outline-none bg-amber-50"
                  />
                  <span className="absolute right-3 top-1/2 transform -translate-y-1/2 text-amber-600 font-medium">%</span>
                </div>
                {markupUsd && formData.price_cost_usd && (
                  <p className="text-xs text-amber-600 mt-1">
                    +US${(parseFloat(formData.price_sale_usd || '0') - parseFloat(formData.price_cost_usd)).toFixed(2)} ganancia
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="price_sale_usd" className="block text-sm font-medium text-gray-700 mb-2">Venta (USD)</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 transform -translate-y-1/2 text-green-600 font-medium">US$</span>
                  <MoneyInput id="price_sale_usd" name="price_sale_usd"
                    value={formData.price_sale_usd} onValueChange={cambiarPrecio('price_sale_usd')}
                    placeholder="0"
                    className="w-full pl-14 pr-4 py-2 border border-green-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent outline-none bg-green-50" />
                </div>
                {formData.price_sale_usd && effectiveBlueRate && (
                  <p className="text-xs text-green-700 mt-1">
                    ≈ ${(parseFloat(formData.price_sale_usd) * effectiveBlueRate).toLocaleString('es-AR', { minimumFractionDigits: 2 })} ARS
                  </p>
                )}
              </div>
            </div>
            
            {/* Conversión automática detallada */}
            {(formData.price_cost_usd || formData.price_sale_usd) && effectiveBlueRate && (
              <div className="mt-2 bg-blue-50 border border-blue-200 rounded-lg p-3">
                {formData.price_sale_usd && (
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-blue-700">
                      💵 Venta: US$ {parseFloat(formData.price_sale_usd).toFixed(2)} × ${effectiveBlueRate.toLocaleString('es-AR')} (blue)
                    </span>
                    <span className="font-bold text-blue-900 text-lg">
                      = ${(parseFloat(formData.price_sale_usd) * effectiveBlueRate).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
                {formData.price_cost_usd && (
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-sm text-blue-700">
                      💵 Costo: US$ {parseFloat(formData.price_cost_usd).toFixed(2)} × ${effectiveBlueRate.toLocaleString('es-AR')} (blue)
                    </span>
                    <span className="font-bold text-blue-900 text-lg">
                      = ${(parseFloat(formData.price_cost_usd) * effectiveBlueRate).toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
                {lastUpdated && (
                  <p className="text-xs text-blue-500 mt-1">
                    Cotización actualizada: {new Date(lastUpdated).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Ganancia (sobre el costo, como el campo "Ganancia %") */}
          {formData.price_cost && formData.price_sale && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-blue-700">Ganancia por unidad:</span>
                <span className="font-semibold text-blue-900">
                  {(() => {
                    const cost = parseFloat(formData.price_cost)
                    const sale = parseFloat(formData.price_sale)
                    const ganancia = gananciaSobreCosto(cost, sale)
                    if (ganancia === null || isNaN(sale)) return '-'
                    return `$${(sale - cost).toFixed(2)} (${ganancia.toFixed(1)}%)`
                  })()}
                </span>
              </div>
            </div>
          )}

          {/* IVA para facturación ARCA */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Alícuota IVA <span className="text-xs text-gray-400 font-normal ml-1">(para facturación ARCA)</span>
            </label>
            <select
              value={alicuotaIva}
              onChange={e => setAlicuotaIva(Number(e.target.value))}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
            >
              <option value={3}>Exento / 0%</option>
              <option value={4}>10.5%</option>
              <option value={5}>21% (por defecto)</option>
              <option value={6}>27%</option>
            </select>
          </div>

          {/* Stock */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="stock_quantity" className="block text-sm font-medium text-gray-700 mb-2">Stock Inicial</label>
              <input type="number" id="stock_quantity" name="stock_quantity" value={formData.stock_quantity} onChange={handleChange}
                placeholder="0" min="0" step="1"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none" />
            </div>
            <div>
              <label htmlFor="stock_min" className="block text-sm font-medium text-gray-700 mb-2">Stock Mínimo</label>
              <input type="number" id="stock_min" name="stock_min" value={formData.stock_min} onChange={handleChange}
                placeholder="10" min="0" step="1"
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none" />
            </div>
          </div>

          {/* Vencimiento */}
          <div>
            <label htmlFor="expiration_date" className="block text-sm font-medium text-gray-700 mb-2">
              Fecha de Vencimiento <span className="text-xs text-gray-400 font-normal ml-1">(opcional)</span>
            </label>
            <input
              type="date" id="expiration_date" name="expiration_date"
              value={formData.expiration_date} onChange={handleChange}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
            />
            <p className="mt-1 text-xs text-gray-500">Dejalo vacío si el producto no vence.</p>
          </div>

          {/* Buttons */}
          <div className="flex gap-3 pt-4">
            <button type="button" onClick={onClose} disabled={loading}
              className="flex-1 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-lg transition">
              Cancelar
            </button>
            <button type="submit" disabled={loading || uploadingImages}
              className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition disabled:opacity-50 disabled:cursor-not-allowed">
              {loading ? 'Creando...' : 'Crear Producto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}