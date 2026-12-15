// A quién le llegan los avisos de pedidos de BG Tienda ("Nuevo pedido", "pagado sin stock").
// Si la tienda eligió un mail en Configuración (organizations.order_notification_email), va solo
// a ese. Si no, a los mails de inicio de sesión de cada dueño/admin, como siempre.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2"

export async function orderNotificationEmails(adminSupabase: SupabaseClient, organizationId: string): Promise<string[]> {
  const { data: org } = await adminSupabase
    .from("organizations")
    .select("order_notification_email")
    .eq("id", organizationId)
    .maybeSingle()
  const elegido = String(org?.order_notification_email ?? "").trim()
  if (elegido) return [elegido]

  const { data: staff } = await adminSupabase
    .from("users")
    .select("auth_id")
    .eq("organization_id", organizationId)
    .in("role", ["owner", "admin"])

  const emails: string[] = []
  for (const row of (staff ?? []) as { auth_id: string }[]) {
    const { data: authUser } = await adminSupabase.auth.admin.getUserById(row.auth_id)
    const email = authUser?.user?.email
    if (email && !emails.includes(email)) emails.push(email)
  }
  return emails
}
