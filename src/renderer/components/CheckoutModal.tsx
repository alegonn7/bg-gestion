import { useState } from 'react'
import { parseMonto, montoOCero, montoParaCampo, limpiarMonto, MENSAJE_MONTO_INVALIDO } from '@/lib/montos'

function AvisoMonto({ valor }: { valor: string }) {
    if (!valor.trim() || parseMonto(valor) !== null) return null
    return <p className="text-xs text-red-600 mt-1">{MENSAJE_MONTO_INVALIDO}</p>
}
import { useTransferAccounts } from '@/store/transfer-accounts'
import type { TransferAccount } from '@/types/transfer-account'
import { X, CreditCard, Banknote, DollarSign } from 'lucide-react'
import { usePOSStore, cartItemUnitPrice, priceModeLabel } from '@/store/pos'
import type { PriceMode } from '@/store/pos'
import { useDollarStore } from '@/store/dollar'
import { useAuthStore } from '@/store/auth'
import jsPDF from 'jspdf'
import { normalizarPlan, calcularCuota, recargoDe, planConfigurado } from '@/lib/cuotas'
import React from 'react'

interface CheckoutModalProps {
    isOpen: boolean
    onClose: () => void
    cartItems: any[]
    cartTotal: number
    cartSubtotal: number
    cartDiscount: number
    priceMode: PriceMode
}

type PaymentMethod = 'cash' | 'debit' | 'credit' | 'mixed' | 'transfer'

