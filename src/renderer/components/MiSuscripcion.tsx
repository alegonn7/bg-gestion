import { useEffect, useState } from 'react'
import { CalendarClock, CheckCircle2, CreditCard, Loader2, RefreshCw, Repeat, AlertTriangle } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import PagoTransferencia from './PagoTransferencia'
import {
  abrirEnNavegador,
  cobroPorSistema,
  diasParaVencer,
  fechaSuspension,
  formatArsCuota,
  formatFechaCuota,
  MP_SUSCRIPCIONES_URL,
  tieneDebito,
  useCuotaStore,
  WHATSAPP_SOPORTE_URL,
} from '@/store/cuota'

const METODOS: Record<string, string> = {
  debito_automatico: 'Débito automático',
  link_mp: 'Mercado Pago',
  transferencia: 'Transferencia',
  efectivo: 'Efectivo',
  otro: 'Otro',
}

const ESTADOS_PAGO: Record<string, [string, string]> = {
  approved: ['Aprobado', 'bg-green-50 text-green-700 border-green-200'],
  rejected: ['Rechazado', 'bg-red-50 text-red-700 border-red-200'],
  cancelled: ['Cancelado', 'bg-red-50 text-red-700 border-red-200'],
  pending: ['Pendiente', 'bg-yellow-50 text-yellow-700 border-yellow-200'],
  in_process: ['En proceso', 'bg-yellow-50 text-yellow-700 border-yellow-200'],
  refunded: ['Devuelto', 'bg-gray-50 text-gray-600 border-gray-200'],
  charged_back: ['Contracargo', 'bg-red-50 text-red-700 border-red-200'],
}

/**
 * Mi suscripción: estado de la cuota de Binary Goats, pagar un mes con Mercado Pago, activar o
 * cancelar el débito automático e historial de pagos. Solo dueño y administradores. También se
 * muestra sola (sin el resto de la app) cuando la cuenta está suspendida por falta de pago.
 */
