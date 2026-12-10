import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import {
  hoyAR, sumarDias, numeroPresupuesto,
  type ItemPresupuesto, type Presupuesto,
} from '@/lib/presupuestos'
import { cargarImagen } from '@/lib/facturaPdf'
import { crearPresupuestoPdf, nombreArchivoPresupuesto, type EmisorPresupuesto } from '@/lib/presupuestoPdf'
import { useAuthStore } from './auth'
import { useFiscalStore } from './fiscal'
import { usePOSStore, cartItemUnitPrice, type PriceMode } from './pos'
import type { Product } from './products'

export interface NuevoPresupuesto {
  clienteNombre: string
  clienteTelefono?: string
  clienteEmail?: string
  clienteDocNro?: string
  diasValidez: number
  observaciones?: string
}

/** Filtro de la lista. Vigentes = abiertos sin vencer; vencidos = abiertos con fecha pasada. */
export type FiltroEstado = '' | 'vigente' | 'vencido' | 'vendido' | 'anulado'

export interface FiltrosPresupuestos {
  texto: string
  estado: FiltroEstado
  desde: string
  hasta: string
  pagina: number
}

export const PRESUPUESTOS_POR_PAGINA = 20

/** Resultado de cargar un presupuesto en el carrito: lo que no se pudo cargar tal cual */
export interface AvisoCarga {
  descripcion: string
  motivo: string
}

const redondear = (n: number) => Math.round(n * 100) / 100

// Datos del negocio para el PDF: los fiscales si la facturación está activa; si no, el nombre de
// la organización. Domicilio y teléfono, los de la sucursal del presupuesto.
async function emisorDe(p: Presupuesto): Promise<EmisorPresupuesto> {
  const { organization, branches } = useAuthStore.getState()
  const fiscalStore = useFiscalStore.getState()
  if (!fiscalStore.config) {
    try { await fiscalStore.fetchConfig() } catch { /* sin datos fiscales sale igual */ }
  }
  const cfg = useFiscalStore.getState().config
  const fiscal = cfg?.fiscal_enabled ? cfg : null
  const sucursal = branches.find(b => b.id === p.branch_id)
  return {
    nombre: organization?.name || 'Mi Negocio',
    razonSocial: fiscal?.razon_social,
    cuit: fiscal?.cuit,
    condicionIva: fiscal?.condicion_iva,
    domicilio: sucursal?.address || fiscal?.domicilio_comercial,
    telefono: sucursal?.phone,
    sucursal: branches.length > 1 ? sucursal?.name : null,
    logo: organization?.logo_url ? await cargarImagen(organization.logo_url) : null,
  }
}

export async function descargarPresupuestoPdf(p: Presupuesto) {
  const emisor = await emisorDe(p)
  const doc = crearPresupuestoPdf(emisor, p)
  doc.save(nombreArchivoPresupuesto(p, emisor.nombre))
}

/** El PDF como archivo, para compartirlo desde el celular (WhatsApp, mail) */
export async function archivoPresupuestoPdf(p: Presupuesto): Promise<File> {
  const emisor = await emisorDe(p)
  const blob = crearPresupuestoPdf(emisor, p).output('blob')
  return new File([blob], nombreArchivoPresupuesto(p, emisor.nombre), { type: 'application/pdf' })
}

interface PresupuestosState {
  presupuestos: Presupuesto[]
  total: number
  isLoading: boolean
  error: string | null

  buscar: (filtros: FiltrosPresupuestos) => Promise<void>
  /** Guarda el carrito del Punto de Venta como presupuesto */
  crearDesdeCarrito: (nuevo: NuevoPresupuesto) => Promise<Presupuesto>
  anular: (id: string) => Promise<void>
  /** Carga el presupuesto en el carrito con sus precios. Devuelve lo que no entró igual. */
  pasarAVenta: (p: Presupuesto) => Promise<AvisoCarga[]>
  /** Carga los productos en el carrito con los precios de hoy (para rehacer uno vencido) */
  renovar: (p: Presupuesto) => Promise<AvisoCarga[]>
}

