// Cuota de Binary Goats pagada desde las apps (BG Gestión y BG Tienda), además del débito
// automático de _shared/suscripciones.ts:
//   * link de pago por un mes (Checkout Pro, cuenta de Binary Goats = MP_SUBS_ACCESS_TOKEN),
//   * estado de la cuota para las pantallas y los recordatorios.
// Los pagos se registran en platform_payments y el trigger aplicar_pago_cuota() (migración
// 20261210200000_cuota_desde_las_apps) corre el vencimiento y reactiva la cuenta. Como en el
// débito, nunca se confía en el contenido de un aviso: el pago se lee siempre de la API.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2"
import { avisarDueno, escapeHtml, formatArs, landingSiteUrl, mpFetch, nombreProducto } from "./suscripciones.ts"

export const DIAS_GRACIA = 5
const PREFIJO_REFERENCIA = "cuota:"

export interface SuscripcionCuota {
  id: string
  organization_id: string
  product: string
  plan: string
  full_amount: number
  mp_preapproval_id: string | null
  mp_plan_id: string | null
  mp_status: string | null
  cancelled_at: string | null
  pagado_hasta: string | null
  gestion_externa: boolean
  link_referencia: string | null
  link_creado_at: string | null
  contact_name: string | null
  contact_email: string | null
}

// Débito automático vigente: suscripción de Mercado Pago autorizada y no cancelada. Mientras lo
// tenga, el cobro lo maneja Mercado Pago y no se le ofrece pagar a mano.
export function tieneDebitoVigente(sub: Pick<SuscripcionCuota, "mp_preapproval_id" | "cancelled_at" | "mp_status">): boolean {
  return !!sub.mp_preapproval_id && !sub.cancelled_at && sub.mp_status === "authorized"
}

export function tituloCuota(sub: Pick<SuscripcionCuota, "product" | "plan">, nombrePlanVisible?: string | null): string {
  const producto = nombreProducto(sub.product)
  if (sub.product !== "gestion") return producto
  const plan = nombrePlanVisible || `${sub.plan.charAt(0).toUpperCase()}${sub.plan.slice(1)}`
  return `${producto} ${plan}`
}

// A dónde vuelve el cliente después de pagar: la app desde la que pagó (web de BG Gestión o panel
// de BG Tienda). Solo https y dominios propios; si no, la landing (el programa de escritorio se
// entera solo al volver a la ventana).
export function urlDeVuelta(pedida: unknown): string {
  const porDefecto = `${landingSiteUrl()}/`
  if (typeof pedida !== "string" || !pedida) return porDefecto
  try {
    const url = new URL(pedida)
    const extra = (Deno.env.get("CUOTA_VOLVER_HOSTS") ?? "").split(",").map((h) => h.trim()).filter(Boolean)
    const permitido =
      url.hostname.endsWith(".vercel.app") ||
      url.hostname === "binarygoats.com.ar" ||
      url.hostname.endsWith(".binarygoats.com.ar") ||
      extra.includes(url.hostname)
    return url.protocol === "https:" && permitido ? url.toString() : porDefecto
  } catch {
    return porDefecto
  }
}

// Link de Mercado Pago para pagar un mes. Se paga con tarjeta, dinero en cuenta o en efectivo.
export async function crearLinkMes(
  admin: SupabaseClient,
  sub: SuscripcionCuota,
  opciones: { titulo: string; volver: string; email?: string | null },
): Promise<string | null> {
  const referencia = `${PREFIJO_REFERENCIA}${sub.id}:${crypto.randomUUID()}`
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!.replace(/\/$/, "")
  const r = await mpFetch("/checkout/preferences", {
    method: "POST",
    body: JSON.stringify({
      items: [
        {
          id: `cuota-${sub.plan}`,
          title: `${opciones.titulo} — 1 mes`.slice(0, 250),
          quantity: 1,
          unit_price: Number(sub.full_amount),
          currency_id: "ARS",
        },
      ],
      ...(opciones.email ? { payer: { email: opciones.email } } : {}),
      external_reference: referencia,
      notification_url: `${supabaseUrl}/functions/v1/suscripciones-webhook?origen=cuota`,
      back_urls: { success: opciones.volver, pending: opciones.volver, failure: opciones.volver },
      auto_return: "approved",
      statement_descriptor: "BINARYGOATS",
    }),
  }).catch((err) => {
    console.error("crearLinkMes: falló la llamada a Mercado Pago", err)
    return { ok: false, status: 0, data: null }
  })
  if (!r.ok || !r.data?.init_point) {
    console.error("crearLinkMes: Mercado Pago no creó el link", r.status, r.data)
    return null
  }
  await admin
    .from("platform_subscriptions")
    .update({ link_referencia: referencia, link_creado_at: new Date().toISOString() })
    .eq("id", sub.id)
  return String(r.data.init_point)
}

