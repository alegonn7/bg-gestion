import { useState, useEffect, useRef, useCallback } from 'react'
import { ShoppingCart, Search, Trash2, DollarSign, Hash, FileSignature, X, Tag } from 'lucide-react'
import { usePOSStore, getEffectivePrice, cartItemUnitPrice } from '@/store/pos'
import { useProductsStore } from '@/store/products'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/store/auth'
import { useCashRegisterStore } from '@/store/cash-register'
import { useDollarStore } from '@/store/dollar'
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner'
import { CameraScanButton, type CameraScanResult } from '@/components/CameraScanner'
import { isTouchDevice } from '@/lib/cameraScanner'
import { playScanSuccess, playScanError } from '@/lib/scan-sound'
import CheckoutModal from '@/components/CheckoutModal'
import GuardarPresupuestoModal from '@/components/GuardarPresupuestoModal'
import { numeroPresupuesto } from '@/lib/presupuestos'
import { nombreCortable } from '@/lib/nombreCortable'
import MoneyInput from '../components/MoneyInput'
import { ventaAlCostoActiva } from '@/lib/ventaAlCosto'

export default function POS() {
  const {
    items,
    discount,
    discountType,
    priceMode,
    addToCart,
    removeFromCart,
    updateQuantity,
    clearCart,
    setDiscount,
    setPriceMode,
    getSubtotal,
    getDiscountAmount,
    getTotal,
    getTotalItems,
    presupuesto,
    alCosto,
    setAlCosto,
  } = usePOSStore()

  const { products, fetchProducts } = useProductsStore()

  const [barcodeInput, setBarcodeInput] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [showCheckout, setShowCheckout] = useState(false)
  const [showPresupuesto, setShowPresupuesto] = useState(false)
  const [mobilePanel, setMobilePanel] = useState<'products' | 'cart'>('products')
  const [discountInput, setDiscountInput] = useState('')
  const [discountTypeInput, setDiscountTypeInput] = useState(discountType)
  const [discountError, setDiscountError] = useState('')
  const barcodeRef = useRef<HTMLInputElement>(null)
  const { selectedBranch, organization, user: usuario } = useAuthStore()
  // "Vender al costo": solo empresas que la tienen habilitada y prendida en Configuración, y solo
  // el dueño o un admin
  const puedeVenderAlCosto = ventaAlCostoActiva(organization) && (usuario?.role === 'owner' || usuario?.role === 'admin')
  useEffect(() => {
    if (!puedeVenderAlCosto && usePOSStore.getState().alCosto) setAlCosto(false)
  }, [puedeVenderAlCosto, setAlCosto])
  // Aviso si se vende sin caja abierta: esas ventas no entran en ningún arqueo, y la plata aparece
  // después como sobrante. Solo para sucursales que usan el arqueo (alguna vez abrieron caja).
  const { currentRegister, fetchCurrentRegister } = useCashRegisterStore()
  const [usaArqueo, setUsaArqueo] = useState(false)
  useEffect(() => {
    fetchCurrentRegister()
    const branchId = selectedBranch?.id || useAuthStore.getState().user?.branch_id
    if (!branchId) return
    supabase.from('cash_registers').select('id').eq('branch_id', branchId).limit(1)
      .then(({ data }) => setUsaArqueo((data || []).length > 0))
  }, [selectedBranch?.id, fetchCurrentRegister])
  const sinCajaAbierta = usaArqueo && !currentRegister
  const { blueRate, manualMode, manualBlueRate, fetchBlueRate } = useDollarStore()
  const effectiveBlueRate = manualMode && manualBlueRate ? manualBlueRate : blueRate;
  const [scanFeedback, setScanFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Busca el código y lo suma al carrito (lo usan el escáner físico y la cámara)
  const addBarcodeToCart = useCallback((barcode: string): CameraScanResult => {
    const normalizedBarcode = barcode.trim()
    const product = products.find(p => p.barcode?.trim() === normalizedBarcode)
    let feedback: CameraScanResult
    if (product) {
      const ok = addToCart(product, 1)
      if (ok) {
        feedback = { type: 'success', message: `✓ ${product.product?.name || barcode}` }
        playScanSuccess()
      } else {
        feedback = { type: 'error', message: `Sin stock suficiente: ${product.product?.name || barcode}` }
        playScanError()
      }
    } else {
      feedback = { type: 'error', message: `Producto no encontrado: ${barcode}` }
      playScanError()
    }
    setScanFeedback(feedback as { type: 'success' | 'error'; message: string })
    return feedback
  }, [products, addToCart])

  // Escáner físico: captura cuando ningún input tiene foco
  const handleBarcodeScan = useCallback((barcode: string) => {
    addBarcodeToCart(barcode)
    // Re-enfocar el input de código de barras
    barcodeRef.current?.focus()
  }, [addBarcodeToCart])

  useBarcodeScanner(handleBarcodeScan)

  useEffect(() => {
    fetchProducts()
    fetchBlueRate()
    // Limpiar carrito al cambiar de sucursal, salvo que se acabe de armar desde Presupuestos
    if (usePOSStore.getState().conservarCarrito) usePOSStore.setState({ conservarCarrito: false })
    else clearCart()
  }, [selectedBranch?.id])

  useEffect(() => {
    // En el celular no: abriría el teclado cada vez que cambia el carrito
    if (isTouchDevice()) return
    barcodeRef.current?.focus()
  }, [items])

  // Auto-ocultar feedback del escáner
  useEffect(() => {
    if (scanFeedback) {
      const timer = setTimeout(() => setScanFeedback(null), 3000)
      return () => clearTimeout(timer)
    }
  }, [scanFeedback])

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!barcodeInput.trim()) return

    const normalizedBarcode = barcodeInput.trim()
    const product = products.find(p => p.barcode?.trim() === normalizedBarcode)

    if (product) {
      const ok = addToCart(product, 1)
      setBarcodeInput('')
      if (ok) {
        setScanFeedback({ type: 'success', message: `✓ ${product.product?.name || barcodeInput}` })
        playScanSuccess()
      } else {
        setScanFeedback({ type: 'error', message: `Sin stock suficiente: ${product.product?.name || barcodeInput}` })
        playScanError()
      }
    } else {
      setScanFeedback({ type: 'error', message: `Producto no encontrado: ${barcodeInput}` })
      setBarcodeInput('')
      playScanError()
    }
  }

  const handleDiscountApply = () => {
    const value = parseFloat(discountInput) || 0
    const monto = discountTypeInput === 'percentage' ? (getSubtotal() * value) / 100 : value
    if (value < 0) return setDiscountError('El descuento no puede ser negativo')
    if (monto > getSubtotal()) return setDiscountError('El descuento no puede ser mayor que el total')
    setDiscountError('')
    setDiscount(value, discountTypeInput)
  }

  // Ahora name viene de product.product.name
  const PAGE_SIZE = 12
  const [currentPage, setCurrentPage] = useState(1)
  const filteredProducts = products.filter(p =>
    p.product?.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.barcode?.includes(searchQuery)
  )
  const totalPages = Math.ceil(filteredProducts.length / PAGE_SIZE)
  const paginatedProducts = filteredProducts.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  // Resetear página al cambiar búsqueda
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, products])

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0
    }).format(value)
  }

  const subtotal = getSubtotal()
  const sinCosto = alCosto ? items.filter(i => !(Number(i.product.price_cost) > 0)).length : 0
  const discountAmount = getDiscountAmount()
  const total = getTotal()
  const totalItems = getTotalItems()

  return (
    <div className="h-full md:h-screen flex flex-col bg-gray-50" onClick={(e) => {
      // En el celular no: cada toque abriría el teclado
      if (isTouchDevice()) return
      const target = e.target as HTMLElement
      // Evitar que el input de código de barras reciba foco si el click fue en un select
      if (target.tagName !== 'INPUT' && target.tagName !== 'BUTTON' && target.tagName !== 'TEXTAREA' && target.tagName !== 'SELECT') {
        barcodeRef.current?.focus()
      }
    }}>
      {/* Feedback del escáner */}
      {scanFeedback && (
        <div className={`fixed top-4 right-4 z-50 px-4 py-3 rounded-lg shadow-lg text-white text-sm font-medium transition-all ${
          scanFeedback.type === 'success' ? 'bg-green-600' : 'bg-red-600'
        }`}>
          {scanFeedback.message}
        </div>
      )}

      {sinCajaAbierta && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 md:px-6 py-2 text-xs md:text-sm text-amber-800">
          <span className="font-semibold">No hay caja abierta.</span> Lo que vendas ahora no va a entrar en ningún arqueo. Abrí la caja en Arqueo de Caja antes de cobrar.
        </div>
      )}

      {/* Header */}
      <div className="bg-white border-b px-4 md:px-6 py-3 md:py-4">
        <div className="flex items-center justify-between">
          <div className="hidden md:block">
            <h1 className="text-2xl font-bold text-gray-900">Punto de Venta</h1>
            <p className="text-sm text-gray-500 mt-1">Escanea o busca productos para agregar al carrito</p>
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto">
            <form onSubmit={handleBarcodeSubmit} className="flex items-center gap-3 w-full md:w-auto">
              <div className="relative flex-1 md:flex-none">
                <Hash className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
                <input
                  ref={barcodeRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Código de barras..."
                  className="pl-10 pr-4 py-2 border border-gray-300 rounded-lg w-full md:w-56 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
              >
                Buscar
              </button>
            </form>
            <CameraScanButton onScan={addBarcodeToCart} continuous title="Agregar al carrito" />
          </div>
        </div>
      </div>

      {/* Pestañas Productos / Carrito (solo celular: no entran los dos paneles) */}
      <div className="md:hidden flex bg-white border-b">
        <button
          onClick={() => setMobilePanel('products')}
          className={`flex-1 py-2.5 text-sm font-medium border-b-2 ${mobilePanel === 'products' ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500'}`}
        >
          Productos
        </button>
        <button
          onClick={() => setMobilePanel('cart')}
          className={`flex-1 py-2.5 text-sm font-medium border-b-2 ${mobilePanel === 'cart' ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500'}`}
        >
          Carrito ({totalItems})
        </button>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Products Grid */}
        <div className={`flex-1 p-4 md:p-6 overflow-y-auto ${mobilePanel === 'cart' ? 'hidden md:block' : ''}`}>
          <div className="mb-4 flex flex-wrap md:flex-nowrap items-center gap-3 md:gap-4">
            <div className="relative flex-1 min-w-full md:min-w-0 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar productos..."
                className="pl-10 pr-4 py-3 border border-gray-300 rounded-lg w-full focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            {/* Selector de modo de precio */}
            <div className="flex bg-gray-100 rounded-lg p-1 gap-1">
              <button
                onClick={() => setPriceMode('ars')}
                className={`px-3 py-2 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                  priceMode === 'ars'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-gray-600 hover:bg-gray-200'
                }`}
              >
                $ Pesos
              </button>
              <button
                onClick={() => setPriceMode('usd')}
                className={`px-3 py-2 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                  priceMode === 'usd'
                    ? 'bg-green-600 text-white shadow-sm'
                    : 'text-gray-600 hover:bg-gray-200'
                }`}
              >
                US$ Dólar
              </button>
              <button
                onClick={() => setPriceMode('usd_to_ars')}
                className={`px-3 py-2 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                  priceMode === 'usd_to_ars'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-gray-600 hover:bg-gray-200'
                }`}
              >
                USD→ARS
              </button>
            </div>
          </div>

          {/* Indicador del modo de precio activo */}
          {priceMode === 'usd' && (
            <div className="mb-4 px-3 py-2 bg-green-50 border border-green-200 rounded-lg text-sm flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-green-600" />
              <span className="text-green-700">
                Modo <strong>Dólar Venta</strong> — precios y total en US$
              </span>
            </div>
          )}
          {priceMode === 'usd_to_ars' && effectiveBlueRate && (
            <div className="mb-4 px-3 py-2 bg-purple-50 border border-purple-200 rounded-lg text-sm flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-purple-600" />
              <span className="text-purple-700">
                Modo <strong>Conversión</strong> — USD × <strong>${effectiveBlueRate.toLocaleString('es-AR')}</strong> (Blue) = ARS
              </span>
            </div>
          )}

          {/* Controles de paginación arriba */}
          {totalPages > 1 && (
            <div className="flex justify-end mb-4 gap-2">
              <button
                className="px-3 py-1 rounded bg-gray-100 text-gray-700 disabled:opacity-50"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >Anterior</button>
              <span className="px-2 py-1 text-sm text-gray-600">Página {currentPage} de {totalPages}</span>
              <button
                className="px-3 py-1 rounded bg-gray-100 text-gray-700 disabled:opacity-50"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
              >Siguiente</button>
            </div>
          )}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {paginatedProducts.map((product) => {
              const effectivePrice = getEffectivePrice(product, priceMode, effectiveBlueRate)
              return (
                <button
                  key={product.id}
                  onClick={() => {
                    const ok = addToCart(product, 1)
                    if (!ok) {
                      setScanFeedback({ type: 'error', message: `Sin stock suficiente: ${product.product?.name || product.barcode}` })
                      playScanError()
                    }
                  }}
                  className="bg-white p-4 rounded-xl border border-gray-200 hover:border-blue-500 hover:shadow-lg transition text-left min-w-0"
                >
                  <h3 className="font-semibold text-gray-900 line-clamp-2 mb-1 text-sm [overflow-wrap:anywhere]">
                    {nombreCortable(product.product?.name)}
                  </h3>
                  {product.barcode && (
                    <p className="text-xs text-gray-400 font-mono mb-2">{product.barcode}</p>
                  )}
                  <div className="flex items-end justify-between pt-2 border-t border-gray-100">
                    <div>
                      <span className={`text-lg font-bold ${
                        priceMode === 'ars' ? 'text-blue-600' :
                        priceMode === 'usd' ? 'text-green-600' : 'text-purple-600'
                      }`}>
                        {priceMode === 'usd'
                          ? `US$ ${effectivePrice.toFixed(2)}`
                          : formatCurrency(effectivePrice)
                        }
                      </span>
                      {priceMode === 'usd' && (
                        <span className="block text-xs text-gray-400">
                          ARS: {formatCurrency(product.price_sale)}
                        </span>
                      )}
                      {priceMode === 'usd_to_ars' && product.price_sale_usd && (
                        <span className="block text-xs text-gray-400">
                          US$ {product.price_sale_usd.toFixed(2)} × blue
                        </span>
                      )}
                    </div>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                      product.stock_quantity < product.stock_min
                        ? 'bg-red-50 text-red-600'
                        : 'bg-green-50 text-green-600'
                    }`}>
                      {product.stock_quantity}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
          {/* Controles de paginación abajo */}
          {totalPages > 1 && (
            <div className="flex justify-end mt-6 gap-2">
              <button
                className="px-3 py-1 rounded bg-gray-100 text-gray-700 disabled:opacity-50"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >Anterior</button>
              <span className="px-2 py-1 text-sm text-gray-600">Página {currentPage} de {totalPages}</span>
              <button
                className="px-3 py-1 rounded bg-gray-100 text-gray-700 disabled:opacity-50"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
              >Siguiente</button>
            </div>
          )}
          {/* Acceso rápido al carrito (solo celular) */}
          {items.length > 0 && (
            <button
              onClick={() => setMobilePanel('cart')}
              className="md:hidden sticky bottom-0 mt-4 w-full py-3 px-4 bg-blue-600 text-white font-semibold rounded-lg shadow-lg flex items-center justify-between"
            >
              <span className="flex items-center gap-2">
                <ShoppingCart className="h-5 w-5" />
                Ver carrito ({totalItems})
              </span>
              <span>{priceMode === 'usd' ? `US$ ${total.toFixed(2)}` : formatCurrency(total)}</span>
            </button>
          )}
        </div>

        {/* Cart Sidebar */}
        <div className={`w-full md:w-96 bg-white md:border-l flex-col ${mobilePanel === 'products' ? 'hidden md:flex' : 'flex'}`}>
          <div className="p-4 border-b">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <ShoppingCart className="h-5 w-5" />
                Carrito ({totalItems})
              </h2>
              {items.length > 0 && (
                <button
                  onClick={clearCart}
                  className="text-red-600 hover:text-red-700 text-sm flex items-center gap-1"
                >
                  <Trash2 className="h-4 w-4" />
                  Limpiar
                </button>
              )}
            </div>
          </div>

          {puedeVenderAlCosto && (
            <div className={`px-4 py-3 border-b ${alCosto ? 'bg-amber-50' : ''}`}>
              <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                <span className="flex items-center gap-2 text-sm font-medium text-gray-800">
                  <Tag className={`h-4 w-4 ${alCosto ? 'text-amber-600' : 'text-gray-400'}`} />
                  Vender al costo
                </span>
                <span className="relative inline-flex items-center">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={alCosto}
                    onChange={e => { setAlCosto(e.target.checked); setDiscountInput(''); setDiscountError('') }}
                  />
                  <span className="w-10 h-6 bg-gray-300 rounded-full peer-checked:bg-amber-500 transition-colors" />
                  <span className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full shadow transition-transform peer-checked:translate-x-4" />
                </span>
              </label>
              {alCosto && (
                <p className="text-xs text-amber-800 mt-1.5">
                  Cada producto se cobra a su costo: baja el stock y la ganancia queda en $0. Se apaga sola después de cobrar.
                  {sinCosto > 0 && <b className="block mt-1 text-red-700">{sinCosto === 1 ? '1 producto no tiene' : `${sinCosto} productos no tienen`} costo cargado: va a salir $0.</b>}
                </p>
              )}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {presupuesto && (
              <div className="flex items-start gap-2 p-3 bg-blue-50 border border-blue-100 rounded-lg text-sm text-blue-900">
                <FileSignature className="h-4 w-4 mt-0.5 flex-shrink-0 text-blue-600" />
                <p className="flex-1 min-w-0">
                  Vendiendo el presupuesto <b>{numeroPresupuesto(presupuesto.numero)}</b> de {presupuesto.cliente}, con sus precios.
                </p>
                <button onClick={clearCart} title="Sacar el presupuesto del carrito" className="text-blue-400 hover:text-blue-700">
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            {items.length === 0 ? (
              <div className="text-center text-gray-400 py-12">
                <ShoppingCart className="h-16 w-16 mx-auto mb-4 opacity-20" />
                <p>Carrito vacío</p>
                <p className="text-sm mt-1">Escanea o selecciona productos</p>
              </div>
            ) : (
              items.map((item) => {
                const unitPrice = cartItemUnitPrice(item, priceMode, effectiveBlueRate)
                return (
                <div key={item.product.id} className="bg-gray-50 rounded-lg p-3">
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex-1 min-w-0">
                      <h3 className="font-medium text-sm [overflow-wrap:anywhere]">
                        {nombreCortable(item.product.product?.name)}
                      </h3>
                      <p className={`text-xs ${alCosto ? 'text-amber-700' : 'text-gray-500'}`}>
                        {priceMode === 'usd'
                          ? `US$ ${unitPrice.toFixed(2)} c/u`
                          : `${formatCurrency(unitPrice)} c/u`
                        }
                        {alCosto && ' (costo)'}
                      </p>
                    </div>
                    <button
                      onClick={() => removeFromCart(item.product.id)}
                      className="text-red-600 hover:text-red-700"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => updateQuantity(item.product.id, item.quantity - 1)}
                        className="w-7 h-7 bg-white border rounded hover:bg-gray-100"
                        disabled={item.quantity <= 1}
                      >
                        -
                      </button>
                      <span className="w-8 text-center font-medium">{item.quantity}</span>
                      <button
                        onClick={() => {
                          if (item.quantity + 1 > item.product.stock_quantity) {
                            setScanFeedback({ type: 'error', message: `Sin stock suficiente: ${item.product.product?.name || item.product.barcode}` })
                            playScanError()
                          } else {
                            updateQuantity(item.product.id, item.quantity + 1)
                          }
                        }}
                        className="w-7 h-7 bg-white border rounded hover:bg-gray-100"
                        disabled={item.quantity >= item.product.stock_quantity}
                      >
                        +
                      </button>
                    </div>
                    <span className="font-bold">
                      {priceMode === 'usd'
                        ? `US$ ${item.subtotal.toFixed(2)}`
                        : formatCurrency(item.subtotal)
                      }
                    </span>
                  </div>
                </div>
                )
              })
            )}
          </div>

          {items.length > 0 && (
            <div className="border-t p-4 space-y-4">
              {!alCosto && <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Descuento</label>
                <div className="flex gap-2">
                  <div className="flex-1 min-w-0 flex gap-2">
                    <MoneyInput
                      value={discountInput}
                      onValueChange={setDiscountInput}
                      placeholder="0"
                      className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-sm"
                    />
                    <select
                      value={discountTypeInput}
                      onChange={(e) => setDiscountTypeInput(e.target.value as 'amount' | 'percentage')}
                      className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                    >
                      <option value="amount">$</option>
                      <option value="percentage">%</option>
                    </select>
                  </div>
                  <button
                    onClick={handleDiscountApply}
                    className="px-3 md:px-4 py-2 bg-gray-200 hover:bg-gray-300 rounded-lg text-sm flex-shrink-0"
                  >
                    Aplicar
                  </button>
                </div>
                {discountError && <p className="text-xs text-red-600 mt-1">{discountError}</p>}
              </div>}

              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span>Subtotal:</span>
                  <span>{priceMode === 'usd' ? `US$ ${subtotal.toFixed(2)}` : formatCurrency(subtotal)}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex items-center justify-between text-sm text-green-600">
                    <span>Descuento:</span>
                    <span>-{priceMode === 'usd' ? `US$ ${discountAmount.toFixed(2)}` : formatCurrency(discountAmount)}</span>
                  </div>
                )}
                <div className="border-t pt-2 flex items-center justify-between">
                  <span className="font-bold text-lg">TOTAL:</span>
                  <span className="font-bold text-2xl text-blue-600">
                    {priceMode === 'usd' ? `US$ ${total.toFixed(2)}` : formatCurrency(total)}
                  </span>
                </div>
              </div>

              <button
                onClick={() => setShowCheckout(true)}
                className="w-full py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg text-lg flex items-center justify-center gap-2"
              >
                <DollarSign className="h-6 w-6" />
                COBRAR
              </button>
              {!presupuesto && !alCosto && (
                <button
                  onClick={() => setShowPresupuesto(true)}
                  className="w-full py-2.5 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold rounded-lg text-sm flex items-center justify-center gap-2"
                >
                  <FileSignature className="h-4 w-4" />
                  Guardar como presupuesto
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {showPresupuesto && (
        <GuardarPresupuestoModal onClose={() => setShowPresupuesto(false)} />
      )}

      {showCheckout && (
        <CheckoutModal
          isOpen={showCheckout}
          onClose={() => setShowCheckout(false)}
          cartItems={items}
          cartTotal={total}
          cartSubtotal={subtotal}
          cartDiscount={discountAmount}
          priceMode={priceMode}
        />
      )}
    </div>
  )
}