import SuppliersPage from './Suppliers'
import { useAuthStore } from '@/store/auth'
import { useReportsStore } from '@/store/reports'
import { useSalesStore } from '@/store/sales'
import { Package, LayoutDashboard, Building2, Users, Settings, LogOut, BarChart3, BookOpen, CreditCard, Receipt, ChevronLeft, ChevronRight, Menu, X, AlertTriangle, TrendingUp, DollarSign, ShoppingCart, ArrowUp, ArrowDown, Wallet, ScanLine, FileText, Sparkles, Calculator, WifiOff, Truck, BadgeDollarSign, FileSignature } from 'lucide-react'
import { useState, useEffect, useMemo } from 'react'
import Products from './Products'
import MasterCatalog from './MasterCatalog'
import Branches from './Branches'
import UsersPage from './Users'
import Reports from './Reports'
import POS from './POS'
import SalesHistory from './SalesHistory'
import SettingsPage from './Settings'
import CashRegisterPage from './CashRegister'
import ScannerPage from './ScannerPage'
import FiscalPage from './FiscalPage'
import ExtrasPage from './Extras'
import AccountingPage from './Accounting'
import RemitosPage from './Remitos'
import PresupuestosPage from './Presupuestos'
import OfflineBanner from '@/components/OfflineBanner'
import AvisoCuota from '@/components/AvisoCuota'
import MiSuscripcion from '@/components/MiSuscripcion'
import { cobroPorSistema, useCuotaStore } from '@/store/cuota'
import { useNetworkStore } from '@/store/network'
import { useProductsStore } from '@/store/products'
import { useCategoriesStore } from '@/store/categories'
import { useSuppliersStore } from '@/store/suppliers'
import { useDollarStore } from '@/store/dollar'
import { InstallAppButton } from '@/components/InstallAppButton'
import logoImg from '@/assets/logo.png'

type Page = 'dashboard' | 'suscripcion' | 'products' | 'master-catalog' | 'branches' | 'users' | 'reports' | 'pos' | 'sales-history' | 'settings' | 'cash-register' | 'scanner' | 'suppliers' | 'fiscal' | 'extras' | 'accounting' | 'remitos' | 'presupuestos'

/** Secciones que funcionan con la caché local, sin internet */
const OFFLINE_PAGES: Page[] = ['products', 'scanner']

