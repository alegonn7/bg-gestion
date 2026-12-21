// Edge Function: cuota
// "Mi suscripción" de BG Gestión (programa y web) y de BG Tienda (panel). Con la sesión del usuario;
// solo el dueño y los administradores de la empresa, y solo si la empresa está en el cobro por el
// sistema (tiene platform_subscriptions y no gestion_externa). Acciones:
//   * pagar_mes: link de Mercado Pago por un mes (tarjeta, dinero en cuenta o efectivo).
//   * activar_debito: solo el dueño. Link para adherirse al débito automático de Mercado Pago. Si
//     ya tiene tiempo pago, el primer débito cae cuando vence (días gratis), así no paga dos veces.
//   * confirmar: al volver de Mercado Pago o al volver a la ventana, relee los pagos sin esperar el
//     aviso del webhook. Devuelve el estado.
//   * transferencia_datos: alias/CBU de Binary Goats y si hay un comprobante en revisión.
//   * transferencia: el cliente subió el comprobante de una transferencia. De buena fe el mes cuenta
//     como pagado ya (corre el vencimiento y reactiva la cuenta), le llega un mail a Binary Goats
//     con el comprobante y queda "en revisión" en el panel superadmin (Confirmar / No llegó).
// Cancelar el débito sigue siendo cancelar-suscripcion.

import { createClient } from "npm:@supabase/supabase-js@2"
import { usuarioDeLaSesion } from "../_shared/sesion.ts"
import { avisarDueno, cancelarPlanMP, crearPlanMP, escapeHtml, formatArs, mpFetch, sincronizarSuscripcion } from "../_shared/suscripciones.ts"
import {
  confirmarLinkPendiente,
  crearLinkMes,
  fechaCorta,
  tieneDebitoVigente,
  tituloCuota,
  urlDeVuelta,
  type SuscripcionCuota,
} from "../_shared/cuota.ts"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
}