export default function MiSuscripcion() {
  const { user, organization, refrescarEstadoCuenta } = useAuthStore()
  const { sub, pagos, planNombre, cargado, cargar, pagarMes, activarDebito, cancelarSuscripcion, confirmar } = useCuotaStore()
  const [accion, setAccion] = useState<'pagar' | 'debito' | 'cancelar' | 'confirmar' | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [confirmarCancelar, setConfirmarCancelar] = useState(false)

  const esDueno = user?.role === 'owner'

  useEffect(() => {
    if (organization?.id) void cargar(organization.id)
  }, [organization?.id, cargar])

  if (!cargado) {
    return (
      <div className="flex items-center justify-center py-16 text-gray-500">
        <Loader2 className="w-5 h-5 animate-spin mr-2" /> Cargando tu suscripción…
      </div>
    )
  }

  if (!cobroPorSistema(sub)) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-4 md:p-6">
        <p className="text-sm text-gray-600">
          Tu cuota la arreglás directamente con Binary Goats. Si tenés dudas sobre tu plan,{' '}
          <button onClick={() => abrirEnNavegador(WHATSAPP_SOPORTE_URL)} className="text-blue-600 underline">
            escribinos por WhatsApp
          </button>
          .
        </p>
      </div>
    )
  }

  const debito = tieneDebito(sub)
  const baja = !!sub.baja_solicitada_at
  const estado = organization?.subscription_status
  const dias = diasParaVencer(sub.pagado_hasta)
  const suspendeEl = fechaSuspension(sub.pagado_hasta)
  const titulo = sub.product === 'tienda' ? 'BG Tienda' : `BG Gestión ${planNombre ?? sub.plan}`

  let badge: [string, string]
  if (estado === 'suspended') badge = ['Suspendida', 'bg-red-100 text-red-700']
  else if (baja) badge = ['Cancelada', 'bg-gray-100 text-gray-700']
  else if (debito && estado === 'past_due') badge = ['Débito rechazado', 'bg-red-100 text-red-700']
  else if (debito) badge = ['Débito automático', 'bg-green-100 text-green-700']
  else if (dias != null && dias < 0) badge = ['Vencida', 'bg-red-100 text-red-700']
  else if (dias != null && dias <= 5) badge = ['Vence pronto', 'bg-yellow-100 text-yellow-800']
  else badge = ['Al día', 'bg-green-100 text-green-700']

  async function ejecutar(tipo: 'pagar' | 'debito' | 'cancelar' | 'confirmar') {
    setError('')
    setAviso('')
    setAccion(tipo)
    try {
      if (tipo === 'pagar') {
        await pagarMes()
        setAviso('Se abrió Mercado Pago. Cuando termines de pagar, volvé acá: se actualiza solo en unos segundos.')
      } else if (tipo === 'debito') {
        await activarDebito()
        setAviso('Se abrió Mercado Pago para adherirte al débito automático. Cuando termines, volvé acá: se actualiza solo.')
      } else if (tipo === 'cancelar') {
        const r = await cancelarSuscripcion()
        setConfirmarCancelar(false)
        if (organization?.id) await cargar(organization.id)
        await refrescarEstadoCuenta()
        setAviso(
          r.estado === 'suspended'
            ? 'Cancelaste la suscripción. Como la cuota ya estaba vencida, la cuenta quedó suspendida.'
            : `Cancelaste la suscripción. Podés seguir usando la cuenta hasta el ${formatFechaCuota(r.activaHasta ?? sub?.pagado_hasta ?? null)}.`
        )
      } else {
        const r = await confirmar()
        if (organization?.id) await cargar(organization.id)
        await refrescarEstadoCuenta()
        const nuevo = useCuotaStore.getState().sub
        setAviso(
          r && nuevo?.pagado_hasta && sub?.pagado_hasta && Date.parse(nuevo.pagado_hasta) > Date.parse(sub.pagado_hasta)
            ? `¡Pago acreditado! Tu cuota está paga hasta el ${formatFechaCuota(nuevo.pagado_hasta)}.`
            : tieneDebito(nuevo)
              ? '¡Listo! El débito automático quedó activado.'
              : 'Todavía no vemos el pago. Si pagaste en efectivo puede tardar hasta 2 días hábiles; con tarjeta o dinero en cuenta, unos minutos.'
        )
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos completar la operación')
      setConfirmarCancelar(false)
    } finally {
      setAccion(null)
    }
  }

  const detalleVencimiento = (() => {
    if (debito) {
      return sub.next_payment_date
        ? `Se cobra sola el ${formatFechaCuota(sub.next_payment_date)} con Mercado Pago.`
        : 'Se cobra sola todos los meses con Mercado Pago.'
    }
    if (dias == null) return null
    if (estado === 'suspended' && baja) return 'Cancelaste la suscripción y la cuenta está suspendida. Si querés volver, pagá un mes y se reactiva sola, con todo como lo dejaste.'
    if (estado === 'suspended') return 'La cuenta está suspendida. Apenas pagues se reactiva sola, con todo como lo dejaste.'
    if (baja) return `Cancelaste la suscripción. Podés seguir usando la cuenta hasta el ${formatFechaCuota(sub.pagado_hasta)}; después se suspende. Si cambiás de idea, pagá un mes y sigue todo como antes.`
    if (dias < 0) return `Venció el ${formatFechaCuota(sub.pagado_hasta)}. Pagala antes del ${formatFechaCuota(suspendeEl)} para que no se suspenda la cuenta.`
    if (dias === 0) return 'Vence hoy.'
    return `Faltan ${dias} día${dias === 1 ? '' : 's'}.`
  })()

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="flex items-center gap-3 p-4 md:p-6">
          <div className="w-11 h-11 bg-blue-100 rounded-lg flex items-center justify-center flex-shrink-0">
            <CreditCard className="w-5 h-5 text-blue-600" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-900">
              {titulo}
              <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${badge[1]}`}>{badge[0]}</span>
            </p>
            <p className="text-sm text-gray-500">{organization?.name}</p>
          </div>
          <p className="hidden sm:block text-right">
            <span className="text-2xl font-semibold text-gray-900">{formatArsCuota(sub.full_amount)}</span>
            <span className="text-sm text-gray-500">/mes</span>
          </p>
        </div>
        <div className="grid sm:grid-cols-2 border-t border-gray-100">
          <div className="px-4 md:px-6 py-3">
            <p className="text-xs text-gray-500">Pagada hasta</p>
            <p className="text-sm font-medium text-gray-900">{formatFechaCuota(sub.pagado_hasta)}</p>
          </div>
          <div className="px-4 md:px-6 py-3 border-t sm:border-t-0 sm:border-l border-gray-100">
            <p className="text-xs text-gray-500">Cuota mensual</p>
            <p className="text-sm font-medium text-gray-900">{formatArsCuota(sub.full_amount)}</p>
          </div>
        </div>
        {detalleVencimiento && (
          <p
            className={`px-4 md:px-6 py-3 text-sm border-t ${
              estado === 'suspended' || (!debito && dias != null && dias < 0)
                ? 'bg-red-50 text-red-800 border-red-100'
                : baja
                ? 'bg-gray-50 text-gray-700 border-gray-100'
                : !debito && dias != null && dias <= 5
                  ? 'bg-yellow-50 text-yellow-800 border-yellow-100'
                  : 'bg-gray-50 text-gray-600 border-gray-100'
            }`}
          >
            {detalleVencimiento}
          </p>
        )}
      </section>

      {aviso && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-800">
          <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{aviso}</span>
        </div>
      )}
      {error && (
        <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!debito ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <section className="bg-white rounded-xl border border-gray-200 p-4 md:p-5 flex flex-col">
            <h3 className="font-semibold text-gray-900 flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-gray-500" /> Pagar un mes
            </h3>
            <p className="text-sm text-gray-500 mt-1 flex-1">
              Con Mercado Pago: tarjeta, dinero en cuenta o efectivo en Rapipago o Pago Fácil. Se acredita solo y corre el vencimiento un mes.
            </p>
            <button
              onClick={() => ejecutar('pagar')}
              disabled={accion !== null}
              className="mt-3 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition"
            >
              {accion === 'pagar' && <Loader2 className="w-4 h-4 animate-spin" />}
              Pagar {formatArsCuota(sub.full_amount)} con Mercado Pago
            </button>
          </section>
          <PagoTransferencia
            deshabilitado={accion !== null}
            onEnviado={async (r) => {
              setError('')
              if (organization?.id) await cargar(organization.id)
              await refrescarEstadoCuenta()
              setAviso(
                r.pagadoHasta
                  ? `¡Listo! Recibimos el comprobante y tu cuota quedó paga hasta el ${formatFechaCuota(r.pagadoHasta)}. Vamos a revisar la transferencia.`
                  : '¡Listo! Recibimos el comprobante. Vamos a revisar la transferencia.'
              )
            }}
          />
          <section className="bg-white rounded-xl border border-gray-200 p-4 md:p-5 flex flex-col">
            <h3 className="font-semibold text-gray-900 flex items-center gap-2">
              <Repeat className="w-4 h-4 text-gray-500" /> Débito automático
            </h3>
            <p className="text-sm text-gray-500 mt-1 flex-1">
              Te adherís a la suscripción de Mercado Pago y la cuota se cobra sola cada mes con tu tarjeta.
              {dias != null && dias > 0 && ` El primer débito es el ${formatFechaCuota(sub.pagado_hasta)}, así no pagás dos veces.`}
            </p>
            {esDueno ? (
              <button
                onClick={() => ejecutar('debito')}
                disabled={accion !== null}
                className="mt-3 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-gray-50 disabled:opacity-60 text-gray-800 text-sm font-medium rounded-lg border border-gray-300 transition"
              >
                {accion === 'debito' && <Loader2 className="w-4 h-4 animate-spin" />}
                Activar débito automático
              </button>
            ) : (
              <p className="mt-3 text-xs text-gray-500">Lo activa el dueño de la cuenta.</p>
            )}
          </section>
        </div>
      ) : (
        <section className="bg-white rounded-xl border border-gray-200 p-4 md:p-5">
          <h3 className="font-semibold text-gray-900">Cambiar tarjeta</h3>
          <p className="text-sm text-gray-500 mt-1">La tarjeta del débito automático se cambia desde tus suscripciones en Mercado Pago.</p>
          <button
            onClick={() => abrirEnNavegador(MP_SUSCRIPCIONES_URL)}
            className="mt-3 px-4 py-2 bg-white hover:bg-gray-50 text-gray-800 text-sm font-medium rounded-lg border border-gray-300 transition"
          >
            Ir a Mercado Pago
          </button>
        </section>
      )}

      <div>
        <button
          onClick={() => ejecutar('confirmar')}
          disabled={accion !== null}
          className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:text-blue-700 disabled:opacity-60"
        >
          {accion === 'confirmar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          Ya pagué, revisar
        </button>
      </div>

      <section className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <h3 className="px-4 md:px-6 py-3 font-semibold text-gray-900 border-b border-gray-100">Últimos pagos</h3>
        {pagos.length === 0 ? (
          <p className="px-4 md:px-6 py-4 text-sm text-gray-500">Todavía no hay pagos registrados.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {pagos.map((p) => {
              const [etiqueta, clases] =
                p.revision === 'pendiente'
                  ? ['En revisión', 'bg-yellow-50 text-yellow-700 border-yellow-200']
                  : p.revision === 'rechazado'
                    ? ['No llegó', 'bg-red-50 text-red-700 border-red-200']
                    : ESTADOS_PAGO[p.status] ?? [p.status, 'bg-gray-50 text-gray-600 border-gray-200']
              return (
                <li key={p.id} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-1 px-4 md:px-6 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="text-gray-900">{formatFechaCuota(p.debit_date)}</span>
                    <span className="block text-xs text-gray-500">
                      {METODOS[p.metodo] ?? p.metodo}
                      {p.meses > 1 ? ` · ${p.meses} meses` : ''}
                      {p.status === 'approved' && p.revision !== 'pendiente' && p.periodo_hasta ? ` · cubre hasta el ${formatFechaCuota(p.periodo_hasta)}` : ''}
                    </span>
                  </span>
                  <span className="font-medium text-gray-900 text-right">{formatArsCuota(p.amount)}</span>
                  <span className={`justify-self-end sm:justify-self-auto text-xs font-medium px-2 py-0.5 rounded-full border ${clases}`}>{etiqueta}</span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {esDueno && !baja && estado !== 'suspended' && (
        <section className="bg-white rounded-xl border border-gray-200 p-4 md:p-5">
          <h3 className="font-semibold text-gray-900">Cancelar suscripción</h3>
          <p className="text-sm text-gray-500 mt-1">
            Seguís usando la cuenta hasta el {formatFechaCuota(sub.pagado_hasta)}, que es lo que ya pagaste.
            {debito && ' Mercado Pago deja de cobrarte.'} Después la cuenta se suspende y tus datos quedan guardados.
          </p>
          <button
            onClick={() => setConfirmarCancelar(true)}
            disabled={accion !== null}
            className="mt-3 px-4 py-2 text-red-600 hover:bg-red-50 border border-red-200 text-sm font-medium rounded-lg transition disabled:opacity-60"
          >
            Cancelar suscripción
          </button>
        </section>
      )}

      {confirmarCancelar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => accion === null && setConfirmarCancelar(false)}>
          <div className="w-full max-w-md bg-white rounded-xl shadow-xl p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h3 className="text-lg font-semibold text-gray-900">¿Seguro que querés cancelar la suscripción?</h3>
            <p className="text-sm text-gray-600 mt-2">
              La cuenta sigue funcionando hasta el <strong>{formatFechaCuota(sub.pagado_hasta)}</strong>. Después se suspende y nadie de tu
              equipo va a poder usarla hasta que vuelvas a pagar.
              {debito && ' También se cancela el débito automático en Mercado Pago.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setConfirmarCancelar(false)}
                disabled={accion !== null}
                className="px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg"
              >
                No, volver
              </button>
              <button
                onClick={() => ejecutar('cancelar')}
                disabled={accion !== null}
                className="inline-flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg"
              >
                {accion === 'cancelar' && <Loader2 className="w-4 h-4 animate-spin" />}
                Sí, cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
