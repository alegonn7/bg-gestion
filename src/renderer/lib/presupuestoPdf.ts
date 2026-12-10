// PDF del presupuesto: una sola hoja (o las que hagan falta) pensada para mandarle al cliente.
// Lleva el logo y los datos del negocio, el detalle con los precios cotizados, el total y hasta
// cuándo vale. No es un comprobante fiscal: lo aclara al pie.

import jsPDF from 'jspdf'
import { CONDICION_EMISOR, DOCUMENTO, cuitConGuiones } from './facturaPdf'
import { fechaCorta, formatoMonto, numeroPresupuesto, type Presupuesto } from './presupuestos'

export interface EmisorPresupuesto {
  nombre: string                     // nombre de fantasía (el de la organización)
  razonSocial?: string | null
  cuit?: string | null
  condicionIva?: string | null
  domicilio?: string | null
  telefono?: string | null
  sucursal?: string | null
  logo?: HTMLImageElement | null
}

type RGB = [number, number, number]
// Blanco y negro, como un presupuesto comercial clásico: texto negro, grises para lo secundario
// y líneas finas. Imprime bien en cualquier impresora.
const TINTA: RGB = [0, 0, 0]
const SUAVE: RGB = [90, 90, 90]
const LINEA: RGB = [190, 190, 190]
const FONDO: RGB = [235, 235, 235]

const M = 15            // margen
const ANCHO = 210 - 2 * M
const PIE = 280         // donde empieza el pie de cada página

const cantidad = (n: number) => new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 }).format(n)

const color = (doc: jsPDF, c: RGB) => doc.setTextColor(c[0], c[1], c[2])
const relleno = (doc: jsPDF, c: RGB) => doc.setFillColor(c[0], c[1], c[2])
const trazo = (doc: jsPDF, c: RGB) => doc.setDrawColor(c[0], c[1], c[2])

// Columnas del detalle (x de inicio; los números se alinean a la derecha de su columna)
const COL = {
  codigo: M + 3,
  descripcion: M + 33,
  cantidadFin: M + 118,
  precioFin: M + 149,
  importeFin: M + ANCHO - 3,
}
const ANCHO_DESCRIPCION = COL.cantidadFin - 14 - COL.descripcion

// El logo se achica antes de meterlo en el PDF: una foto grande haría un archivo pesado para
// mandar por WhatsApp. 300 px alcanzan para el tamaño en que se imprime.
function logoLiviano(img: HTMLImageElement, w: number, h: number): HTMLImageElement | HTMLCanvasElement {
  const escala = Math.min(1, 300 / Math.max(w, h))
  if (escala >= 1) return img
  try {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * escala)
    canvas.height = Math.round(h * escala)
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } catch {
    return img
  }
}

