// Presupuesto: cotización para un cliente. No descuenta stock ni entra en la caja; cuando el
// cliente confirma se pasa a venta y queda vinculado a esa venta.

import type { PriceMode } from '@/store/pos'

export interface ItemPresupuesto {
  product_branch_id: string
  codigo: string
  descripcion: string
  cantidad: number
  precio: number       // precio unitario cotizado, en la moneda del presupuesto
  subtotal: number
}

export interface Presupuesto {
  id: string
  organization_id: string
  branch_id: string | null
  numero: number
  fecha: string          // YYYY-MM-DD
  valido_hasta: string   // YYYY-MM-DD
  cliente_nombre: string
  cliente_telefono: string | null
  cliente_email: string | null
  cliente_doc_tipo: number | null
  cliente_doc_nro: string | null
  observaciones: string | null
  price_mode: PriceMode
  items: ItemPresupuesto[]
  subtotal: number
  descuento: number
  total: number
  estado: 'abierto' | 'vendido' | 'anulado'
  sale_id: string | null
  vendido_en: string | null
  created_by_name: string | null
  anulado_por_nombre: string | null
  anulado_en: string | null
  created_at: string
}

/** Lo que ve la persona: "vencido" y "por vencer" salen de la fecha, no se guardan */
export type EstadoVisible = 'vigente' | 'por_vencer' | 'vencido' | 'vendido' | 'anulado'

export const ESTADOS_VISIBLES: Record<EstadoVisible, { label: string; clase: string }> = {
  vigente: { label: 'Vigente', clase: 'bg-green-100 text-green-700' },
  por_vencer: { label: 'Por vencer', clase: 'bg-amber-100 text-amber-700' },
  vencido: { label: 'Vencido', clase: 'bg-gray-100 text-gray-600' },
  vendido: { label: 'Vendido', clase: 'bg-blue-100 text-blue-700' },
  anulado: { label: 'Anulado', clase: 'bg-red-100 text-red-700' },
}

export const DIAS_VALIDEZ = [3, 7, 10, 15, 30]
export const DIAS_VALIDEZ_DEFAULT = 10

/** Hoy en Argentina, YYYY-MM-DD */
export const hoyAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date())

export function sumarDias(fecha: string, dias: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const f = new Date(Date.UTC(a, m - 1, d + dias))
  return f.toISOString().slice(0, 10)
}

export const fechaCorta = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

export function estadoVisible(p: Pick<Presupuesto, 'estado' | 'valido_hasta'>, hoy = hoyAR()): EstadoVisible {
  if (p.estado === 'vendido') return 'vendido'
  if (p.estado === 'anulado') return 'anulado'
  if (p.valido_hasta < hoy) return 'vencido'
  if (p.valido_hasta <= sumarDias(hoy, 1)) return 'por_vencer'
  return 'vigente'
}

/** Etiqueta de "por vencer": vence hoy o mañana */
export function etiquetaEstado(p: Pick<Presupuesto, 'estado' | 'valido_hasta'>, hoy = hoyAR()): string {
  const e = estadoVisible(p, hoy)
  if (e === 'por_vencer') return p.valido_hasta === hoy ? 'Vence hoy' : 'Vence mañana'
  return ESTADOS_VISIBLES[e].label
}

export const numeroPresupuesto = (numero: number) => `P-${String(numero).padStart(8, '0')}`

export function formatoMonto(n: number, mode: PriceMode): string {
  if (mode === 'usd') return `US$ ${new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`
  return new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(n)
}

/**
 * Número para wa.me: solo dígitos con código de país. Para Argentina se arma 549 + área + número
 * (se sacan el 0 del área y el 15 del celular). Si ya viene con +54 se respeta.
 */
export function telefonoWhatsApp(telefono: string | null | undefined): string | null {
  if (!telefono) return null
  const crudo = telefono.trim()
  let d = crudo.replace(/\D/g, '')
  if (!d) return null
  if (crudo.startsWith('+') || d.startsWith('54')) {
    if (d.startsWith('54') && !d.startsWith('549') && d.length === 12) d = '549' + d.slice(2)
    return d.length >= 11 ? d : null
  }
  if (d.startsWith('0')) d = d.slice(1)
  // 15 del celular después del código de área (2 a 4 dígitos): 11 15 5555-1234 → 11 5555-1234
  const conQuince = d.match(/^(\d{2,4})15(\d{6,8})$/)
  if (conQuince && conQuince[1].length + conQuince[2].length === 10) d = conQuince[1] + conQuince[2]
  if (d.length !== 10) return null
  return '549' + d
}

/** Mensaje pre armado para mandar el presupuesto por WhatsApp o por mail */
export function mensajePresupuesto(p: Presupuesto, negocio: string): string {
  const lineas = p.items.map(i => `• ${i.cantidad} × ${i.descripcion}: ${formatoMonto(i.subtotal, p.price_mode)}`)
  return [
    `Hola ${p.cliente_nombre.split(' ')[0]}! Te paso el presupuesto ${numeroPresupuesto(p.numero)} de ${negocio}:`,
    '',
    ...lineas,
    ...(p.descuento > 0 ? ['', `Descuento: −${formatoMonto(p.descuento, p.price_mode)}`] : []),
    '',
    `*Total: ${formatoMonto(p.total, p.price_mode)}*`,
    `Válido hasta el ${fechaCorta(p.valido_hasta)}.`,
    ...(p.observaciones ? ['', p.observaciones] : []),
    '',
    'Cualquier consulta, avisame. ¡Gracias!',
  ].join('\n')
}

export function enlaceWhatsApp(p: Presupuesto, negocio: string): string | null {
  const tel = telefonoWhatsApp(p.cliente_telefono)
  if (!tel) return null
  return `https://wa.me/${tel}?text=${encodeURIComponent(mensajePresupuesto(p, negocio))}`
}

export function enlaceEmail(p: Presupuesto, negocio: string): string | null {
  if (!p.cliente_email) return null
  const asunto = `Presupuesto ${numeroPresupuesto(p.numero)} - ${negocio}`
  const cuerpo = mensajePresupuesto(p, negocio).replace(/\*/g, '') + '\n\n(Te adjunto el PDF.)'
  return `mailto:${encodeURIComponent(p.cliente_email)}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`
}

/** Abre WhatsApp o el mail: en la app de escritorio, con el navegador del sistema */
export async function abrirEnlaceExterno(url: string) {
  if (window.electron?.abrirEnlace) {
    const r = await window.electron.abrirEnlace(url)
    if (r.success) return
  }
  if (url.startsWith('mailto:')) window.location.href = url
  else window.open(url, '_blank', 'noopener')
}
