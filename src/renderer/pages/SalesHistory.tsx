
import { useEffect, useState } from 'react'
import { Download, Filter, Building2, DollarSign, FileText, XCircle, AlertTriangle, Truck, Search, X, History } from 'lucide-react'
import { useSalesStore, TOPE_BUSQUEDA } from '@/store/sales'
import { coincideProducto, MINIMO_BUSQUEDA } from '@/lib/buscarProducto'
import { fetchTransferAccountById } from '@/lib/fetch-transfer-account'
import { inicioDelDia, finDelDia, fechaLocalISO } from '@/lib/fechas'
import { useBranchesStore } from '@/store/branches'
import { useAuthStore } from '@/store/auth'
import jsPDF from 'jspdf'
import { useUsersStore } from '@/store/users'
import { useFiscalStore, condicionDeVenta, saldoDeFactura, TIPO_COMPROBANTE_LABELS, type FiscalComprobante } from '@/store/fiscal'
import { useRemitosStore, descargarRemitoPdf } from '@/store/remitos'
import { numeroRemito, type Remito } from '@/lib/remitos'
import { descargarComprobante } from '@/lib/facturaPdf'
import FiscalInvoiceModal from '@/components/FiscalInvoiceModal'
import RemitoModal from '@/components/RemitoModal'
import FiscalCreditNoteModal from '@/components/FiscalCreditNoteModal'
import FiscalDebitNoteModal from '@/components/FiscalDebitNoteModal'




