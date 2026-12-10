import * as ExcelJS from 'exceljs'
import type { Product } from '@/store/products'

// ============================================================
// ACTUALIZAR PRECIOS DESDE EXCEL
// Lee el mismo .xlsx que genera "Exportar Excel" (una hoja por categoría)
// o cualquier planilla con las columnas "Código de barras" y "Precio venta".
// Solo cambia precios de productos que ya existen: nunca crea productos
// ni toca el stock.
// ============================================================

export type PriceField = 'price_sale' | 'price_cost' | 'price_sale_usd' | 'price_cost_usd'

export const PRICE_FIELD_LABELS: Record<PriceField, string> = {
  price_sale: 'Precio venta',
  price_cost: 'Precio costo',
  price_sale_usd: 'Venta USD',
  price_cost_usd: 'Costo USD',
}

/** Encabezados aceptados para cada columna (se comparan sin tildes, mayúsculas ni espacios extra) */
type OrigKey = `orig_${PriceField}`
type ColKey = 'barcode' | 'name' | PriceField | OrigKey
const origKey = (f: PriceField) => `orig_${f}` as OrigKey

const HEADER_ALIASES: Record<ColKey, string[]> = {
  barcode: ['codigo de barras', 'codigo_barras', 'codigo', 'barcode', 'ean'],
  name: ['producto', 'nombre'],
  price_sale: ['precio venta', 'precio_venta', 'precio de venta'],
  price_cost: ['precio costo', 'precio_costo', 'precio de costo'],
  price_sale_usd: ['venta usd', 'precio_venta_usd', 'precio venta usd'],
  price_cost_usd: ['costo usd', 'precio_costo_usd', 'precio costo usd'],
  // Columnas ocultas que agrega "Exportar Excel" con el precio al momento de exportar
  orig_price_sale: ['bg:price_sale'],
  orig_price_cost: ['bg:price_cost'],
  orig_price_sale_usd: ['bg:price_sale_usd'],
  orig_price_cost_usd: ['bg:price_cost_usd'],
}

export interface PriceChange {
  field: PriceField
  before: number | null
  after: number
}

export interface PriceUpdateItem {
  /** Filas de products_branch que se actualizan (más de una si se ven varias sucursales) */
  targets: Product[]
  name: string
  barcode: string
  sheet: string
  row: number
  changes: PriceChange[]
}

export interface PriceIssue {
  sheet: string
  row: number
  name: string
  barcode: string
  reason: string
}

export interface PriceImportPlan {
  /** Productos con al menos un precio distinto al actual */
  updates: PriceUpdateItem[]
  /**
   * Precios que se cambiaron en la app DESPUÉS de exportar este Excel (Excel viejo).
   * No se aplican salvo que el usuario lo pida.
   */
  stale: PriceUpdateItem[]
  /** Productos encontrados cuyo precio ya es el mismo (o que no se editaron en el Excel) */
  unchanged: number
  /** Códigos que no existen en la lista de productos (no se crean) */
  notFound: PriceIssue[]
  /** Filas con datos que no se pueden usar */
  invalid: PriceIssue[]
  /** Columnas de precio que trae el archivo */
  columnsFound: PriceField[]
  sheetsRead: number
  /** Cuándo se exportó el archivo (solo si lo generó BG Gestión) */
  exportedAt: Date | null
  /** El archivo trae los precios originales, así que se puede saber qué celdas se editaron */
  hasOriginals: boolean
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Valor "plano" de una celda: resuelve fórmulas, texto enriquecido e hipervínculos */
function plainValue(cell: ExcelJS.Cell): unknown {
  const v = cell.value as any
  if (v == null) return null
  if (typeof v === 'object') {
    if (v instanceof Date) return v
    if ('result' in v) return v.result ?? null
    if ('richText' in v) return (v.richText as { text: string }[]).map(t => t.text).join('')
    if ('text' in v) return v.text
    return null
  }
  return v
}

function cellText(cell: ExcelJS.Cell): string {
  const v = plainValue(cell)
  if (v == null) return ''
  if (typeof v === 'number') {
    // Códigos largos que Excel guardó como número: sin decimales ni notación científica
    return Number.isInteger(v) ? BigInt(Math.round(v)).toString() : String(v)
  }
  return String(v).trim()
}

/**
 * Convierte un precio escrito a mano a número. Acepta "1234.5", "1.234,50", "$ 1.234",
 * "US$ 12,5". Devuelve null si la celda está vacía y NaN si no se entiende.
 */
export function parsePrice(raw: unknown): number | null {
  if (raw == null) return null
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN
  let s = String(raw).replace(/US\$|U\$S|U\$D|\$|ARS|USD/gi, '').replace(/\s/g, '')
  if (s === '' || s === '-') return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma !== -1 && lastDot !== -1) {
    // El separador que aparece último es el decimal
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
    else s = s.replace(/,/g, '')
  } else if (lastComma !== -1) {
    // Solo comas: "1,5" es decimal; "1,234,567" son miles
    s = /^\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
  } else if (lastDot !== -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    // "1.234" o "12.500": puntos de miles (en Argentina es lo habitual)
    s = s.replace(/\./g, '')
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN
  return parseFloat(s)
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

interface SheetLayout {
  headerRow: number
  cols: Partial<Record<ColKey, number>>
}

/** Busca la fila de encabezados en las primeras filas de la hoja */
function findLayout(sheet: ExcelJS.Worksheet): SheetLayout | null {
  const maxRow = Math.min(sheet.rowCount, 15)
  for (let r = 1; r <= maxRow; r++) {
    const row = sheet.getRow(r)
    const cols: SheetLayout['cols'] = {}
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const h = normalize(cellText(cell))
      for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.includes(h) && cols[key as keyof SheetLayout['cols']] == null) {
          cols[key as keyof SheetLayout['cols']] = colNumber
        }
      }
    })
    const hasPrice = (Object.keys(PRICE_FIELD_LABELS) as PriceField[]).some(f => cols[f] != null)
    if (cols.barcode != null && hasPrice) return { headerRow: r, cols }
  }
  return null
}

