import { LogOut, Lock } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import { cobroPorSistema, useCuotaStore } from '@/store/cuota'
import MiSuscripcion from './MiSuscripcion'
import logoImg from '@/assets/logo.png'

/**
 * Cuenta suspendida. Si la cuota se cobra por el sistema, el dueño y los administradores ven solo
 * Mi suscripción para pagar (al acreditarse se reactiva sola y vuelve la app completa). El resto de
 * los roles, o las empresas con la cuota por fuera, ven un aviso.
 */
export default function CuentaSuspendida() {
  const { user, organization, logout } = useAuthStore()
  const { sub, cargado } = useCuotaStore()
  const puedePagar = !!user && ['owner', 'admin'].includes(user.role) && (!cargado || cobroPorSistema(sub))

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col">
      <header className="flex items-center gap-3 px-4 md:px-6 h-14 bg-white border-b border-gray-200 flex-shrink-0">
        <img src={organization?.logo_url || logoImg} alt="" className="w-8 h-8 rounded-full object-cover bg-white border" />
        <p className="font-semibold text-gray-900 truncate flex-1">{organization?.name || 'BG Gestión'}</p>
        <button onClick={logout} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">
          <LogOut className="w-4 h-4" /> Salir
        </button>
      </header>
      <main className="flex-1 overflow-auto">
        <div className="p-4 md:p-6 max-w-3xl mx-auto">
          <div className="flex items-start gap-3 mb-6">
            <div className="w-10 h-10 bg-red-100 rounded-lg flex items-center justify-center flex-shrink-0">
              <Lock className="w-5 h-5 text-red-600" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">La cuenta está suspendida</h1>
              <p className="text-gray-500 mt-1 text-sm">
                {puedePagar
                  ? 'La cuota de BG Gestión no se pagó a tiempo. Pagala acá y la cuenta se reactiva sola, con todo como lo dejaste.'
                  : 'La cuota de BG Gestión no está paga. Avisale al dueño del negocio: apenas la pague, la cuenta vuelve a funcionar.'}
              </p>
            </div>
          </div>
          {puedePagar && <MiSuscripcion />}
        </div>
      </main>
    </div>
  )
}
