// Plan de cuotas con interés para tarjeta de crédito. Uno por empresa, igual para todos los
// productos. Se guarda en organizations.credit_installments y lo usan la caja y BG Tienda (que
// tiene su propia copia de esta lógica en lib/cuotas.ts: si cambia la cuenta, cambiar las dos).

export interface PlanCuota {
  cuotas: number
  /** % de interés sobre el total. 0 = sin interés */
  interes: number
}

/** Ordena, saca repetidos y valores inválidos. Siempre incluye 1 cuota (si no está, sin interés). */
export function normalizarPlan(plan: unknown): PlanCuota[] {
  const lista = Array.isArray(plan) ? plan : []
  const porCuotas = new Map<number, number>()
  for (const p of lista) {
    const cuotas = Math.round(Number((p as any)?.cuotas))
    const interes = Number((p as any)?.interes)
    if (!Number.isFinite(cuotas) || cuotas < 1 || cuotas > 48) continue
    if (!Number.isFinite(interes) || interes < 0 || interes > 500) continue
    porCuotas.set(cuotas, Math.round(interes * 100) / 100)
  }
  if (!porCuotas.has(1)) porCuotas.set(1, 0)
  return [...porCuotas.entries()].sort((a, b) => a[0] - b[0]).map(([cuotas, interes]) => ({ cuotas, interes }))
}

/** El plan tiene algo más que "1 pago sin interés" */
export function planConfigurado(plan: unknown): boolean {
  return normalizarPlan(plan).some((p) => p.cuotas > 1 || p.interes > 0)
}

/** Recargo en pesos (redondeado a entero, como el resto de la caja) */
export function recargoDe(monto: number, interes: number): number {
  return Math.round((monto * interes) / 100)
}

/** Total con interés y valor de cada cuota */
export function calcularCuota(monto: number, opcion: PlanCuota) {
  const recargo = recargoDe(monto, opcion.interes)
  const total = monto + recargo
  return { recargo, total, cuota: total / opcion.cuotas }
}

export const PLAN_EJEMPLO: PlanCuota[] = [
  { cuotas: 1, interes: 0 },
  { cuotas: 3, interes: 10 },
  { cuotas: 6, interes: 20 },
  { cuotas: 12, interes: 35 },
]
