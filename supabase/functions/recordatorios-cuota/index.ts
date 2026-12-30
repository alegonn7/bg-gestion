// Edge Function: recordatorios-cuota
// La llama pg_cron todos los días a las 09:00 de Argentina (migración 20261210200000). Para las
// empresas en el cobro por el sistema que pagan a mano (sin débito automático vigente):
//   1. Confirma los links de un mes de los últimos 3 días, por si el aviso de Mercado Pago se perdió
//      (los pagos en efectivo se acreditan días después).
//   2. Manda un mail al dueño 5 días antes del vencimiento, el día que vence, al día siguiente de
//      vencer (avisando cuándo se suspende) y cuando queda suspendida. Cada uno una sola vez por
//      vencimiento (recordatorio_clave). El mail trae un link para pagar el mes en el momento.
// La suspensión la hace suspender_suscripciones_vencidas() (cron cada hora).
// Solo responde a quien manda la clave que guarda el cron en Vault (header x-clave-cron).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2"
import { sendEmail } from "../_shared/email.ts"
import { avisarDueno, escapeHtml, formatArs, nombreProducto, storeSiteUrl } from "../_shared/suscripciones.ts"
import {
  confirmarLinkPendiente,
  crearLinkMes,
  DIAS_GRACIA,
  fechaCorta,
  tieneDebitoVigente,
  tituloCuota,
  urlDeVuelta,
  type SuscripcionCuota,
} from "../_shared/cuota.ts"

const DIA_MS = 24 * 60 * 60 * 1000
const AVISO_DIAS_ANTES = 5

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405)

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!)
  const clave = req.headers.get("x-clave-cron") ?? ""
  const { data: valida } = await admin.rpc("clave_cron_valida", { p_clave: clave })
  if (valida !== true) return json({ ok: false }, 401)

  const { data: subs, error } = await admin
    .from("platform_subscriptions")
    .select(
      "id, organization_id, product, plan, full_amount, mp_preapproval_id, mp_plan_id, mp_status, cancelled_at, pagado_hasta, gestion_externa, link_referencia, link_creado_at, contact_name, contact_email, recordatorio_clave, organizations!inner(name, subscription_status)",
    )
    .eq("gestion_externa", false)
    .is("baja_solicitada_at", null)
    .not("pagado_hasta", "is", null)
  if (error) {
    console.error("recordatorios-cuota: no se pudieron leer las suscripciones", error)
    return json({ ok: false }, 500)
  }

  let confirmados = 0
  let enviados = 0
  let fallidos = 0
  for (const fila of subs ?? []) {
    // deno-lint-ignore no-explicit-any
    const sub = fila as any as SuscripcionCuota & { recordatorio_clave: string | null; organizations: { name: string; subscription_status: string | null } }
    try {
      if (sub.link_creado_at && Date.now() - Date.parse(sub.link_creado_at) < 3 * DIA_MS) {
        await confirmarLinkPendiente(admin, sub)
        confirmados++
      }
      if (tieneDebitoVigente(sub)) continue
      if (await recordar(admin, sub)) enviados++
    } catch (err) {
      fallidos++
      console.error("recordatorios-cuota: falló", sub.organization_id, err)
    }
  }
  return json({ ok: true, revisadas: subs?.length ?? 0, confirmados, enviados, fallidos })
})

// Día calendario en Argentina (para contar "faltan N días" igual que lo ve el cliente).
function diaAR(ms: number): number {
  const s = new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" })
  return Date.parse(`${s}T00:00:00Z`) / DIA_MS
}

