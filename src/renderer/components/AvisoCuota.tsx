import { AlertTriangle, CalendarClock } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import { cobroPorSistema, diasParaVencer, DIAS_AVISO, fechaSuspension, formatFechaCuota, tieneDebito, useCuotaStore } from '@/store/cuota'

/**
 * Cartel arriba de todo cuando la cuota está por vencer (5 días o menos), vencida, o el débito
 * automático fue rechazado. Solo para el dueño y los administradores (son los que pueden pagar) y
 * solo en empresas en el cobro por el sistema.
 */
export default function AvisoCuota({ onPagar }: { onPagar: () => void }) {
  const { user, organization } = useAuthStore()
  const { sub } = useCuotaStore()
  if (!user || !['owner', 'admin'].includes(user.role) || !cobroPorSistema(sub)) return null

  const estado = organization?.subscription_status
  let texto: string | null = null
  let grave = false

  if (sub.baja_solicitada_at) {
    const dias = diasParaVencer(sub.pagado_hasta)
    if (dias != null && dias >= 0 && dias <= DIAS_AVISO) {
      texto = `Cancelaste la suscripción: la cuenta funciona hasta el ${formatFechaCuota(sub.pagado_hasta)}. Si querés seguir, pagá un mes.`
    }
  } else if (tieneDebito(sub)) {
    if (estado === 'past_due') {
      texto = 'Mercado Pago no pudo cobrar el débito automático de tu cuota. Revisá tu tarjeta para que no se suspenda la cuenta.'
      grave = true
    }
  } else {
    const dias = diasParaVencer(sub.pagado_hasta)
    if (dias != null && dias < 0) {
      texto = `Tu cuota venció el ${formatFechaCuota(sub.pagado_hasta)}. Pagala antes del ${formatFechaCuota(fechaSuspension(sub.pagado_hasta))} para que no se suspenda la cuenta.`
      grave = true
    } else if (dias === 0) {
      texto = 'Tu cuota vence hoy.'
    } else if (dias != null && dias <= DIAS_AVISO) {
      texto = `Tu cuota vence en ${dias} día${dias === 1 ? '' : 's'} (${formatFechaCuota(sub.pagado_hasta)}).`
    }
  }
  if (!texto) return null

  const Icono = grave ? AlertTriangle : CalendarClock
  return (
    <div
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 md:px-6 py-2.5 border-b ${
        grave ? 'bg-red-50 border-red-200 text-red-800' : 'bg-yellow-50 border-yellow-200 text-yellow-900'
      }`}
    >
      <Icono className="w-4 h-4 flex-shrink-0" />
      <p className="text-sm flex-1 min-w-[12rem]">{texto}</p>
      <button
        onClick={onPagar}
        className={`px-3 py-1.5 text-white text-sm font-medium rounded-lg transition flex-shrink-0 ${
          grave ? 'bg-red-600 hover:bg-red-700' : 'bg-gray-900 hover:bg-gray-800'
        }`}
      >
        {tieneDebito(sub) ? 'Ver mi suscripción' : 'Pagar'}
      </button>
    </div>
  )
}