// Registra un pago por link leyéndolo de Mercado Pago. Devuelve true si es un pago de cuota (aunque
// ya estuviera registrado); false si es de otra cosa (pedidos de tiendas, TurnoMio, BG Gym...).
export async function registrarPagoLink(admin: SupabaseClient, paymentId: string): Promise<boolean> {
  const r = await mpFetch(`/v1/payments/${encodeURIComponent(paymentId)}`)
  if (!r.ok) {
    // Un id que no es de la cuenta de Binary Goats responde 404: no es nuestro.
    if (r.status === 404) return false
    throw new Error(`No se pudo consultar el pago ${paymentId} (${r.status})`)
  }
  return await guardarPagoLink(admin, r.data)
}

// deno-lint-ignore no-explicit-any
async function guardarPagoLink(admin: SupabaseClient, pago: any): Promise<boolean> {
  const referencia = String(pago?.external_reference ?? "")
  if (!referencia.startsWith(PREFIJO_REFERENCIA)) return false
  const subId = referencia.slice(PREFIJO_REFERENCIA.length).split(":")[0]

  const { data: sub } = await admin
    .from("platform_subscriptions")
    .select("id, organization_id, product, plan, full_amount, contact_name, contact_email")
    .eq("id", subId)
    .maybeSingle()
  if (!sub) {
    await avisarDueno(
      "Atención: llegó un pago de cuota sin cuenta",
      `<p>Mercado Pago informó el pago ${escapeHtml(String(pago?.id))} (${escapeHtml(String(pago?.status))}, ${formatArs(pago?.transaction_amount)}) ` +
        `de una cuota, pero la cuenta ya no existe. Revisalo en Mercado Pago y, si corresponde, devolvelo.</p>`,
    )
    return true
  }

  const estado = String(pago.status ?? "pending")
  const fila = {
    organization_id: sub.organization_id,
    subscription_id: sub.id,
    mp_payment_id: String(pago.id),
    metodo: "link_mp",
    amount: Number(pago.transaction_amount),
    status: estado,
    status_detail: pago.status_detail ?? null,
    debit_date: pago.date_approved ?? pago.date_created ?? new Date().toISOString(),
  }

  // Solo quien cambia la fila "gana" el evento y manda el aviso (webhook, vuelta a la app y cron).
  const { data: existente } = await admin
    .from("platform_payments")
    .select("id, status")
    .eq("metodo", "link_mp")
    .eq("mp_payment_id", fila.mp_payment_id)
    .maybeSingle()
  let cambio = false
  if (!existente) {
    const { data: insertada, error } = await admin.from("platform_payments").insert(fila).select("id")
    if (error && error.code !== "23505") throw error
    cambio = (insertada?.length ?? 0) > 0
  } else if (existente.status !== estado) {
    const { data: actualizada } = await admin
      .from("platform_payments")
      .update({ ...fila, updated_at: new Date().toISOString() })
      .eq("id", existente.id)
      .neq("status", estado)
      .select("id")
    cambio = (actualizada?.length ?? 0) > 0
  }

  if (cambio && estado === "approved") {
    const [{ data: org }, { data: actual }] = await Promise.all([
      admin.from("organizations").select("name").eq("id", sub.organization_id).maybeSingle(),
      admin.from("platform_subscriptions").select("pagado_hasta").eq("id", sub.id).maybeSingle(),
    ])
    await avisarDueno(
      `Pagó la cuota: ${org?.name ?? sub.organization_id}`,
      `<p><strong>${escapeHtml(org?.name ?? "-")}</strong> pagó un mes de ${escapeHtml(nombreProducto(sub.product))} (${escapeHtml(sub.plan)}) ` +
        `por ${formatArs(fila.amount)} con un link de Mercado Pago (pago ${escapeHtml(fila.mp_payment_id)}, ${escapeHtml(String(pago.payment_type_id ?? "-"))}).</p>` +
        `<p>Queda paga hasta el ${fechaCorta(actual?.pagado_hasta ?? null)}.</p>`,
    )
  }
  return true
}

// Busca en Mercado Pago los pagos del último link de una suscripción (por si el aviso se perdió).
export async function confirmarLinkPendiente(admin: SupabaseClient, sub: Pick<SuscripcionCuota, "link_referencia">): Promise<void> {
  if (!sub.link_referencia) return
  const r = await mpFetch(
    `/v1/payments/search?external_reference=${encodeURIComponent(sub.link_referencia)}&sort=date_created&criteria=desc&limit=10`,
  )
  if (!r.ok) {
    console.error("confirmarLinkPendiente: la búsqueda falló", sub.link_referencia, r.status)
    return
  }
  for (const pago of (r.data?.results ?? []) as unknown[]) {
    await guardarPagoLink(admin, pago)
  }
}

export function fechaCorta(iso: string | null): string {
  if (!iso) return "-"
  return new Date(iso).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "long" })
}
