// "Vender al costo": opción especial por empresa. Sirve para cuando alguien se lleva productos y le
// paga a la empresa solo el costo (la ganancia queda en cero). No es para todos los clientes:
//  - El superadmin la habilita por empresa desde el panel (metadata.venta_al_costo_habilitada).
//  - Recién ahí la empresa ve el botón en Configuración y la prende o apaga (metadata.venta_al_costo).
//  - Prendida, el dueño o un admin ve en el Punto de venta el interruptor "Vender al costo".
import type { Organization } from '@/lib/supabase'
import { mezclarMetadataOrg } from '@/lib/orgMetadata'

type Meta = Record<string, unknown> | null | undefined

export function ventaAlCostoHabilitada(org: Organization | null | undefined): boolean {
  return !!(org?.metadata as Meta)?.venta_al_costo_habilitada
}

export function ventaAlCostoActiva(org: Organization | null | undefined): boolean {
  return ventaAlCostoHabilitada(org) && !!(org?.metadata as Meta)?.venta_al_costo
}

/** Prende o apaga la opción en Configuración (sin pisar el resto de metadata) */
export function guardarVentaAlCosto(activa: boolean): Promise<string | null> {
  return mezclarMetadataOrg({ venta_al_costo: activa })
}

/** Una venta hecha al costo: todos sus productos se cobraron exactamente a su costo y sin descuento. */
export function esVentaAlCosto(sale: { discount?: number | null; items: { price: number; cost: number }[] }): boolean {
  if (!sale.items.length || (sale.discount ?? 0) > 0) return false
  return sale.items.every(i => Math.abs(Number(i.price) - Number(i.cost)) < 0.005) && sale.items.some(i => Number(i.cost) > 0)
}