// Margen para no programar el primer débito en el pasado si lo pago vence en minutos.
const MARGEN_INICIO_MS = 60 * 60 * 1000
const DIA_MS = 24 * 60 * 60 * 1000
// Un link de un mes que no se pagó se sigue buscando durante 3 días (efectivo tarda en acreditarse).
const LINK_VIGENTE_MS = 3 * DIA_MS
// Comprobantes: fotos o PDF de hasta 6 MB (mismo límite que el bucket comprobantes-cuota).
const COMPROBANTE_MAX_BYTES = 6 * 1024 * 1024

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
      .select("organization_id, role, is_active, email")
      .eq("auth_id", authId)
      .maybeSingle()
    if (!actor?.is_active || !["owner", "admin"].includes(actor.role)) {
      return errorResponse("Solo el dueño o un administrador puede gestionar la suscripción", 403)
    }
    const organizationId = actor.organization_id as string

    const body = await req.json().catch(() => ({}) as any)
    const accion = String(body?.accion ?? "")

    const cargar = async () => {
      const { data } = await admin
        .from("platform_subscriptions")
        .select(
          "id, organization_id, product, plan, full_amount, mp_preapproval_id, mp_plan_id, mp_status, cancelled_at, pagado_hasta, gestion_externa, link_referencia, link_creado_at, contact_name, contact_email",
        )
        .eq("organization_id", organizationId)
        .maybeSingle<SuscripcionCuota>()
      return data
    }

    let sub = await cargar()
    if (!sub || sub.gestion_externa) return errorResponse("Tu cuota la arreglás directamente con Binary Goats", 404)

    const [{ data: org }, { data: plan }] = await Promise.all([
      admin.from("organizations").select("name, subscription_status").eq("id", organizationId).single(),
      admin.from("plan_config").select("display_name").eq("plan_name", sub.plan).maybeSingle(),
    ])
    const titulo = tituloCuota(sub, plan?.display_name)

    if (accion === "confirmar") {
      const antes = org?.subscription_status ?? null
      const linkReciente = sub.link_creado_at && Date.now() - Date.parse(sub.link_creado_at) < LINK_VIGENTE_MS
      if (linkReciente) await confirmarLinkPendiente(admin, sub)
      if (sub.mp_preapproval_id || sub.mp_plan_id) {
        await sincronizarSuscripcion(admin, { organizationId }).catch((err) => console.error("cuota/confirmar: sincronizar falló", err))
      }
      sub = await cargar()
      const { data: despues } = await admin.from("organizations").select("subscription_status").eq("id", organizationId).single()
      return jsonResponse({
        ok: true,
        estado: despues?.subscription_status ?? null,
        estadoAntes: antes,
        pagadoHasta: sub?.pagado_hasta ?? null,
        debito: sub ? tieneDebitoVigente(sub) : false,
      })
    }

    if (accion === "transferencia_datos") {
      const [datos, pendiente] = await Promise.all([datosTransferencia(admin), transferenciaPendiente(admin, sub.id)])
      return jsonResponse({ ok: true, datos, monto: Number(sub.full_amount), pendiente })
    }

    if (accion === "transferencia") {
      if (tieneDebitoVigente(sub)) return errorResponse("Tenés el débito automático activado: la cuota se cobra sola", 409)
      if (!(Number(sub.full_amount) > 0)) return errorResponse("Tu plan no tiene una cuota cargada. Escribinos por WhatsApp.", 409)
      const datos = await datosTransferencia(admin)
      if (!datos) return errorResponse("El pago por transferencia no está disponible. Pagá con Mercado Pago.", 409)
      if (await transferenciaPendiente(admin, sub.id)) {
        return errorResponse("Ya tenés un comprobante en revisión. Cuando lo confirmemos vas a poder subir otro.", 409)
      }

      const archivo = leerComprobante(body?.archivo)
      if (!archivo) return errorResponse("Subí una foto o un PDF del comprobante (hasta 6 MB).")
      const ruta = `${organizationId}/${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID()}.${archivo.extension}`
      const { error: errorSubida } = await admin.storage
        .from("comprobantes-cuota")
        .upload(ruta, archivo.bytes, { contentType: archivo.tipo, upsert: false })
      if (errorSubida) {
        console.error("cuota/transferencia: no se pudo guardar el comprobante", errorSubida)
        return errorResponse("No pudimos guardar el comprobante. Probá de nuevo en unos minutos.", 502)
      }

      const nota = typeof body?.nota === "string" ? body.nota.trim().slice(0, 300) : ""
      const { data: pago, error: errorPago } = await admin
        .from("platform_payments")
        .insert({
          organization_id: organizationId,
          subscription_id: sub.id,
          metodo: "transferencia",
          meses: 1,
          amount: Number(sub.full_amount),
          status: "approved",
          debit_date: new Date().toISOString(),
          comprobante_path: ruta,
          revision: "pendiente",
          nota: nota || null,
          registrado_por: actor.email ?? null,
        })
        .select("id, periodo_hasta")
        .single()
      if (errorPago || !pago) {
        await admin.storage.from("comprobantes-cuota").remove([ruta]).catch(() => null)
        if (errorPago?.code === "23505") {
          return errorResponse("Ya tenés un comprobante en revisión. Cuando lo confirmemos vas a poder subir otro.", 409)
        }
        console.error("cuota/transferencia: no se pudo registrar el pago", errorPago)
        return errorResponse("No pudimos registrar el pago. Probá de nuevo en unos minutos.", 500)
      }

      const panel = (Deno.env.get("SUPERADMIN_URL") ?? "https://bg-gestion-panel-superadmin.vercel.app").replace(/\/$/, "")
      await avisarDueno(
        `Transferencia para confirmar: ${org?.name ?? organizationId}`,
        `<p><strong>${escapeHtml(org?.name ?? "-")}</strong> subió el comprobante de una transferencia por ${formatArs(Number(sub.full_amount))} ` +
          `(${escapeHtml(titulo)}, 1 mes). Lo mandó ${escapeHtml(actor.email ?? "-")}.</p>` +
          (nota ? `<p>Nota del cliente: ${escapeHtml(nota)}</p>` : "") +
          `<p>Ya se le tomó como pagado: la cuenta queda paga hasta el ${fechaCorta(pago.periodo_hasta)}.</p>` +
          `<p>El comprobante va adjunto. Fijate si la plata llegó y confirmalo en el panel ` +
          `(<a href="${panel}/organizations?transferencias=1">Transferencias para confirmar</a>). Si no llegó, tocá "No llegó" y se le descuenta el mes.</p>`,
        [{ filename: `comprobante-${(org?.name ?? "cliente").replace(/[^\w.-]+/g, "_")}.${archivo.extension}`, content: archivo.bytes, contentType: archivo.tipo }],
      )

      const { data: despues } = await admin.from("organizations").select("subscription_status").eq("id", organizationId).single()
      return jsonResponse({ ok: true, pagadoHasta: pago.periodo_hasta, estado: despues?.subscription_status ?? null })
    }

    if (accion === "pagar_mes") {
      if (tieneDebitoVigente(sub)) return errorResponse("Tenés el débito automático activado: la cuota se cobra sola", 409)
      if (!(Number(sub.full_amount) > 0)) return errorResponse("Tu plan no tiene una cuota cargada. Escribinos por WhatsApp.", 409)
      const url = await crearLinkMes(admin, sub, { titulo, volver: urlDeVuelta(body?.volver), email: actor.email ?? null })
      if (!url) return errorResponse("No pudimos conectar con Mercado Pago. Probá de nuevo en unos minutos.", 502)
      return jsonResponse({ ok: true, url })
    }

    if (accion === "activar_debito") {
      if (actor.role !== "owner") return errorResponse("Solo el dueño de la cuenta puede activar el débito automático", 403)
      if (tieneDebitoVigente(sub)) return errorResponse("El débito automático ya está activado", 409)
      if (!(Number(sub.full_amount) > 0)) return errorResponse("Tu plan no tiene una cuota cargada. Escribinos por WhatsApp.", 409)

      // Un débito anterior (cancelado, pausado o de un link que quizás se pagó y no se vinculó) se
      // revisa y se cancela antes de crear el nuevo: nunca puede haber dos cobrando a la vez.
      if (sub.mp_plan_id && !sub.mp_preapproval_id) {
        await sincronizarSuscripcion(admin, { organizationId }).catch(() => null)
        sub = (await cargar()) ?? sub
        if (tieneDebitoVigente(sub)) return errorResponse("El débito automático ya está activado", 409)
      }
      if (sub.mp_preapproval_id && sub.mp_status !== "cancelled") {
        const r = await mpFetch(`/preapproval/${encodeURIComponent(sub.mp_preapproval_id)}`, {
          method: "PUT",
          body: JSON.stringify({ status: "cancelled" }),
        })
        if (!r.ok) {
          const actual = await mpFetch(`/preapproval/${encodeURIComponent(sub.mp_preapproval_id)}`)
          if (actual.data?.status !== "cancelled") {
            console.error("cuota/activar_debito: no se pudo cancelar el débito anterior", sub.mp_preapproval_id, r.status, r.data)
            return errorResponse("No pudimos preparar el débito automático. Probá de nuevo en unos minutos.", 502)
          }
        }
      }

      const vence = sub.pagado_hasta ? Date.parse(sub.pagado_hasta) : 0
      const diasGratis = vence > Date.now() + MARGEN_INICIO_MS ? Math.ceil((vence - Date.now()) / DIA_MS) : 0
      const monto = Number(sub.full_amount)
      const planMP = await crearPlanMP({
        // Empieza con "BG Tienda"/"BG Gestión": así el webhook lo reconoce como de este proyecto.
        motivo: `${titulo} — ${org?.name ?? ""}`,
        monto,
        backUrl: urlDeVuelta(body?.volver),
        diasGratis,
      })
      if (!planMP) return errorResponse("No pudimos conectar con Mercado Pago. Probá de nuevo en unos minutos.", 502)
      if (sub.mp_plan_id) await cancelarPlanMP(sub.mp_plan_id)

      // cancelled_at queda puesto hasta que el nuevo débito se autorice (sincronizarSuscripcion lo
      // limpia): si no termina, la cuenta sigue con el pago manual como estaba.
      await admin
        .from("platform_subscriptions")
        .update({
          mp_plan_id: planMP.id,
          mp_preapproval_id: null,
          mp_status: "pending",
          current_amount: monto,
          cancelled_at: sub.cancelled_at ?? new Date().toISOString(),
          next_payment_date: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", sub.id)

      return jsonResponse({ ok: true, url: planMP.init_point, diasGratis })
    }

    return errorResponse("Acción no válida")
  } catch (err: any) {
    console.error("cuota error:", err)
    return errorResponse("No pudimos completar la operación. Probá de nuevo en unos minutos.", 500)
  }
})

