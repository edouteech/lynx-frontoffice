import { confirmDialog } from '../../lib/alerts'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import DataTable, { type Action, type Column } from '../../components/DataTable'
import { fetchCashRegisters, restoreCashRegister } from '../../api/cashRegisters'
import { getApiErrorMessage } from '../../lib/apiError'
import type { CashRegister } from '../../types/api'

export default function TrashCashRegisters() {
  const [page, setPage] = useState(1)
  // Recherche côté serveur (la liste est paginée : un filtre local raterait les autres pages).
  const [searchQuery, setSearchQuery] = useState('')
  const [paginated, setPaginated] = useState<{
    data: CashRegister[]
    current_page: number
    last_page: number
    total: number
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchCashRegisters(page, undefined, undefined, true, searchQuery)
      setPaginated({
        data: res.data,
        current_page: res.current_page,
        last_page: res.last_page,
        total: res.total,
      })
    } catch (e) {
      setError(getApiErrorMessage(e))
      setPaginated(null)
    } finally {
      setLoading(false)
    }
  }, [page, searchQuery])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const handleRestore = useCallback(
    async (r: CashRegister) => {
      const ok = await confirmDialog({
        title: 'Restaurer la caisse',
        text: `Restaurer la caisse « ${r.name} » ?`,
        confirmButtonText: 'Restaurer',
      })
      if (!ok) return
      setError(null)
      setSuccess(null)
      try {
        await restoreCashRegister(r.id)
        setSuccess(`La caisse « ${r.name} » a été restaurée avec succès.`)
        void loadData()
      } catch (err) {
        setError(getApiErrorMessage(err))
      }
    },
    [loadData]
  )

  const columns: Column<CashRegister>[] = useMemo(
    () => [
      { key: 'name', label: 'Nom', sortable: true },
      {
        key: 'store.name',
        label: 'Magasin',
        sortable: true,
        render: (_, r) => r.store?.name ?? <span className="text-gray-400">—</span>,
      },
      {
        key: 'status',
        label: 'Statut',
        sortable: true,
        render: (v) => (
          <span className="capitalize text-gray-700">{String(v)}</span>
        ),
      },
    ],
    []
  )

  const actions: Action<CashRegister>[] = useMemo(
    () => [
      {
        label: 'Restaurer',
        icon: RotateCcw,
        variant: 'primary',
        onClick: (r) => void handleRestore(r),
      },
    ],
    [handleRestore]
  )

  return (
    <div className="space-y-6">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold text-gray-900">Corbeille - Caisses</h1>
        <p className="mt-1 text-gray-600">
          Liste des caisses supprimées. Vous pouvez les restaurer pour les rendre à nouveau actives.
        </p>
      </header>

      {error && (
        <div
          className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          {error}
        </div>
      )}

      {success && (
        <div
          className="mb-6 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
          role="alert"
        >
          {success}
        </div>
      )}

      <DataTable<CashRegister>
        data={paginated?.data ?? []}
        columns={columns}
        actions={actions}
        loading={loading && !paginated}
        exportFilename="caisses_supprimees"
        onExportAll={async () => {
          const res = await fetchCashRegisters(1, undefined, undefined, true, undefined, -1)
          return res.data
        }}
        searchable
        searchPlaceholder="Rechercher une caisse supprimée…"
        onSearch={q => {
          setSearchQuery(q)
          setPage(1)
        }}
        pagination={false}
        serverPagination={
          paginated
            ? {
                currentPage: paginated.current_page,
                lastPage: paginated.last_page,
                total: paginated.total,
                onPageChange: setPage,
                disabled: loading,
              }
            : undefined
        }
        emptyMessage="Aucune caisse dans la corbeille."
        getRowId={(r) => r.id}
      />
    </div>
  )
}
