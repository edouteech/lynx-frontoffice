import { useEffect, useMemo, useState } from 'react'
import Swal from 'sweetalert2'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, FileText, HandCoins, Loader2, Plus, Trash2 } from 'lucide-react'
import Modal from '../../components/Modal'
import { PhoneInput } from '../../components/PhoneInput'
import CashRegisterSetupScreens from '../../components/CashRegisterSetupScreens'
import ServerSearchSelect from '../../components/ServerSearchSelect'
import { useAuth } from '../../contexts/useAuth'
import { createBuyback } from '../../api/sales'
import { createCustomer, fetchCustomers } from '../../api/customer'
import { fetchItemCategories } from '../../api/itemCategories'
import { fetchPaymentMethods } from '../../api/paymentMethods'
import { fetchProducts } from '../../api/products'
import { getApiErrorMessage } from '../../lib/apiError'
import { successToast } from '../../lib/alerts'
import { isBeninCountry } from '../../lib/dgi'
import { useCashRegisterSetup } from '../../lib/useCashRegisterSetup'
import { hasPermissionCode } from '../../lib/permissions'
import type { Customer, ItemCategory, PaymentMethod, Product } from '../../types/api'

function fmtMoney(v: number) {
  return v.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' CFA'
}

interface BuybackLine {
  product: Product
  quantity: string
  unitPrice: string
  description: string
}

