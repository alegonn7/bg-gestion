/**
 * Novedades de la versión web.
 *
 * La web se actualiza sola cada vez que se sube un cambio a main (no espera a una versión
 * de escritorio), así que tiene su propia lista. Cada vez que llega algo nuevo a la web
 * se agrega una entrada ARRIBA de todo, con un id nuevo (la fecha alcanza) y textos
 * cortos, pensados para el cliente.
 *
 * Cada dispositivo ve cada entrada una sola vez (se guarda en localStorage).
 * La app de escritorio no usa esto: tiene su propio aviso con public/changelog.txt.
 */
export interface Novedad {
  /** Identificador único, por ejemplo la fecha: '2026-12-10'. No se cambia una vez publicado. */
  id: string
  items: string[]
}

export const NOVEDADES_WEB: Novedad[] = [
  {
    id: '2026-12-22-arqueo-desglose',
    items: [
      'Arqueo de Caja: con la caja abierta, el dueño ve cuánto efectivo debería haber y de dónde sale la cuenta (apertura + ventas en efectivo ± movimientos).',
      'Los gastos en "Efectivo (caja)" cargados en Contabilidad y las compras pagadas de caja ahora se descuentan del arqueo. Punto de Venta avisa si estás vendiendo sin caja abierta.',
    ],
  },
  {
    id: '2026-12-21-buscar-ventas-producto',
    items: [
      'Historial de Ventas: nuevo buscador por producto. Escribí el nombre o el código y ves cuándo se vendió por última vez, en todas las fechas.',
    ],
  },
  {
    id: '2026-12-19-miles-al-escribir',
    items: [
      'Al escribir precios y montos ahora se ven los puntos de miles (248.000) para no tener que contar ceros. Los decimales van con coma.',
    ],
  },
  {
    id: '2026-12-17-precios-productos',
    items: [
      'Productos: los precios de cada tarjeta ya no se pisan entre sí en pantallas chicas y se muestran con separador de miles ($248.000).',
    ],
  },
  {
    id: '2026-12-17-mover-dinero',
    items: [
      'Nuevo: Mover dinero. En Arqueo de Caja (y en Contabilidad → Cuentas) registrá cuando pasás efectivo a la caja fuerte, depositás en el banco o llevás plata a otra caja. No cuenta como venta ni gasto, pero el arqueo lo descuenta.',
    ],
  },
  {
    id: '2026-12-11-cuotas',
    items: [
      'Nuevo: cuotas con interés en tarjeta de crédito. Cargá tus cuotas en Configuración → Tarjeta de crédito y elegilas al cobrar.',
    ],
  },
  {
    id: '2026-12-10',
    items: [
      'Nuevo: Presupuestos. Guardá el carrito como presupuesto, mandalo por WhatsApp o PDF y pasalo a venta cuando el cliente confirme.',
      'Productos: arreglo en la exportación e importación de Excel.',
    ],
  },
]

const KEY = 'bg-novedades-vistas'
/** Cuántas entradas sin ver se muestran como máximo (las más nuevas). */
const MAX = 2

function leerVistas(): string[] {
  try {
    const raw = localStorage.getItem(KEY)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

export function novedadesSinVer(): Novedad[] {
  const vistas = new Set(leerVistas())
  return NOVEDADES_WEB.filter((n) => !vistas.has(n.id)).slice(0, MAX)
}

/** Marca todas las entradas actuales como vistas en este dispositivo. */
export function marcarNovedadesVistas() {
  try {
    const ids = new Set([...leerVistas(), ...NOVEDADES_WEB.map((n) => n.id)])
    localStorage.setItem(KEY, JSON.stringify([...ids].slice(-50)))
  } catch {
    /* sin localStorage (modo privado): se vuelve a mostrar, no pasa nada */
  }
}