export default function SalesHistory() {
  const {
    sales,
    isLoading,
    selectedBranchId,
    searchQuery,
    fetchSales,
    voidSale,
    setFilters,
    clearFilters,
    voidedCount,
    searchTruncated,
  } = useSalesStore()

  const { branches, fetchBranches } = useBranchesStore()
  const { user, selectedBranch, organization } = useAuthStore()
  const { users, fetchUsers } = useUsersStore()

  const [showFilters, setShowFilters] = useState(false)
  // Por defecto: mes actual
  const today = new Date()
  const firstDay = new Date(today.getFullYear(), today.getMonth(), 1)
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0)
  const [localStartDate, setLocalStartDate] = useState(fechaLocalISO(firstDay))
  const [localEndDate, setLocalEndDate] = useState(fechaLocalISO(lastDay))
  // Buscador de producto: se escribe acá y se busca en el servidor un rato después de dejar de tipear
  const [textoBusqueda, setTextoBusqueda] = useState(searchQuery)
  const [voidConfirmId, setVoidConfirmId] = useState<string | null>(null)
  const [isVoiding, setIsVoiding] = useState(false)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [localShowVoided, setLocalShowVoided] = useState(false)
  const [invoicingSale, setInvoicingSale] = useState<any | null>(null)
  const [creditNoteSale, setCreditNoteSale] = useState<any | null>(null)
  const [debitNoteSale, setDebitNoteSale] = useState<any | null>(null)
  const [remitoSale, setRemitoSale] = useState<any | null>(null)
  const [remitosPorVenta, setRemitosPorVenta] = useState<Record<string, Remito[]>>({})

  const { config: fiscalConfig, fetchConfig: fetchFiscalConfig, fetchComprobantesDeVentas, getFacturaDeVenta, getNotasDeFactura } = useFiscalStore()

  useEffect(() => {
    const texto = textoBusqueda.trim()
    const efectivo = texto.length >= MINIMO_BUSQUEDA ? texto : ''
    if (efectivo === searchQuery.trim()) return
    const t = setTimeout(() => setFilters({ searchQuery: efectivo }), 400)
    return () => clearTimeout(t)
  }, [textoBusqueda])

  const buscando = searchQuery.trim().length >= MINIMO_BUSQUEDA

  const isOwnerOrAdmin = user?.role === 'owner' || user?.role === 'admin'
  const canVoidSale = user?.role === 'owner' || user?.role === 'manager'

  // Sin la configuración fiscal no aparecen los botones de facturar
  useEffect(() => {
    if (!fiscalConfig) fetchFiscalConfig()
  }, [])

  useEffect(() => {
    fetchSales()
    if (isOwnerOrAdmin) {
      fetchBranches()
      fetchUsers()
    }
  }, [selectedBranch?.id])

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: 'ARS',
      minimumFractionDigits: 0
    }).format(value)
  }

  // ✅ Fix timezone: fuerza America/Argentina/Buenos_Aires
  const formatDate = (dateString: string) => {
    const date = new Date(dateString)
    return date.toLocaleDateString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  const handleApplyFilters = () => {
    setFilters({
      branchId: selectedBranchId,
      startDate: localStartDate ? inicioDelDia(localStartDate) : null,
      endDate: localEndDate ? finDelDia(localEndDate) : null,
      userId: selectedUserId || undefined,
      showVoided: localShowVoided,
    })
    setShowFilters(false)
  }

  const handleClearFilters = () => {
    setLocalStartDate('')
    setLocalEndDate('')
    setTextoBusqueda('')
    setLocalShowVoided(false)
    setSelectedUserId(null)
    clearFilters()
  }

  const handleVoidSale = async (saleId: string) => {
    setIsVoiding(true)
    const result = await voidSale(saleId)
    setIsVoiding(false)
    setVoidConfirmId(null)
    if (!result.success) {
      alert(result.error || 'Error al anular la venta')
    }
  }

  const generatePDF = async (sale: any) => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [80, 200],
    })

    // ✅ Fix timezone en el PDF: convertir created_at de UTC a Argentina
    const saleDate = new Date(sale.created_at)
    const fechaVenta = saleDate.toLocaleDateString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    })
    const horaVenta = saleDate.toLocaleTimeString('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })

    const companyName = organization?.name || 'Mi Negocio'
    let startY = 8

    // Logo de la empresa (si existe)
    if (organization?.logo_url) {
      try {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve()
          img.onerror = () => reject()
          img.src = organization.logo_url!
        })
        const maxH = 18
        const maxW = 30
        const ratio = Math.min(maxW / img.width, maxH / img.height)
        const imgW = img.width * ratio
        const imgH = img.height * ratio
        const imgX = (80 - imgW) / 2
        doc.addImage(img, 'PNG', imgX, startY, imgW, imgH)
        startY += imgH + 5
      } catch {
        // Si falla la carga del logo, continuar sin él
      }
    }

    // Nombre de la empresa
    doc.setFontSize(11)
    doc.setFont('helvetica', 'bold')
    doc.text(companyName, 40, startY, { align: 'center' })
    startY += 5

    // Sucursal
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.text(sale.branch_name, 40, startY, { align: 'center' })
    startY += 6

    // Título del comprobante
    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.text('COMPROBANTE DE VENTA', 40, startY, { align: 'center' })
    startY += 4

    // Leyenda: documento no fiscal
    doc.setFontSize(7)
    doc.setFont('helvetica', 'italic')
    doc.text('DOCUMENTO NO VALIDO COMO FACTURA', 40, startY, { align: 'center' })
    startY += 5

    // Fecha y hora
    doc.setFontSize(8)
    doc.setFont('helvetica', 'normal')
    doc.text(`Fecha: ${fechaVenta}`, 5, startY)
    startY += 4
    doc.text(`Hora: ${horaVenta}`, 5, startY)
    startY += 4

    // Separador
    doc.line(5, startY, 75, startY)

    // Items header
    doc.setFontSize(9)
    doc.setFont('helvetica', 'bold')
    doc.text('PRODUCTOS', 5, startY + 6)

    // Items
    let yPos = startY + 12
    sale.items.forEach((item: any) => {
      doc.setFont('helvetica', 'normal')
      doc.text(`${item.product_name}`, 5, yPos)
      doc.text(`${item.quantity} x ${formatCurrency(item.price)}`, 5, yPos + 4, { align: 'left' })
      doc.text(formatCurrency(item.subtotal), 75, yPos + 4, { align: 'right' })
      yPos += 10
    })

    // Separador
    doc.line(5, yPos, 75, yPos)
    yPos += 5

    // Subtotal
    doc.setFontSize(10)
    doc.setFont('helvetica', 'normal')
    doc.text('Subtotal:', 5, yPos)
    doc.text(formatCurrency(sale.subtotal), 75, yPos, { align: 'right' })
    yPos += 5

    // Descuento (si hay)
    if (sale.discount > 0) {
      doc.text('Descuento:', 5, yPos)
      doc.text(`-${formatCurrency(sale.discount)}`, 75, yPos, { align: 'right' })
      yPos += 5
    }

    // Recargo por cuotas (tarjeta de crédito)
    if ((sale.card_surcharge_amount ?? 0) > 0) {
      doc.text(`Recargo financiero (${sale.card_installments} cuotas):`, 5, yPos)
      doc.text(`+${formatCurrency(sale.card_surcharge_amount ?? 0)}`, 75, yPos, { align: 'right' })
      yPos += 5
    }

    // Línea antes del total
    doc.line(5, yPos, 75, yPos)
    yPos += 5

    // Total
    doc.setFontSize(12)
    doc.setFont('helvetica', 'bold')
    doc.text('TOTAL:', 5, yPos)
    doc.text(formatCurrency(sale.total), 75, yPos, { align: 'right' })
    yPos += 8

    // Método de pago
    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.text(`Metodo de pago: ${sale.payment_method}${sale.card_installments && sale.card_installments > 1 ? ` en ${sale.card_installments} cuotas` : ''}`, 5, yPos)
    yPos += 6

    // Empleado
    if (sale.created_by_name) {
      doc.text(`Atendio: ${sale.created_by_name}`, 5, yPos)
      yPos += 6
    }

    // Footer
    doc.setFontSize(8)
    doc.text('Gracias por su compra!', 40, yPos, { align: 'center' })
    yPos += 5
    doc.setFontSize(6)
    doc.setFont('helvetica', 'italic')
    doc.text('Este ticket no tiene validez fiscal. No constituye factura.', 40, yPos, { align: 'center' })
    yPos += 3
    doc.text('Segun Ley 11.683, RG AFIP 1415 y normativas vigentes.', 40, yPos, { align: 'center' })

    // Guardar
    doc.save(`venta-${sale.id.slice(0, 8)}-${Date.now()}.pdf`)
  }

  // Cargar nombre de cuenta de transferencia si corresponde
  useEffect(() => {
    (async () => {
      for (const sale of sales) {
        if (sale.transfer_account_id && !sale.transfer_account_name) {
          const acc = await fetchTransferAccountById(sale.transfer_account_id)
          if (acc && acc.nombre) {
            sale.transfer_account_name = acc.nombre + (acc.alias ? ` (${acc.alias})` : '')
          }
        }
      }
    })()
  }, [sales])

  // Filtrar ventas por búsqueda y por mes seleccionado
  // Buscando un producto, el servidor ya trajo solo esas ventas, de todas las fechas
  const filteredSales = buscando ? sales : sales.filter((sale) => {
    // Filtrar por mes (estadísticas SIEMPRE mensuales)
    const saleDate = new Date(sale.created_at)
    if (localStartDate && saleDate < inicioDelDia(localStartDate)) return false
    if (localEndDate && saleDate > finDelDia(localEndDate)) return false
    return true
  })

  // Paginación
  const PAGE_SIZE = 15
  const [currentPage, setCurrentPage] = useState(1)
  const totalPages = Math.ceil(filteredSales.length / PAGE_SIZE)
  const paginatedSales = filteredSales.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  // Estadísticas (excluir anuladas, solo del mes)
  const activeSales = filteredSales.filter((s) => s.status !== 'voided')
  const totalSales = activeSales.length
  const totalRevenue = activeSales.reduce((sum, sale) => sum + sale.total, 0)
  const averageSale = totalSales > 0 ? totalRevenue / totalSales : 0

  // Resumen de la búsqueda: última venta (no anulada) y unidades vendidas de lo buscado
  const esBuscado = (item: { product_name: string; barcode?: string | null }) =>
    buscando && coincideProducto(item.product_name, item.barcode, searchQuery)
  const ultimaVenta = buscando ? activeSales[0] : undefined
  const productosUltimaVenta = ultimaVenta
    ? [...new Set(ultimaVenta.items.filter(esBuscado).map((i) => i.product_name))]
    : []
  const unidadesBuscadas = buscando
    ? activeSales.reduce((sum, s) => sum + s.items.filter(esBuscado).reduce((n, i) => n + Number(i.quantity || 0), 0), 0)
    : 0
  const haceCuanto = (fecha: string) => {
    const dias = Math.round((inicioDelDia(fechaLocalISO(new Date())).getTime() - inicioDelDia(fechaLocalISO(new Date(fecha))).getTime()) / 86400000)
    if (dias <= 0) return 'hoy'
    if (dias === 1) return 'ayer'
    if (dias < 60) return `hace ${dias} días`
    const meses = Math.floor(dias / 30)
    return meses < 24 ? `hace ${meses} meses` : `hace ${Math.floor(dias / 365)} años`
  }

  // Resetear página al cambiar filtros o fechas
  useEffect(() => {
    setCurrentPage(1)
  }, [localStartDate, localEndDate, searchQuery, selectedBranchId, selectedUserId])

  // Comprobantes fiscales y remitos de las ventas de esta página
  const idsPagina = paginatedSales.map(s => s.id).join(',')
  const cargarRemitos = (ids: string[]) =>
    useRemitosStore.getState().remitosDeVentas(ids)
      .then(lista => setRemitosPorVenta(lista.reduce<Record<string, Remito[]>>((porVenta, r) => {
        if (r.sale_id) (porVenta[r.sale_id] ??= []).push(r)
        return porVenta
      }, {})))
      .catch(err => console.error('Error cargando remitos:', err))

  useEffect(() => {
    const ids = idsPagina ? idsPagina.split(',') : []
    if (fiscalConfig?.fiscal_enabled) fetchComprobantesDeVentas(ids)
    cargarRemitos(ids)
  }, [idsPagina, fiscalConfig?.fiscal_enabled])

  const descargarFiscal = (cbte: FiscalComprobante, sale: any, asociado?: FiscalComprobante) => {
    if (!fiscalConfig) return
    descargarComprobante(cbte, fiscalConfig, {
      nombreFantasia: organization?.name,
      logoUrl: organization?.logo_url,
      condicionVenta: condicionDeVenta(sale.payment_method),
      asociado: asociado ?? null,
    })
  }

  // En el celular scrollea toda la página (el encabezado con los indicadores no queda fijo tapando la lista)
  return (
    <div className="h-full overflow-y-auto md:overflow-hidden md:flex md:flex-col bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b px-4 md:px-6 py-4">
        <div className="flex flex-col items-start md:flex-row md:items-center md:justify-between gap-3 md:gap-0 mb-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Historial de Ventas</h1>
            <p className="text-sm text-gray-500 mt-1">Consulta y descarga comprobantes de ventas realizadas</p>
          </div>
          
          <button
            onClick={() => setShowFilters(!showFilters)}
            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
          >
            <Filter className="h-5 w-5" />
            Filtros
          </button>
        </div>

        {/* Buscador de producto (en todas las fechas) */}
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-gray-400 pointer-events-none" />
          <input
            type="search"
            value={textoBusqueda}
            onChange={(e) => setTextoBusqueda(e.target.value)}
            placeholder="Buscar ventas por producto (nombre o código)"
            className="w-full pl-10 pr-10 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent [&::-webkit-search-cancel-button]:hidden"
          />
          {textoBusqueda && (
            <button
              onClick={() => { setTextoBusqueda(''); setFilters({ searchQuery: '' }) }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100"
              aria-label="Borrar búsqueda"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {buscando ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 md:p-4">
            {isLoading ? (
              <p className="text-sm text-gray-600">Buscando «{searchQuery.trim()}» en todas las ventas…</p>
            ) : ultimaVenta ? (
              <div className="flex items-start gap-3 min-w-0">
                <div className="hidden md:block p-2 bg-amber-100 rounded-lg">
                  <History className="h-6 w-6 text-amber-700" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs md:text-sm text-gray-600">Última vez que se vendió</p>
                  <p className="text-lg md:text-2xl font-bold text-gray-900">
                    {formatDate(ultimaVenta.created_at)} <span className="text-sm md:text-base font-medium text-amber-700">({haceCuanto(ultimaVenta.created_at)})</span>
                  </p>
                  <p className="text-sm text-gray-700 mt-0.5 [overflow-wrap:anywhere]">{productosUltimaVenta.join(' · ')}</p>
                  <p className="text-xs md:text-sm text-gray-500 mt-1">
                    {activeSales.length} venta{activeSales.length === 1 ? '' : 's'} · {unidadesBuscadas.toLocaleString('es-AR')} unidad{unidadesBuscadas === 1 ? '' : 'es'} en total, en todas las fechas
                    {searchTruncated ? ` (se muestran las ${TOPE_BUSQUEDA} más recientes)` : ''}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-gray-700">
                {filteredSales.length > 0
                  ? <>Solo hay ventas anuladas con «{searchQuery.trim()}».</>
                  : <>No hay ventas de productos con «{searchQuery.trim()}»{isOwnerOrAdmin && branches.length > 1 ? ' en esta sucursal' : ''}.</>}
              </p>
            )}
          </div>
        ) : (<>
        {/* Stats Cards */}
        <div className="mb-2 flex flex-wrap md:flex-nowrap items-center gap-2">
          <span className="inline-block bg-blue-100 text-blue-700 text-xs font-semibold px-3 py-1 rounded">Estadísticas del mes seleccionado</span>
          {voidedCount > 0 && (
            <span className="inline-flex items-center gap-1 bg-red-100 text-red-700 text-xs font-semibold px-3 py-1 rounded">
              <AlertTriangle className="h-3.5 w-3.5" />
              {voidedCount} anulada{voidedCount === 1 ? '' : 's'}/reembolsada{voidedCount === 1 ? '' : 's'} en este período
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 md:gap-4">
          <div className="bg-blue-50 rounded-lg p-2.5 md:p-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden md:block p-2 bg-blue-100 rounded-lg">
                <FileText className="h-6 w-6 text-blue-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs md:text-sm text-gray-600 leading-tight">Total Ventas</p>
                <p className="text-base md:text-2xl font-bold text-gray-900 truncate">{totalSales}</p>
              </div>
            </div>
          </div>

          <div className="bg-green-50 rounded-lg p-2.5 md:p-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden md:block p-2 bg-green-100 rounded-lg">
                <DollarSign className="h-6 w-6 text-green-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs md:text-sm text-gray-600 leading-tight">Ingresos Totales</p>
                <p className="text-base md:text-2xl font-bold text-gray-900 truncate">{formatCurrency(totalRevenue)}</p>
              </div>
            </div>
          </div>

          <div className="bg-purple-50 rounded-lg p-2.5 md:p-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="hidden md:block p-2 bg-purple-100 rounded-lg">
                <DollarSign className="h-6 w-6 text-purple-600" />
              </div>
              <div className="min-w-0">
                <p className="text-xs md:text-sm text-gray-600 leading-tight">Venta Promedio</p>
                <p className="text-base md:text-2xl font-bold text-gray-900 truncate">{formatCurrency(averageSale)}</p>
              </div>
            </div>
          </div>
        </div>
        </>)}
      </div>

      {/* Filters Panel */}
      {showFilters && (
        <div className="bg-white border-b px-4 md:px-6 py-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {isOwnerOrAdmin && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Sucursal
                </label>
                <select
                  value={selectedBranchId || ''}
                  onChange={(e) => setFilters({ branchId: e.target.value || null })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                >
                  <option value="">Todas las sucursales</option>
                  {branches.map(branch => (
                    <option key={branch.id} value={branch.id}>{branch.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Fecha Desde
              </label>
              <input
                type="date"
                value={localStartDate}
                onChange={(e) => setLocalStartDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Fecha Hasta
              </label>
              <input
                type="date"
                value={localEndDate}
                onChange={(e) => setLocalEndDate(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Vendedor
              </label>
              <select
                value={selectedUserId || ''}
                onChange={e => setSelectedUserId(e.target.value || null)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              >
                <option value="">Todos</option>
                {users.filter(u => u.is_active).map(user => (
                  <option key={user.id} value={user.id}>{user.full_name || user.email}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <input
              type="checkbox"
              id="show_voided"
              checked={localShowVoided}
              onChange={(e) => setLocalShowVoided(e.target.checked)}
              className="h-4 w-4"
            />
            <label htmlFor="show_voided" className="text-sm text-gray-700">
              Mostrar anuladas y reembolsadas (incluye pedidos online reembolsados)
            </label>
          </div>

          <div className="flex gap-2 mt-4">
            <button
              onClick={handleApplyFilters}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              Aplicar Filtros
            </button>
            <button
              onClick={handleClearFilters}
              className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300"
            >
              Limpiar
            </button>
          </div>
        </div>
      )}

      {/* Sales List */}
      <div className="md:flex-1 md:overflow-y-auto p-4 md:p-6">
        {/* Paginación arriba */}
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
        {isLoading ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
            <p className="mt-4 text-gray-600">Cargando ventas...</p>
          </div>
        ) : paginatedSales.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="h-16 w-16 mx-auto text-gray-400 mb-4" />
            <p className="text-gray-600">No se encontraron ventas</p>
            <p className="text-sm text-gray-500 mt-1">{buscando ? 'Probá con otra palabra o con el código del producto' : 'Intenta ajustar los filtros'}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {paginatedSales.map((sale) => {
              const isVoided = sale.status === 'voided';
              // Documentos de la venta: factura vigente, sus notas y los remitos
              const factura = fiscalConfig?.fiscal_enabled ? getFacturaDeVenta(sale.id) : undefined
              const notas = factura ? getNotasDeFactura(factura.id) : []
              // Saldo ≈ 0: la factura quedó anulada con notas de crédito y la venta se puede refacturar
              const saldo = factura ? saldoDeFactura(factura, notas) : 0
              const facturaVigente = !!factura && saldo > 0.05
              const remitos = remitosPorVenta[sale.id] ?? []
              return (
                <div key={sale.id} className={`bg-white rounded-lg shadow-sm border overflow-hidden ${isVoided ? 'border-red-200 opacity-70' : 'border-gray-200'}`}>
                  {/* Sale Header */}
                  <div className={`px-4 py-3 border-b flex flex-col items-start gap-3 md:flex-row md:items-center md:justify-between md:gap-0 ${isVoided ? 'bg-red-50' : 'bg-gray-50'}`}>
                    <div className="flex flex-wrap md:flex-nowrap items-center gap-x-4 gap-y-1">
                      <div>
                        <p className="text-sm font-medium text-gray-900">
                          {formatDate(sale.created_at)}
                        </p>
                        <p className="text-xs text-gray-500">
                          ID: {sale.id.slice(0, 8)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-gray-600">
                        <Building2 className="h-4 w-4" />
                        {sale.branch_name}
                      </div>
                      {isVoided && (
                        <span className="px-2.5 py-1 bg-red-100 text-red-700 text-xs font-bold rounded-full flex items-center gap-1">
                          <XCircle className="w-3 h-3" />
                          ANULADA
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap md:flex-nowrap items-center gap-2">
                      {!isVoided && canVoidSale && (
                        <>
                          {voidConfirmId === sale.id && facturaVigente ? (
                            // Anular borra la venta: con factura, primero va la nota de crédito
                            <div className="flex flex-wrap md:flex-nowrap items-center gap-2">
                              <span className="text-xs text-red-600 font-medium">Tiene factura: primero hacé una nota de crédito por el total</span>
                              <button
                                onClick={() => setVoidConfirmId(null)}
                                className="px-3 py-1.5 bg-gray-200 text-gray-700 text-xs rounded-lg hover:bg-gray-300"
                              >
                                Entendido
                              </button>
                            </div>
                          ) : voidConfirmId === sale.id ? (
                            <div className="flex flex-wrap md:flex-nowrap items-center gap-2">
                              <span className="text-xs text-red-600 font-medium">¿Anular?</span>
                              <button
                                onClick={() => handleVoidSale(sale.id)}
                                disabled={isVoiding}
                                className="px-3 py-1.5 bg-red-600 text-white text-xs font-medium rounded-lg hover:bg-red-700 disabled:opacity-50"
                              >
                                {isVoiding ? 'Anulando...' : 'Confirmar'}
                              </button>
                              <button
                                onClick={() => setVoidConfirmId(null)}
                                className="px-3 py-1.5 bg-gray-200 text-gray-700 text-xs rounded-lg hover:bg-gray-300"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setVoidConfirmId(sale.id)}
                              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-600 text-sm rounded-lg hover:bg-red-100 border border-red-200"
                            >
                              <XCircle className="h-4 w-4" />
                              Anular
                            </button>
                          )}
                        </>
                      )}
                      {fiscalConfig?.fiscal_enabled && !isVoided && !facturaVigente && (
                        <button
                          onClick={() => setInvoicingSale(sale)}
                          className="flex items-center gap-2 px-3 py-1.5 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700"
                        >
                          <FileText className="h-4 w-4" />
                          Factura
                        </button>
                      )}
                      {facturaVigente && (
                        <button
                          onClick={() => setCreditNoteSale({ sale, comprobante: factura })}
                          title="Devolución total o parcial de lo facturado"
                          className="flex items-center gap-2 px-3 py-1.5 bg-orange-600 text-white text-sm rounded-lg hover:bg-orange-700"
                        >
                          <FileText className="h-4 w-4" />
                          Nota de crédito
                        </button>
                      )}
                      {facturaVigente && !isVoided && (
                        <button
                          onClick={() => setDebitNoteSale({ sale, comprobante: factura })}
                          title="Cobrar un importe adicional sobre la factura"
                          className="flex items-center gap-2 px-3 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
                        >
                          <FileText className="h-4 w-4" />
                          Nota de débito
                        </button>
                      )}
                      {!isVoided && (
                        <button
                          onClick={() => setRemitoSale(sale)}
                          className="flex items-center gap-2 px-3 py-1.5 bg-emerald-600 text-white text-sm rounded-lg hover:bg-emerald-700"
                        >
                          <Truck className="h-4 w-4" />
                          Remito
                        </button>
                      )}
                      <button
                        onClick={() => generatePDF(sale)}
                        className="flex items-center gap-2 px-3 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
                      >
                        <Download className="h-4 w-4" />
                        Descargar
                      </button>
                    </div>
                  </div>
                  {/* Documentos de la venta: factura, notas y remitos (click = PDF) */}
                  {(factura || remitos.length > 0) && (
                    <div className="px-4 pt-3 flex flex-wrap gap-2">
                      {factura && [factura, ...notas].map(c => (
                        <button
                          key={c.id}
                          onClick={() => descargarFiscal(c, sale, c.id === factura.id ? undefined : factura)}
                          title={`Descargar PDF${c.created_by_name ? ` · Emitió: ${c.created_by_name}` : ''}`}
                          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full border ${
                            [3, 8, 13].includes(c.tipo_cbte) ? 'bg-orange-50 text-orange-700 border-orange-200'
                              : [2, 7, 12].includes(c.tipo_cbte) ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          }`}
                        >
                          <Download className="h-3 w-3" />
                          {TIPO_COMPROBANTE_LABELS[c.tipo_cbte]} {String(c.punto_venta).padStart(5, '0')}-{String(c.numero).padStart(8, '0')}
                          {c.ambiente === 'dev' && <span className="text-amber-600">(prueba)</span>}
                        </button>
                      ))}
                      {remitos.map(r => (
                        <button
                          key={r.id}
                          onClick={() => descargarRemitoPdf(r)}
                          title={`Descargar PDF${r.created_by_name ? ` · Hizo: ${r.created_by_name}` : ''}${r.anulado_por_nombre ? ` · Anuló: ${r.anulado_por_nombre}` : ''}`}
                          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 ${r.estado === 'anulado' ? 'line-through opacity-60' : ''}`}
                        >
                          <Truck className="h-3 w-3" />
                          Remito {numeroRemito(r)}
                        </button>
                      ))}
                    </div>
                  )}
                  {/* Sale Items */}
                  <div className="p-4">
                    <div className="space-y-2 mb-4">
                      {sale.items.map((item, index: number) => (
                        <div key={index} className={`flex items-center justify-between gap-3 text-sm ${esBuscado(item) ? 'bg-amber-50 ring-1 ring-amber-200 rounded px-2 py-1 -mx-2' : ''}`}>
                          <div className="flex-1 min-w-0">
                            <span className={`font-medium min-w-0 [overflow-wrap:anywhere] ${isVoided ? 'line-through text-gray-400' : ''}`}>{item.product_name}</span>
                            <span className="text-gray-500 ml-2">
                              x{item.quantity} × {formatCurrency(item.price)}
                            </span>
                          </div>
                          <span className={`font-medium flex-shrink-0 ${isVoided ? 'line-through text-gray-400' : ''}`}>{formatCurrency(item.subtotal)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="border-t pt-3 space-y-1">
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-600">Subtotal:</span>
                        <span className={isVoided ? 'line-through text-gray-400' : ''}>{formatCurrency(sale.subtotal)}</span>
                      </div>
                      {sale.discount > 0 && (
                        <div className="flex justify-between text-sm text-green-600">
                          <span>Descuento:</span>
                          <span>-{formatCurrency(sale.discount)}</span>
                        </div>
                      )}
                      {(sale.card_surcharge_amount ?? 0) > 0 && (
                        <div className="flex justify-between text-sm text-indigo-700">
                          <span>Recargo {sale.card_installments} cuotas (+{sale.card_surcharge_pct}%):</span>
                          <span>+{formatCurrency(sale.card_surcharge_amount ?? 0)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-lg font-bold pt-1 border-t">
                        <span>Total:</span>
                        <span className={isVoided ? 'text-red-400 line-through' : 'text-blue-600'}>{formatCurrency(sale.total)}</span>
                      </div>
                      <div className="flex justify-between text-sm text-gray-600 pt-2">
                        <span>Método de pago:</span>
                        <span className="font-medium">
                          {sale.payment_method}
                          {sale.card_installments ? ` · ${sale.card_installments === 1 ? '1 pago' : `${sale.card_installments} cuotas de ${formatCurrency(Math.ceil((sale.card_amount || sale.total) / sale.card_installments))}`}` : ''}
                        </span>
                      </div>
                      {sale.payment_method.toLowerCase().includes('transfer') && sale.transfer_account_name && (
                        <div className="flex justify-between text-sm text-blue-700">
                          <span>Cuenta destino:</span>
                          <span>{sale.transfer_account_name}</span>
                        </div>
                      )}
                      {sale.created_by_name && (
                        <div className="flex justify-between text-sm text-gray-600">
                          <span>Atendió:</span>
                          <span>{sale.created_by_name}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {/* Paginación abajo */}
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
      </div>

      {invoicingSale && (
        <FiscalInvoiceModal
          sale={invoicingSale}
          onClose={() => setInvoicingSale(null)}
        />
      )}
      {creditNoteSale && (
        <FiscalCreditNoteModal
          comprobante={creditNoteSale.comprobante}
          notas={getNotasDeFactura(creditNoteSale.comprobante.id)}
          saleItems={creditNoteSale.sale.items}
          onClose={() => setCreditNoteSale(null)}
        />
      )}
      {remitoSale && (
        <RemitoModal
          inicial={{
            motivo: 'venta',
            saleId: remitoSale.id,
            items: remitoSale.items.map((i: any) => ({
              codigo: i.barcode || '',
              descripcion: i.product_name,
              cantidad: i.quantity,
              precio: Number(i.price) || (i.quantity ? Number(i.subtotal) / i.quantity : null),
            })),
          }}
          onClose={() => setRemitoSale(null)}
          onCreado={() => cargarRemitos(idsPagina ? idsPagina.split(',') : [])}
        />
      )}
      {debitNoteSale && (
        <FiscalDebitNoteModal
          comprobante={debitNoteSale.comprobante}
          saleId={debitNoteSale.sale.id}
          onClose={() => setDebitNoteSale(null)}
        />
      )}
    </div>
  )
}