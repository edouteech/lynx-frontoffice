import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Eye, FileText, Filter, HandCoins, Plus, RotateCcw, Store as StoreIcon, UserRound } from 'lucide-react'
import DataTable, { type Action, type Column } from '../../components/DataTable'
import { DateRangePicker } from '../../components/DateRangePicker'
import { useGeneralSetting } from '../../contexts/useGeneralSetting'
import { fetchSales } from '../../api/sales'
import { fetchStores } from '../../api/stores'
import { fetchUsers } from '../../api/users'
import { getApiErrorMessage } from '../../lib/apiError'
import type { Sale, Store, User } from '../../types/api'

function todayISO() {
  return new Date().toISOString().slice(0, 10)
}

function firstOfMonthISO() {
  const d = new Date()
  d.setDate(1)
  return d.toISOString().slice(0, 10)
}

// Rachats d'articles (type RA) : liste propre à cet écran, jamais mélangée à la liste des ventes.
export default function BuybacksIndex() {
  const navigate = useNavigate()
  const { generalSetting } = useGeneralSetting()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [searchQuery, setSearchQuery] = useState('')
  const [paginated, setPaginated] = useState<{
    data: Sale[]
    current_page: number
    last_page: number
    total: number
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [from, setFrom] = useState(firstOfMonthISO() + 'T00:00')
  const [to, setTo] = useState(todayISO() + 'T23:59')
  const [appliedFrom, setAppliedFrom] = useState<string | null>(null)
  const [appliedTo, setAppliedTo] = useState<string | null>(null)

  const [stores, setStores] = useState<Store[]>([])
  const [storeId, setStoreId] = useState('')
  const [appliedStoreId, setAppliedStoreId] = useState('')

  // Employé : le rachat garde le nom du vendeur (utilisateur connecté, ou caissier de la caisse). La liste des
  // employés exige le droit de gestion des employés : sans lui, le filtre est simplement masqué.
  const [employees, setEmployees] = useState<User[]>([])
  const [employee, setEmployee] = useState('')
  const [appliedEmployee, setAppliedEmployee] = useState('')

  useEffect(() => {
    fetchStores(1).then(res => setStores(res.data)).catch(() => {})
    fetchUsers(1, undefined, 200).then(res => setEmployees(res.data)).catch(() => {})
  }, [])

  const load = useCallback(async (p: number) => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchSales({
        page: p,
        per_page: pageSize,
        type_facture: 'RA',
        search: searchQuery.trim() || null,
        from: appliedFrom,
        to: appliedTo,
        store_id: appliedStoreId ? Number(appliedStoreId) : null,
        seller_name: appliedEmployee || null,
      })
      setPaginated({ data: res.data, current_page: res.current_page, last_page: res.last_page, total: res.total })
    } catch (e) {
      setError(getApiErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [appliedFrom, appliedTo, appliedStoreId, appliedEmployee, pageSize, searchQuery])

  useEffect(() => { void load(page) }, [page, load])
  useEffect(() => { setPage(1) }, [searchQuery, pageSize])

  const applyFilters = useCallback(() => {
    setAppliedFrom(from)
    setAppliedTo(to)
    setAppliedStoreId(storeId)
    setAppliedEmployee(employee)
    setPage(1)
  }, [from, to, storeId, employee])

  const clearFilters = useCallback(() => {
    setAppliedFrom(null)
    setAppliedTo(null)
    setFrom(firstOfMonthISO() + 'T00:00')
    setTo(todayISO() + 'T23:59')
    setStoreId('')
    setAppliedStoreId('')
    setEmployee('')
    setAppliedEmployee('')
    setPage(1)
  }, [])

  const filterActive = appliedFrom !== null || appliedTo !== null || appliedStoreId !== '' || appliedEmployee !== ''

  const columns: Column<Sale>[] = useMemo(() => [
    {
      key: 'invoice_number',
      label: 'N° rachat',
      exportValue: (row) => row.invoice_number ?? `#${String(row.id).padStart(4, '0')}`,
      render: (v, row) => (
        <span className="font-mono font-semibold text-gray-700">
          {(v as string) ?? `#${String(row.id).padStart(4, '0')}`}
        </span>
      ),
    },
    {
      key: 'store',
      label: 'Magasin',
      exportValue: (row) => row.store?.name ?? '—',
      render: (_, row) => <span className="font-medium text-gray-800">{row.store?.name ?? '—'}</span>,
    },
    {
      key: 'customer',
      label: 'Client',
      exportValue: (row) => row.customer?.name ?? 'Anonyme',
      render: (_, row) => row.customer?.name
        ? <span className="text-gray-700">{row.customer.name}</span>
        : <span className="text-gray-400 italic">Anonyme</span>,
    },
    {
      key: 'sale_date',
      label: 'Date',
      exportValue: (row) => row.sale_date ? new Date(String(row.sale_date)).toLocaleDateString('fr-FR') : '—',
      render: v => v ? new Date(String(v)).toLocaleDateString('fr-FR') : <span className="text-gray-400">—</span>,
    },
    {
      key: 'total',
      label: 'Montant sorti',
      exportValue: (row) => `${(row.total ?? 0).toLocaleString('fr-FR')} CFA`,
      render: (_, row) => (
        <span className="font-semibold text-red-600">− {(row.total ?? 0).toLocaleString('fr-FR')} CFA</span>
      ),
    },
  ], [])

  const actions: Action<Sale>[] = useMemo(() => [
    {
      label: 'Voir',
      icon: Eye,
      variant: 'primary',
      onClick: s => navigate(`/sales/${s.id}/edit`),
    },
    {
      label: 'Document',
      icon: FileText,
      onClick: s => navigate(`/sales/${s.id}/invoice`),
    },
  ], [navigate])

  // Réglage d'entreprise : sans lui, le rachat n'existe pas (l'API le refuse aussi).
  if (generalSetting && !generalSetting.item_buybacks) {
    return (
      <div className="space-y-4">
        <h1 className="text-3xl font-semibold text-gray-900">Rachats</h1>
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Le rachat d'articles n'est pas activé pour cette entreprise. Activez-le dans Paramètres, Général.
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Rachats</h1>
          <p className="mt-1 text-gray-600">Articles repris à vos clients, payés en espèces depuis la caisse.</p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/rachats/nouveau')}
          className="inline-flex w-fit items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-sm font-medium text-white hover:bg-[#2563EB]"
        >
          <Plus className="h-4 w-4" />
          <HandCoins className="h-4 w-4" />
          Nouveau rachat
        </button>
      </header>

      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-4">
            <div className="mb-1 text-xs font-semibold text-gray-600">Période</div>
            <DateRangePicker from={from} to={to} onRangeChange={(f, t) => { setFrom(f); setTo(t) }} />
          </div>
          <label className="lg:col-span-3">
            <div className="mb-1 text-xs font-semibold text-gray-600">Magasin</div>
            <div className="relative">
              <StoreIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <select
                aria-label="Magasin"
                value={storeId}
                onChange={e => setStoreId(e.target.value)}
                className="w-full appearance-none rounded-lg border border-gray-300 bg-white py-2 pl-10 pr-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
              >
                <option value="">Tous les magasins</option>
                {stores.map(s => (
                  <option key={s.id} value={String(s.id)}>{s.name}</option>
                ))}
              </select>
            </div>
          </label>
          {employees.length > 0 && (
            <label className="lg:col-span-3">
              <div className="mb-1 text-xs font-semibold text-gray-600">Employé</div>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <select
                  aria-label="Employé"
                  value={employee}
                  onChange={e => setEmployee(e.target.value)}
                  className="w-full appearance-none rounded-lg border border-gray-300 bg-white py-2 pl-10 pr-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                >
                  <option value="">Tous les employés</option>
                  {employees.map(u => (
                    <option key={u.id} value={u.name}>{u.name}</option>
                  ))}
                </select>
              </div>
            </label>
          )}
          <div className="flex gap-2 lg:col-span-2">
            {filterActive && (
              <button
                type="button"
                onClick={clearFilters}
                title="Réinitialiser les filtres"
                aria-label="Réinitialiser les filtres"
                className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={applyFilters}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#3B82F6] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#2563EB]"
            >
              <Filter className="h-4 w-4" />
              Filtrer
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      <DataTable<Sale>
        data={paginated?.data ?? []}
        columns={columns}
        actions={actions}
        loading={loading && !paginated}
        searchable
        searchPlaceholder="Rechercher un rachat…"
        onSearch={setSearchQuery}
        exportFilename="rachats"
        onExportAll={async () => {
          const res = await fetchSales({
            per_page: -1,
            type_facture: 'RA',
            search: searchQuery.trim() || null,
            from: appliedFrom,
            to: appliedTo,
            store_id: appliedStoreId ? Number(appliedStoreId) : null,
            seller_name: appliedEmployee || null,
          })
          return res.data
        }}
        pageSizeOptions={[5, 10, 25, 50, 100]}
        serverPagination={
          paginated
            ? {
                currentPage: paginated.current_page,
                lastPage: paginated.last_page,
                total: paginated.total,
                pageSize,
                onPageChange: p => setPage(p),
                onPageSizeChange: setPageSize,
                disabled: loading,
              }
            : undefined
        }
        emptyMessage="Aucun rachat enregistré"
      />
    </div>
  )
}
