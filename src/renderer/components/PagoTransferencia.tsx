import { useEffect, useRef, useState } from 'react'
import { Check, Copy, FileUp, Landmark, Loader2, X } from 'lucide-react'
import { formatArsCuota, formatFechaCuota, useCuotaStore, type InfoTransferencia } from '@/store/cuota'

/**
 * Pagar la cuota por transferencia: muestra el alias/CBU de Binary Goats y el cliente sube el
 * comprobante. De buena fe el mes cuenta como pagado en el momento; Binary Goats lo confirma
 * después desde el panel. Si Binary Goats no cargó alias ni CBU, no se muestra nada.
 */
export default function PagoTransferencia({
  deshabilitado,
  onEnviado,
}: {
  deshabilitado: boolean
  onEnviado: (r: { pagadoHasta: string | null; estado: string | null }) => Promise<void> | void
}) {
  const { infoTransferencia, enviarComprobante, pagos } = useCuotaStore()
  const [info, setInfo] = useState<InfoTransferencia | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [nota, setNota] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const [copiado, setCopiado] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Se vuelve a pedir cuando cambian los pagos (por ejemplo, después de confirmar uno).
  const clavePagos = pagos.map((p) => `${p.id}:${p.revision ?? ''}`).join(',')
  useEffect(() => {
    let vigente = true
    infoTransferencia()
      .then((r) => vigente && setInfo(r))
      .catch(() => vigente && setInfo(null))
    return () => {
      vigente = false
    }
  }, [infoTransferencia, clavePagos])

  if (!info?.datos) return null
  const datos = info.datos

  function cerrar() {
    if (enviando) return
    setAbierto(false)
    setArchivo(null)
    setNota('')
    setError('')
  }

  async function copiar(valor: string, clave: string) {
    try {
      await navigator.clipboard.writeText(valor)
      setCopiado(clave)
      setTimeout(() => setCopiado((c) => (c === clave ? null : c)), 1500)
    } catch {
      // sin portapapeles: el dato igual se ve y se puede seleccionar
    }
  }

  async function enviar() {
    if (!archivo) {
      setError('Elegí la foto o el PDF del comprobante.')
      return
    }
    setError('')
    setEnviando(true)
    try {
      const r = await enviarComprobante(archivo, nota)
      setAbierto(false)
      setArchivo(null)
      setNota('')
      await onEnviado(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos enviar el comprobante')
    } finally {
      setEnviando(false)
    }
  }

  const filas: [string, string, string][] = [
    ['alias', 'Alias', datos.alias?.trim() ?? ''],
    ['cbu', 'CBU / CVU', datos.cbu?.trim() ?? ''],
    ['titular', 'Titular', datos.titular?.trim() ?? ''],
    ['banco', 'Banco', datos.banco?.trim() ?? ''],
    ['cuit', 'CUIT', datos.cuit?.trim() ?? ''],
  ].filter(([, , v]) => v) as [string, string, string][]

  return (
    <>
      <section className="bg-white rounded-xl border border-gray-200 p-4 md:p-5 flex flex-col">
        <h3 className="font-semibold text-gray-900 flex items-center gap-2">
          <Landmark className="w-4 h-4 text-gray-500" /> Transferencia
        </h3>
        {info.pendiente ? (
          <p className="text-sm text-gray-600 mt-1 flex-1">
            Recibimos tu comprobante del {formatFechaCuota(info.pendiente.debit_date)} y ya te tomamos el mes como pagado. Lo estamos
            revisando; cuando lo confirmemos vas a poder subir otro.
          </p>
        ) : (
          <>
            <p className="text-sm text-gray-500 mt-1 flex-1">
              Transferí {formatArsCuota(info.monto)} a nuestra cuenta y subí el comprobante. El mes se acredita en el momento.
            </p>
            <button
              onClick={() => setAbierto(true)}
              disabled={deshabilitado}
              className="mt-3 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-gray-50 disabled:opacity-60 text-gray-800 text-sm font-medium rounded-lg border border-gray-300 transition"
            >
              Pagar por transferencia
            </button>
          </>
        )}
      </section>

      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={cerrar}>
          <div
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-xl shadow-xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-center justify-between px-5 pt-5">
              <h3 className="text-lg font-semibold text-gray-900">Pagar por transferencia</h3>
              <button onClick={cerrar} className="p-1 text-gray-400 hover:text-gray-600 rounded" aria-label="Cerrar">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 pt-3 space-y-4">
              <div>
                <p className="text-sm text-gray-600">1. Transferí</p>
                <p className="text-2xl font-semibold text-gray-900">{formatArsCuota(info.monto)}</p>
                <dl className="mt-2 rounded-lg border border-gray-200 divide-y divide-gray-100">
                  {filas.map(([clave, etiqueta, valor]) => (
                    <div key={clave} className="flex items-center gap-3 px-3 py-2">
                      <dt className="w-20 flex-shrink-0 text-xs text-gray-500">{etiqueta}</dt>
                      <dd className="flex-1 min-w-0 text-sm font-medium text-gray-900 break-all select-all">{valor}</dd>
                      {(clave === 'alias' || clave === 'cbu') && (
                        <button
                          onClick={() => copiar(valor, clave)}
                          className="flex-shrink-0 inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700"
                        >
                          {copiado === clave ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiado === clave ? 'Copiado' : 'Copiar'}
                        </button>
                      )}
                    </div>
                  ))}
                </dl>
              </div>

              <div>
                <p className="text-sm text-gray-600">2. Subí el comprobante</p>
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    setArchivo(e.target.files?.[0] ?? null)
                    setError('')
                    e.target.value = ''
                  }}
                />
                <button
                  onClick={() => inputRef.current?.click()}
                  disabled={enviando}
                  className="mt-1 w-full flex items-center gap-3 px-3 py-3 rounded-lg border-2 border-dashed border-gray-300 hover:border-blue-400 hover:bg-blue-50/40 text-left transition disabled:opacity-60"
                >
                  <FileUp className="w-5 h-5 text-gray-400 flex-shrink-0" />
                  <span className="min-w-0 text-sm">
                    {archivo ? (
                      <>
                        <span className="block font-medium text-gray-900 truncate">{archivo.name}</span>
                        <span className="text-xs text-blue-600">Cambiar archivo</span>
                      </>
                    ) : (
                      <>
                        <span className="block font-medium text-gray-900">Elegir foto, captura o PDF</span>
                        <span className="text-xs text-gray-500">Hasta 6 MB</span>
                      </>
                    )}
                  </span>
                </button>
                <input
                  value={nota}
                  onChange={(e) => setNota(e.target.value)}
                  maxLength={300}
                  placeholder="Nota (opcional), por ejemplo desde qué cuenta transferiste"
                  className="mt-2 w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {error && <p className="text-sm text-red-600">{error}</p>}
            </div>

            <div className="flex justify-end gap-2 p-5">
              <button onClick={cerrar} disabled={enviando} className="px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg">
                Cancelar
              </button>
              <button
                onClick={enviar}
                disabled={enviando || !archivo}
                className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg"
              >
                {enviando && <Loader2 className="w-4 h-4 animate-spin" />}
                Enviar comprobante
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