// Rachat d'article depuis le back-office, comme à la caisse : prix de reprise libre par article,
// pas de TVA (HT = TTC), paiement en espèces uniquement (l'argent sort du tiroir), jamais de DGI.
// Rattaché à une session ouverte SUR CET APPAREIL : on ne touche jamais à la session d'un autre appareil.
export default function NewBuybackPage() {
  const navigate = useNavigate()
  const { currentOrganization, user, activeOrganizationId } = useAuth()
  const isBenin = isBeninCountry(currentOrganization?.country)

  // Même parcours que la vente (magasin, caisse, session) et même mémoire : voir useCashRegisterSetup.
  // Pas de « sans caisse » ici : l'argent du rachat sort d'une caisse.
  const setup = useCashRegisterSetup({ allowNoRegister: false })
  const { step, cashRegisters, cashRegisterId: registerId, resetSelection } = setup
  const loading = step === 'loading'

  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [methodsLoaded, setMethodsLoaded] = useState(false)
  const [methodId, setMethodId] = useState('')
  const [lines, setLines] = useState<BuybackLine[]>([])
  const [categories, setCategories] = useState<ItemCategory[]>([])
  const [categoryId, setCategoryId] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [addQty, setAddQty] = useState('1')
  const [addPrice, setAddPrice] = useState('')

  // Créer un client depuis le rachat : mêmes droits que l'API (stores.manage ou customers.manage).
  const canCreateCustomer =
    hasPermissionCode(user, activeOrganizationId, 'admin_panel.stores.manage') ||
    hasPermissionCode(user, activeOrganizationId, 'admin_panel.customers.manage')
  const [showCustomerModal, setShowCustomerModal] = useState(false)
  const [newCustomerName, setNewCustomerName] = useState('')
  const [newCustomerPhone, setNewCustomerPhone] = useState('')
  const [newCustomerEmail, setNewCustomerEmail] = useState('')
  const [creatingCustomer, setCreatingCustomer] = useState(false)
  const [customerError, setCustomerError] = useState<string | null>(null)
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const register = cashRegisters.find(r => String(r.id) === registerId) ?? null
  const storeId = register?.store_id ?? null

  // Numéro prévu : même logique que la vente (suite de la session de la caisse). L'API reste maître du numéro final.
  const nextNumber = register
    ? `RACH-${register.id}W-${String((register.open_session?.invoice_count ?? 0) + 1).padStart(6, '0')}`
    : null

  // Moyens « espèces » du magasin de la caisse choisie.
  useEffect(() => {
    setMethodsLoaded(false)
    if (storeId == null) {
      setMethods([])
      setMethodId('')
      return
    }
    let cancelled = false
    fetchPaymentMethods(1, false, storeId, 100)
      .then(res => {
        if (cancelled) return
        const cash = res.data.filter(m => m.status === 'active' && m.category?.is_cash)
        setMethods(cash)
        setMethodId(cash[0] ? String(cash[0].id) : '')
        setMethodsLoaded(true)
      })
      .catch(e => { if (!cancelled) setError(getApiErrorMessage(e)) })
    return () => { cancelled = true }
  }, [storeId])

  useEffect(() => {
    fetchItemCategories(1, false, 200).then(res => setCategories(res.data)).catch(() => {})
  }, [])

  // Changer de magasin change la liste d'articles proposée : on repart d'un ticket vide.
  useEffect(() => {
    setLines([])
    setSelectedProduct(null)
  }, [storeId])

  const rawTotal = useMemo(
    () => lines.reduce((sum, l) => sum + (parseFloat(l.quantity) || 0) * (parseFloat(l.unitPrice) || 0), 0),
    [lines]
  )
  // Même arrondi que l'API : franc supérieur au Bénin, 2 décimales ailleurs.
  const total = isBenin ? Math.ceil(rawTotal - 1e-6) : Math.round(rawTotal * 100) / 100

  const linesValid = lines.length > 0
    && lines.every(l => (parseFloat(l.quantity) || 0) > 0 && (parseFloat(l.unitPrice) || 0) > 0)

  const blocker = methodsLoaded && methods.length === 0 && storeId != null
    ? 'Ce magasin n\'a aucun moyen de paiement « espèces » actif : un rachat se règle uniquement en espèces.'
    : null

  const canSubmit = !blocker && registerId !== '' && methodId !== '' && linesValid && !submitting

  function handleAddItem() {
    if (!selectedProduct) return
    const qty = parseFloat(addQty) || 0
    const price = parseFloat(addPrice) || 0
    if (qty <= 0 || price <= 0) {
      setError('Indiquez une quantité et un prix de reprise supérieurs à 0.')
      return
    }
    setError(null)
    const product = selectedProduct
    setLines(prev => {
      const existing = prev.findIndex(l => l.product.id === product.id)
      if (existing >= 0) {
        return prev.map((l, i) => (i === existing
          ? { ...l, quantity: String((parseFloat(l.quantity) || 0) + qty), unitPrice: String(price) }
          : l))
      }
      return [...prev, { product, quantity: String(qty), unitPrice: String(price), description: '' }]
    })
    setSelectedProduct(null)
    setAddQty('1')
    setAddPrice('')
  }

  function updateLine(index: number, patch: Partial<BuybackLine>) {
    setLines(prev => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  async function handleCreateCustomer() {
    if (!newCustomerName.trim()) {
      setCustomerError('Le nom du client est requis.')
      return
    }
    setCreatingCustomer(true)
    setCustomerError(null)
    try {
      const created = await createCustomer({
        name: newCustomerName.trim(),
        phone: newCustomerPhone.trim() || null,
        email: newCustomerEmail.trim() || null,
      })
      setCustomer(created)
      setShowCustomerModal(false)
      successToast('Client créé', created.name)
    } catch (e) {
      setCustomerError(getApiErrorMessage(e))
    } finally {
      setCreatingCustomer(false)
    }
  }

  async function handleSubmit() {
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      const buyback = await createBuyback({
        cash_register_id: Number(registerId),
        payment_method_id: Number(methodId),
        customer_id: customer?.id ?? null,
        note: note.trim() || null,
        items: lines.map(l => ({
          product_id: l.product.id,
          quantity: parseFloat(l.quantity),
          unit_price: parseFloat(l.unitPrice),
          description: l.description.trim() || null,
        })),
      })
      successToast('Rachat enregistré', buyback.invoice_number ?? undefined)
      navigate('/rachats')
    } catch (e) {
      setError(getApiErrorMessage(e))
    } finally {
      setSubmitting(false)
    }
  }

  const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20'
  const thClass = 'px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500'
  const ready = !blocker

  // Parcours magasin / caisse / session partagé avec la vente.
  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-[#3B82F6]" />
      </div>
    )
  }
  if (step !== 'ready') return <CashRegisterSetupScreens setup={setup} action="racheter" />

  async function handleChangeRegister() {
    const result = await Swal.fire({
      title: 'Changer de caisse ?',
      text: 'La sélection du magasin et de la caisse sera réinitialisée.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#0F2E4A',
      cancelButtonColor: '#6B7280',
      confirmButtonText: 'Oui, changer',
      cancelButtonText: 'Annuler',
    })
    if (result.isConfirmed) resetSelection()
  }

  return (
    <div className="space-y-4 pb-8">
      {/* ── Header sticky ───────────────────────────────────────────────── */}
      <div className="sticky top-0 z-20 rounded-xl border border-gray-200 bg-white/95 shadow-sm backdrop-blur-sm">
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/rachats')}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
              aria-label="Retour à la liste des rachats"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-gray-900">Nouveau rachat</h1>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">Brouillon</span>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => navigate('/rachats')}
              className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 sm:flex-none sm:px-4 sm:text-sm"
            >
              Annuler
            </button>
            {ready && (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!canSubmit}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 sm:flex-none sm:gap-2 sm:text-sm"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <HandCoins className="h-4 w-4" />}
                Valider le rachat
              </button>
            )}
          </div>
        </div>
      </div>

      {blocker && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{blocker}</div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div>
      )}

      {ready && (
        <>
          {/* ══════════════════ MAGASIN / CAISSE ════════════════════════════ */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-6 py-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">Magasin :</span>
                <span className="font-bold text-gray-900">{register?.store?.name ?? '—'}</span>
              </div>
              <div className="hidden h-4 w-px bg-gray-300 sm:block" />
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">Caisse :</span>
                <span className="font-bold text-gray-900">{register?.name ?? '—'}</span>
              </div>
              <div className="hidden h-4 w-px bg-gray-300 sm:block" />
              <div className="flex items-center gap-1.5 text-emerald-700">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                <span className="text-xs font-semibold">Session active</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleChangeRegister()}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              Changer de caisse
            </button>
          </div>

          {/* ══════════════════ EN-TÊTE ═════════════════════════════════════ */}
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="flex justify-center pb-4 pt-8">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#EFF6FF]">
                <HandCoins className="h-10 w-10 text-[#0F2E4A]" />
              </div>
            </div>

            <div className="space-y-4 px-6 pb-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Client</label>
                  <ServerSearchSelect<Customer>
                    valueLabel={customer?.name ?? ''}
                    placeholder="Anonyme..."
                    searchPlaceholder="Rechercher un client..."
                    emptyText="Aucun client trouvé."
                    fetchPage={(page, q) => fetchCustomers(page, q || undefined, false, 20)}
                    renderOption={c => <div className="font-medium text-gray-900">{c.name}</div>}
                    onSelect={c => setCustomer(c)}
                    clearOption={{ label: '— Anonyme —', onClear: () => setCustomer(null) }}
                    footer={close =>
                      canCreateCustomer ? (
                        <button
                          type="button"
                          onClick={() => {
                            close()
                            setNewCustomerName('')
                            setNewCustomerPhone('')
                            setNewCustomerEmail('')
                            setCustomerError(null)
                            setShowCustomerModal(true)
                          }}
                          className="mt-1 w-full border-t border-gray-100 px-3 py-2 text-left text-sm font-semibold text-blue-600 hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
                        >
                          <div className="flex items-center gap-2">
                            <Plus className="h-4 w-4" />
                            Nouveau client
                          </div>
                        </button>
                      ) : null
                    }
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Moyen de paiement</label>
                  {methods.length > 1 ? (
                    <select value={methodId} onChange={e => setMethodId(e.target.value)} className={inputClass}>
                      {methods.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  ) : (
                    <div className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-700">
                      {methods[0]?.name ?? '—'}
                    </div>
                  )}
                </div>
              </div>

              {nextNumber && (
                <div className="flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-4 py-2 text-sm">
                  <FileText className="h-4 w-4 shrink-0 text-blue-500" />
                  <span className="text-blue-700">N° de rachat prévu :</span>
                  <span className="font-mono font-semibold text-blue-900">{nextNumber}</span>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-sm font-medium text-gray-700">Note</label>
                <input type="text" value={note} onChange={e => setNote(e.target.value)} maxLength={1000}
                  placeholder="Remarques…" className={inputClass} />
              </div>
            </div>
          </div>

          {/* ══════════════════ AJOUT D'ARTICLE ═════════════════════════════ */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-6 py-3">
              <p className="text-sm font-semibold text-gray-700">Ajout d'un article</p>
            </div>
            <div className="p-4 sm:p-6">
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-full sm:w-44">
                  <label className="mb-1.5 block text-xs font-medium text-gray-600">Catégorie</label>
                  <select
                    value={categoryId}
                    onChange={e => { setCategoryId(e.target.value); setSelectedProduct(null) }}
                    className={inputClass}
                  >
                    <option value="">Toutes</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>

                <div className="w-full sm:min-w-[200px] sm:flex-1">
                  <label className="mb-1.5 block text-xs font-medium text-gray-600">
                    Article <span className="text-red-500">*</span>
                  </label>
                  <ServerSearchSelect<Product>
                    valueLabel={selectedProduct?.name ?? ''}
                    placeholder="Sélectionner un produit..."
                    searchPlaceholder="Rechercher un produit..."
                    emptyText="Aucun produit trouvé."
                    resetKey={`${storeId}-${categoryId}`}
                    fetchPage={(page, q) => fetchProducts({
                      page,
                      per_page: 20,
                      store_id: storeId,
                      category_id: categoryId ? Number(categoryId) : null,
                      search: q || undefined,
                    })}
                    renderOption={p => (
                      <div>
                        <div className="font-medium text-gray-900">{p.name}</div>
                        {p.sku && <div className="text-xs text-gray-500">SKU: {p.sku}</div>}
                      </div>
                    )}
                    onSelect={p => {
                      setSelectedProduct(p)
                      setAddPrice(String(p.store_selling_price ?? p.selling_price ?? ''))
                    }}
                  />
                </div>

                <div className="flex-1 sm:w-28 sm:flex-none">
                  <label className="mb-1.5 block text-xs font-medium text-gray-600">Quantité</label>
                  <input
                    type="number"
                    min="0"
                    step={selectedProduct?.sold_by === 'weight' ? '0.001' : '1'}
                    value={addQty}
                    onChange={e => setAddQty(e.target.value)}
                    placeholder="1"
                    className={inputClass}
                  />
                </div>

                <div className="flex-1 sm:w-40 sm:flex-none">
                  <label className="mb-1.5 block text-xs font-medium text-gray-600">Prix de reprise (CFA)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={addPrice}
                    onChange={e => setAddPrice(e.target.value)}
                    placeholder="0.00"
                    className={inputClass}
                  />
                </div>

                <button
                  type="button"
                  onClick={handleAddItem}
                  disabled={!selectedProduct}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F2E4A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1a4068] disabled:opacity-40 sm:w-auto"
                >
                  <Plus className="h-4 w-4" /> Ajouter
                </button>
              </div>
            </div>
          </div>

          {/* ══════════════════ ARTICLES DU RACHAT ══════════════════════════ */}
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-6 py-3">
              <p className="text-sm font-semibold text-gray-700">Articles du rachat</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className={`${thClass} text-left`}>Article</th>
                    <th className={`${thClass} text-left`}>Catégorie</th>
                    <th className={`${thClass} text-right`}>Stock dispo.</th>
                    <th className={`${thClass} text-right`}>Quantité</th>
                    <th className={`${thClass} text-right`}>Stock après</th>
                    <th className={`${thClass} whitespace-nowrap text-right`}>
                      Stock magasin <span className="block font-normal normal-case text-gray-400">(au moment du rachat)</span>
                    </th>
                    <th className={`${thClass} whitespace-nowrap text-right`}>
                      Stock global <span className="block font-normal normal-case text-gray-400">(au moment du rachat)</span>
                    </th>
                    <th className={`${thClass} text-right`}>Prix de reprise</th>
                    <th className={`${thClass} text-right`}>Total</th>
                    <th className="w-10 px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {lines.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-12 text-center">
                        <div className="flex flex-col items-center gap-2 text-gray-400">
                          <HandCoins className="h-10 w-10" />
                          <span className="text-sm">Aucun article dans ce rachat</span>
                        </div>
                      </td>
                    </tr>
                  ) : lines.map((line, index) => {
                    const qty = parseFloat(line.quantity) || 0
                    const lineTotal = qty * (parseFloat(line.unitPrice) || 0)
                    // Stock du magasin de la caisse. Un rachat remet l'article en stock : après = dispo + quantité.
                    const tracksStock = line.product.track_inventory !== false
                    const stockNow = line.product.store_stock_quantity != null
                      ? Number(line.product.store_stock_quantity)
                      : null
                    const stockAfter = tracksStock && stockNow != null ? stockNow + qty : null
                    const stockGlobal = tracksStock && line.product.stock_quantity != null
                      ? Number(line.product.stock_quantity)
                      : null
                    return (
                      <tr key={line.product.id}>
                        <td className="px-4 py-3">
                          <div className="font-medium text-gray-900">{line.product.name}</div>
                          {line.product.sku && <div className="text-xs text-gray-400">{line.product.sku}</div>}
                          <input
                            type="text"
                            value={line.description}
                            maxLength={255}
                            placeholder="Description (optionnel)…"
                            onChange={e => updateLine(index, { description: e.target.value })}
                            aria-label={`Description ${line.product.name}`}
                            className="mt-1 w-full min-w-[160px] rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 placeholder:text-gray-300 focus:border-[#3B82F6] focus:outline-none"
                          />
                        </td>
                        <td className="px-4 py-3 text-gray-600">
                          {line.product.category?.name ?? <span className="text-gray-400">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {tracksStock && stockNow != null
                            ? <span className="font-medium text-gray-700">{stockNow.toLocaleString('fr-FR')}</span>
                            : <span className="text-gray-400">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step={line.product.sold_by === 'weight' ? '0.001' : '1'}
                            value={line.quantity}
                            onChange={e => updateLine(index, { quantity: e.target.value })}
                            aria-label={`Quantité ${line.product.name}`}
                            className="ml-auto w-24 rounded-lg border border-gray-300 px-3 py-1.5 text-right text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
                          />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {stockAfter != null
                            ? <span className="font-medium text-blue-600">{stockAfter.toLocaleString('fr-FR')}</span>
                            : <span className="text-gray-400">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right text-gray-700">
                          {tracksStock && stockNow != null ? stockNow.toLocaleString('fr-FR') : <span className="text-gray-400">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right text-gray-700">
                          {stockGlobal != null ? stockGlobal.toLocaleString('fr-FR') : <span className="text-gray-400">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={line.unitPrice}
                            onChange={e => updateLine(index, { unitPrice: e.target.value })}
                            aria-label={`Prix de reprise ${line.product.name}`}
                            className="ml-auto w-32 rounded-lg border border-gray-300 px-3 py-1.5 text-right text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-gray-800">
                          {fmtMoney(lineTotal)}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setLines(prev => prev.filter((_, i) => i !== index))}
                            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                            aria-label="Retirer cet article"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* ══════════════════ TOTAL ═══════════════════════════════════════ */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-6 py-4 shadow-sm">
            <span className="text-sm font-semibold text-gray-700">Total à sortir de la caisse</span>
            <span className="text-2xl font-bold text-red-600">− {fmtMoney(total)}</span>
          </div>
        </>
      )}

      <Modal
        open={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        preventClose={creatingCustomer}
        title="Nouveau client"
        subtitle="Créez une fiche client."
        maxWidthClassName="max-w-2xl"
      >
        {customerError && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
            {customerError}
          </div>
        )}
        <form onSubmit={e => { e.preventDefault(); void handleCreateCustomer() }} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="buyback-customer-name" className="mb-1 block text-sm font-medium text-gray-700">
                Nom <span className="text-red-500">*</span>
              </label>
              <input
                id="buyback-customer-name"
                required
                value={newCustomerName}
                onChange={e => setNewCustomerName(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
                placeholder="Ex. Jean Dupont"
              />
            </div>
            <div>
              <label htmlFor="buyback-customer-email" className="mb-1 block text-sm font-medium text-gray-700">Email</label>
              <input
                id="buyback-customer-email"
                type="email"
                value={newCustomerEmail}
                onChange={e => setNewCustomerEmail(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
                placeholder="exemple@mail.com"
              />
            </div>
            <div>
              <label htmlFor="buyback-customer-phone" className="mb-1 block text-sm font-medium text-gray-700">Téléphone</label>
              <PhoneInput
                id="buyback-customer-phone"
                value={newCustomerPhone}
                onChange={setNewCustomerPhone}
                placeholder="01 97 …"
                className="rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCustomerModal(false)}
              disabled={creatingCustomer}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={creatingCustomer}
              className="inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-60"
            >
              {creatingCustomer && <Loader2 className="h-4 w-4 animate-spin" />}
              Créer le client
            </button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
