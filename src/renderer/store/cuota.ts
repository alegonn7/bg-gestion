import { create } from 'zustand'
import { supabase } from '@/lib/supabase'

/**
 * Cuota de la empresa a Binary Goats ("Mi suscripción").
 *
 * Solo para empresas en el cobro por el sistema (platform_subscriptions sin gestion_externa): las
 * que arreglan la cuota por fuera no ven nada. La fila la leen solo el dueño y los administradores
 * (RLS); el resto de los roles ve sub = null. Pagar y activar el débito pasan por la Edge Function
 * "cuota" de este repo; cancelar el débito, por "cancelar-suscripcion".
 */

export interface SuscripcionCuota {
  id: string
  product: string
  plan: string
  full_amount: number
  current_amount: number
  pagado_hasta: string | null
  gestion_externa: boolean
  /** El cliente canceló la suscripción: sigue hasta pagado_hasta y después se suspende */
  baja_solicitada_at: string | null
  mp_preapproval_id: string | null
  mp_plan_id: string | null
  mp_status: string | null
  cancelled_at: string | null
  next_payment_date: string | null
}

export interface PagoCuota {
  id: string
  amount: number | null
  status: string
  metodo: string
  meses: number
  debit_date: string | null
  periodo_hasta: string | null
}

export const DIAS_GRACIA = 5
export const DIAS_AVISO = 5
export const WHATSAPP_SOPORTE_URL = `https://wa.me/542241527649?text=${encodeURIComponent(
  'Hola! Tengo una consulta sobre la suscripción de BG Gestión.'
)}`
export const MP_SUSCRIPCIONES_URL = 'https://www.mercadopago.com.ar/subscriptions'

// Marca de "fue a pagar a Mercado Pago": al volver a la ventana se confirma el pago sin esperar.
const CLAVE_PAGO = 'bg_cuota_pago_iniciado'
const PAGO_VIGENTE_MS = 2 * 60 * 60 * 1000

interface CuotaState {
  sub: SuscripcionCuota | null
  pagos: PagoCuota[]
  planNombre: string | null
  cargado: boolean
  cargar: (organizationId: string) => Promise<void>
  limpiar: () => void
  /** Abre Mercado Pago para pagar un mes */
  pagarMes: () => Promise<void>
  /** Abre Mercado Pago para adherirse al débito automático (solo el dueño) */
  activarDebito: () => Promise<{ diasGratis: number }>
  /** Da de baja la suscripción (solo el dueño): sigue hasta lo pagado y después se suspende */
  cancelarSuscripcion: () => Promise<{ activaHasta: string | null; estado: string | null }>
  /** Relee los pagos en Mercado Pago (al volver de pagar). Devuelve el estado de la cuenta. */
  confirmar: () => Promise<{ estado: string | null; pagadoHasta: string | null } | null>
}

/** Con débito automático vigente la cuota la cobra Mercado Pago sola */
export function tieneDebito(sub: SuscripcionCuota | null): boolean {
  return !!sub?.mp_preapproval_id && !sub.cancelled_at && sub.mp_status === 'authorized'
}

/** La empresa está en el cobro por el sistema (ve Mi suscripción) */
export function cobroPorSistema(sub: SuscripcionCuota | null): sub is SuscripcionCuota {
  return !!sub && !sub.gestion_externa
}

/** Días hasta el vencimiento, contando días calendario en Argentina (negativo: vencida) */
export function diasParaVencer(iso: string | null): number | null {
  if (!iso) return null
  const dia = (ms: number) =>
    Date.parse(`${new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })}T00:00:00Z`) / 86400000
  return dia(Date.parse(iso)) - dia(Date.now())
}