export async function readPriceFile(file: File): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())
  return workbook
}

/**
 * Compara el archivo con los productos cargados y arma la lista de cambios.
 * No escribe nada: eso lo hace applyPricePlan después de que el usuario confirma.
 */
export function buildPricePlan(
  workbook: ExcelJS.Workbook,
  products: Product[],
  fields: Set<PriceField>
): PriceImportPlan {
  const byBarcode = new Map<string, Product[]>()
  for (const p of products) {
    const code = p.barcode?.trim()
    if (!code) continue
    const list = byBarcode.get(code) || []
    list.push(p)
    byBarcode.set(code, list)
  }
  // Si Excel convirtió el código en número, se pierden los ceros de adelante: buscar también sin ellos
  const byStripped = new Map<string, string | null>()
  for (const code of byBarcode.keys()) {
    if (!/^0+\d/.test(code)) continue
    const key = code.replace(/^0+/, '')
    byStripped.set(key, byStripped.has(key) ? null : code) // null = ambiguo
  }
  const findTargets = (code: string): Product[] | undefined => {
    const direct = byBarcode.get(code)
    if (direct) return direct
    const original = /^\d+$/.test(code) ? byStripped.get(code.replace(/^0+/, '')) : null
    return original ? byBarcode.get(original) : undefined
  }

  const plan: PriceImportPlan = {
    updates: [], stale: [], unchanged: 0, notFound: [], invalid: [], columnsFound: [], sheetsRead: 0,
    exportedAt: null, hasOriginals: false,
  }
  const columnsFound = new Set<PriceField>()
  // Primera aparición de cada código, para detectar el mismo código con precios distintos
  const seen = new Map<string, { item: PriceUpdateItem | null; values: string; sheet: string; row: number }>()

  workbook.eachSheet(sheet => {
    const layout = findLayout(sheet)
    if (!layout) return // hoja "Resumen" u otras sin las columnas necesarias
    plan.sheetsRead++
    ;(Object.keys(PRICE_FIELD_LABELS) as PriceField[]).forEach(f => {
      if (layout.cols[f] != null) columnsFound.add(f)
      if (layout.cols[origKey(f)] != null) plan.hasOriginals = true
    })

    for (let r = layout.headerRow + 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r)
      const barcode = cellText(row.getCell(layout.cols.barcode!))
      const name = layout.cols.name != null ? cellText(row.getCell(layout.cols.name)) : ''
      const base = { sheet: sheet.name, row: r, name: name || '(sin nombre)', barcode }

      // Leer los precios elegidos
      const newValues: Partial<Record<PriceField, number>> = {}
      let badField: PriceField | null = null
      for (const f of fields) {
        const col = layout.cols[f]
        if (col == null) continue
        const value = parsePrice(plainValue(row.getCell(col)))
        if (value == null) continue // celda vacía: ese precio no se toca
        if (Number.isNaN(value) || value < 0) { badField = f; break }
        newValues[f] = round2(value)
      }

      const rowIsEmpty = !barcode && !name && Object.keys(newValues).length === 0 && !badField
      if (rowIsEmpty) continue

      if (!barcode) {
        plan.invalid.push({ ...base, reason: 'Sin código de barras: no se puede saber qué producto es' })
        continue
      }
      if (badField) {
        plan.invalid.push({ ...base, reason: `${PRICE_FIELD_LABELS[badField]} no es un número válido` })
        continue
      }

      const targets = findTargets(barcode)
      if (!targets) {
        plan.notFound.push({ ...base, reason: 'No existe un producto con ese código (no se crea)' })
        continue
      }

      const valuesKey = JSON.stringify(newValues)
      const previous = seen.get(barcode)
      if (previous) {
        if (previous.values !== valuesKey) {
          plan.invalid.push({
            ...base,
            reason: `El código aparece repetido con otro precio (hoja ${previous.sheet}, fila ${previous.row}); se usa el primero`,
          })
        }
        continue
      }

      const changes: PriceChange[] = []
      const staleChanges: PriceChange[] = []
      for (const f of Object.keys(newValues) as PriceField[]) {
        const after = newValues[f]!
        const current = (t: Product) => (t[f] == null ? null : round2(t[f] as number))

        // Si el archivo trae el precio original, solo cuentan las celdas que se editaron
        const origCol = layout.cols[origKey(f)]
        if (origCol != null) {
          const raw = parsePrice(plainValue(row.getCell(origCol)))
          const original = raw == null || Number.isNaN(raw) ? null : round2(raw)
          if (after === original) continue // no se tocó en el Excel: queda el precio actual de la app
          if (targets.some(t => current(t) !== original)) {
            // Se editó en el Excel, pero también cambió en la app después de exportar
            if (targets.some(t => current(t) !== after)) {
              staleChanges.push({ field: f, before: (targets[0][f] as number | null) ?? null, after })
            }
            continue
          }
        }

        // Si alguna sucursal tiene otro precio, hay cambio
        if (targets.some(t => current(t) !== after)) {
          changes.push({ field: f, before: (targets[0][f] as number | null) ?? null, after })
        }
      }

      const productName = targets[0].product?.name || name || barcode
      const item: PriceUpdateItem | null = changes.length
        ? { targets, name: productName, barcode, sheet: sheet.name, row: r, changes }
        : null
      seen.set(barcode, { item, values: valuesKey, sheet: sheet.name, row: r })
      if (item) plan.updates.push(item)
      if (staleChanges.length) {
        plan.stale.push({ targets, name: productName, barcode, sheet: sheet.name, row: r, changes: staleChanges })
      }
      if (!item && !staleChanges.length) plan.unchanged++
    }
  })

  const created = workbook.created
  if ((plan.hasOriginals || workbook.creator === 'BG Gestión') && created instanceof Date && !Number.isNaN(created.getTime())) {
    plan.exportedAt = created
  }
  plan.columnsFound = (Object.keys(PRICE_FIELD_LABELS) as PriceField[]).filter(f => columnsFound.has(f))
  return plan
}

export interface ApplyResult {
  updated: number
  failed: { name: string; error: string }[]
}

/** Guarda los precios nuevos. Solo escribe columnas de precio en products_branch. */
export async function applyPricePlan(
  updates: PriceUpdateItem[],
  userId: string,
  onProgress?: (current: number, total: number) => void
): Promise<ApplyResult> {
  const { supabase } = await import('./supabase')
  const result: ApplyResult = { updated: 0, failed: [] }

  for (let i = 0; i < updates.length; i++) {
    const item = updates[i]
    onProgress?.(i + 1, updates.length)
    let ok = true
    for (const target of item.targets) {
      const patch: Record<string, unknown> = { updated_by: userId, version: (target.version || 1) + 1 }
      for (const c of item.changes) patch[c.field] = c.after
      const { data, error } = await supabase.from('products_branch').update(patch).eq('id', target.id).select('id')
      // Si la base no deja modificar la fila (permisos), no da error pero no devuelve nada
      const failure = error?.message || (!data || data.length === 0 ? 'No tenés permiso para cambiar este producto' : null)
      if (failure) {
        ok = false
        result.failed.push({ name: item.name, error: failure })
        break
      }
    }
    if (ok) result.updated++
  }
  return result
}