export const usePresupuestosStore = create<PresupuestosState>((set) => ({
  presupuestos: [],
  total: 0,
  isLoading: false,
  error: null,

  buscar: async (filtros) => {
    set({ isLoading: true, error: null })
    try {
      const desde = (filtros.pagina - 1) * PRESUPUESTOS_POR_PAGINA
      const hoy = hoyAR()
      let query = supabase
        .from('presupuestos')
        .select('*', { count: 'exact' })
        .order('fecha', { ascending: false })
        .order('numero', { ascending: false })
        .range(desde, desde + PRESUPUESTOS_POR_PAGINA - 1)

      if (filtros.estado === 'vigente') query = query.eq('estado', 'abierto').gte('valido_hasta', hoy)
      else if (filtros.estado === 'vencido') query = query.eq('estado', 'abierto').lt('valido_hasta', hoy)
      else if (filtros.estado) query = query.eq('estado', filtros.estado)
      if (filtros.desde) query = query.gte('fecha', filtros.desde)
      if (filtros.hasta) query = query.lte('fecha', filtros.hasta)
      const texto = filtros.texto.trim().replace(/[,()%*]/g, ' ').trim()
      if (texto) {
        const numero = Number(texto.replace(/^p-?/i, '').replace(/\D/g, ''))
        const soloNumero = /^p?-?\s*\d+$/i.test(texto)
        query = query.or([
          `cliente_nombre.ilike.%${texto}%`,
          `cliente_telefono.ilike.%${texto}%`,
          ...(soloNumero && numero ? [`numero.eq.${numero}`] : []),
        ].join(','))
      }

      const { data, error, count } = await query
      if (error) throw error
      set({ presupuestos: (data || []) as Presupuesto[], total: count ?? 0, isLoading: false })
    } catch (err: any) {
      set({ error: err.message, isLoading: false })
    }
  },

  crearDesdeCarrito: async (nuevo) => {
    const { organization } = useAuthStore.getState()
    if (!organization) throw new Error('No hay una organización activa')
    const pos = usePOSStore.getState()
    if (pos.items.length === 0) throw new Error('El carrito está vacío')
    if (!nuevo.clienteNombre.trim()) throw new Error('Poné el nombre del cliente')

    const mode = pos.priceMode
    const items: ItemPresupuesto[] = pos.items.map(item => {
      const precio = redondear(cartItemUnitPrice(item, mode))
      return {
        product_branch_id: item.product.id,
        codigo: item.product.barcode || item.product.product?.barcode || '',
        descripcion: item.product.product?.name || 'Producto',
        cantidad: item.quantity,
        precio,
        subtotal: redondear(precio * item.quantity),
      }
    })
    const fecha = hoyAR()
    const doc = nuevo.clienteDocNro?.replace(/\D/g, '') || ''

    const { data, error } = await supabase
      .from('presupuestos')
      .insert({
        organization_id: organization.id,
        branch_id: pos.items[0].product.branch_id,
        fecha,
        valido_hasta: sumarDias(fecha, nuevo.diasValidez),
        cliente_nombre: nuevo.clienteNombre.trim(),
        cliente_telefono: nuevo.clienteTelefono?.trim() || null,
        cliente_email: nuevo.clienteEmail?.trim() || null,
        cliente_doc_tipo: doc ? (doc.length === 11 ? 80 : 96) : null,
        cliente_doc_nro: doc || null,
        observaciones: nuevo.observaciones?.trim() || null,
        price_mode: mode,
        items,
        subtotal: redondear(pos.getSubtotal()),
        descuento: redondear(pos.getDiscountAmount()),
        total: redondear(pos.getTotal()),
      })
      .select('*')
      .single()
    if (error) throw error
    return data as Presupuesto
  },

  anular: async (id) => {
    const { error } = await supabase.from('presupuestos').update({ estado: 'anulado' }).eq('id', id)
    if (error) throw error
    set(state => ({
      presupuestos: state.presupuestos.map(p => (p.id === id ? { ...p, estado: 'anulado' } : p)),
    }))
  },

  pasarAVenta: (p) => cargarEnCarrito(p, true),
  renovar: (p) => cargarEnCarrito(p, false),
}))

// Trae los productos del presupuesto tal como están hoy en la sucursal y arma el carrito.
// Con conPrecios, cada producto va al precio cotizado; si no, al de la lista de hoy.
async function cargarEnCarrito(p: Presupuesto, conPrecios: boolean): Promise<AvisoCarga[]> {
  const { user, branches, selectedBranch, selectBranch } = useAuthStore.getState()
  if (!user) throw new Error('Usuario no autenticado')

  // Los precios y el stock son de la sucursal del presupuesto
  if (p.branch_id && selectedBranch?.id !== p.branch_id) {
    const puede = (user.role === 'owner' || user.role === 'admin') && branches.some(b => b.id === p.branch_id)
    if (!puede) throw new Error('Este presupuesto es de otra sucursal: pedile a un encargado que lo pase a venta desde ahí.')
    selectBranch(p.branch_id)
  }

  const ids = p.items.map(i => i.product_branch_id)
  const { data, error } = await supabase
    .from('products_branch')
    .select('*, product:products(*, category:categories(id, name, color)), branch:branches(id, name)')
    .in('id', ids)
  if (error) throw error
  const productos = new Map<string, Product>(
    (data || []).map((d: any) => [d.id, { ...d, category: d.product?.category || null } as Product]),
  )

  const avisos: AvisoCarga[] = []
  const items: { product: Product; quantity: number; unitPrice: number }[] = []
  for (const item of p.items) {
    const product = productos.get(item.product_branch_id)
    if (!product || !product.is_active) {
      avisos.push({ descripcion: item.descripcion, motivo: 'ya no está en la lista de productos' })
      continue
    }
    const stock = Number(product.stock_quantity) || 0
    if (stock <= 0) {
      avisos.push({ descripcion: item.descripcion, motivo: `sin stock (pedía ${item.cantidad})` })
      continue
    }
    const cantidad = Math.min(item.cantidad, stock)
    if (cantidad < item.cantidad) {
      avisos.push({ descripcion: item.descripcion, motivo: `solo hay ${stock} de ${item.cantidad}: se cargaron ${cantidad}` })
    }
    items.push({ product, quantity: cantidad, unitPrice: item.precio })
  }

  const subtotalCargado = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0)
  // El descuento se mantiene en proporción a lo que efectivamente se carga
  const proporcion = p.subtotal > 0 ? subtotalCargado / p.subtotal : 0
  usePOSStore.getState().loadPresupuesto(
    conPrecios ? { id: p.id, numero: p.numero, cliente: p.cliente_nombre } : null,
    conPrecios ? items : items.map(({ product, quantity }) => ({ product, quantity })),
    conPrecios ? (p.price_mode as PriceMode) : usePOSStore.getState().priceMode,
    conPrecios ? redondear(p.descuento * proporcion) : 0,
  )
  return avisos
}

export { numeroPresupuesto }