export function formatFechaCuota(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatArsCuota(n: number | null | undefined): string {
  if (n == null) return '—'
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(Number(n))
}

export function fechaSuspension(pagadoHasta: string | null): string | null {
  if (!pagadoHasta) return null
  return new Date(Date.parse(pagadoHasta) + DIAS_GRACIA * 86400000).toISOString()
}

export function pagoIniciadoReciente(): boolean {
  try {
    const t = Number(localStorage.getItem(CLAVE_PAGO) || 0)
    return t > 0 && Date.now() - t < PAGO_VIGENTE_MS
  } catch {
    return false
  }
}

function marcarPagoIniciado(activo: boolean) {
  try {
    if (activo) localStorage.setItem(CLAVE_PAGO, String(Date.now()))
    else localStorage.removeItem(CLAVE_PAGO)
  } catch {
    // sin localStorage: se confirma igual con el botón "Ya pagué"
  }
}

/** Abre un link de Mercado Pago: en el programa, en el navegador; en la web, en otra pestaña */
export async function abrirEnNavegador(url: string) {
  if (window.electron?.abrirEnlace) {
    const r = await window.electron.abrirEnlace(url)
    if (r.success) return
  }
  const ventana = window.open(url, '_blank')
  if (ventana) ventana.opener = null
  else window.location.href = url
}

async function llamarFuncion<T>(nombre: string, body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new Error('Tu sesión venció. Volvé a iniciar sesión.')
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${nombre}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    },
    body: JSON.stringify(body),
  })
  const json: any = await res.json().catch(() => ({}))
  if (!res.ok || !json.ok) throw new Error(json.error || 'No pudimos conectar con el servidor. Probá de nuevo en unos minutos.')
  return json as T
}

// En la web se vuelve a la misma app; el programa de escritorio no tiene URL (vuelve a la landing y
// se confirma al volver a la ventana).
function urlDeVuelta(): string | undefined {
  if (window.electron) return undefined
  return `${window.location.origin}/`
}

export const useCuotaStore = create<CuotaState>((set, get) => ({
  sub: null,
  pagos: [],
  planNombre: null,
  cargado: false,

  cargar: async (organizationId: string) => {
    const [{ data: sub }, { data: pagos }] = await Promise.all([
      supabase
        .from('platform_subscriptions')
        .select('id, product, plan, full_amount, current_amount, pagado_hasta, gestion_externa, baja_solicitada_at, mp_preapproval_id, mp_plan_id, mp_status, cancelled_at, next_payment_date')
        .eq('organization_id', organizationId)
        .maybeSingle(),
      supabase
        .from('platform_payments')
        .select('id, amount, status, metodo, meses, debit_date, periodo_hasta')
        .eq('organization_id', organizationId)
        .order('debit_date', { ascending: false })
        .limit(12),
    ])
    let planNombre: string | null = null
    if (sub?.plan) {
      const { data: plan } = await supabase.from('plan_config').select('display_name').eq('plan_name', sub.plan).maybeSingle()
      planNombre = plan?.display_name ?? null
    }
    set({ sub: (sub as SuscripcionCuota | null) ?? null, pagos: (pagos as PagoCuota[] | null) ?? [], planNombre, cargado: true })
  },

  limpiar: () => set({ sub: null, pagos: [], planNombre: null, cargado: false }),

  pagarMes: async () => {
    const { url } = await llamarFuncion<{ url: string }>('cuota', { accion: 'pagar_mes', volver: urlDeVuelta() })
    marcarPagoIniciado(true)
    await abrirEnNavegador(url)
  },

  activarDebito: async () => {
    const r = await llamarFuncion<{ url: string; diasGratis: number }>('cuota', { accion: 'activar_debito', volver: urlDeVuelta() })
    marcarPagoIniciado(true)
    await abrirEnNavegador(r.url)
    return { diasGratis: r.diasGratis ?? 0 }
  },

  cancelarSuscripcion: async () => {
    const r = await llamarFuncion<{ activaHasta: string | null; estado: string | null }>('cancelar-suscripcion', {})
    return { activaHasta: r.activaHasta ?? null, estado: r.estado ?? null }
  },

  confirmar: async () => {
    if (!cobroPorSistema(get().sub)) return null
    const r = await llamarFuncion<{ estado: string | null; pagadoHasta: string | null; debito: boolean }>('cuota', { accion: 'confirmar' })
    // Pago acreditado (corrió el vencimiento o quedó el débito activo): no hace falta seguir mirando
    const antes = get().sub?.pagado_hasta ?? null
    const corrio = !!r.pagadoHasta && (!antes || Date.parse(r.pagadoHasta) > Date.parse(antes))
    if (corrio || (r.debito && !tieneDebito(get().sub))) marcarPagoIniciado(false)
    return { estado: r.estado, pagadoHasta: r.pagadoHasta }
  },
}))
