// Ticket de venta (80 mm, impresora térmica) que sale del punto de venta y del Historial de Ventas.
// Antes cada pantalla escribía cada línea en una posición fija: un nombre de producto largo, o una
// etiqueta larga como "Recargo financiero (12 cuotas, 90%):", se pasaba del ancho del papel y quedaba
// encimada con el importe. Acá todo texto se parte en renglones que entran, cada fila "etiqueta ....
// importe" deja lugar al importe, y el alto de la hoja se calcula según lo que lleva (antes era fijo
// en 200 mm y con muchos productos el final quedaba cortado).

import jsPDF from 'jspdf'

const ANCHO_HOJA = 80
const IZQ = 5
const DER = ANCHO_HOJA - 5
const ANCHO = DER - IZQ
const CENTRO = ANCHO_HOJA / 2
const SEPARACION = 3 // espacio mínimo entre una etiqueta y su importe

type Estilo = 'normal' | 'bold' | 'italic'

// Alto de un renglón para un tamaño de letra (puntos → mm, con un poco de interlineado)
const renglon = (tamano: number) => tamano * 0.42

export interface ItemTicket {
  nombre: string
  detalle: string // "2 x $ 1.500"
  subtotal: string
}

export interface FilaTicket {
  etiqueta: string
  valor: string
}

export interface DatosTicket {
  logo?: HTMLImageElement | null
  empresa: string
  sucursal?: string | null
  fecha: string
  hora: string
  items: ItemTicket[]
  // Subtotal, descuento, recargo...: van entre las dos líneas, antes del total
  filas: FilaTicket[]
  // Filas que van después de la línea que separa del total (p. ej. el recargo en el punto de venta)
  filasAntesDelTotal?: FilaTicket[]
  total: string
  // Renglones sueltos debajo del total: medio de pago, cuotas, vuelto, quién atendió...
  pago: string[]
  atendio?: string | null
}

// Carga el logo de la organización. Si no hay o falla, el ticket sale sin logo.
export async function cargarLogoTicket(url?: string | null): Promise<HTMLImageElement | null> {
  if (!url) return null
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject()
      img.src = url
    })
    return img
  } catch {
    return null
  }
}

// Dibuja el ticket sobre `doc` y devuelve hasta dónde llegó (en mm).
function dibujar(doc: jsPDF, d: DatosTicket): number {
  let y = 8

  const fuente = (tamano: number, estilo: Estilo) => {
    doc.setFontSize(tamano)
    doc.setFont('helvetica', estilo)
  }

  const partir = (texto: string, ancho: number): string[] => doc.splitTextToSize(texto || '', ancho) as string[]

  // Texto centrado, partido en los renglones que hagan falta
  const centrado = (texto: string, tamano: number, estilo: Estilo, despues: number) => {
    fuente(tamano, estilo)
    const lineas = partir(texto, ANCHO)
    lineas.forEach((l, i) => doc.text(l, CENTRO, y + i * renglon(tamano), { align: 'center' }))
    y += (lineas.length - 1) * renglon(tamano) + despues
  }

  // Texto a la izquierda, partido en renglones
  const izquierda = (texto: string, tamano: number, estilo: Estilo, despues: number) => {
    fuente(tamano, estilo)
    const lineas = partir(texto, ANCHO)
    lineas.forEach((l, i) => doc.text(l, IZQ, y + i * renglon(tamano)))
    y += (lineas.length - 1) * renglon(tamano) + despues
  }

  // "Etiqueta ......... importe": el importe va a la derecha y la etiqueta usa solo el ancho que
  // le queda; si no entra, sigue en el renglón de abajo en vez de pisar el importe.
  const fila = (etiqueta: string, valor: string, tamano: number, estilo: Estilo, despues: number) => {
    fuente(tamano, estilo)
    const anchoValor = doc.getTextWidth(valor)
    const lineas = partir(etiqueta, Math.max(ANCHO - anchoValor - SEPARACION, ANCHO * 0.4))
    lineas.forEach((l, i) => doc.text(l, IZQ, y + i * renglon(tamano)))
    doc.text(valor, DER, y, { align: 'right' })
    y += (lineas.length - 1) * renglon(tamano) + despues
  }

  // Logo: máx. 30 × 18 mm, centrado
  if (d.logo) {
    try {
      const ratio = Math.min(30 / d.logo.width, 18 / d.logo.height)
      const w = d.logo.width * ratio
      const h = d.logo.height * ratio
      doc.addImage(d.logo, 'PNG', (ANCHO_HOJA - w) / 2, y, w, h)
      y += h + 5
    } catch {
      // logo inválido: seguir sin él
    }
  }

  centrado(d.empresa, 11, 'bold', 5)
  if (d.sucursal) centrado(d.sucursal, 9, 'normal', 6)
  centrado('COMPROBANTE DE VENTA', 12, 'bold', 4)
  centrado('DOCUMENTO NO VALIDO COMO FACTURA', 7, 'italic', 5)

  izquierda(`Fecha: ${d.fecha}`, 8, 'normal', 4)
  izquierda(`Hora: ${d.hora}`, 8, 'normal', 4)
  doc.line(IZQ, y, DER, y)
  y += 6

  izquierda('PRODUCTOS', 9, 'bold', 6)
  d.items.forEach((item) => {
    izquierda(item.nombre || 'Sin nombre', 9, 'bold', 4)
    fila(item.detalle, item.subtotal, 9, 'normal', 6)
  })

  y -= 1
  doc.line(IZQ, y, DER, y)
  y += 5

  d.filas.forEach((f) => fila(f.etiqueta, f.valor, 10, 'normal', 5))

  doc.line(IZQ, y, DER, y)
  y += 5

  ;(d.filasAntesDelTotal || []).forEach((f) => fila(f.etiqueta, f.valor, 10, 'normal', 6.5))

  fila('TOTAL:', d.total, 12, 'bold', 8)

  d.pago.forEach((p) => izquierda(p, 9, 'normal', 4))
  if (d.atendio) izquierda(`Atendio: ${d.atendio}`, 9, 'normal', 4)
  y += 4

  centrado('Gracias por su compra!', 8, 'normal', 5)
  centrado('Este ticket no tiene validez fiscal. No constituye factura.', 6, 'italic', 3)
  centrado('Segun Ley 11.683, RG AFIP 1415 y normativas vigentes.', 6, 'italic', 3)

  return y
}

// Arma el PDF con el alto justo para lo que lleva (mínimo 100 mm, como un ticket corto).
export function crearTicketPdf(d: DatosTicket): jsPDF {
  // Primera pasada en una hoja larga solo para medir
  const borrador = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [ANCHO_HOJA, 2000] })
  const alto = Math.max(100, Math.ceil(dibujar(borrador, d) + 6))

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [ANCHO_HOJA, alto] })
  dibujar(doc, d)
  return doc
}
