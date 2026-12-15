import { useEffect, useRef, useState, type ReactNode, type UIEvent } from 'react'

/** Réponse paginée minimale attendue du serveur (compatible avec `Paginated<T>`). */
export interface SearchPage<T> {
  data: T[]
  current_page: number
  last_page: number
}

interface ServerSearchSelectProps<T extends { id: number | string }> {
  /** Texte affiché dans le champ pour la valeur sélectionnée ('' = aucune). */
  valueLabel: string
  /** Interroge le serveur : page demandée et texte saisi (vide = liste complète paginée). */
  fetchPage: (page: number, query: string) => Promise<SearchPage<T>>
  renderOption: (item: T) => ReactNode
  onSelect: (item: T) => void
  /** Appelé avec chaque lot reçu (ex. pour mémoriser les éléments déjà vus). */
  onLoaded?: (items: T[]) => void
  /** Option « aucun » en tête de liste (ex. « — Anonyme — »). */
  clearOption?: { label: string; onClear: () => void }
  /** Contenu ajouté en bas de la liste ; `close` ferme le menu. */
  footer?: (close: () => void) => ReactNode
  /** Changer cette valeur relance la recherche (ex. magasin sélectionné). */
  resetKey?: unknown
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  className?: string
}

const DEBOUNCE_MS = 300

/**
 * Liste déroulante à recherche **côté serveur**, sur le modèle du sélecteur d'articles de la
 * vente : résultats paginés, attente de 300 ms après la frappe, réponses périmées ignorées et
 * chargement de la page suivante en bas de liste. Aucun filtre local : tout élément de la base
 * reste trouvable, quel que soit le volume.
 */
export default function ServerSearchSelect<T extends { id: number | string }>({
  valueLabel,
  fetchPage,
  renderOption,
  onSelect,
  onLoaded,
  clearOption,
  footer,
  resetKey,
  placeholder,
  searchPlaceholder = 'Rechercher…',
  emptyText = 'Aucun résultat.',
  disabled = false,
  className = '',
}: ServerSearchSelectProps<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<T[]>([])
  const [page, setPage] = useState(1)
  const [lastPage, setLastPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // Dernières valeurs des props, lues dans les effets sans les relancer à chaque rendu parent.
  const fetchPageRef = useRef(fetchPage)
  const onLoadedRef = useRef(onLoaded)
  useEffect(() => {
    fetchPageRef.current = fetchPage
    onLoadedRef.current = onLoaded
  })
  // Numéro de la dernière recherche lancée : toute réponse plus ancienne est ignorée.
  const requestId = useRef(0)

  // Fermeture au clic en dehors.
  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [open])

  // Recherche serveur (anti-rebond) tant que le menu est ouvert.
  useEffect(() => {
    if (!open) return
    const id = ++requestId.current
    const q = query.trim()
    const timeout = setTimeout(
      () => {
        setLoading(true)
        fetchPageRef
          .current(1, q)
          .then(res => {
            if (id !== requestId.current) return
            setResults(res.data)
            setPage(res.current_page)
            setLastPage(res.last_page)
            onLoadedRef.current?.(res.data)
          })
          .catch(() => {
            if (id === requestId.current) setResults([])
          })
          .finally(() => {
            if (id === requestId.current) setLoading(false)
          })
      },
      q ? DEBOUNCE_MS : 0
    )
    return () => clearTimeout(timeout)
  }, [open, query, resetKey])

  function handleScroll(e: UIEvent<HTMLDivElement>) {
    const el = e.currentTarget
    if (el.scrollHeight - el.scrollTop - el.clientHeight > 40) return
    if (loading || loadingMore || page >= lastPage) return
    const id = requestId.current
    setLoadingMore(true)
    fetchPageRef
      .current(page + 1, query.trim())
      .then(res => {
        if (id !== requestId.current) return
        setResults(prev => {
          const seen = new Set(prev.map(r => r.id))
          return [...prev, ...res.data.filter(r => !seen.has(r.id))]
        })
        setPage(res.current_page)
        setLastPage(res.last_page)
        onLoadedRef.current?.(res.data)
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false))
  }

  function close() {
    setOpen(false)
    setQuery('')
  }

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <input
        type="text"
        value={valueLabel}
        readOnly
        disabled={disabled}
        onClick={() => !disabled && (open ? close() : setOpen(true))}
        placeholder={placeholder}
        className="w-full cursor-pointer rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm placeholder-gray-400 transition focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-500"
      />

      {open && !disabled && (
        <div
          className="absolute z-[9999] mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg"
          onScroll={handleScroll}
        >
          <div className="sticky top-0 border-b border-gray-100 bg-white p-2">
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder-gray-400 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
              autoFocus
            />
          </div>

          {clearOption && (
            <button
              type="button"
              onClick={() => {
                clearOption.onClear()
                close()
              }}
              className="w-full px-3 py-2 text-left text-sm italic text-gray-500 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none"
            >
              {clearOption.label}
            </button>
          )}

          {loading ? (
            <div className="px-3 py-4 text-center text-sm text-gray-400">Recherche…</div>
          ) : results.length === 0 ? (
            <div className="px-3 py-4 text-center text-sm text-gray-400">{emptyText}</div>
          ) : (
            <>
              {results.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect(item)
                    close()
                  }}
                  className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 focus:bg-gray-50 focus:outline-none"
                >
                  {renderOption(item)}
                </button>
              ))}
              {loadingMore && (
                <div className="px-3 py-2 text-center text-xs text-gray-400">Chargement…</div>
              )}
            </>
          )}

          {footer?.(close)}
        </div>
      )}
    </div>
  )
}
