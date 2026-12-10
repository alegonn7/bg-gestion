import { useEffect } from 'react'
import { useAuthStore } from '@/store/auth'
import { pagoIniciadoReciente, useCuotaStore } from '@/store/cuota'

const CADA_MS = 15 * 60 * 1000
const CONFIRMAR_CADA_MS = 15 * 1000

/**
 * Mantiene al día el estado de la cuota con la app abierta:
 * - Carga la suscripción del dueño y los administradores (para el cartel y Mi suscripción).
 * - Cada 15 minutos y al volver a la ventana relee el estado de la cuenta: si se suspende, aparece
 *   la pantalla de cuenta suspendida; si se reactiva, vuelve la app completa.
 * - Si fue a pagar a Mercado Pago hace poco, al volver a la ventana confirma el pago sin esperar.
 */
export function useCuotaSync() {
  const { isAuthenticated, isOffline, isSupport, organization, user, refrescarEstadoCuenta } = useAuthStore()
  const orgId = organization?.id
  const puedeVer = !!user && ['owner', 'admin'].includes(user.role)

  useEffect(() => {
    if (!isAuthenticated || isOffline || isSupport || !orgId) return
    let ultimaConfirmacion = 0
    const revisar = async () => {
      if (puedeVer && pagoIniciadoReciente() && Date.now() - ultimaConfirmacion > CONFIRMAR_CADA_MS) {
        ultimaConfirmacion = Date.now()
        await useCuotaStore.getState().confirmar().catch(() => null)
      }
      if (puedeVer) await useCuotaStore.getState().cargar(orgId).catch(() => {})
      await refrescarEstadoCuenta().catch(() => {})
    }
    const alVolver = () => {
      if (document.visibilityState === 'visible') void revisar()
    }

    void revisar()
    const intervalo = window.setInterval(() => void revisar(), CADA_MS)
    window.addEventListener('focus', alVolver)
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(intervalo)
      window.removeEventListener('focus', alVolver)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [isAuthenticated, isOffline, isSupport, orgId, puedeVer, refrescarEstadoCuenta])
}