export default function Dashboard() {
  const { user, organization, logout, branches, selectedBranch, selectBranch, isOffline } = useAuthStore()
  const { isOnline } = useNetworkStore()
  const { lowStockCount, outOfStockCount, fetchReports } = useReportsStore()
  const [currentPage, setCurrentPage] = useState<Page>('dashboard')
  const cuotaPorSistema = cobroPorSistema(useCuotaStore(s => s.sub))
  const [sidebarCollapsedPref, setSidebarCollapsed] = useState(false)
  // En celular el menú es un panel que se abre con el botón ☰ y tapa el contenido
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  // Colapsado solo aplica en pantallas grandes: el panel del celular siempre va completo
  const sidebarCollapsed = sidebarCollapsedPref && !mobileMenuOpen

  // Si la ventana se agranda con el panel abierto, se cierra
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const onChange = () => { if (mq.matches) setMobileMenuOpen(false) }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const stockAlertTotal = lowStockCount + outOfStockCount
  const offlineMode = isOffline || !isOnline

  useEffect(() => {
    if (offlineMode) return
    fetchReports()
    // Precargar la caché offline aunque el usuario no entre a Productos:
    // es lo que permite consultar precios y filtrar cuando se corta internet.
    void useProductsStore.getState().fetchProducts()
    void useCategoriesStore.getState().warmOfflineCache()
    void useSuppliersStore.getState().fetchSuppliers()
    void useDollarStore.getState().fetchBlueRate()
  }, [selectedBranch?.id, offlineMode])

  // Sin conexión solo se habilitan las secciones de consulta
  useEffect(() => {
    if (offlineMode && !OFFLINE_PAGES.includes(currentPage)) {
      setCurrentPage('products')
    }
  }, [offlineMode, currentPage])

  const menuItems = [
    { id: 'dashboard' as Page, label: 'Dashboard', icon: LayoutDashboard },
    { id: 'pos' as Page, label: 'Punto de Venta', icon: CreditCard, roles: ['owner', 'admin', 'manager', 'employee'] },
    { id: 'sales-history' as Page, label: 'Historial de Ventas', icon: Receipt, roles: ['owner', 'admin', 'manager', 'employee'] },
    { id: 'presupuestos' as Page, label: 'Presupuestos', icon: FileSignature, roles: ['owner', 'admin', 'manager', 'employee'] },
    { id: 'cash-register' as Page, label: 'Arqueo de Caja', icon: Wallet, roles: ['owner', 'admin', 'manager'] },
    { id: 'scanner' as Page, label: 'Escáner', icon: ScanLine, roles: ['owner', 'admin', 'manager', 'employee'] },
    { id: 'products' as Page, label: 'Productos', icon: Package, stockBadge: true },
    { id: 'master-catalog' as Page, label: 'Catálogo Maestro', icon: BookOpen, roles: ['owner', 'admin', 'manager', 'employee'] },
    { id: 'accounting' as Page, label: 'Contabilidad', icon: Calculator, roles: ['owner', 'admin'] },
    { id: 'remitos' as Page, label: 'Remitos', icon: Truck, roles: ['owner', 'admin', 'manager', 'employee'] },
    // Cualquier rol factura y consulta comprobantes; la configuración la ve solo el dueño
    { id: 'fiscal' as Page, label: 'Facturación ARCA', icon: FileText, roles: ['owner', 'admin', 'manager', 'employee'] },
    { id: 'suppliers' as Page, label: 'Proveedores', icon: Building2, roles: ['owner', 'admin', 'manager'] },
    { id: 'reports' as Page, label: 'Reportes', icon: BarChart3, roles: ['owner', 'admin', 'manager'] },
    { id: 'branches' as Page, label: 'Sucursales', icon: Building2, roles: ['owner', 'admin'] },
    { id: 'users' as Page, label: 'Usuarios', icon: Users, roles: ['owner', 'admin', 'manager'] },
    { id: 'extras' as Page, label: 'Extras', icon: Sparkles, roles: ['owner', 'admin', 'manager'] },
    // Solo si la cuota se cobra por el sistema (las empresas con la cuota por fuera no lo ven)
    ...(cuotaPorSistema ? [{ id: 'suscripcion' as Page, label: 'Mi suscripción', icon: BadgeDollarSign, roles: ['owner', 'admin'] }] : []),
    { id: 'settings' as Page, label: 'Configuración', icon: Settings },
  ]

  // Filtrar menú según rol
  const filteredMenu = menuItems.filter(item =>
    !item.roles || item.roles.includes(user?.role || '')
  )

  const renderContent = () => {
    switch (currentPage) {
      case 'products':
        return <Products />
      case 'master-catalog':
        return <MasterCatalog />
      case 'branches':
        return <Branches />
      case 'users':
        return <UsersPage />
      case 'suppliers':
        return <SuppliersPage />
      case 'reports':
        return <Reports />
      case 'pos':
        return <POS />
      case 'sales-history':
        return <SalesHistory />
      case 'cash-register':
        return <CashRegisterPage />
      case 'scanner':
        return <ScannerPage />
      case 'fiscal':
        return <FiscalPage />
      case 'accounting':
        return <AccountingPage />
      case 'presupuestos':
        return <PresupuestosPage onIrAPuntoDeVenta={() => setCurrentPage('pos')} />
      case 'remitos':
        return <RemitosPage />
      case 'extras':
        return <ExtrasPage />
      case 'settings':
        return <SettingsPage />
      case 'suscripcion':
        return (
          <div className="p-4 md:p-6 max-w-3xl mx-auto">
            <div className="mb-6">
              <h1 className="text-2xl font-bold text-gray-900">Mi suscripción</h1>
              <p className="text-gray-500 mt-1">Tu plan, tu cuota y tus pagos</p>
            </div>
            <MiSuscripcion />
          </div>
        )
      case 'dashboard':
        return <DashboardHome onIr={setCurrentPage} />
      default:
        return (
          <div className="flex items-center justify-center h-full">
            <div className="text-center">
              <h2 className="text-2xl font-bold text-gray-900 mb-2">
                {menuItems.find(m => m.id === currentPage)?.label}
              </h2>
              <p className="text-gray-600">Próximamente...</p>
            </div>
          </div>
        )
    }
  }

  return (
    <div className="flex h-screen h-[100dvh] bg-gray-50">
      {/* Fondo oscuro detrás del menú en celular */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] transform ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'} md:relative md:max-w-none md:translate-x-0 md:z-auto ${sidebarCollapsed ? 'md:w-[68px]' : 'md:w-64'} bg-white border-r border-gray-200 flex flex-col transition-all duration-200 flex-shrink-0`}>
        {/* Cerrar menú (celular) */}
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="md:hidden absolute right-2 top-2 z-10 p-2 text-gray-400 hover:text-gray-600"
          aria-label="Cerrar menú"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Collapse Toggle */}
        <button
          onClick={() => setSidebarCollapsed(!sidebarCollapsedPref)}
          className="hidden md:flex absolute -right-3 top-20 z-10 w-6 h-6 bg-white border border-gray-200 rounded-full items-center justify-center hover:bg-gray-50 shadow-sm"
          title={sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú'}
        >
          {sidebarCollapsed
            ? <ChevronRight className="w-3.5 h-3.5 text-gray-500" />
            : <ChevronLeft className="w-3.5 h-3.5 text-gray-500" />
          }
        </button>

        {/* Logo/Brand */}
        <div className={`border-b border-gray-200 ${sidebarCollapsed ? 'p-3 flex flex-col items-center' : 'p-5'}`}>
          {sidebarCollapsed ? (
            <div className="flex flex-col items-center">
              <img
                src={organization?.logo_url || logoImg}
                alt={organization?.name || 'BG Gestión'}
                className="w-12 h-12 rounded-full object-cover bg-white border"
                style={{ objectFit: 'cover', background: '#fff' }}
              />
              <span className="text-[9px] font-bold text-gray-400 mt-1">{organization?.name ? organization.name.slice(0, 2).toUpperCase() : 'BG'}</span>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <img
                  src={organization?.logo_url || logoImg}
                  alt={organization?.name || 'BG Gestión'}
                  className="w-14 h-14 rounded-full object-cover flex-shrink-0 bg-white border"
                  style={{ objectFit: 'cover', background: '#fff' }}
                />
                <div className="flex-1 min-w-0">
                  <h1 className="font-bold text-gray-900 text-lg leading-tight">{organization?.name || 'BG Gestión'}</h1>
                  <p className="text-xs text-gray-500 truncate">{organization?.name}</p>
                </div>
              </div>

              {/* Branch Selector - Solo para owner/admin con múltiples sucursales */}
              {branches.length > 1 && (user?.role === 'owner' || user?.role === 'admin') && (
                <select
                  value={selectedBranch?.id || ''}
                  onChange={(e) => selectBranch(e.target.value)}
                  className="w-full mt-3 px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 bg-white hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      📍 {branch.name}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>

        {/* Navigation */}
        <nav className={`flex-1 ${sidebarCollapsed ? 'p-2' : 'p-4'} space-y-1 overflow-y-auto`}>
          {filteredMenu.map((item) => {
            const Icon = item.icon
            const isActive = currentPage === item.id
            const showStockBadge = (item as any).stockBadge && stockAlertTotal > 0
            const isBlocked = offlineMode && !OFFLINE_PAGES.includes(item.id)

            return (
              <button
                key={item.id}
                onClick={() => { setCurrentPage(item.id); setMobileMenuOpen(false) }}
                disabled={isBlocked}
                title={isBlocked ? `${item.label} · no disponible sin conexión` : (sidebarCollapsed ? item.label : undefined)}
                className={`w-full flex items-center ${sidebarCollapsed ? 'justify-center' : ''} gap-3 ${sidebarCollapsed ? 'px-2 py-3' : 'px-4 py-3'} rounded-lg transition relative ${
                  isBlocked
                    ? 'text-gray-300 cursor-not-allowed'
                    : isActive
                      ? 'bg-blue-50 text-blue-700 font-medium'
                      : 'text-gray-700 hover:bg-gray-50'
                }`}
              >
                <Icon className={`w-5 h-5 flex-shrink-0 ${isBlocked ? 'text-gray-300' : isActive ? 'text-blue-700' : 'text-gray-400'}`} />
                {!sidebarCollapsed && <span className="flex-1 text-left">{item.label}</span>}
                {isBlocked && !sidebarCollapsed && <WifiOff className="w-3.5 h-3.5 text-gray-300 flex-shrink-0" />}
                {/* Badge de stock bajo */}
                {showStockBadge && (
                  <span className={`flex items-center justify-center min-w-[20px] h-5 px-1.5 bg-red-500 text-white text-[10px] font-bold rounded-full flex-shrink-0 ${sidebarCollapsed ? 'absolute -top-0.5 -right-0.5' : ''}`}>
                    {stockAlertTotal > 99 ? '99+' : stockAlertTotal}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* User Footer */}
        <div className={`border-t border-gray-200 ${sidebarCollapsed ? 'p-2' : 'p-4'}`}>
          {!sidebarCollapsed && (
            <div className="mb-3 px-2">
              <p className="text-sm font-medium text-gray-900 truncate">
                {user?.full_name || user?.email}
              </p>
              <p className="text-xs text-gray-500 capitalize">{user?.role}</p>
            </div>
          )}
          <InstallAppButton collapsed={sidebarCollapsed} />
          <button
            onClick={logout}
            title={sidebarCollapsed ? 'Cerrar Sesión' : undefined}
            className={`w-full flex items-center ${sidebarCollapsed ? 'justify-center' : ''} gap-3 ${sidebarCollapsed ? 'px-2 py-2' : 'px-4 py-2'} text-red-600 hover:bg-red-50 rounded-lg transition`}
          >
            <LogOut className="w-5 h-5" />
            {!sidebarCollapsed && <span>Cerrar Sesión</span>}
          </button>
          {!sidebarCollapsed && (
            <p className="text-[10px] text-gray-400 text-center mt-3 leading-tight">
              © {new Date().getFullYear()} Binary Goats<br/>Todos los derechos reservados.
            </p>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Barra superior (solo celular) */}
        <header className="md:hidden flex items-center gap-3 px-3 h-14 bg-white border-b border-gray-200 flex-shrink-0">
          <button
            onClick={() => setMobileMenuOpen(true)}
            className="relative p-2 -ml-1 text-gray-700 rounded-lg hover:bg-gray-100"
            aria-label="Abrir menú"
          >
            <Menu className="w-6 h-6" />
            {stockAlertTotal > 0 && (
              <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-red-500 rounded-full" />
            )}
          </button>
          <img
            src={organization?.logo_url || logoImg}
            alt=""
            className="w-8 h-8 rounded-full object-cover bg-white border flex-shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-gray-900 truncate leading-tight">
              {menuItems.find(m => m.id === currentPage)?.label}
            </p>
            <p className="text-xs text-gray-500 truncate leading-tight">
              {organization?.name || 'BG Gestión'}{selectedBranch && branches.length > 1 ? ` · ${selectedBranch.name}` : ''}
            </p>
          </div>
        </header>
        <OfflineBanner />
        {currentPage !== 'suscripcion' && <AvisoCuota onPagar={() => setCurrentPage('suscripcion')} />}
        <div className="flex-1 overflow-auto">
          {renderContent()}
        </div>
      </main>
    </div>
  )
}

// Dashboard Home Component
function DashboardHome({ onIr }: { onIr: (p: Page) => void }) {
  const { user, organization, branches } = useAuthStore()
  const { 
    totalProducts, totalStock, totalStockValueCost, totalStockValueSale, totalPotentialProfit,
    lowStockCount, outOfStockCount, stockAlerts, branchStats,
    fetchReports, isLoading: reportsLoading 
  } = useReportsStore()
  const { sales, fetchSales, isLoading: salesLoading } = useSalesStore()

  useEffect(() => {
    fetchReports()
    fetchSales()
  }, [])

  // Ventas de hoy
  const todayStats = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const todaySales = sales.filter(s => {
      const saleDate = new Date(s.created_at)
      saleDate.setHours(0, 0, 0, 0)
      return saleDate.getTime() === today.getTime()
    })
    const revenue = todaySales.reduce((sum, s) => sum + s.total, 0)
    const profit = todaySales.reduce((sum, s) => {
      const cost = s.items.reduce((c, item) => c + (item.cost * item.quantity), 0)
      return sum + (s.total - cost)
    }, 0)
    return { count: todaySales.length, revenue, profit }
  }, [sales])

  // Últimas 5 ventas
  const recentSales = useMemo(() => sales.slice(0, 5), [sales])

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0 }).format(value)

  const isLoading = reportsLoading || salesLoading

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-gray-900">
            Bienvenido, {user?.full_name || user?.email}
          </h2>
          <p className="text-gray-600">Resumen general de tu negocio</p>
        </div>
        {isLoading && (
          <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600" />
        )}
      </div>

      {/* KPIs principales - solo para owner/admin/manager */}
      {(user?.role === 'owner' || user?.role === 'admin' || user?.role === 'manager') ? (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-blue-600" />
              </div>
              <span className="text-2xl font-bold text-gray-900">{totalProducts}</span>
            </div>
            <h3 className="text-sm font-medium text-gray-600">Productos</h3>
            <p className="text-xs text-gray-400 mt-1">{totalStock} unidades en stock</p>
          </div>

          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center">
                <ShoppingCart className="w-5 h-5 text-green-600" />
              </div>
              <span className="text-2xl font-bold text-gray-900">{todayStats.count}</span>
            </div>
            <h3 className="text-sm font-medium text-gray-600">Ventas Hoy</h3>
            <p className="text-xs text-gray-400 mt-1">{formatCurrency(todayStats.revenue)}</p>
          </div>

          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="flex flex-col items-start gap-2 mb-3">
              <div className="w-10 h-10 bg-emerald-100 rounded-lg flex items-center justify-center flex-shrink-0">
                <TrendingUp className="w-5 h-5 text-emerald-600" />
              </div>
              <div className="overflow-x-auto w-full min-w-0">
                <span className="text-lg md:text-xl xl:text-2xl font-bold text-emerald-700 whitespace-nowrap">{formatCurrency(todayStats.profit)}</span>
              </div>
            </div>
            <h3 className="text-sm font-medium text-gray-600">Ganancia Hoy</h3>
          </div>

          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
                <Building2 className="w-5 h-5 text-purple-600" />
              </div>
              <span className="text-2xl font-bold text-gray-900">{branches.length}</span>
            </div>
            <h3 className="text-sm font-medium text-gray-600">Sucursales</h3>
          </div>

          <div className={`rounded-lg border p-5 ${(lowStockCount + outOfStockCount) > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-gray-200'}`}>
            <div className="flex items-center justify-between mb-3">
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${(lowStockCount + outOfStockCount) > 0 ? 'bg-red-100' : 'bg-gray-100'}`}>
                <AlertTriangle className={`w-5 h-5 ${(lowStockCount + outOfStockCount) > 0 ? 'text-red-600' : 'text-gray-400'}`} />
              </div>
              <span className={`text-2xl font-bold ${(lowStockCount + outOfStockCount) > 0 ? 'text-red-700' : 'text-gray-900'}`}>
                {lowStockCount + outOfStockCount}
              </span>
            </div>
            <h3 className="text-sm font-medium text-gray-600">Alertas Stock</h3>
            {outOfStockCount > 0 && (
              <p className="text-xs text-red-500 mt-1">{outOfStockCount} sin stock</p>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                <Package className="w-5 h-5 text-blue-600" />
              </div>
              <span className="text-2xl font-bold text-gray-900">{totalProducts}</span>
            </div>
            <h3 className="text-sm font-medium text-gray-600">Productos</h3>
            <p className="text-xs text-gray-400 mt-1">{totalStock} unidades en stock</p>
          </div>
          <div className={`rounded-lg border p-5 ${(lowStockCount + outOfStockCount) > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-gray-200'}`}>
            <div className="flex items-center justify-between mb-3">
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${(lowStockCount + outOfStockCount) > 0 ? 'bg-red-100' : 'bg-gray-100'}`}>
                <AlertTriangle className={`w-5 h-5 ${(lowStockCount + outOfStockCount) > 0 ? 'text-red-600' : 'text-gray-400'}`} />
              </div>
              <span className={`text-2xl font-bold ${(lowStockCount + outOfStockCount) > 0 ? 'text-red-700' : 'text-gray-900'}`}>
                {lowStockCount + outOfStockCount}
              </span>
            </div>
            <h3 className="text-sm font-medium text-gray-600">Alertas Stock</h3>
            {outOfStockCount > 0 && (
              <p className="text-xs text-red-500 mt-1">{outOfStockCount} sin stock</p>
            )}
          </div>
        </div>
      )}

      {/* Valor del inventario: solo owner/admin/manager */}
      {(user?.role === 'owner' || user?.role === 'admin' || user?.role === 'manager') && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-gradient-to-br from-blue-500 to-blue-700 rounded-lg p-5 text-white">
            <div className="flex items-center gap-2 mb-2 opacity-80">
              <DollarSign className="w-4 h-4" />
              <span className="text-sm">Valor Inventario (Costo)</span>
            </div>
            <p className="text-2xl font-bold">{formatCurrency(totalStockValueCost)}</p>
          </div>
          <div className="bg-gradient-to-br from-green-500 to-green-700 rounded-lg p-5 text-white">
            <div className="flex items-center gap-2 mb-2 opacity-80">
              <DollarSign className="w-4 h-4" />
              <span className="text-sm">Valor Inventario (Venta)</span>
            </div>
            <p className="text-2xl font-bold">{formatCurrency(totalStockValueSale)}</p>
          </div>
          <div className="bg-gradient-to-br from-purple-500 to-purple-700 rounded-lg p-5 text-white">
            <div className="flex items-center gap-2 mb-2 opacity-80">
              <TrendingUp className="w-4 h-4" />
              <span className="text-sm">Ganancia Potencial</span>
            </div>
            <p className="text-2xl font-bold">{formatCurrency(totalPotentialProfit)}</p>
          </div>
        </div>
      )}

      {/* Dos columnas: Alertas Stock + Últimas ventas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Alertas de stock bajo */}
        <div className="bg-white rounded-lg border border-gray-200">
          <div className="p-4 border-b border-gray-200 flex items-center justify-between">
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-orange-500" />
              Alertas de Stock
            </h3>
            <span className="text-sm text-gray-500">{stockAlerts.length} productos</span>
          </div>
          <div>
            {stockAlerts.length === 0 ? (
              <div className="p-4 md:p-6 text-center text-gray-400">
                <Package className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="text-sm">Todo el stock está en orden</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {stockAlerts.slice(0, 5).map((alert) => (
                  <div key={alert.product_id} className="px-4 py-3 flex items-center justify-between hover:bg-gray-50">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 truncate">{alert.product_name}</p>
                      <p className="text-xs text-gray-500">{alert.branch_name}</p>
                    </div>
                    <div className="flex items-center gap-3 ml-3">
                      <div className="text-right">
                        <p className={`text-sm font-bold ${alert.stock_quantity === 0 ? 'text-red-600' : 'text-orange-600'}`}>
                          {alert.stock_quantity}
                        </p>
                        <p className="text-xs text-gray-400">min: {alert.stock_min}</p>
                      </div>
                      {alert.stock_quantity === 0 ? (
                        <span className="px-2 py-0.5 bg-red-100 text-red-700 text-xs font-medium rounded-full">Agotado</span>
                      ) : (
                        <span className="px-2 py-0.5 bg-orange-100 text-orange-700 text-xs font-medium rounded-full">Bajo</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {stockAlerts.length > 5 && (
              <button
                onClick={() => onIr('products')}
                className="w-full py-2.5 text-sm font-medium text-blue-600 hover:bg-blue-50 border-t border-gray-100 rounded-b-lg"
              >
                Ver los {stockAlerts.length} en Productos
              </button>
            )}
          </div>
        </div>

        {/* Últimas ventas */}
        <div className="bg-white rounded-lg border border-gray-200">
          <div className="p-4 border-b border-gray-200 flex items-center justify-between">
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <Receipt className="w-5 h-5 text-blue-500" />
              Últimas Ventas
            </h3>
            <span className="text-sm text-gray-500">{sales.length} total</span>
          </div>
          <div>
            {recentSales.length === 0 ? (
              <div className="p-4 md:p-6 text-center text-gray-400">
                <Receipt className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="text-sm">Sin ventas registradas</p>
              </div>
            ) : (
              <div className="divide-y divide-gray-100">
                {recentSales.map((sale) => (
                  <div key={sale.id} className="px-4 py-3 hover:bg-gray-50">
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-sm font-medium text-gray-900">{formatCurrency(sale.total)}</p>
                      <p className="text-xs text-gray-500">
                        {new Date(sale.created_at).toLocaleDateString('es-AR', {
                          timeZone: 'America/Argentina/Buenos_Aires',
                          day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
                        })}
                      </p>
                    </div>
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-gray-500">
                        {sale.items.length} producto{sale.items.length !== 1 ? 's' : ''} · {sale.payment_method}
                      </p>
                      <p className="text-xs text-gray-400">{sale.branch_name}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {sales.length > recentSales.length && (
              <button
                onClick={() => onIr('sales-history')}
                className="w-full py-2.5 text-sm font-medium text-blue-600 hover:bg-blue-50 border-t border-gray-100 rounded-b-lg"
              >
                Ver todas en Historial de Ventas
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Info Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-lg border border-gray-200 p-4 md:p-6">
          <h3 className="text-lg font-semibold mb-4">Información del Plan</h3>
          <div className="space-y-3">
            <div className="flex justify-between">
              <span className="text-gray-600">Plan Actual:</span>
              <span className="font-medium uppercase">{organization?.plan}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Estado:</span>
              <span className={`font-medium ${
                organization?.subscription_status === 'active'
                  ? 'text-green-600'
                  : 'text-yellow-600'
              }`}>
                {organization?.subscription_status}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Límite Sucursales:</span>
              <span className="font-medium">{organization?.max_branches}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Límite Productos:</span>
              <span className="font-medium">{organization?.max_products_per_branch}</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-gray-200 p-4 md:p-6">
          <h3 className="text-lg font-semibold mb-4">Información del Sistema</h3>
          <div className="space-y-3">
            <div className="flex justify-between">
              <span className="text-gray-600">Sucursales activas:</span>
              <span className="font-medium">{branches.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Total productos:</span>
              <span className="font-medium">{totalProducts}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Unidades en stock:</span>
              <span className="font-medium">{totalStock}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}