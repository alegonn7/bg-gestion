import { useState } from 'react'
import { FileDown, MessageCircle, Mail, Share2, Loader2 } from 'lucide-react'
import { useAuthStore } from '@/store/auth'
import { archivoPresupuestoPdf, descargarPresupuestoPdf } from '@/store/presupuestos'
import { abrirEnlaceExterno, enlaceEmail, enlaceWhatsApp, mensajePresupuesto, type Presupuesto } from '@/lib/presupuestos'

// En el celular (web) se puede mandar el PDF directo desde el menú de compartir del teléfono
const puedeCompartirArchivos = () => {
  try {
    const prueba = new File([''], 'p.pdf', { type: 'application/pdf' })
    return typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [prueba] })
  } catch {
    return false
  }
}

/** Botones para mandarle el presupuesto al cliente: PDF, WhatsApp, mail y (en el celular) compartir */
export default function CompartirPresupuesto({ presupuesto, compacto = false }: { presupuesto: Presupuesto; compacto?: boolean }) {
  const { organization } = useAuthStore()
  const negocio = organization?.name || 'Mi Negocio'
  const [ocupado, setOcupado] = useState<'pdf' | 'compartir' | null>(null)
  const [error, setError] = useState('')
  const whatsapp = enlaceWhatsApp(presupuesto, negocio)
  const email = enlaceEmail(presupuesto, negocio)
  const compartir = puedeCompartirArchivos()

  const pdf = async () => {
    setOcupado('pdf'); setError('')
    try { await descargarPresupuestoPdf(presupuesto) } catch (e: any) { setError(e.message || 'No se pudo generar el PDF') }
    setOcupado(null)
  }
  const compartirPdf = async () => {
    setOcupado('compartir'); setError('')
    try {
      const archivo = await archivoPresupuestoPdf(presupuesto)
      await navigator.share({ files: [archivo], text: mensajePresupuesto(presupuesto, negocio).replace(/\*/g, '') })
    } catch (e: any) {
      if (e?.name !== 'AbortError') setError('No se pudo compartir. Descargá el PDF y mandalo a mano.')
    }
    setOcupado(null)
  }

  const btn = compacto
    ? 'inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border'
    : 'flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg border'
  const icono = compacto ? 'w-3.5 h-3.5' : 'w-4 h-4'

  return (
    <div className={compacto ? 'inline-flex flex-wrap gap-1.5 justify-end' : 'space-y-2'}>
      <div className={compacto ? 'contents' : 'flex flex-wrap gap-2'}>
        <button onClick={pdf} disabled={!!ocupado} className={`${btn} border-gray-200 text-gray-700 hover:bg-gray-50`}>
          {ocupado === 'pdf' ? <Loader2 className={`${icono} animate-spin`} /> : <FileDown className={icono} />}
          {compacto ? 'PDF' : 'Descargar PDF'}
        </button>
        {compartir && !compacto && (
          <button onClick={compartirPdf} disabled={!!ocupado} className={`${btn} border-blue-200 text-blue-700 hover:bg-blue-50`}>
            {ocupado === 'compartir' ? <Loader2 className={`${icono} animate-spin`} /> : <Share2 className={icono} />}
            Compartir PDF
          </button>
        )}
        {whatsapp && (
          <button onClick={() => abrirEnlaceExterno(whatsapp)} className={`${btn} border-green-200 text-green-700 hover:bg-green-50`}>
            <MessageCircle className={icono} />WhatsApp
          </button>
        )}
        {email && !compacto && (
          <button onClick={() => abrirEnlaceExterno(email)} className={`${btn} border-gray-200 text-gray-700 hover:bg-gray-50`}>
            <Mail className={icono} />Mail
          </button>
        )}
      </div>
      {!compacto && (whatsapp || email) && (
        <p className="text-xs text-gray-500">
          WhatsApp y el mail se abren con el mensaje ya escrito; el PDF lo adjuntás vos{compartir ? ' (o usá Compartir PDF)' : ''}.
        </p>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}
