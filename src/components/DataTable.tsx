import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Edit,
  Eye,
  Loader2,
  Search,
  Printer,
  Trash2,
} from 'lucide-react'
import {
  exportToCsv,
  exportToPdf,
  exportToXlsx,
  printTable,
  type ExportCell,
} from '../lib/tableExport'
import Can from './Can'
import { useAuth } from '../contexts/useAuth'
import { isOwner } from '../lib/permissions'

export interface Column<T> {
  key: keyof T | string
  label: string
  sortable?: boolean
  render?: (value: unknown, item: T) => ReactNode
  exportValue?: (item: T) => ExportCell
  align?: 'left' | 'center' | 'right'
  /** Si true, cellule en une ligne (sinon retour à la ligne possible). */
  nowrap?: boolean
}

export interface Action<T> {
  label: string
  icon?: React.ComponentType<{ className?: string }>
  onClick: (item: T) => void
  variant?: 'default' | 'danger' | 'primary'
  show?: (item: T) => boolean
  permission?: string
  ownerOnly?: boolean
}

export interface ServerPagination {
  currentPage: number
  lastPage: number
  total: number
  onPageChange: (page: number) => void
  disabled?: boolean
  /** Taille de page courante (mode serveur). Fournir avec `onPageSizeChange` pour afficher le sélecteur. */
  pageSize?: number
  onPageSizeChange?: (size: number) => void
}

export interface DataTableProps<T extends object> {
  data: T[]
  columns: Column<T>[]
  actions?: Action<T>[]
  loading?: boolean
  searchable?: boolean
  searchPlaceholder?: string
  /** Champs cherchés en plus des colonnes affichées (ex. la référence « sku »). */
  searchKeys?: string[]
  /** Si fourni, la recherche est déléguée au serveur (debounce ~300ms) au lieu de filtrer `data` localement. */
  onSearch?: (query: string) => void
  customFilters?: ReactNode
  title?: string
  description?: string
  exportFilename?: string
  /** Fonction asynchrone optionnelle appelée lors de l'export pour récupérer l'ensemble des données (en mode pagination serveur). */
  onExportAll?: () => Promise<T[]>
  printable?: boolean
  emptyMessage?: ReactNode
  /** Pagination côté client (tranche `data` déjà chargée). */
  pagination?: boolean
  itemsPerPage?: number
  showPageSizeSelector?: boolean
  pageSizeOptions?: number[]
  /** Si défini, les lignes affichées = `data` (une page API), le pied gère Précédent/Suivant serveur. */
  serverPagination?: ServerPagination
  getRowId?: (item: T) => string | number
  /** Fixe l'en-tête en haut lors du défilement vertical. */
  stickyHeader?: boolean
  /** Fixe la première colonne à gauche lors du défilement horizontal. */
  stickyFirstColumn?: boolean
  /** Hauteur maximale du conteneur (pour scroll vertical). */
  maxHeight?: string
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => {
    if (current != null && typeof current === 'object' && key in current) {
      return (current as Record<string, unknown>)[key]
    }
    return undefined
  }, obj)
}

function defaultActionIcon<T>(action: Action<T>) {
  if (action.icon) return action.icon
  const l = action.label.toLowerCase()
  if (l.includes('voir') || l.includes('détail')) return Eye
  if (l.includes('modif') || l.includes('édit')) return Edit
  if (l.includes('supprim')) return Trash2
  return Eye
}

function actionClass(variant: Action<never>['variant']) {
  switch (variant) {
    case 'danger':
      return 'text-red-600 hover:bg-red-50'
    case 'primary':
      return 'text-[#3B82F6] hover:bg-blue-50'
    default:
      return 'text-gray-600 hover:bg-gray-50'
  }
}

const NO_KEYS: string[] = []