async function recordar(
  admin: SupabaseClient,
  sub: SuscripcionCuota & { recordatorio_clave: string | null; organizations: { name: string; subscription_status: string | null } },
): Promise<boolean> {
  // Vuelve a leer lo último: el paso de confirmar links pudo correr el vencimiento.
  const { data: actual } = await admin
    .from("platform_subscriptions")
    .select("pagado_hasta, recordatorio_clave")
    .eq("id", sub.id)
    .single()
  const { data: org } = await admin.from("organizations").select("name, subscription_status").eq("id", sub.organization_id).single()
  if (!actual?.pagado_hasta || !org) return false
  if (!["active", "past_due", "suspended"].includes(org.subscription_status ?? "")) return false

  const vence = Date.parse(actual.pagado_hasta)
  const faltan = diaAR(vence) - diaAR(Date.now())
  let etapa: "pronto" | "hoy" | "vencida" | "suspendida" | null = null
  if (org.subscription_status === "suspended") etapa = "suspendida"
  else if (faltan < 0) etapa = "vencida"
  else if (faltan === 0) etapa = "hoy"
  else if (faltan <= AVISO_DIAS_ANTES) etapa = "pronto"
  if (!etapa) return false

  const clave = `${actual.pagado_hasta.slice(0, 10)}:${etapa}`
  if (actual.recordatorio_clave === clave) return false

  // Se marca antes de mandar: si dos corridas se cruzan, solo una manda el mail.
  const { data: marcada } = await admin
    .from("platform_subscriptions")
    .update({ recordatorio_clave: clave })
    .eq("id", sub.id)
    .or(`recordatorio_clave.is.null,recordatorio_clave.neq."${clave}"`)
    .select("id")
  if (!marcada?.length) return false

  const destinatario = sub.contact_email ?? (await emailDelDueno(admin, sub.organization_id))
  const { data: plan } = await admin.from("plan_config").select("display_name").eq("plan_name", sub.plan).maybeSingle()
  const titulo = tituloCuota(sub, plan?.display_name)
  const link = await crearLinkMes(admin, sub, {
    titulo,
    // Del mail vuelve a Mi suscripción de BG Tienda o, en BG Gestión, a la landing.
    volver: urlDeVuelta(sub.product === "tienda" ? `${storeSiteUrl()}/admin/suscripcion?pago=1` : null),
    email: destinatario,
  })
  const suspendeEl = fechaCorta(new Date(vence + DIAS_GRACIA * DIA_MS).toISOString())

  const asunto = {
    pronto: `Tu cuota de ${titulo} vence en ${faltan} día${faltan === 1 ? "" : "s"}`,
    hoy: `Tu cuota de ${titulo} vence hoy`,
    vencida: `Tu cuota de ${titulo} está vencida`,
    suspendida: `Tu cuenta de ${titulo} quedó suspendida`,
  }[etapa]
  const texto = {
    pronto: `La cuota de <strong>${escapeHtml(org.name)}</strong> vence el ${fechaCorta(actual.pagado_hasta)}.`,
    hoy: `La cuota de <strong>${escapeHtml(org.name)}</strong> vence hoy.`,
    vencida: `La cuota de <strong>${escapeHtml(org.name)}</strong> venció el ${fechaCorta(actual.pagado_hasta)}. Si no se paga, la cuenta se suspende el ${suspendeEl}.`,
    suspendida: `La cuenta de <strong>${escapeHtml(org.name)}</strong> quedó suspendida porque la cuota no se pagó. Apenas pagues, se reactiva sola y está todo como lo dejaste.`,
  }[etapa]

  if (destinatario) {
    await sendEmail({
      to: destinatario,
      subject: asunto,
      fromName: nombreProducto(sub.product),
      html:
        `<div style="font-family:sans-serif; max-width:520px;">` +
        `<h2>${escapeHtml(asunto)}</h2>` +
        `<p>${texto}</p>` +
        `<p>Cuota mensual: <strong>${formatArs(sub.full_amount)}</strong>.</p>` +
        (link
          ? `<p><a href="${link}" style="display:inline-block; background:#111; color:#fff; padding:10px 18px; border-radius:8px; text-decoration:none;">Pagar con Mercado Pago</a></p>` +
            `<p style="color:#6b6b6b; font-size:13px;">Podés pagar con tarjeta, dinero en cuenta o en efectivo (Rapipago o Pago Fácil).</p>`
          : "") +
        `<p>También podés pagar por transferencia (subiendo el comprobante) o activar el débito automático desde <strong>Mi suscripción</strong>, ${dondePagar(sub)}.</p>` +
        `<p style="color:#6b6b6b;">Binary Goats</p>` +
        `</div>`,
    })
  }
  if (etapa === "suspendida") {
    await avisarDueno(
      `Se suspendió por falta de pago: ${org.name}`,
      `<p><strong>${escapeHtml(org.name)}</strong> (${escapeHtml(titulo)}, ${formatArs(sub.full_amount)}/mes) quedó suspendida: la cuota venció el ` +
        `${fechaCorta(actual.pagado_hasta)} y no entró ningún pago en ${DIAS_GRACIA} días.${destinatario ? "" : " No tiene email de contacto, no se le pudo avisar."}</p>`,
    )
  }
  return true
}

function dondePagar(sub: Pick<SuscripcionCuota, "product">): string {
  const panel = `${storeSiteUrl()}/admin/suscripcion`
  return sub.product === "tienda"
    ? `en el panel de tu tienda (<a href="${panel}">${panel}</a>)`
    : "en BG Gestión (menú Mi suscripción)"
}

async function emailDelDueno(admin: SupabaseClient, organizationId: string): Promise<string | null> {
  const { data } = await admin
    .from("users")
    .select("email")
    .eq("organization_id", organizationId)
    .eq("role", "owner")
    .eq("is_active", true)
    .order("created_at")
    .limit(1)
    .maybeSingle()
  return data?.email ?? null
}

function json(data: object, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } })
}