function encabezado(doc: jsPDF, e: EmisorPresupuesto, p: Presupuesto): number {
  // Emisor (izquierda): logo, nombre y datos
  let y = 16
  let xTexto = M
  if (e.logo) {
    try {
      const w = e.logo.naturalWidth || e.logo.width
      const h = e.logo.naturalHeight || e.logo.height
      const escala = Math.min(34 / w, 22 / h)
      const lw = w * escala
      const lh = h * escala
      doc.addImage(logoLiviano(e.logo, w, h), 'PNG', M, 12, lw, lh, undefined, 'FAST')
      xTexto = M + lw + 5
      y = 12 + Math.min(lh, 22) / 2 - 2
    } catch {
      // Si el logo no se puede dibujar, el presupuesto sale sin él
    }
  }
  const anchoEmisor = 112 - xTexto
  color(doc, TINTA)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  const nombre = doc.splitTextToSize(e.nombre, anchoEmisor).slice(0, 2)
  doc.text(nombre, xTexto, y + 2)
  y += 2 + nombre.length * 6

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  color(doc, SUAVE)
  const datos: string[] = []
  if (e.razonSocial && e.razonSocial.trim().toLowerCase() !== e.nombre.trim().toLowerCase()) datos.push(e.razonSocial)
  const fiscal = [
    e.cuit ? `CUIT ${cuitConGuiones(e.cuit)}` : '',
    e.condicionIva ? CONDICION_EMISOR[e.condicionIva] ?? e.condicionIva : '',
  ].filter(Boolean).join(' · ')
  if (fiscal) datos.push(fiscal)
  if (e.domicilio) datos.push(e.domicilio)
  if (e.telefono) datos.push(`Tel. ${e.telefono}`)
  for (const linea of datos) {
    const partes = doc.splitTextToSize(linea, anchoEmisor).slice(0, 2)
    doc.text(partes, xTexto, y)
    y += partes.length * 4
  }
  const finEmisor = Math.max(y, e.logo ? 36 : y)

  // Título y datos del presupuesto (derecha)
  const xDer = M + ANCHO
  color(doc, TINTA)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(20)
  doc.text('PRESUPUESTO', xDer, 20, { align: 'right' })

  trazo(doc, TINTA)
  doc.setLineWidth(0.3)
  doc.rect(xDer - 66, 24, 66, 20)
  const fila = (etiqueta: string, valor: string, yy: number) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.5)
    color(doc, SUAVE)
    doc.text(etiqueta, xDer - 62, yy)
    doc.setFont('helvetica', 'bold')
    color(doc, TINTA)
    doc.text(valor, xDer - 4, yy, { align: 'right' })
  }
  fila('Número', numeroPresupuesto(p.numero), 30)
  fila('Fecha', fechaCorta(p.fecha), 35)
  fila('Válido hasta', fechaCorta(p.valido_hasta), 40)

  // Cliente
  let yc = Math.max(finEmisor, 46) + 6
  trazo(doc, TINTA)
  doc.setLineWidth(0.3)
  doc.line(M, yc, M + ANCHO, yc)
  yc += 7
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  color(doc, SUAVE)
  doc.text('PRESUPUESTO PARA', M, yc)
  yc += 5.5
  doc.setFontSize(12)
  color(doc, TINTA)
  doc.text(doc.splitTextToSize(p.cliente_nombre, 120).slice(0, 1), M, yc)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  color(doc, SUAVE)
  const contacto = [
    p.cliente_doc_nro ? `${DOCUMENTO[p.cliente_doc_tipo ?? 96] ?? 'Doc.'} ${p.cliente_doc_tipo === 80 ? cuitConGuiones(p.cliente_doc_nro) : p.cliente_doc_nro}` : '',
    p.cliente_telefono ? `Tel. ${p.cliente_telefono}` : '',
    p.cliente_email || '',
  ].filter(Boolean).join('   ·   ')
  if (contacto) {
    yc += 5
    doc.text(doc.splitTextToSize(contacto, ANCHO).slice(0, 1), M, yc)
  }
  if (e.sucursal) {
    doc.text(`Sucursal ${e.sucursal}`, M + ANCHO, yc, { align: 'right' })
  }
  return yc + 8
}

function cabeceraDetalle(doc: jsPDF, y: number): number {
  relleno(doc, FONDO)
  trazo(doc, TINTA)
  doc.setLineWidth(0.3)
  doc.rect(M, y, ANCHO, 8, 'FD')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  color(doc, TINTA)
  doc.text('CÓDIGO', COL.codigo, y + 5.3)
  doc.text('DESCRIPCIÓN', COL.descripcion, y + 5.3)
  doc.text('CANT.', COL.cantidadFin, y + 5.3, { align: 'right' })
  doc.text('P. UNITARIO', COL.precioFin, y + 5.3, { align: 'right' })
  doc.text('IMPORTE', COL.importeFin, y + 5.3, { align: 'right' })
  return y + 8
}

function encabezadoContinuacion(doc: jsPDF, e: EmisorPresupuesto, p: Presupuesto): number {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  color(doc, TINTA)
  doc.text(e.nombre, M, 14)
  doc.text(`Presupuesto ${numeroPresupuesto(p.numero)} (continuación)`, M + ANCHO, 14, { align: 'right' })
  return 22
}

function pie(doc: jsPDF, p: Presupuesto, pagina: number, total: number) {
  trazo(doc, LINEA)
  doc.setLineWidth(0.3)
  doc.line(M, PIE + 3, M + ANCHO, PIE + 3)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  color(doc, SUAVE)
  doc.text(`Documento no válido como factura · Presupuesto ${numeroPresupuesto(p.numero)}`, M, PIE + 8)
  doc.text(`Página ${pagina} de ${total}`, M + ANCHO, PIE + 8, { align: 'right' })
}