type DatosTransferencia = { alias: string | null; cbu: string | null; titular: string | null; banco: string | null; cuit: string | null }

// Sin alias ni CBU cargados en el panel, la transferencia no se ofrece.
// deno-lint-ignore no-explicit-any
async function datosTransferencia(admin: any): Promise<DatosTransferencia | null> {
  const { data } = await admin.from("platform_datos_transferencia").select("alias, cbu, titular, banco, cuit").eq("id", true).maybeSingle()
  if (!data || (!data.alias?.trim() && !data.cbu?.trim())) return null
  return data as DatosTransferencia
}

// deno-lint-ignore no-explicit-any
async function transferenciaPendiente(admin: any, subId: string) {
  const { data } = await admin
    .from("platform_payments")
    .select("id, amount, debit_date")
    .eq("subscription_id", subId)
    .eq("revision", "pendiente")
    .maybeSingle()
  return data ?? null
}

// El archivo llega en base64 (sin el prefijo data:). El tipo se toma de los primeros bytes, no de lo
// que diga el navegador.
function leerComprobante(base64: unknown): { bytes: Uint8Array; tipo: string; extension: string } | null {
  if (typeof base64 !== "string" || !base64) return null
  if (base64.length > Math.ceil((COMPROBANTE_MAX_BYTES * 4) / 3) + 4) return null
  let bytes: Uint8Array
  try {
    const bin = atob(base64.replace(/^data:[^,]*,/, ""))
    bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  } catch {
    return null
  }
  if (bytes.length < 16 || bytes.length > COMPROBANTE_MAX_BYTES) return null
  const b = bytes
  const ascii = (desde: number, hasta: number) => String.fromCharCode(...b.slice(desde, hasta))
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { bytes, tipo: "image/jpeg", extension: "jpg" }
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return { bytes, tipo: "image/png", extension: "png" }
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { bytes, tipo: "image/webp", extension: "webp" }
  if (ascii(0, 5) === "%PDF-") return { bytes, tipo: "application/pdf", extension: "pdf" }
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|mif1|msf1|heif)$/.test(ascii(8, 12))) return { bytes, tipo: "image/heic", extension: "heic" }
  return null
}

function jsonResponse(data: object, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } })
}

function errorResponse(message: string, status = 400) {
  return new Response(JSON.stringify({ ok: false, error: message }), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } })
}