export default function CheckoutModal({ isOpen, onClose, cartItems, cartTotal, cartSubtotal, cartDiscount, priceMode }: CheckoutModalProps) {
    const store = usePOSStore()
    const { manualMode, manualBlueRate, blueRate } = useDollarStore()
    const { organization, selectedBranch } = useAuthStore()

    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
    const [cashAmount, setCashAmount] = useState('')
    const [cardAmount, setCardAmount] = useState('')
    const [transferAmount, setTransferAmount] = useState('')
    // Crédito: cuotas elegidas del plan de la empresa (Configuración → Tarjeta de crédito)
    const [creditInstallments, setCreditInstallments] = useState<number>(1)
    // Pago mixto: la parte con tarjeta es débito o crédito (en cuotas)
    const [mixedCardType, setMixedCardType] = useState<'debit' | 'credit'>('debit')
    const [isProcessing, setIsProcessing] = useState(false)
    const [saleCompleted, setSaleCompleted] = useState(false)
    const [lastSaleData, setLastSaleData] = useState<any>(null)

    // Transfer accounts
    const { accounts, addAccount, fetchAccounts, loading: loadingAccounts } = useTransferAccounts()
    const [selectedTransferAccount, setSelectedTransferAccount] = useState<string>('generica')
    const [showAddAccount, setShowAddAccount] = useState(false)
    const [newAccount, setNewAccount] = useState<Omit<TransferAccount, 'id'>>({ nombre: '', alias: '', cbu: '', generica: false })

    // Cargar cuentas al abrir modal
    React.useEffect(() => {
        if (isOpen) {
            fetchAccounts()
        }
    }, [isOpen])

    if (!isOpen) return null

    // Usar valores de props (ya calculados en POS.tsx)
    let items = cartItems
    let total = cartTotal
    let subtotal = cartSubtotal
    let discount = cartDiscount
    let usdInfo = null
    // Usar el valor correcto del dólar
    const effectiveBlueRate = manualMode ? manualBlueRate : blueRate
    if (priceMode === 'usd' && effectiveBlueRate) {
        items = cartItems.map(item => ({
            ...item,
            subtotal: Math.round(item.subtotal * effectiveBlueRate * 100) / 100
        }))
        total = Math.round(cartTotal * effectiveBlueRate * 100) / 100
        subtotal = Math.round(cartSubtotal * effectiveBlueRate * 100) / 100
        discount = Math.round(cartDiscount * effectiveBlueRate * 100) / 100
        usdInfo = { usdTotal: cartTotal, usdRate: effectiveBlueRate }
    }
    // Plan de cuotas de la empresa. El interés va sobre lo que se paga con tarjeta de crédito:
    // todo el total, o solo la parte de tarjeta en un pago mixto.
    const creditPlan = normalizarPlan(organization?.credit_installments)
    const hasCreditPlan = planConfigurado(organization?.credit_installments)
    const creditOption = creditPlan.find(p => p.cuotas === creditInstallments) ?? creditPlan[0]
    const usesCredit = paymentMethod === 'credit' || (paymentMethod === 'mixed' && mixedCardType === 'credit')
    const baseTotal = total
    let creditSurchargeAmount = 0
    if (usesCredit && creditOption.interes > 0) {
        const base = paymentMethod === 'mixed' ? (montoOCero(cardAmount)) : baseTotal
        creditSurchargeAmount = recargoDe(base, creditOption.interes)
        total += creditSurchargeAmount
    }

    const formatCurrency = (amount: number) => {
        if (priceMode === 'usd') {
            return `US$ ${amount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        }
        return new Intl.NumberFormat('es-AR', {
            style: 'currency',
            currency: 'ARS',
            minimumFractionDigits: 0
        }).format(amount)
    }

    const calculateChange = () => {
        if (paymentMethod === 'cash') {
            const cash = montoOCero(cashAmount)
            return Math.max(0, cash - total)
        }
        return 0
    }

    const handleExactAmount = () => {
        setCashAmount(montoParaCampo(total))
    }

    const isValidPayment = () => {
        if (paymentMethod === 'cash') {
            const cash = montoOCero(cashAmount)
            return cash >= total
        } else if (paymentMethod === 'debit' || paymentMethod === 'credit') {
            return true
        } else if (paymentMethod === 'transfer') {
            return true
        } else if (paymentMethod === 'mixed') {
            const cash = montoOCero(cashAmount)
            const card = montoOCero(cardAmount)
            const transfer = montoOCero(transferAmount)
            return (cash + card + transfer) >= baseTotal
        }
        return false
    }

    const generatePDF = async (saleTotal: number, saleSubtotal: number, saleDiscount: number, saleItems: any[]) => {
        const doc = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: [80, 200], // Ancho de ticket térmico
        })

        const modeLabel = priceModeLabel(priceMode)
        const companyName = organization?.name || 'Mi Negocio'
        const branchName = selectedBranch?.name || 'Sucursal Principal'

        let startY = 8

        // Logo de la empresa (si existe)
        if (organization?.logo_url) {
            try {
                const img = new Image()
                img.crossOrigin = 'anonymous'
                await new Promise<void>((resolve, reject) => {
                    img.onload = () => resolve()
                    img.onerror = () => reject()
                    img.src = organization.logo_url!
                })
                // Centrar logo: max 20mm alto, proporcional
                const maxH = 18
                const maxW = 30
                const ratio = Math.min(maxW / img.width, maxH / img.height)
                const imgW = img.width * ratio
                const imgH = img.height * ratio
                const imgX = (80 - imgW) / 2
                doc.addImage(img, 'PNG', imgX, startY, imgW, imgH)
                startY += imgH + 5
            } catch {
                // Si falla la carga del logo, continuar sin él
            }
        }

        // Nombre de la empresa
        doc.setFontSize(11)
        doc.setFont('helvetica', 'bold')
        doc.text(companyName, 40, startY, { align: 'center' })
        startY += 5

        // Sucursal
        doc.setFontSize(9)
        doc.setFont('helvetica', 'normal')
        doc.text(branchName, 40, startY, { align: 'center' })
        startY += 6

        // Título del comprobante
        doc.setFontSize(12)
        doc.setFont('helvetica', 'bold')
        doc.text('COMPROBANTE DE VENTA', 40, startY, { align: 'center' })
        startY += 4

        // Leyenda: documento no fiscal
        doc.setFontSize(7)
        doc.setFont('helvetica', 'italic')
        doc.text('DOCUMENTO NO VALIDO COMO FACTURA', 40, startY, { align: 'center' })
        startY += 5

        // Fecha y hora
        doc.setFontSize(8)
        doc.setFont('helvetica', 'normal')
        const now = new Date()
        doc.text(`Fecha: ${now.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}`, 5, startY)
        startY += 4
        doc.text(`Hora: ${now.toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}`, 5, startY)
        startY += 4
        // Separador
        doc.line(5, startY, 75, startY)

        // Items header
        doc.setFontSize(9)
        doc.setFont('helvetica', 'bold')
        doc.text('PRODUCTOS', 5, startY + 6)

        // Items
        let yPos = startY + 12
        saleItems.forEach((item) => {
            const unitPrice = cartItemUnitPrice(item, priceMode, blueRate)
            doc.text(`${item.product.product?.name || 'Sin nombre'}`, 5, yPos)
            doc.text(`${item.quantity} x ${formatCurrency(unitPrice)}`, 5, yPos + 4, { align: 'left' })
            doc.text(formatCurrency(item.subtotal), 75, yPos + 4, { align: 'right' })
            yPos += 10
        })

        // Separador
        doc.line(5, yPos, 75, yPos)
        yPos += 5

        // Subtotal
        doc.setFontSize(10)
        doc.setFont('helvetica', 'normal')
        doc.text('Subtotal:', 5, yPos)
        doc.text(formatCurrency(saleSubtotal), 75, yPos, { align: 'right' })
        yPos += 5

        // Descuento (si hay)
        if (saleDiscount > 0) {
            doc.text('Descuento:', 5, yPos)
            doc.text(`-${formatCurrency(saleDiscount)}`, 75, yPos, { align: 'right' })
            yPos += 5
        }

        // Línea antes del total
        doc.line(5, yPos, 75, yPos)
        yPos += 5

        // Recargo por cuotas (tarjeta de crédito)
        if (lastSaleData?.surcharge > 0) {
            doc.text(`Recargo financiero (${lastSaleData.credito.cuotas} cuotas, ${lastSaleData.credito.interes}%):`, 5, yPos)
            doc.text(`+${formatCurrency(lastSaleData.surcharge)}`, 75, yPos, { align: 'right' })
            yPos += 5
        }

        // Total
        doc.setFontSize(12)
        doc.setFont('helvetica', 'bold')
        doc.text('TOTAL:', 5, yPos)
        doc.text(formatCurrency(saleTotal), 75, yPos, { align: 'right' })
        yPos += 8

        // Método de pago
        doc.setFontSize(9)
        doc.setFont('helvetica', 'normal')

        if (lastSaleData?.paymentMethod === 'cash') {
            doc.text('Metodo de pago: Efectivo', 5, yPos)
            yPos += 4
            doc.text(`Recibido: ${formatCurrency(lastSaleData.cashAmount)}`, 5, yPos)
            yPos += 4
            const change = Math.max(0, lastSaleData.cashAmount - saleTotal)
            doc.text(`Vuelto: ${formatCurrency(change)}`, 5, yPos)
        } else if (lastSaleData?.paymentMethod === 'debit') {
            doc.text('Metodo de pago: Débito', 5, yPos)
        } else if (lastSaleData?.paymentMethod === 'credit') {
            const cr = lastSaleData?.credito
            doc.text(cr && cr.cuotas > 1 ? `Metodo de pago: Crédito en ${cr.cuotas} cuotas` : 'Metodo de pago: Crédito en 1 pago', 5, yPos)
            if (cr && cr.cuotas > 1) {
                yPos += 4
                doc.text(`${cr.cuotas} cuotas de ${formatCurrency(Math.ceil(saleTotal / cr.cuotas))}`, 5, yPos)
            }
        } else if (lastSaleData?.paymentMethod === 'transfer') {
            doc.text('Metodo de pago: Transferencia', 5, yPos)
        } else {
            doc.text('Metodo de pago: Mixto', 5, yPos)
            yPos += 4
            doc.text(`Efectivo: ${formatCurrency(lastSaleData?.cashAmount || 0)}`, 5, yPos)
            yPos += 4
            const crm = lastSaleData?.credito
            doc.text(`Tarjeta${crm ? ` (crédito ${crm.cuotas} cuota${crm.cuotas > 1 ? 's' : ''})` : ''}: ${formatCurrency(lastSaleData?.cardAmountWithSurcharge || lastSaleData?.cardAmount || 0)}`, 5, yPos)
            yPos += 4
            doc.text(`Transferencia: ${formatCurrency(lastSaleData?.transferAmount || 0)}`, 5, yPos)
        }
        yPos += 8

        // Footer
        doc.setFontSize(8)
        doc.text('Gracias por su compra!', 40, yPos, { align: 'center' })
        yPos += 5
        doc.setFontSize(6)
        doc.setFont('helvetica', 'italic')
        doc.text('Este ticket no tiene validez fiscal. No constituye factura.', 40, yPos, { align: 'center' })
        yPos += 3
        doc.text('Segun Ley 11.683, RG AFIP 1415 y normativas vigentes.', 40, yPos, { align: 'center' })

        // Guardar
        doc.save(`ticket-${Date.now()}.pdf`)
    }

    const handleCheckout = async () => {
        if (!isValidPayment()) return

        setIsProcessing(true)

        // Guardar los valores ANTES de procesar (porque clearCart los borrará)
        const saleTotal = total
        const saleSubtotal = subtotal
        const saleDiscount = discount
        const saleItems = [...items] // Copiar items antes de que se borren

        // Calcular montos según método
        let cash = 0, card = 0, transfer = 0
        if (paymentMethod === 'cash') {
            cash = parseMonto(cashAmount) ?? saleTotal
        } else if (paymentMethod === 'debit' || paymentMethod === 'credit') {
            card = saleTotal
        } else if (paymentMethod === 'transfer') {
            transfer = saleTotal
        } else if (paymentMethod === 'mixed') {
            cash = montoOCero(cashAmount)
            card = montoOCero(cardAmount)
            transfer = montoOCero(transferAmount)
        }
        const credito = usesCredit ? { cuotas: creditOption.cuotas, interes: creditOption.interes } : null
        const saleSurcharge = creditSurchargeAmount

        try {
            const paymentMethodStr = paymentMethod === 'cash' ? 'Efectivo' :
                paymentMethod === 'debit' ? 'Débito' :
                paymentMethod === 'credit' ? 'Crédito' :
                paymentMethod === 'transfer' ? 'Transferencia' : 'Mixto'

            // Guardar cuenta seleccionada si es transferencia
            let transferAccountInfo = null
            if (paymentMethod === 'transfer' || paymentMethod === 'mixed') {
                const acc = accounts.find(a => a.id === selectedTransferAccount)
                transferAccountInfo = acc ? { ...acc } : null
            }

            const result = await store.processSale(
                paymentMethodStr,
                cash,
                card,
                transfer,
                transferAccountInfo,
                credito
            )

            if (result.success) {
                const saleData = {
                    paymentMethod,
                    cashAmount: cash,
                    cardAmount: card,
                    transferAmount: transfer,
                    total: saleTotal,
                    subtotal: saleSubtotal,
                    discount: saleDiscount,
                    items: saleItems,
                    transferAccount: transferAccountInfo,
                    credito,
                    surcharge: saleSurcharge,
                    cardAmountWithSurcharge: paymentMethod === 'mixed' ? card + saleSurcharge : card,
                }

                setLastSaleData(saleData)
                setSaleCompleted(true)
            } else {
                alert(result.error || 'Error al procesar la venta')
            }
        } catch (error) {
            console.error('Error processing sale:', error)
            alert('Error al procesar la venta')
        } finally {
            setIsProcessing(false)
        }
    }

    const handleClose = () => {
        setSaleCompleted(false)
        setLastSaleData(null)
        setCashAmount('')
        setCardAmount('')
        setTransferAmount('')
        setPaymentMethod('cash')
        setCreditInstallments(1)
        setMixedCardType('debit')
        onClose()
    }

    if (saleCompleted) {
        const saleTotal = lastSaleData?.total || 0
        const saleDiscount = lastSaleData?.discount || 0
        const saleSubtotal = lastSaleData?.subtotal || 0
        const saleItems = lastSaleData?.items || []
        const saleCashAmount = lastSaleData?.cashAmount || 0
        const saleChange = lastSaleData?.paymentMethod === 'cash' ? Math.max(0, saleCashAmount - saleTotal) : 0

        return (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                <div className="bg-white rounded-lg p-5 md:p-8 max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto">
                    <div className="text-center">
                        <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-green-100 mb-4">
                            <svg className="h-6 w-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                            </svg>
                        </div>
                        <h3 className="text-lg font-medium text-gray-900 mb-2">¡Venta Exitosa!</h3>
                        <div className="mt-4 space-y-2 text-sm text-gray-600">
                            <p>Total: <span className="font-semibold">{formatCurrency(saleTotal)}</span></p>
                            {saleDiscount > 0 && (
                                <p>Descuento aplicado: <span className="font-semibold text-green-600">{formatCurrency(saleDiscount)}</span></p>
                            )}
                            {lastSaleData?.paymentMethod === 'cash' && saleChange > 0 && (
                                <p>Vuelto: <span className="font-semibold">{formatCurrency(saleChange)}</span></p>
                            )}
                        </div>
                        <div className="mt-6 flex gap-3">
                            <button
                                onClick={() => generatePDF(saleTotal, saleSubtotal, saleDiscount, saleItems)}
                                className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors"
                            >
                                📄 Descargar Comprobante
                            </button>
                            <button
                                onClick={handleClose}
                                className="flex-1 bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300 transition-colors"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        )
    }

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto">
                {/* Header */}
                <div className="flex items-center justify-between p-4 border-b">
                    <h2 className="text-xl font-semibold">Procesar Pago</h2>
                    <button
                        onClick={onClose}
                        className="text-gray-400 hover:text-gray-600"
                    >
                        <X className="h-6 w-6" />
                    </button>
                </div>

                {/* Content */}
                <div className="p-4 md:p-6 space-y-6">
                    {/* Summary */}
                    <div className="bg-gray-50 rounded-lg p-4 space-y-2">
                        {priceMode !== 'ars' && (
                            <div className={`flex justify-between text-xs -mx-1 px-1 py-1 rounded mb-1 ${
                                priceMode === 'usd' ? 'text-green-700 bg-green-50' : 'text-purple-700 bg-purple-50'
                            }`}>
                                <span>Modo precio:</span>
                                <span className="font-semibold">
                                    {priceModeLabel(priceMode)}
                                    {priceMode === 'usd_to_ars' && effectiveBlueRate && ` · Blue $${effectiveBlueRate.toLocaleString('es-AR')}`}
                                </span>
                            </div>
                        )}
                        <div className="flex justify-between text-sm">
                            <span>Subtotal:</span>
                            <span>{formatCurrency(subtotal)}</span>
                        </div>
                        {discount > 0 && (
                            <div className="flex justify-between text-sm text-green-600">
                                <span>Descuento:</span>
                                <span>-{formatCurrency(discount)}</span>
                            </div>
                        )}
                        {creditSurchargeAmount > 0 && (
                            <div className="flex justify-between text-sm text-indigo-700">
                                <span>Recargo {creditOption.cuotas} cuotas (+{creditOption.interes}%):</span>
                                <span>+{formatCurrency(creditSurchargeAmount)}</span>
                            </div>
                        )}
                        <div className="flex justify-between text-lg font-bold pt-2 border-t">
                            <span>Total:</span>
                            <span>{formatCurrency(total)}</span>
                        </div>
                        {usesCredit && creditOption.cuotas > 1 && paymentMethod === 'credit' && (
                            <div className="flex justify-end text-sm text-gray-600">
                                {creditOption.cuotas} cuotas de {formatCurrency(Math.ceil(total / creditOption.cuotas))}
                            </div>
                        )}
                    </div>

                    {/* Payment Method */}
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-2">
                            Método de Pago
                        </label>
                        <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
                            <button
                                onClick={() => setPaymentMethod('cash')}
                                className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-colors ${paymentMethod === 'cash'
                                    ? 'border-blue-600 bg-blue-50'
                                    : 'border-gray-200 hover:border-gray-300'
                                    }`}
                            >
                                <Banknote className="h-6 w-6" />
                                <span className="text-sm font-medium">Efectivo</span>
                            </button>
                            <button
                                onClick={() => setPaymentMethod('debit')}
                                className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-colors ${paymentMethod === 'debit'
                                    ? 'border-blue-600 bg-blue-50'
                                    : 'border-gray-200 hover:border-gray-300'
                                    }`}
                            >
                                <CreditCard className="h-6 w-6" />
                                <span className="text-sm font-medium">Débito</span>
                            </button>
                            <button
                                onClick={() => setPaymentMethod('credit')}
                                className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-colors ${paymentMethod === 'credit'
                                    ? 'border-blue-600 bg-blue-50'
                                    : 'border-gray-200 hover:border-gray-300'
                                    }`}
                            >
                                <CreditCard className="h-6 w-6" />
                                <span className="text-sm font-medium">Crédito</span>
                            </button>
                            <button
                                onClick={() => setPaymentMethod('transfer')}
                                className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-colors ${paymentMethod === 'transfer'
                                    ? 'border-blue-600 bg-blue-50'
                                    : 'border-gray-200 hover:border-gray-300'
                                    }`}
                            >
                                <DollarSign className="h-6 w-6" />
                                <span className="text-sm font-medium">Transferencia</span>
                            </button>
                            <button
                                onClick={() => setPaymentMethod('mixed')}
                                className={`flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition-colors ${paymentMethod === 'mixed'
                                    ? 'border-blue-600 bg-blue-50'
                                    : 'border-gray-200 hover:border-gray-300'
                                    }`}
                            >
                                <DollarSign className="h-6 w-6" />
                                <span className="text-sm font-medium">Mixto</span>
                            </button>
                        </div>
                    </div>

                    {/* Payment Inputs */}
                    {paymentMethod === 'cash' && (
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-2">
                                Efectivo Recibido
                            </label>
                            <div className="space-y-3">
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={cashAmount}
                                    onChange={(e) => setCashAmount(limpiarMonto(e.target.value))}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-lg"
                                    placeholder="0"
                                    autoFocus
                                />
                                <AvisoMonto valor={cashAmount} />
                                <button
                                    onClick={handleExactAmount}
                                    className="w-full px-4 py-2 bg-gray-100 border border-gray-300 rounded-lg hover:bg-gray-200 transition-colors text-sm font-medium"
                                >
                                    💵 Monto Justo ({formatCurrency(total)})
                                </button>
                                {montoOCero(cashAmount) >= total && (
                                    <div className="p-3 bg-green-50 border border-green-200 rounded-lg">
                                        <div className="text-sm text-green-700">
                                            Vuelto: <span className="font-bold text-lg">{formatCurrency(calculateChange())}</span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {(paymentMethod === 'debit' || paymentMethod === 'credit') && (
                        <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg space-y-3">
                            <div className="flex items-center gap-3">
                                <CreditCard className="h-5 w-5 text-blue-600" />
                                <span className="text-sm text-blue-700">
                                    💳 Procesar pago con tarjeta en el terminal
                                </span>
                            </div>
                            {paymentMethod === 'credit' && (
                                <CuotasPicker
                                    plan={creditPlan}
                                    configured={hasCreditPlan}
                                    base={baseTotal}
                                    selected={creditOption.cuotas}
                                    onSelect={setCreditInstallments}
                                    formatCurrency={formatCurrency}
                                />
                            )}
                        </div>
                    )}

                    {paymentMethod === 'transfer' && (
                        <div className="p-4 bg-green-50 border border-green-200 rounded-lg space-y-3">
                            <div className="flex items-center gap-3">
                                <DollarSign className="h-5 w-5 text-green-600" />
                                <span className="text-sm text-green-700">
                                    💸 Transferencia bancaria recibida
                                </span>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-1">Cuenta destino</label>
                                <select
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    value={selectedTransferAccount}
                                    onChange={e => setSelectedTransferAccount(e.target.value)}
                                >
                                    {accounts.map(acc => (
                                        <option key={acc.id} value={acc.id}>
                                            {acc.nombre} {acc.alias ? `· ${acc.alias}` : ''} {acc.cbu ? `· ${acc.cbu}` : ''} {acc.generica ? '(Genérica)' : ''}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    className="mt-2 text-xs text-blue-600 underline"
                                    onClick={() => setShowAddAccount(true)}
                                >
                                    + Agregar nueva cuenta
                                </button>
                            </div>
                            {showAddAccount && (
                                <div className="mt-2 p-2 border rounded bg-white shadow">
                                    <div className="mb-1">
                                        <input
                                            type="text"
                                            className="w-full px-2 py-1 border rounded mb-1"
                                            placeholder="Nombre de la cuenta *"
                                            value={newAccount.nombre}
                                            onChange={e => setNewAccount({ ...newAccount, nombre: e.target.value })}
                                        />
                                        <input
                                            type="text"
                                            className="w-full px-2 py-1 border rounded mb-1"
                                            placeholder="Alias (opcional)"
                                            value={newAccount.alias}
                                            onChange={e => setNewAccount({ ...newAccount, alias: e.target.value })}
                                        />
                                        <input
                                            type="text"
                                            className="w-full px-2 py-1 border rounded mb-1"
                                            placeholder="CBU (opcional)"
                                            value={newAccount.cbu}
                                            onChange={e => setNewAccount({ ...newAccount, cbu: e.target.value })}
                                        />
                                    </div>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            className="flex-1 bg-blue-600 text-white px-2 py-1 rounded"
                                            disabled={!newAccount.nombre.trim()}
                                            onClick={() => {
                                                addAccount(newAccount).then(() => {
                                                    setShowAddAccount(false)
                                                    setNewAccount({ nombre: '', alias: '', cbu: '', generica: false })
                                                })
                                            }}
                                        >Guardar</button>
                                        <button
                                            type="button"
                                            className="flex-1 bg-gray-200 text-gray-700 px-2 py-1 rounded"
                                            onClick={() => setShowAddAccount(false)}
                                        >Cancelar</button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {paymentMethod === 'mixed' && (
                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">
                                    Efectivo
                                </label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={cashAmount}
                                    onChange={(e) => setCashAmount(limpiarMonto(e.target.value))}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    placeholder="0"
                                />
                                <AvisoMonto valor={cashAmount} />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">
                                    Tarjeta
                                </label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={cardAmount}
                                    onChange={(e) => setCardAmount(limpiarMonto(e.target.value))}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    placeholder="0"
                                />
                                <AvisoMonto valor={cardAmount} />
                                <div className="mt-2 inline-flex rounded-lg border border-gray-200 p-0.5 text-xs">
                                    {(['debit', 'credit'] as const).map(t => (
                                        <button
                                            key={t}
                                            type="button"
                                            onClick={() => setMixedCardType(t)}
                                            className={`px-3 py-1 rounded-md ${mixedCardType === t ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
                                        >
                                            {t === 'debit' ? 'Débito' : 'Crédito'}
                                        </button>
                                    ))}
                                </div>
                                {mixedCardType === 'credit' && (
                                    <CuotasPicker
                                        plan={creditPlan}
                                        configured={hasCreditPlan}
                                        base={montoOCero(cardAmount)}
                                        selected={creditOption.cuotas}
                                        onSelect={setCreditInstallments}
                                        formatCurrency={formatCurrency}
                                        compact
                                    />
                                )}
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-gray-700 mb-2">
                                    Transferencia
                                </label>
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={transferAmount || ''}
                                    onChange={(e) => setTransferAmount(limpiarMonto(e.target.value))}
                                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                    placeholder="0"
                                />
                                <AvisoMonto valor={transferAmount || ''} />
                                <div className="mt-2">
                                    <label className="block text-xs text-gray-600 mb-1">Cuenta destino</label>
                                    <select
                                        className="w-full px-2 py-1 border border-gray-300 rounded"
                                        value={selectedTransferAccount}
                                        onChange={e => setSelectedTransferAccount(e.target.value)}
                                        disabled={loadingAccounts}
                                    >
                                        {loadingAccounts ? (
                                            <option>Cargando cuentas...</option>
                                        ) : accounts.map(acc => (
                                            <option key={acc.id} value={acc.id}>
                                                {acc.nombre} {acc.alias ? `· ${acc.alias}` : ''} {acc.cbu ? `· ${acc.cbu}` : ''} {acc.generica ? '(Genérica)' : ''}
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        className="mt-1 text-xs text-blue-600 underline"
                                        onClick={() => setShowAddAccount(true)}
                                    >
                                        + Agregar nueva cuenta
                                    </button>
                                </div>
                                {showAddAccount && (
                                    <div className="mt-2 p-2 border rounded bg-white shadow">
                                        <div className="mb-1">
                                            <input
                                                type="text"
                                                className="w-full px-2 py-1 border rounded mb-1"
                                                placeholder="Nombre de la cuenta *"
                                                value={newAccount.nombre}
                                                onChange={e => setNewAccount({ ...newAccount, nombre: e.target.value })}
                                            />
                                            <input
                                                type="text"
                                                className="w-full px-2 py-1 border rounded mb-1"
                                                placeholder="Alias (opcional)"
                                                value={newAccount.alias}
                                                onChange={e => setNewAccount({ ...newAccount, alias: e.target.value })}
                                            />
                                            <input
                                                type="text"
                                                className="w-full px-2 py-1 border rounded mb-1"
                                                placeholder="CBU (opcional)"
                                                value={newAccount.cbu}
                                                onChange={e => setNewAccount({ ...newAccount, cbu: e.target.value })}
                                            />
                                        </div>
                                        <div className="flex gap-2">
                                            <button
                                                type="button"
                                                className="flex-1 bg-blue-600 text-white px-2 py-1 rounded"
                                                disabled={!newAccount.nombre.trim()}
                                                onClick={() => {
                                                    addAccount(newAccount)
                                                    setShowAddAccount(false)
                                                    setNewAccount({ nombre: '', alias: '', cbu: '', generica: false })
                                                }}
                                            >Guardar</button>
                                            <button
                                                type="button"
                                                className="flex-1 bg-gray-200 text-gray-700 px-2 py-1 rounded"
                                                onClick={() => setShowAddAccount(false)}
                                            >Cancelar</button>
                                        </div>
                                    </div>
                                )}
                            </div>
                            <div className="text-sm">
                                Total ingresado: {formatCurrency((montoOCero(cashAmount)) + (montoOCero(cardAmount)) + (montoOCero(transferAmount)))}
                                {creditSurchargeAmount > 0 && (
                                    <span className="block text-xs text-indigo-700 mt-1">
                                        Con tarjeta se cobran {formatCurrency((montoOCero(cardAmount)) + creditSurchargeAmount)} (incluye {formatCurrency(creditSurchargeAmount)} de recargo)
                                    </span>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="flex gap-3 p-4 border-t bg-gray-50">
                    <button
                        onClick={onClose}
                        className="flex-1 px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-100 transition-colors"
                    >
                        Cancelar
                    </button>
                    <button
                        onClick={handleCheckout}
                        disabled={!isValidPayment() || isProcessing}
                        className="flex-1 bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors font-medium"
                    >
                        {isProcessing ? 'Procesando...' : 'Confirmar Venta'}
                    </button>
                </div>
            </div>
        </div>
    )
}
/** Botones con las cuotas del plan de la empresa: "3 cuotas · +10% · 3 × $3.667" */
function CuotasPicker({ plan, configured, base, selected, onSelect, formatCurrency, compact = false }: {
    plan: { cuotas: number; interes: number }[]
    configured: boolean
    base: number
    selected: number
    onSelect: (cuotas: number) => void
    formatCurrency: (n: number) => string
    compact?: boolean
}) {
    if (!configured) {
        return (
            <p className="text-xs text-gray-600 mt-2">
                Crédito en 1 pago. Para ofrecer cuotas con interés, cargalas en <b>Configuración → Tarjeta de crédito</b>.
            </p>
        )
    }
    return (
        <div className={compact ? 'mt-2' : 'mt-1'}>
            {!compact && <p className="text-xs font-medium text-gray-700 mb-2">Cuotas</p>}
            <div className="grid gap-2 grid-cols-1 sm:grid-cols-2">
                {plan.map(op => {
                    const c = calcularCuota(base, op)
                    const on = op.cuotas === selected
                    return (
                        <button
                            key={op.cuotas}
                            type="button"
                            onClick={() => onSelect(op.cuotas)}
                            className={`text-left px-3 py-2 rounded-lg border-2 transition-colors ${on ? 'border-indigo-500 bg-white' : 'border-transparent bg-white/60 hover:border-gray-300'}`}
                        >
                            <span className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-gray-900 whitespace-nowrap">{op.cuotas === 1 ? '1 pago' : `${op.cuotas} cuotas`}</span>
                                <span className={`whitespace-nowrap text-[11px] font-medium px-1.5 py-0.5 rounded ${op.interes > 0 ? 'bg-amber-50 text-amber-700' : 'bg-green-50 text-green-700'}`}>
                                    {op.interes > 0 ? `+${op.interes}%` : 'Sin interés'}
                                </span>
                            </span>
                            {(
                                <span className="block text-xs text-gray-600 mt-0.5">
                                    {op.cuotas > 1 ? `${op.cuotas} × ${formatCurrency(Math.ceil(c.cuota))} · ` : ''}Total {formatCurrency(c.total)}
                                </span>
                            )}
                        </button>
                    )
                })}
            </div>
        </div>
    )
}
