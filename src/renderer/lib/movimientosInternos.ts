import { supabase } from '@/lib/supabase'

/**
 * Movimientos internos de dinero: pasar plata de un lugar a otro del mismo negocio (de la caja a
 * la caja fuerte, depositar en el banco, llevar efectivo a la caja de otra sucursal...).
 *
 * No son ventas ni gastos: el negocio tiene la misma plata, solo cambió de lugar. Se guardan en
 * extra_movements como DOS filas con la categoría 'movimiento_interno': una salida ('gasto') del
 * lugar de origen y una entrada ('ingreso') en el destino. Así:
 *  - el arqueo de la caja descuenta (o suma) el efectivo que salió (o entró) de verdad,
 *  - los saldos de cuentas de Contabilidad quedan bien en los dos lugares,
 *  - el Estado de Resultados las ignora (ver NO_RESULTADO en store/accounting).
 * Las dos filas comparten un identificador en source_description ('mi:<uuid>') para mostrarlas
 * como un solo movimiento.
 */
export const CATEGORIA_INTERNA = 'movimiento_interno'
const PREFIJO = 'mi:'

export type LugarDinero =
  | { tipo: 'caja'; registerId: string; nombre: string }
  | { tipo: 'caja_fuerte'; nombre: string }
  | { tipo: 'banco'; accountId: string | null; nombre: string }

export function claveLugar(l: LugarDinero): string {
  if (l.tipo === 'caja') return `caja:${l.registerId}`
  if (l.tipo === 'banco') return `banco:${l.accountId || 'generica'}`
  return 'caja_fuerte'
}

export function esMovimientoInterno(m: { category?: string | null }): boolean {
  return m.category === CATEGORIA_INTERNA
}

export function grupoInterno(m: { source_description?: string | null }): string | null {
  const s = m.source_description || ''
  return s.startsWith(PREFIJO) ? s.slice(PREFIJO.length) : null
}

function fila(l: LugarDinero) {
  if (l.tipo === 'caja') return { cash_register_id: l.registerId, source: 'cash', transfer_account_id: null }
  if (l.tipo === 'banco') return { cash_register_id: null, source: 'bank', transfer_account_id: l.accountId }
  return { cash_register_id: null, source: 'personal', transfer_account_id: null }
}

export async function registrarMovimientoInterno(params: {
  organizationId: string
  userId: string
  userName?: string | null
  desde: LugarDinero
  hacia: LugarDinero
  monto: number
  detalle?: string
}) {
  const { organizationId, userId, userName, desde, hacia, monto, detalle } = params
  if (!(monto > 0)) throw new Error('Ingresá un monto mayor a cero')
  if (claveLugar(desde) === claveLugar(hacia)) throw new Error('El origen y el destino tienen que ser distintos')

  const grupo = crypto.randomUUID()
  const base = {
    organization_id: organizationId,
    amount: monto,
    category: CATEGORIA_INTERNA,
    source_description: PREFIJO + grupo,
    created_by: userId,
    created_by_name: userName || null,
  }
  const texto = `${desde.nombre} → ${hacia.nombre}${detalle?.trim() ? ` · ${detalle.trim()}` : ''}`
  const { error } = await supabase.from('extra_movements').insert([
    { ...base, ...fila(desde), type: 'gasto', description: `Movimiento interno: ${texto}` },
    { ...base, ...fila(hacia), type: 'ingreso', description: `Movimiento interno: ${texto}` },
  ])
  if (error) throw new Error(error.message)
}

/** Cajas abiertas de otras sucursales de la empresa (para llevarles o traerles efectivo). */
export async function cajasAbiertasDeOtrasSucursales(organizationId: string, excluirBranchId?: string | null) {
  const { data: branches } = await supabase
    .from('branches')
    .select('id, name')
    .eq('organization_id', organizationId)
  const otras = (branches || []).filter((b: any) => b.id !== excluirBranchId)
  if (otras.length === 0) return [] as { registerId: string; branchName: string }[]
  const { data: regs } = await supabase
    .from('cash_registers')
    .select('id, branch_id')
    .in('branch_id', otras.map((b: any) => b.id))
    .eq('status', 'open')
  return (regs || []).map((r: any) => ({
    registerId: r.id as string,
    branchName: (otras.find((b: any) => b.id === r.branch_id) as any)?.name || 'Otra sucursal',
  }))
}