export default function DataTable<T extends object>({
  data,
  columns,
  actions = [],
  loading = false,
  searchable = true,
  searchPlaceholder = 'Rechercher…',
  searchKeys = NO_KEYS,
  onSearch,
  customFilters,
  title,
  description,
  exportFilename,
  onExportAll,
  printable = true,
  emptyMessage = 'Aucun élément',
  pagination = true,
  itemsPerPage = 10,
  showPageSizeSelector = true,
  pageSizeOptions = [10, 25, 50, 100],
  serverPagination,
  getRowId,
  stickyHeader = false,
  stickyFirstColumn = false,
  maxHeight,
}: DataTableProps<T>) {
  const [searchTerm, setSearchTerm] = useState('')
  const [sortColumn, setSortColumn] = useState<string | null>(null)
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(itemsPerPage)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [jumpPageInput, setJumpPageInput] = useState('')

  const onSearchRef = useRef(onSearch)
  onSearchRef.current = onSearch
  const prevSearchTerm = useRef(searchTerm)

  useEffect(() => {
    // Ne pas déclencher si le texte n'a pas changé (évite d'invoquer onSearch
    // au montage ou lors d'un re-render/changement de page du composant parent)
    if (prevSearchTerm.current === searchTerm) return
    prevSearchTerm.current = searchTerm

    if (!onSearchRef.current) return
    const timeout = setTimeout(() => onSearchRef.current?.(searchTerm), 300)
    return () => clearTimeout(timeout)
  }, [searchTerm])

  const processed = useMemo(() => {
    let result = [...data]

    if (searchTerm && !onSearch) {
      const q = searchTerm.toLowerCase()
      result = result.filter((item) =>
        [...columns.map((col) => String(col.key)), ...searchKeys].some((key) => {
          const v = getNestedValue(item as Record<string, unknown>, key)
          return v?.toString().toLowerCase().includes(q)
        })
      )
    }

    if (sortColumn) {
      result.sort((a, b) => {
        const aValue = getNestedValue(a as Record<string, unknown>, sortColumn)
        const bValue = getNestedValue(b as Record<string, unknown>, sortColumn)
        if (aValue == null && bValue == null) return 0
        if (aValue == null) return 1
        if (bValue == null) return -1
        if (aValue < bValue) return sortDirection === 'asc' ? -1 : 1
        if (aValue > bValue) return sortDirection === 'asc' ? 1 : -1
        return 0
      })
    }

    return result
  }, [data, searchTerm, onSearch, sortColumn, sortDirection, columns, searchKeys])

  const isServer = !!serverPagination
  const totalItems = processed.length
  const totalPages = isServer
    ? Math.max(1, serverPagination.lastPage)
    : Math.max(1, Math.ceil(totalItems / pageSize))

  /** Évite page hors bornes sans effet (ex. données filtrées plus courtes). */
  const effectivePage = useMemo(
    () => Math.max(1, Math.min(currentPage, totalPages)),
    [currentPage, totalPages]
  )

  const startIndex = (effectivePage - 1) * pageSize
  const endIndex = startIndex + pageSize

  const rows = useMemo(() => {
    if (isServer) return processed
    if (!pagination) return processed
    return processed.slice(startIndex, endIndex)
  }, [endIndex, isServer, pagination, processed, startIndex])

  const handleSort = (columnKey: string) => {
    if (sortColumn === columnKey) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortColumn(columnKey)
      setSortDirection('asc')
    }
  }

  const goToPage = (p: number) => {
    if (isServer) {
      serverPagination.onPageChange(p)
      return
    }
    setCurrentPage(Math.max(1, Math.min(p, totalPages)))
  }

  const handleJumpToPage = () => {
    const n = parseInt(jumpPageInput, 10)
    if (!isNaN(n)) goToPage(n)
    setJumpPageInput('')
  }

  // Garde-fou : sur une liste paginée par le serveur, un filtre local ne voit que la page affichée
  // (les éléments des autres pages restent introuvables). Sans `onSearch`, pas de barre de recherche.
  const searchEnabled = searchable && (!serverPagination || !!onSearch)
  useEffect(() => {
    if (import.meta.env.DEV && searchable && serverPagination && !onSearch) {
      console.warn(
        "DataTable : `serverPagination` sans `onSearch` — la recherche est masquée (un filtre local ne verrait que la page affichée). Branchez la recherche côté serveur."
      )
    }
  }, [searchable, serverPagination, onSearch])

  const showToolbar =
    title ||
    description ||
    searchEnabled ||
    customFilters ||
    exportFilename

  const { user, activeOrganizationId } = useAuth()
  const isOwnerUser = isOwner(user, activeOrganizationId)

  const effectiveActions = useMemo(() => {
    return actions.filter((action) => {
      if (action.ownerOnly && !isOwnerUser) return false
      return true
    })
  }, [actions, isOwnerUser])

  const colCount = columns.length + (effectiveActions.length > 0 ? 1 : 0)

  const rowKey = (item: T, index: number) => {
    if (getRowId) return String(getRowId(item))
    const rec = item as Record<string, unknown>
    if (rec.id != null) return String(rec.id)
    return String(index)
  }

  const exportHeaders = useMemo(() => columns.map((c) => c.label), [columns])

  const formatItemToExportRow = useCallback(
    (item: T): ExportCell[] => {
      return columns.map((c) => {
        if (c.exportValue) {
          return c.exportValue(item)
        }
        const v = getNestedValue(
          item as Record<string, unknown>,
          String(c.key)
        )
        if (v == null) return null
        if (typeof v === 'number' || typeof v === 'boolean') return v
        if (typeof v === 'string') {
          const trimmed = v.trim()
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try {
              const parsed = JSON.parse(trimmed)
              if (parsed && typeof parsed === 'object') {
                return (
                  parsed.name ??
                  parsed.nom ??
                  parsed.label ??
                  parsed.title ??
                  parsed.libelle ??
                  parsed.store_name ??
                  trimmed
                )
              }
            } catch {
              return trimmed
            }
          }
          return trimmed
        }
        if (typeof v === 'object') {
          const obj = v as Record<string, unknown>
          if (obj.name != null) return String(obj.name)
          if (obj.nom != null) return String(obj.nom)
          if (obj.label != null) return String(obj.label)
          if (obj.title != null) return String(obj.title)
          if (obj.libelle != null) return String(obj.libelle)
          if (obj.store_name != null) return String(obj.store_name)
          if (obj.customer_name != null) return String(obj.customer_name)
          if (Array.isArray(v)) {
            return v
              .map((it) => {
                if (it && typeof it === 'object') {
                  const o = it as Record<string, unknown>
                  return String(o.name ?? o.nom ?? o.label ?? it)
                }
                return String(it)
              })
              .filter(Boolean)
              .join(', ')
          }
        }
        try {
          return JSON.stringify(v)
        } catch {
          return String(v)
        }
      })
    },
    [columns]
  )

  const exportRows = useMemo((): ExportCell[][] => {
    return processed.map(formatItemToExportRow)
  }, [processed, formatItemToExportRow])

  const resolveRowsForExport = async (): Promise<ExportCell[][]> => {
    if (onExportAll) {
      setExportLoading(true)
      try {
        let allItems = await onExportAll()
        if (searchTerm && !onSearch) {
          const q = searchTerm.toLowerCase()
          allItems = allItems.filter((item) =>
            [...columns.map((col) => String(col.key)), ...searchKeys].some((key) => {
              const v = getNestedValue(item as Record<string, unknown>, key)
              return v?.toString().toLowerCase().includes(q)
            })
          )
        }
        return allItems.map(formatItemToExportRow)
      } finally {
        setExportLoading(false)
      }
    }
    return exportRows
  }

  const handleExportAction = async (action: (rows: ExportCell[][]) => void) => {
    setExportOpen(false)
    const rowsToExport = await resolveRowsForExport()
    action(rowsToExport)
  }

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
      {showToolbar && (
        <div className="border-b border-gray-200 p-4 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              {title && (
                <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
              )}
              {description && (
                <p className="mt-1 text-sm text-gray-600">{description}</p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {customFilters}
              {searchEnabled && (
                <div className="relative min-w-[200px] flex-1 lg:max-w-xs lg:flex-initial">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    type="search"
                    placeholder={searchPlaceholder}
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value)
                      if (!isServer) setCurrentPage(1)
                    }}
                    className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-3 text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/25"
                  />
                </div>
              )}
              {(printable ?? !!exportFilename) && (
                <button
                  type="button"
                  disabled={exportLoading}
                  onClick={async () => {
                    const rowsToExport = await resolveRowsForExport()
                    printTable({
                      title: title ?? exportFilename,
                      headers: exportHeaders,
                      rows: rowsToExport,
                    })
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
                >
                  <Printer className="h-4 w-4 text-gray-500" />
                  Imprimer
                </button>
              )}
              {exportFilename && (
                <div className="relative">
                  <button
                    type="button"
                    disabled={exportLoading}
                    onClick={() => setExportOpen((v) => !v)}
                    className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    {exportLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    {exportLoading ? 'Exportation…' : 'Exporter'}
                    <ChevronDown className="h-4 w-4 text-gray-400" />
                  </button>
                  {exportOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-10"
                        onClick={() => setExportOpen(false)}
                      />
                      <div className="absolute left-0 sm:left-auto sm:right-0 z-20 mt-2 w-48 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
                      {[
                        {
                          key: 'csv',
                          label: 'CSV',
                          onClick: () => {
                            handleExportAction((rows) => {
                              exportToCsv({
                                filename: exportFilename,
                                headers: exportHeaders,
                                rows,
                              })
                            })
                          },
                        },
                        {
                          key: 'xlsx',
                          label: 'Excel (XLSX)',
                          onClick: () => {
                            handleExportAction((rows) => {
                              exportToXlsx({
                                filename: exportFilename,
                                headers: exportHeaders,
                                rows,
                                sheetName: exportFilename,
                              })
                            })
                          },
                        },
                        {
                          key: 'pdf',
                          label: 'PDF',
                          onClick: () => {
                            handleExportAction((rows) => {
                              exportToPdf({
                                filename: exportFilename,
                                title,
                                headers: exportHeaders,
                                rows,
                              })
                            })
                          },
                        },
                      ].map((it) => (
                        <button
                          key={it.key}
                          type="button"
                          onClick={() => {
                            it.onClick()
                          }}
                          className="block w-full px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50"
                        >
                          {it.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div 
        className="overflow-x-auto overflow-y-auto"
        style={{ maxHeight: maxHeight }}
      >
        <table className="min-w-full text-left text-sm border-separate border-spacing-0">
          <thead className={`border-b border-gray-200 bg-gray-50 ${stickyHeader ? 'sticky top-0 z-10' : ''}`}>
            <tr>
              {columns.map((column, index) => (
                <th
                  key={index}
                  className={`px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-600 border-b border-gray-200 ${
                    column.align === 'center'
                      ? 'text-center'
                      : column.align === 'right'
                        ? 'text-right'
                        : 'text-left'
                  } ${column.sortable ? 'cursor-pointer select-none hover:bg-gray-100' : ''} ${
                    stickyFirstColumn && index === 0 ? 'sticky left-0 z-20 bg-gray-50' : ''
                  }`}
                  onClick={() =>
                    column.sortable && handleSort(String(column.key))
                  }
                >
                  <span className="inline-flex items-center gap-1">
                    {column.label}
                    {column.sortable && (
                      <span className="flex flex-col leading-none">
                        <ChevronUp
                          className={`h-3 w-3 ${
                            sortColumn === column.key &&
                            sortDirection === 'asc'
                              ? 'text-[#3B82F6]'
                              : 'text-gray-300'
                          }`}
                        />
                        <ChevronDown
                          className={`-mt-1 h-3 w-3 ${
                            sortColumn === column.key &&
                            sortDirection === 'desc'
                              ? 'text-[#3B82F6]'
                              : 'text-gray-300'
                          }`}
                        />
                      </span>
                    )}
                  </span>
                </th>
              ))}
              {effectiveActions.length > 0 && (
                <th className="w-36 px-4 py-3 text-center text-xs font-semibold uppercase tracking-wide text-gray-600">
                  Actions
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-12 text-center">
                  <div className="flex items-center justify-center gap-3 text-gray-500">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#3B82F6] border-t-transparent" />
                    Chargement…
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td
                  colSpan={colCount}
                  className="px-4 py-10 text-center text-gray-500"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((item, rowIndex) => (
                <tr
                  key={rowKey(item, rowIndex)}
                  className="border-b border-gray-100 transition-colors hover:bg-gray-50/80"
                >
                  {columns.map((column, colIndex) => (
                    <td
                      key={colIndex}
                      className={`px-4 py-3 text-gray-900 border-b border-gray-100 ${
                        column.align === 'center'
                          ? 'text-center'
                          : column.align === 'right'
                            ? 'text-right'
                            : 'text-left'
                      } ${column.nowrap ? 'whitespace-nowrap' : ''} ${
                        stickyFirstColumn && colIndex === 0 ? 'sticky left-0 z-10 bg-white group-hover:bg-gray-50' : ''
                      }`}
                    >
                      {column.render
                        ? column.render(
                            getNestedValue(
                              item as Record<string, unknown>,
                              String(column.key)
                            ),
                            item
                          )
                        : String(
                            getNestedValue(
                              item as Record<string, unknown>,
                              String(column.key)
                            ) ?? ''
                          )}
                    </td>
                  ))}
                  {effectiveActions.length > 0 && (
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-center gap-1">
                        {effectiveActions.map((action, ai) => {
                          if (action.show && !action.show(item)) return null
                          const Icon = defaultActionIcon(action)
                          const button = (
                            <button
                              key={ai}
                              type="button"
                              title={action.label}
                              onClick={() => action.onClick(item)}
                              className={`rounded-lg p-2 transition-colors ${actionClass(action.variant)}`}
                            >
                              <Icon className="h-4 w-4" />
                            </button>
                          )
                          if (action.permission) {
                            return <Can key={ai} code={action.permission}>{button}</Can>
                          }
                          return button
                        })}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {!loading && rows.length > 0 && (isServer ? serverPagination.lastPage > 1 : pagination && totalPages > 1) && (
        <div className="flex flex-col gap-3 border-t border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {isServer ? (
                <>
                  {serverPagination.total} élément
                  {serverPagination.total > 1 ? 's' : ''} — page{' '}
                  {serverPagination.currentPage} / {serverPagination.lastPage}
                </>
              ) : (
                <>
                  {totalItems} élément{totalItems > 1 ? 's' : ''}
                  {pagination && (
                    <>
                      {' '}
                      · affichés {startIndex + 1}–
                      {Math.min(endIndex, totalItems)}
                    </>
                  )}
                </>
              )}
            </span>
            {showPageSizeSelector && (isServer ? !!serverPagination.onPageSizeChange : pagination) && (
              <label className="flex items-center gap-2 text-sm">
                <span className="text-gray-500">Par page</span>
                <select
                  value={isServer ? (serverPagination.pageSize ?? pageSize) : pageSize}
                  onChange={(e) => {
                    const n = Number(e.target.value)
                    if (isServer) {
                      serverPagination.onPageSizeChange?.(n)
                    } else {
                      setPageSize(n)
                      setCurrentPage(1)
                    }
                  }}
                  disabled={isServer && serverPagination.disabled}
                  className="rounded border border-gray-300 px-2 py-1 text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-1 focus:ring-[#3B82F6]"
                >
                  {pageSizeOptions.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex items-center gap-1">
            {isServer ? (
              <>
                <button
                  type="button"
                  disabled={
                    serverPagination.currentPage <= 1 ||
                    serverPagination.disabled
                  }
                  onClick={() => goToPage(serverPagination.currentPage - 1)}
                  className="rounded-lg border border-gray-300 p-2 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                  title="Page précédente"
                  aria-label="Page précédente"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
                <div className="flex items-center gap-1 px-1">
                  <input
                    type="number"
                    min={1}
                    max={serverPagination.lastPage}
                    value={jumpPageInput}
                    onChange={(e) => setJumpPageInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); handleJumpToPage() }
                    }}
                    placeholder={String(serverPagination.currentPage)}
                    disabled={serverPagination.disabled}
                    className="w-14 rounded border border-gray-300 px-1.5 py-1 text-center text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-1 focus:ring-[#3B82F6]"
                    title="Aller à la page"
                    aria-label="Aller à la page"
                  />
                  <span className="text-gray-500">/ {serverPagination.lastPage}</span>
                  <button
                    type="button"
                    onClick={handleJumpToPage}
                    disabled={serverPagination.disabled || !jumpPageInput}
                    className="rounded-lg border border-gray-300 px-2 py-1.5 text-xs font-medium hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Aller
                  </button>
                </div>
                <button
                  type="button"
                  disabled={
                    serverPagination.currentPage >= serverPagination.lastPage ||
                    serverPagination.disabled
                  }
                  onClick={() => goToPage(serverPagination.currentPage + 1)}
                  className="rounded-lg border border-gray-300 p-2 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                  title="Page suivante"
                  aria-label="Page suivante"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={effectivePage <= 1}
                  onClick={() => goToPage(1)}
                  className="rounded-lg border border-gray-300 p-2 hover:bg-white disabled:opacity-40"
                  title="Première page"
                  aria-label="Première page"
                >
                  <ChevronsLeft className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={effectivePage <= 1}
                  onClick={() => goToPage(effectivePage - 1)}
                  className="rounded-lg border border-gray-300 p-2 hover:bg-white disabled:opacity-40"
                  title="Page précédente"
                  aria-label="Page précédente"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
                <span className="px-2 font-medium">
                  {effectivePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={effectivePage >= totalPages}
                  onClick={() => goToPage(effectivePage + 1)}
                  className="rounded-lg border border-gray-300 p-2 hover:bg-white disabled:opacity-40"
                  title="Page suivante"
                  aria-label="Page suivante"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={effectivePage >= totalPages}
                  onClick={() => goToPage(totalPages)}
                  className="rounded-lg border border-gray-300 p-2 hover:bg-white disabled:opacity-40"
                  title="Dernière page"
                  aria-label="Dernière page"
                >
                  <ChevronsRight className="h-4 w-4" aria-hidden />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
