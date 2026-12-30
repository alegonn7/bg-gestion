import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/store/auth'

/**
 * Cambia algunas claves de organizations.metadata sin pisar las demás. Relee lo guardado antes de
 * mezclar: la copia en memoria puede estar vieja (el panel superadmin u otro dispositivo pudo
 * cambiar otra clave mientras tanto). Devuelve el error, o null si se guardó.
 * Los guardados van en fila (la cotización manual se guarda en cada tecla): así no se cruzan y
 * siempre queda el último.
 */
let fila: Promise<unknown> = Promise.resolve()

export function mezclarMetadataOrg(cambios: Record<string, unknown>): Promise<string | null> {
  const p = fila.then(() => guardar(cambios), () => guardar(cambios))
  fila = p
  return p
}

async function guardar(cambios: Record<string, unknown>): Promise<string | null> {
  const org = useAuthStore.getState().organization
  if (!org) return 'No hay empresa cargada'
  const { data: actual, error: errLeer } = await supabase.from('organizations').select('metadata').eq('id', org.id).single()
  if (errLeer) return errLeer.message
  const meta = { ...((actual?.metadata as Record<string, unknown> | null) ?? {}), ...cambios }
  const { data, error } = await supabase.from('organizations').update({ metadata: meta }).eq('id', org.id).select('id')
  if (error) return error.message
  if (!data?.length) return 'No se pudo guardar (sin permiso)'
  useAuthStore.setState(s => ({ organization: s.organization ? { ...s.organization, metadata: meta } : null }))
  return null
}