export function crearPresupuestoPdf(e: EmisorPresupuesto, p: Presupuesto): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  doc.setProperties({ title: `Presupuesto ${numeroPresupuesto(p.numero)} - ${e.nombre}`, creator: 'BG Gestión' })

  let y = encabezado(doc, e, p)
  y = cabeceraDetalle(doc, y)

  // Detalle
  const limite = PIE - 4
  p.items.forEach((item, i) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    const descripcion: string[] = doc.splitTextToSize(item.descripcion, ANCHO_DESCRIPCION).slice(0, 3)
    const alto = 4 + descripcion.length * 4.2
    if (y + alto > limite) {
      doc.addPage()
      y = cabeceraDetalle(doc, encabezadoContinuacion(doc, e, p))
    }
    if (i > 0) {
      trazo(doc, LINEA)
      doc.setLineWidth(0.2)
      doc.line(M, y, M + ANCHO, y)
    }
    const base = y + 5.2
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    color(doc, SUAVE)
    doc.text(doc.splitTextToSize(item.codigo || '—', 28)[0], COL.codigo, base)
    doc.setFontSize(9)
    color(doc, TINTA)
    doc.text(descripcion, COL.descripcion, base)
    doc.text(cantidad(item.cantidad), COL.cantidadFin, base, { align: 'right' })
    doc.text(formatoMonto(item.precio, p.price_mode), COL.precioFin, base, { align: 'right' })
    doc.text(formatoMonto(item.subtotal, p.price_mode), COL.importeFin, base, { align: 'right' })
    y += alto
  })
  trazo(doc, TINTA)
  doc.setLineWidth(0.3)
  doc.line(M, y, M + ANCHO, y)

  // Totales (derecha) y observaciones (izquierda): si no entran, van a una hoja nueva
  const altoTotales = p.descuento > 0 ? 34 : 24
  const obs: string[] = p.observaciones ? doc.splitTextToSize(p.observaciones, 98).slice(0, 8) : []
  const altoObs = obs.length ? 10 + obs.length * 4 : 0
  const condiciones = [
    `Precios válidos hasta el ${fechaCorta(p.valido_hasta)}${p.price_mode === 'usd' ? ', expresados en dólares estadounidenses' : ', expresados en pesos argentinos'}.`,
    'Sujeto a disponibilidad de stock al momento de confirmar la compra.',
  ]
  const altoCondiciones = 8 + condiciones.length * 4
  if (y + 6 + Math.max(altoTotales, altoObs) + 6 + altoCondiciones > limite) {
    doc.addPage()
    y = encabezadoContinuacion(doc, e, p)
  }
  y += 6

  const xTot = M + ANCHO - 72
  const filaTotal = (etiqueta: string, valor: string, yy: number) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    color(doc, SUAVE)
    doc.text(etiqueta, xTot + 4, yy)
    color(doc, TINTA)
    doc.text(valor, M + ANCHO - 4, yy, { align: 'right' })
  }
  let yt = y + 4
  filaTotal('Subtotal', formatoMonto(p.subtotal, p.price_mode), yt)
  if (p.descuento > 0) {
    yt += 6
    filaTotal('Descuento', `- ${formatoMonto(p.descuento, p.price_mode)}`, yt)
  }
  yt += 4
  trazo(doc, TINTA)
  doc.setLineWidth(0.3)
  doc.rect(xTot, yt, 72, 11)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  color(doc, TINTA)
  doc.text('TOTAL', xTot + 4, yt + 7.2)
  doc.setFontSize(12)
  doc.text(formatoMonto(p.total, p.price_mode), M + ANCHO - 4, yt + 7.4, { align: 'right' })
  const finTotales = yt + 11

  let finObs = y
  if (obs.length) {
    trazo(doc, LINEA)
    doc.setLineWidth(0.3)
    doc.rect(M, y, 104, altoObs)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7.5)
    color(doc, SUAVE)
    doc.text('OBSERVACIONES', M + 4, y + 6)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    color(doc, TINTA)
    doc.text(obs, M + 4, y + 11.5)
    finObs = y + altoObs
  }

  // Condiciones
  let yc = Math.max(finTotales, finObs) + 10
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  color(doc, SUAVE)
  doc.text('CONDICIONES', M, yc)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  for (const c of condiciones) {
    yc += 4.2
    doc.text(c, M, yc)
  }

  const total = doc.getNumberOfPages()
  for (let pagina = 1; pagina <= total; pagina++) {
    doc.setPage(pagina)
    pie(doc, p, pagina, total)
  }
  return doc
}

export const nombreArchivoPresupuesto = (p: Presupuesto, negocio: string) =>
  `Presupuesto-${numeroPresupuesto(p.numero)}-${negocio.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}.pdf`
