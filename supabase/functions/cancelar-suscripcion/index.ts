// Edge Function: cancelar-suscripcion
// Botón "Cancelar suscripción" de Mi suscripción (BG Gestión y BG Tienda). Solo el dueño.
// Da de baja la cuenta: si tenía débito automático lo cancela en Mercado Pago, deja de mandar
// recordatorios y la cuenta sigue andando hasta el final de lo que ya pagó (pagado_hasta); ahí
// suspender_suscripciones_vencidas la suspende. Si ya estaba vencida, se suspende en el momento.
// Pagar de nuevo desde Mi suscripción la vuelve a dar de alta (trigger aplicar_pago_cuota).
// Las suscripciones viejas sin pagado_hasta siguen el camino de antes (sincronizar con MP).

import { createClient } from "npm:@supabase/supabase-js@2"
import { usuarioDeLaSesion } from "../_shared/sesion.ts"
import { avisarDueno, escapeHtml, mpFetch, sincronizarSuscripcion } from "../_shared/suscripciones.ts"
import { fechaCorta } from "../_shared/cuota.ts"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders })
  if (req.method !== "POST") return errorResponse("Método no permitido", 405)

  try {
    const authHeader = req.headers.get("Authorization")
    if (!authHeader) return errorResponse("No autorizado", 401)

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
    const authId = await usuarioDeLaSesion(admin, authHeader)
    if (!authId) return errorResponse("No autorizado", 401)

    const { data: actor } = await admin
      .from("users")
      .select("organization_id, role, is_active")
      .eq("auth_id", authId)
      .maybeSingle()
    if (!actor?.is_active || actor.role !== "owner") return errorResponse("Solo el dueño de la cuenta puede cancelar la suscripción", 403)

    const { data: sub } = await admin
      .from("platform_subscriptions")
      .select("id, mp_preapproval_id, cancelled_at, pagado_hasta, gestion_externa, baja_solicitada_at")
      .eq("organization_id", actor.organization_id)
      .maybeSingle()
    if (!sub || sub.gestion_externa) return errorResponse("Tu cuota la arreglás directamente con Binary Goats", 404)

    if (sub.pagado_hasta) return await darDeBaja(admin, actor.organization_id, sub)

    if (!sub.mp_preapproval_id) return errorResponse("Tu cuenta no tiene una suscripción automática", 404)

    if (!sub.cancelled_at) {
      const r = await mpFetch(`/preapproval/${encodeURIComponent(sub.mp_preapproval_id)}`, {
        method: "PUT",
        body: JSON.stringify({ status: "cancelled" }),
      })
      // Si ya estaba cancelada en Mercado Pago, el PUT puede fallar: la sincronización lo resuelve.
      if (!r.ok) console.error("cancelar-suscripcion: Mercado Pago respondió", sub.mp_preapproval_id, r.status, r.data)
    }

    await sincronizarSuscripcion(admin, { organizationId: actor.organization_id })

    const [{ data: despues }, { data: org }] = await Promise.all([
      admin.from("platform_subscriptions").select("cancelled_at").eq("organization_id", actor.organization_id).single(),
      admin.from("organizations").select("subscription_status, subscription_ends_at").eq("id", actor.organization_id).single(),
    ])
    if (!despues?.cancelled_at) return errorResponse("Mercado Pago no confirmó la cancelación. Probá de nuevo en unos minutos.", 502)

    return jsonResponse({ ok: true, estado: org?.subscription_status ?? null, activaHasta: org?.subscription_ends_at ?? null })
  } catch (err: any) {
    console.error("cancelar-suscripcion error:", err)
    return errorResponse("No pudimos cancelar la suscripción. Probá de nuevo en unos minutos.", 500)
  }
})

// deno-lint-ignore no-explicit-any
async function darDeBaja(admin: any, organizationId: string, sub: {
  id: string
  mp_preapproval_id: string | null
  cancelled_at: string | null
  pagado_hasta: string
  baja_solicitada_at: string | null
}) {
  const ahora = new Date().toISOString()
  const vencida = Date.parse(sub.pagado_hasta) <= Date.now()

  if (!sub.baja_solicitada_at) {
    if (sub.mp_preapproval_id && !sub.cancelled_at) {
      const r = await mpFetch(`/preapproval/${encodeURIComponent(sub.mp_preapproval_id)}`, {
        method: "PUT",
        body: JSON.stringify({ status: "cancelled" }),
      })
      if (!r.ok) {
        // Si ya estaba cancelada en Mercado Pago, se sigue; si no, no se da de baja a medias.
        const pre = await mpFetch(`/preapproval/${encodeURIComponent(sub.mp_preapproval_id)}`)
        if (pre.data?.status !== "cancelled") {
          console.error("cancelar-suscripcion: Mercado Pago respondió", sub.mp_preapproval_id, r.status, r.data)
          return errorResponse("Mercado Pago no confirmó la cancelación del débito. Probá de nuevo en unos minutos.", 502)
        }
      }
    }

    const { data: marcada } = await admin
      .from("platform_subscriptions")
      .update({
        baja_solicitada_at: ahora,
        cancelled_at: sub.cancelled_at ?? ahora,
        mp_status: sub.mp_preapproval_id ? "cancelled" : null,
        recordatorio_clave: null,
        updated_at: ahora,
      })
      .eq("id", sub.id)
      .is("baja_solicitada_at", null)
      .select("id")

    if (marcada?.length) {
      await admin
        .from("organizations")
        .update(vencida
          ? { subscription_status: "suspended", subscription_ends_at: ahora, updated_at: ahora }
          : { subscription_ends_at: sub.pagado_hasta, updated_at: ahora })
        .eq("id", organizationId)
        .in("subscription_status", ["active", "past_due", "suspended"])

      const { data: org } = await admin.from("organizations").select("name").eq("id", organizationId).single()
      await avisarDueno(
        `Canceló la suscripción: ${org?.name ?? organizationId}`,
        `<p><strong>${escapeHtml(org?.name ?? organizationId)}</strong> canceló la suscripción desde la app. ` +
          (vencida
            ? "Ya estaba vencida, así que quedó suspendida."
            : `Sigue andando hasta el ${fechaCorta(sub.pagado_hasta)} y después se suspende sola.`) +
          `</p>`,
      )
    }
  }

  const { data: org } = await admin
    .from("organizations")
    .select("subscription_status, subscription_ends_at")
    .eq("id", organizationId)
    .single()
  return jsonResponse({ ok: true, estado: org?.subscription_status ?? null, activaHasta: org?.subscription_ends_at ?? null })
}

function jsonResponse(data: object, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } })
}

function errorResponse(message: string, status = 400) {
  return new Response(JSON.stringify({ ok: false, error: message }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } })
}
