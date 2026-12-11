import { useMemo, useState, type ReactNode } from 'react'
import { Search, Tag, X } from 'lucide-react'

type ChipCategory = { id: string; name: string; color: string; products_count?: number }

/** Cuántas categorías se ven de entrada: pocas en el celular, una fila larga en la compu. */
const VISIBLES_CELU = 5
const VISIBLES_COMPU = 10

/**
 * Fila de categorías para filtrar (Productos, Catálogo Maestro).
 *
 * Antes era una tira horizontal con todas las categorías que había que deslizar sin fin. Ahora
 * se ven las que más productos tienen, en filas, con un botón "+N más" para ver el resto y un
 * buscador si hay muchas. La que está elegida siempre queda a la vista.
 */
export default function CategoryChips({
  categories,
  selected,
  onToggle,
  onClear,
  extra,
}: {
  categories: ChipCategory[]
  selected: string[]
  onToggle: (id: string) => void
  onClear: () => void
  /** Chip adicional al final (ej. "Sin categoría") */
  extra?: ReactNode
}) {
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(false)

  const ordered = useMemo(
    () =>
      [...categories].sort(
        (a, b) => (b.products_count ?? 0) - (a.products_count ?? 0) || a.name.localeCompare(b.name, 'es'),
      ),
    [categories],
  )

  const q = search.trim().toLowerCase()
  const list = q ? ordered.filter((c) => c.name.toLowerCase().includes(q)) : ordered
  const showAll = expanded || !!q
  const hiddenCelu = showAll ? 0 : list.filter((c, i) => i >= VISIBLES_CELU && !selected.includes(c.id)).length
  const hiddenCompu = showAll ? 0 : list.filter((c, i) => i >= VISIBLES_COMPU && !selected.includes(c.id)).length

  const chipBase = 'flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition'

  return (
    <div className="flex flex-wrap items-center gap-2">
      {categories.length > 6 && (
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar categoría..."
            className="pl-7 pr-3 py-1.5 w-44 text-sm border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-blue-400"
          />
        </div>
      )}
      <button
        onClick={onClear}
        className={`${chipBase} ${selected.length === 0 ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
      >
        Todas
      </button>
      {list.map((category, i) => {
        const active = selected.includes(category.id)
        // Celu: las primeras 5. Compu: las primeras 10. Las elegidas, siempre.
        const visibility =
          showAll || active || i < VISIBLES_CELU ? 'flex' : i < VISIBLES_COMPU ? 'hidden md:flex' : 'hidden'
        return (
          <button
            key={category.id}
            onClick={() => onToggle(category.id)}
            className={`${chipBase} ${visibility} ${active ? 'text-white' : 'hover:opacity-80'}`}
            style={{
              backgroundColor: active ? category.color : category.color + '20',
              color: active ? 'white' : category.color,
            }}
          >
            <Tag className="w-4 h-4" />
            {category.name}
            {active && <X className="w-3 h-3" />}
          </button>
        )
      })}
      {q && list.length === 0 && <span className="text-sm text-gray-400">Ninguna categoría con “{search}”</span>}
      {hiddenCelu > 0 && (
        <button
          onClick={() => setExpanded(true)}
          className={`${chipBase} ${hiddenCompu > 0 ? 'flex' : 'flex md:hidden'} border border-dashed border-gray-300 text-gray-600 hover:bg-gray-50`}
        >
          <span className="md:hidden">+{hiddenCelu} más</span>
          <span className="hidden md:inline">+{hiddenCompu} más</span>
        </button>
      )}
      {expanded && !q && list.length > VISIBLES_CELU && (
        <button
          onClick={() => setExpanded(false)}
          className={`${chipBase} ${list.length > VISIBLES_COMPU ? 'flex' : 'flex md:hidden'} text-gray-500 hover:bg-gray-50`}
        >
          Ver menos
        </button>
      )}
      {extra}
    </div>
  )
}
