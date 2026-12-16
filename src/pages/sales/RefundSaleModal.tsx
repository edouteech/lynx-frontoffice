import { useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { fetchCashRegisters } from '../../api/cashRegisters'
import { fetchGeneralSetting } from '../../api/generalSettings'
import { fetchPaymentMethods } from '../../api/paymentMethods'
import { fetchSale, refundSale } from '../../api/sales'
import { getApiErrorMessage } from '../../lib/apiError'
import { successToast } from '../../lib/alerts'
import type { CashRegister, PaymentMethod, Sale } from '../../types/api'

function fmtMoney(v: number) {
  return v.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' CFA'
}

interface PaymentLine {
  paymentMethodId: string
  amount: string
}

// Remboursement TOTAL d'une vente depuis le back-office. Rattaché à une session de caisse ouverte
// SUR CET APPAREIL (même règle que la vente) : on ne touche jamais à la session d'un autre appareil.
export default function RefundSaleModal({
  saleId,
  onClose,
  onRefunded,
}: {
  saleId: number
  onClose: () => void
  onRefunded: (creditNote: Sale) => void
}) {
  const [sale, setSale] = useState<Sale | null>(null)
  const [registers, setRegisters] = useState<CashRegister[]>([])
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [registerId, setRegisterId] = useState('')
  const [lines, setLines] = useState<PaymentLine[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const detail = await fetchSale(saleId)
        const [registersRes, methodsRes, setting] = await Promise.all([
          fetchCashRegisters(1, 'active', detail.store_id, false, undefined, 100),
          fetchPaymentMethods(1, false, detail.store_id, 100),
          fetchGeneralSetting(),
        ])
        if (cancelled) return

        // « Compte client » : seulement si l'option est activée ET que la vente a un client à créditer.
        const accountAllowed = (setting.customer_account_payments ?? false) && detail.customer_id != null
        const usable = methodsRes.data.filter(
          m => m.status === 'active' && (!m.category?.deducts_customer_balance || accountAllowed)
        )

        // Caisses utilisables : session ouverte ET à nous (is_mine), jamais celle d'un autre appareil.
        const mine = registersRes.data.filter(r => r.open_session && r.open_session.is_mine !== false)

        setSale(detail)
        setMethods(usable)
        setRegisters(mine)
        const preferred = mine.find(r => r.id === detail.cash_register_id) ?? mine[0]
        setRegisterId(preferred ? String(preferred.id) : '')
        setLines([{ paymentMethodId: usable[0] ? String(usable[0].id) : '', amount: String(detail.total ?? 0) }])
      } catch (e) {
        if (!cancelled) setLoadError(getApiErrorMessage(e))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [saleId])

  const total = sale?.total ?? 0
  const allocated = useMemo(
    () => lines.reduce((sum, l) => sum + (parseFloat(l.amount) || 0), 0),
    [lines]
  )
  const remaining = Math.round((total - allocated) * 100) / 100

  const typeFacture = (sale?.type_facture ?? 'FV').toUpperCase()
  const blocker = !sale ? null
    : typeFacture !== 'FV' ? 'Seule une facture de vente peut être remboursée.'
    : sale.status !== 'confirmed' ? 'Seule une vente confirmée peut être remboursée.'
    : (sale.refunds?.length ?? 0) > 0 ? 'Cette facture a déjà été remboursée.'
    : registers.length === 0
      ? 'Aucune session de caisse ouverte sur cet appareil pour ce magasin. Ouvrez une session (page Caisses ou écran de vente), puis revenez rembourser.'
    : null

  const linesValid = lines.length > 0
    && lines.every(l => l.paymentMethodId !== '' && (parseFloat(l.amount) || 0) > 0)
    && Math.abs(remaining) < 0.005
  const canSubmit = !blocker && registerId !== '' && linesValid && !submitting

  const methodName = (id: string) => methods.find(m => String(m.id) === id)?.name ?? ''
  const usedIds = new Set(lines.map(l => l.paymentMethodId))

  function updateLine(index: number, patch: Partial<PaymentLine>) {
    setLines(prev => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  function addLine() {
    const free = methods.find(m => !usedIds.has(String(m.id)))
    if (!free) return
    setLines(prev => [...prev, { paymentMethodId: String(free.id), amount: String(Math.max(remaining, 0)) }])
  }

  async function handleSubmit() {
    if (!sale || !canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      const creditNote = await refundSale(sale.id, {
        cash_register_id: Number(registerId),
        payments: lines.map(l => ({ payment_method_id: Number(l.paymentMethodId), amount: parseFloat(l.amount) })),
      })
      successToast('Remboursement effectué', creditNote.invoice_number ?? undefined)
      onRefunded(creditNote)
    } catch (e) {
      setError(getApiErrorMessage(e))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">Rembourser la vente</h2>
          <button onClick={onClose} className="rounded-lg p-1 hover:bg-gray-100">
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </div>

        {loading && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
          </div>
        )}

        {loadError && (
          <div className="my-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{loadError}</div>
        )}

        {sale && !loading && (
          <>
            <p className="mb-4 text-sm text-gray-500">
              Facture <span className="font-mono font-semibold text-gray-700">{sale.invoice_number ?? `#${sale.id}`}</span>
              {sale.customer?.name ? ` · ${sale.customer.name}` : ''}
            </p>

            <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm">
              <ul className="space-y-1">
                {(sale.items ?? []).map(item => (
                  <li key={item.id} className="flex justify-between gap-3 text-gray-700">
                    <span className="truncate">{item.quantity} × {item.product_name}</span>
                    <span className="shrink-0 font-medium">{fmtMoney(item.quantity * item.unit_price)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex justify-between border-t border-gray-200 pt-2 font-semibold text-gray-900">
                <span>Montant à rembourser (total de la facture)</span>
                <span>{fmtMoney(total)}</span>
              </div>
            </div>

            {blocker ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{blocker}</div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Caisse (session ouverte)</label>
                  <select
                    value={registerId}
                    onChange={e => setRegisterId(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    {registers.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-gray-500">
                    Le remboursement est enregistré dans cette session. Les espèces rendues sortent du solde attendu de la caisse.
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Remboursé par</label>
                  <div className="space-y-2">
                    {lines.map((line, index) => (
                      <div key={index} className="flex items-center gap-2">
                        <select
                          value={line.paymentMethodId}
                          onChange={e => updateLine(index, { paymentMethodId: e.target.value })}
                          className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        >
                          {methods
                            .filter(m => String(m.id) === line.paymentMethodId || !usedIds.has(String(m.id)))
                            .map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={line.amount}
                          onChange={e => updateLine(index, { amount: e.target.value })}
                          aria-label={`Montant ${methodName(line.paymentMethodId)}`}
                          className="w-32 rounded-lg border border-gray-300 px-3 py-2.5 text-right text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        />
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines(prev => prev.filter((_, i) => i !== index))}
                            className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                            aria-label="Retirer ce moyen"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  {methods.some(m => !usedIds.has(String(m.id))) && (
                    <button
                      type="button"
                      onClick={addLine}
                      className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700"
                    >
                      <Plus className="h-4 w-4" />
                      Répartir sur un autre moyen
                    </button>
                  )}
                  <p className={`mt-2 text-sm ${Math.abs(remaining) < 0.005 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {Math.abs(remaining) < 0.005
                      ? 'Le total est complet.'
                      : remaining > 0
                        ? `Il reste ${fmtMoney(remaining)} à répartir.`
                        : `Dépassement de ${fmtMoney(-remaining)}.`}
                  </p>
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</div>
            )}

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={onClose}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                Annuler
              </button>
              {!blocker && (
                <button type="button" onClick={() => void handleSubmit()} disabled={!canSubmit}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  <RotateCcw className="h-4 w-4" />
                  Confirmer le remboursement
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
