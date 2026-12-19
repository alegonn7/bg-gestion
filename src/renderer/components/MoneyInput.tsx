import { forwardRef, useRef, useState } from 'react'
import type { ChangeEvent, InputHTMLAttributes, KeyboardEvent } from 'react'
import { leerMonto, montoACrudo, mostrarMonto, posicionTras, significativosAntes } from '../lib/montoEscrito'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'step' | 'min'> & {
  value: string | number | null | undefined
  /** Recibe el monto sin separadores y con punto decimal: "248000.5" (o "" si está vacío) */
  onValueChange: (raw: string) => void
  maxDecimales?: number
}

/**
 * Campo de monto que va poniendo los puntos de miles mientras se escribe
 * (248000 se ve "248.000"). Ver reglas en lib/montoEscrito.ts.
 */
const MoneyInput = forwardRef<HTMLInputElement, Props>(function MoneyInput(
  { value, onValueChange, maxDecimales = 2, onKeyDown, onPaste, ...rest },
  ref,
) {
  const crudo = montoACrudo(value)
  const [texto, setTexto] = useState(() => mostrarMonto(crudo))
  const ultimoEmitido = useRef(crudo)
  const pegando = useRef(false)

  // Si el valor cambia desde afuera (autocompletar, limpiar el formulario), se muestra ese.
  // Se ajusta durante el render para que no haya un cuadro con el texto viejo.
  const mismoNumero = crudo === ultimoEmitido.current
    || (crudo !== '' && ultimoEmitido.current !== '' && Number(crudo) === Number(ultimoEmitido.current))
  if (!mismoNumero) {
    ultimoEmitido.current = crudo
    setTexto(mostrarMonto(crudo))
  }

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const el = e.target
    const escrito = el.value
    const cursor = el.selectionStart ?? escrito.length
    const ev = e.nativeEvent as InputEvent
    const pegado = pegando.current || ev.inputType === 'insertFromPaste'
    pegando.current = false
    const puntoTipeado = !pegado && ev.data === '.' && escrito[cursor - 1] === '.' ? cursor - 1 : -1

    const nuevoCrudo = leerMonto(escrito, { puntoTipeado, pegado, maxDecimales })
    const nuevoTexto = mostrarMonto(nuevoCrudo)
    let antes = significativosAntes(escrito, cursor) + (puntoTipeado >= 0 ? 1 : 0)
    if (pegado) antes = significativosAntes(nuevoTexto, nuevoTexto.length)

    el.value = nuevoTexto
    const pos = posicionTras(nuevoTexto, antes)
    try { el.setSelectionRange(pos, pos) } catch { /* algunos navegadores no dejan en inputMode decimal */ }
    setTexto(nuevoTexto)
    ultimoEmitido.current = nuevoCrudo
    onValueChange(nuevoCrudo)
  }

  // Borrar sobre un punto de miles borra el número de al lado (el punto lo pone el campo)
  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget
    const ini = el.selectionStart
    if (ini != null && ini === el.selectionEnd) {
      if (e.key === 'Backspace' && el.value[ini - 1] === '.') el.setSelectionRange(ini - 1, ini - 1)
      else if (e.key === 'Delete' && el.value[ini] === '.') el.setSelectionRange(ini + 1, ini + 1)
    }
    onKeyDown?.(e)
  }

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={texto}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onPaste={e => { pegando.current = true; onPaste?.(e) }}
    />
  )
})

export default MoneyInput
