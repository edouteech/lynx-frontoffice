import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useNavigate, useParams } from 'react-router-dom'

import {
  AlertTriangle, ArrowLeft, ArrowRight, ChevronDown, FileText, Loader2,
  LockOpen, Plus, Receipt, Save, ShoppingBag, Store as StoreIcon, Trash2, Undo2
} from 'lucide-react'

import { pdf } from '@react-pdf/renderer'

import {

  fetchSale, fetchSales, createSale, createSaleDgi, updateSale,

  addSaleItem, updateSaleItem, removeSaleItem,

} from '../../api/sales'

import type { CreateSalePayload } from '../../api/sales'

import { dgiQrValue, isBeninCountry } from '../../lib/dgi'
import { AIB_PERCENT_CHOICES, computeSale, freezeDiscounts } from '../../lib/saleCalc'
import type { AibPercent, CalcLineInput, GlobalDiscount, LineDiscount } from '../../lib/saleCalc'
import { activeReductions, findReductionByCode, isGlobalReduction, reductionAppliesToProduct } from '../../lib/reductions'
import type { ReductionLike } from '../../lib/reductions'
import { emptyExtras, extrasUnitPrice } from '../../lib/lineExtras'
import type { ExtraOption, ExtraSupplement, LineExtras } from '../../lib/lineExtras'
import { fetchDiscounts } from '../../api/discounts'
import { GlobalDiscountFields, LineDiscountModal } from './SaleDiscountControls'
import type { LineDiscountChoice } from './SaleDiscountControls'
import { LineExtrasModal } from './LineExtrasModal'

import { fetchStores } from '../../api/stores'

import { fetchCashRegisters } from '../../api/cashRegisters'

import { fetchProducts } from '../../api/products'

import { fetchItemCategories } from '../../api/itemCategories'

import { fetchCustomers, fetchCustomer, createCustomer } from '../../api/customer'
import ServerSearchSelect from '../../components/ServerSearchSelect'
import { PhoneInput } from '../../components/PhoneInput'
import { telephoneForApi } from '../../lib/phoneValue'
import Modal from '../../components/Modal'

import { fetchStorePaymentMethods } from '../../api/paymentMethods'

import { fetchRestaurantOptions } from '../../api/restaurantOptions'

import { fetchCashRegisterSessions, openCashRegisterSession } from '../../api/cashRegisterSessions'

import { getApiErrorMessage } from '../../lib/apiError'

import { fetchGeneralSetting } from '../../api/generalSettings'

import { useAuth } from '../../contexts/useAuth'
import { hasPermissionCode } from '../../lib/permissions'

import Swal from 'sweetalert2'

import QRCode from 'qrcode'

import SalePdf from './SalePdf'
import { CloseSessionModal } from '../cash-registers/SessionModals'
import RefundSaleModal from './RefundSaleModal'
import { successToast } from '../../lib/alerts'
import { invoiceTitle, isCreditDocument, originInvoiceNumber } from '../../lib/invoiceType'
import { fetchReceiptSetting } from '../../api/receiptSetting'
import type { ReceiptSetting } from '../../types/receiptSetting'

import type { CashRegister, CashRegisterSession, Customer, ItemCategory, PaymentMethod, Product, RestaurantOption, Sale, SaleItem, Store } from '../../types/api'
import type { GeneralSetting } from '../../types/generalSetting'



// ── Primitives ────────────────────────────────────────────────────────────────



function Sel(props: React.SelectHTMLAttributes<HTMLSelectElement>) {

  return (

    <div className="relative">

      <select

        {...props}

        className={`w-full appearance-none rounded-lg border border-gray-300 bg-white px-3.5 py-2.5 text-sm transition focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20 disabled:bg-gray-50 disabled:text-gray-500 ${props.className ?? ''}`}

      />

      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />

    </div>

  )

}



function Inp(props: React.InputHTMLAttributes<HTMLInputElement>) {

  return (

    <input

      {...props}

      className={`w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm placeholder-gray-400 transition focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20 disabled:bg-gray-50 disabled:text-gray-500 ${props.className ?? ''}`}

    />

  )

}



// ── Types locaux ──────────────────────────────────────────────────────────────



interface PendingItem {

  tempId: number

  productId: number

  productName: string

  productSku: string | null

  productCategory: string | null

  quantity: number

  unitPrice: number

  /** Taux de TVA de vente du produit en % (0 si aucun) : sert au calcul identique à la caisse. */
  vatRate: number

  /** Suppléments et options du produit : proposés à la personnalisation de la ligne. */
  supplements: ExtraSupplement[]

  options: ExtraOption[]

}



// Une ligne du widget de paiement mixte (état local avant envoi — voir buildPaymentsPayload).
// `rowId` est purement local (clé React), sans rapport avec l'id serveur de sale_payments.
interface PaymentRow {
  rowId: number
  methodId: string
  amount: string
}

const STATUS_META = {

  draft:     { label: 'Brouillon',  className: 'bg-gray-100 text-gray-600' },

  confirmed: { label: 'Confirmée', className: 'bg-green-100 text-green-700' },

  cancelled: { label: 'Annulée',   className: 'bg-red-100 text-red-600' },

} as const



// ── Main ──────────────────────────────────────────────────────────────────────



export default function SaleForm() {

  const { id } = useParams<{ id?: string }>()

  const navigate = useNavigate()

  const isEdit = !!id

  const { currentOrganization, user, activeOrganizationId } = useAuth()

  // Créer un client depuis la vente : mêmes droits que l'API (stores.manage ou customers.manage).
  const canCreateCustomer =
    hasPermissionCode(user, activeOrganizationId, 'admin_panel.stores.manage') ||
    hasPermissionCode(user, activeOrganizationId, 'admin_panel.customers.manage')

  // Fermer la session depuis la vente : mêmes droits que l'API (stores.manage ou fermeture de caisse),
  // sans avoir accès à la page « Caisses ».
  const isStoreManager = hasPermissionCode(user, activeOrganizationId, 'admin_panel.stores.manage')
  // Rembourser : droit large « gestion des magasins » ou droit dédié (même règle que l'API).
  const canRefund = isStoreManager || hasPermissionCode(user, activeOrganizationId, 'admin_panel.sales.refund')
  const canCloseSession = isStoreManager || hasPermissionCode(user, activeOrganizationId, 'cash_register.closing')



  // meta

  const [stores, setStores] = useState<Store[]>([])

  // `customers` : clients connus du formulaire (recherche de nom, remise, AIB, solde du client
  // sélectionné) ; la liste déroulante, elle, interroge le serveur (ServerSearchSelect).
  const [customers, setCustomers] = useState<Customer[]>([])

  const [productResults, setProductResults] = useState<Product[]>([])

  const [productResultsLoading, setProductResultsLoading] = useState(false)

  const [productResultsLoadingMore, setProductResultsLoadingMore] = useState(false)

  const [productResultsPage, setProductResultsPage] = useState(1)

  const [productResultsLastPage, setProductResultsLastPage] = useState(1)

  const [categories, setCategories] = useState<ItemCategory[]>([])

  const [cashRegisters, setCashRegisters] = useState<CashRegister[]>([])

  const [storePaymentMethods, setStorePaymentMethods] = useState<PaymentMethod[]>([])

  const [generalSetting, setGeneralSetting] = useState<GeneralSetting | null>(null)

  const [restaurantOptions, setRestaurantOptions] = useState<RestaurantOption[]>([])

  const [loadingMeta, setLoadingMeta] = useState(true)

  const [loadingSale, setLoadingSale] = useState(isEdit)



  // selection steps state

  const [step, setStep] = useState<'loading' | 'select_store' | 'select_register' | 'open_session' | 'sale_form'>('loading')

  const [loadingRegisters, setLoadingRegisters] = useState(false)



  // session open states

  const [openingBalance, setOpeningBalance] = useState('0')

  const [openingNote, setOpeningNote] = useState('')

  const [openingSubmitting, setOpeningSubmitting] = useState(false)

  const [openingError, setOpeningError] = useState<string | null>(null)
  // fermeture de session
  const [sessionToClose, setSessionToClose] = useState<CashRegisterSession | null>(null)
  const [showRefund, setShowRefund] = useState(false)
  const [loadingSessionToClose, setLoadingSessionToClose] = useState(false)



  // header

  const [storeId, setStoreId] = useState('')

  const [customerId, setCustomerId] = useState('')

  const [cashRegisterId, setCashRegisterId] = useState('')

  // Paiement par un ou plusieurs moyens à la fois — un seul rang = comportement
  // historique (montant implicite = total) ; 2+ rangs = paiement mixte, montants saisis
  // manuellement et devant sommer au total avant de pouvoir enregistrer.
  // Initialisé avec un rang vide (pas []) pour que le champ reste affiché dès le premier
  // rendu, avant même le chargement du magasin/des moyens de paiement — sinon le widget
  // disparaît complètement le temps que l'effet ci-dessous (choix d'Espèces par défaut)
  // ait pu tourner.
  const paymentRowIdRef = useRef(0)
  const nextPaymentRowId = () => ++paymentRowIdRef.current
  const [payments, setPayments] = useState<PaymentRow[]>([{ rowId: nextPaymentRowId(), methodId: '', amount: '' }])

  const [saleDate, setSaleDate] = useState('')

  const [note, setNote] = useState('')

  const [orderType, setOrderType] = useState('')

  const [discountPct, setDiscountPct] = useState('0')

  // AIB (Bénin) : 1 %, 3 % ou 5 %, choisi à CHAQUE vente comme à l'encaissement de la caisse.
  const [aibPercentChoice, setAibPercentChoice] = useState<Exclude<AibPercent, 0>>(1)

  // Remises avancées (création), comme la caisse : remise par ligne, remise globale en % ou en montant,
  // remises enregistrées et code promo. Personnalisation d'une ligne : suppléments, option, commentaire.
  const [reductions, setReductions] = useState<ReductionLike[]>([])
  const [discountMode, setDiscountMode] = useState<'percent' | 'amount'>('percent')
  const [discountAmount, setDiscountAmount] = useState('0')
  const [lineDiscounts, setLineDiscounts] = useState<Record<number, LineDiscount>>({})
  const [lineExtras, setLineExtras] = useState<Record<number, LineExtras>>({})
  const [lineBasePrice, setLineBasePrice] = useState<Record<number, number>>({})
  const [discountModalFor, setDiscountModalFor] = useState<number | null>(null)
  const [extrasModalFor, setExtrasModalFor] = useState<number | null>(null)

  // Réductions enregistrées du magasin (page « Remises »), chargées pour une nouvelle vente seulement.
  useEffect(() => {
    if (isEdit || !storeId) {
      setReductions([])
      return
    }
    let cancelled = false
    fetchDiscounts(1, Number(storeId), 500)
      .then(res => { if (!cancelled) setReductions(res.data as ReductionLike[]) })
      .catch(() => { if (!cancelled) setReductions([]) })
    return () => { cancelled = true }
  }, [isEdit, storeId])

  const [extraFees, setExtraFees] = useState('0')

  const [status, setStatus] = useState<'draft' | 'confirmed' | 'cancelled'>('draft')



  // items (edit mode)

  const [items, setItems] = useState<SaleItem[]>([])

  const [itemEdits, setItemEdits] = useState<Record<number, { quantity: string; unit_price: string; description?: string }>>({})



  // pending items (create mode)

  const [pendingItems, setPendingItems] = useState<PendingItem[]>([])

  const [pendingEdits, setPendingEdits] = useState<Record<number, { quantity: string; unit_price: string; description?: string }>>({})

  const tempIdRef = useRef(0)



  // add-item form

  const [filterCategoryId, setFilterCategoryId] = useState('')

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)

  const [productSearchQuery, setProductSearchQuery] = useState('')

  const [showProductDropdown, setShowProductDropdown] = useState(false)

  const [showCustomerModal, setShowCustomerModal] = useState(false)
  const [newCustomerName, setNewCustomerName] = useState('')
  const [newCustomerPhone, setNewCustomerPhone] = useState('')
  const [newCustomerEmail, setNewCustomerEmail] = useState('')
  const [newCustomerIfu, setNewCustomerIfu] = useState('')
  const [newCustomerDiscount, setNewCustomerDiscount] = useState<number | ''>('')
  const [newCustomerNote, setNewCustomerNote] = useState('')
  const [newCustomerAib, setNewCustomerAib] = useState(false)
  const [creatingCustomer, setCreatingCustomer] = useState(false)
  const [customerError, setCustomerError] = useState<string | null>(null)

  const [addQty, setAddQty] = useState('1')

  const [addPrice, setAddPrice] = useState('')



  // search

  const [searchQuery, setSearchQuery] = useState('')

  const [searchBy, setSearchBy] = useState<'name' | 'category'>('name')



  // current sale (pour le PDF post-confirmation)

  const [currentSale, setCurrentSale] = useState<Sale | null>(null)



  // UI

  const [saving, setSaving] = useState(false)

  const [printing, setPrinting] = useState(false)

  const [error, setError] = useState<string | null>(null)

  const [stockErrors, setStockErrors] = useState<string[]>([])

  const [successMsg, setSuccessMsg] = useState<string | null>(null)



  const isConfirmed = status === 'confirmed'

  const isDraft     = status === 'draft'



  // ── Numéro de facture (généré côté front) ──────────────────────────────────

  const selectedCashRegister = useMemo(

    () => cashRegisters.find(r => String(r.id) === cashRegisterId) ?? null,

    [cashRegisters, cashRegisterId]

  )



  const nextInvoiceNumber = useMemo(() => {

    if (!selectedCashRegister) return null

    const nextSeq = (selectedCashRegister.open_session?.invoice_count ?? 0) + 1

    const seq     = String(nextSeq).padStart(6, '0')

    return `FAC-${selectedCashRegister.id}W-${seq}`

  }, [selectedCashRegister])



  // ── Load meta & Handle Session Persistence ──────────────────────────────────

  useEffect(() => {

    Promise.all([fetchStores(1), fetchItemCategories(1), fetchCustomers(1), fetchGeneralSetting()])

      .then(async ([strs, cats, custs, setting]) => {

        setStores(strs.data)

        setCategories(cats.data)

        setCustomers(custs.data)


        setGeneralSetting(setting)



        if (isEdit) {

          setStep('sale_form')

          setLoadingMeta(false)

          return

        }



        const storedStoreId = localStorage.getItem('lynx_sales_store_id')

        const storedRegisterId = localStorage.getItem('lynx_sales_cash_register_id')



        if (storedStoreId && storedRegisterId) {

          if (storedRegisterId === 'none') {

            setStoreId(storedStoreId)

            setCashRegisterId('')

            setStep('sale_form')

            return

          }

          try {

            setLoadingRegisters(true)

            const regs = await fetchCashRegisters(1, undefined, storedStoreId)

            setCashRegisters(regs.data)

            

            const activeReg = regs.data.find(r => String(r.id) === storedRegisterId)

            if (activeReg) {

              setStoreId(storedStoreId)

              setCashRegisterId(storedRegisterId)



              if (activeReg.open_session) {

                setStep('sale_form')

              } else {

                setStep('open_session')

                // (pas de pré-remplissage du solde)

              }

            } else {

              localStorage.removeItem('lynx_sales_store_id')

              localStorage.removeItem('lynx_sales_cash_register_id')

              setStep('select_store')

            }

          } catch (err) {

            console.error('Persistence validation failed', err)

            setStep('select_store')

          } finally {

            setLoadingRegisters(false)

          }

        } else {

          setStep('select_store')

        }

      })

      .catch(console.error)

      .finally(() => setLoadingMeta(false))

  }, [isEdit])



  // ── Fermer les dropdowns quand on clique en dehors ─────────────────────────────

  useEffect(() => {

    const handleClickOutside = (event: MouseEvent) => {

      const target = event.target as HTMLElement

      const productDropdown = target.closest('[data-product-dropdown]')

      if (!productDropdown && showProductDropdown) {

        setShowProductDropdown(false)

      }

    }



    document.addEventListener('mousedown', handleClickOutside)

    return () => document.removeEventListener('mousedown', handleClickOutside)

  }, [showProductDropdown])



  // ── Load sale (edit mode) ──────────────────────────────────────────────────

  useEffect(() => {

    if (!isEdit) return

    fetchSale(id!)

      .then(s => {

        setStoreId(String(s.store_id))

        setCustomerId(s.customer_id ? String(s.customer_id) : '')

        setCashRegisterId(s.cash_register_id ? String(s.cash_register_id) : '')

        // Paiement mixte (2+ lignes en base) : on les recharge telles quelles. Moyen
        // unique ou vente sans paiement encore choisi : un seul rang, montant implicite
        // (laissé vide, il sera envoyé comme = total à la sauvegarde).
        if (s.payments && s.payments.length > 1) {
          setPayments(s.payments.map(p => ({
            rowId:    nextPaymentRowId(),
            methodId: p.payment_method_id ? String(p.payment_method_id) : '',
            amount:   String(p.amount),
          })))
        } else {
          setPayments([{ rowId: nextPaymentRowId(), methodId: s.payment_method_id ? String(s.payment_method_id) : '', amount: '' }])
        }

        setSaleDate(s.sale_date ? s.sale_date.slice(0, 16).replace(' ', 'T') : '')

        setNote(s.note ?? '')

        setOrderType(s.order_type ?? '')

        setDiscountPct(String(s.discount_percentage))

        setExtraFees(String(s.extra_fees))

        setStatus(s.status)

        setCurrentSale(s)

        const its = s.items ?? []

        setItems(its)

        const edits: Record<number, { quantity: string; unit_price: string }> = {}

        its.forEach(i => { edits[i.id] = { quantity: String(i.quantity), unit_price: String(i.unit_price) } })

        setItemEdits(edits)

      })

      .catch(() => setError('Impossible de charger la vente.'))

      .finally(() => setLoadingSale(false))

  }, [id, isEdit])



  // ── Charger caisses + moyens de paiement quand le magasin change ──────────

  useEffect(() => {

    if (!storeId) {

      setCashRegisters([])

      setStorePaymentMethods([])

      setRestaurantOptions([])

      return

    }

    Promise.all([

      fetchCashRegisters(1, undefined, storeId),

      fetchStorePaymentMethods(storeId),

      fetchRestaurantOptions(1),

    ]).then(([regs, methods, opts]) => {

      setCashRegisters(regs.data)

      setStorePaymentMethods(methods)

      setRestaurantOptions(opts.data)

      // Définir "Espèces" comme moyen de paiement par défaut (1er rang uniquement,
      // seulement si aucun moyen n'est encore choisi dessus)
      const cashMethod = methods.find(m => m.name === 'Espèces')
      if (cashMethod && !payments[0]?.methodId) {
        setPayments(prev => prev.length
          ? [{ ...prev[0], methodId: String(cashMethod.id) }, ...prev.slice(1)]
          : [{ rowId: nextPaymentRowId(), methodId: String(cashMethod.id), amount: '' }])
      }

    }).catch(console.error)

  }, [storeId])



  // ── Handlers pour les étapes de sélection de caisse ─────────────────────────

  const handleSelectStore = (id: number) => {

    setStoreId(String(id))

    setStep('select_register')

  }



  const handleSelectRegister = async (register: CashRegister) => {

    if (register.open_session && register.open_session.is_mine === false) {

      setError('Cette caisse est en cours d\'utilisation sur un autre appareil.')

      return

    }

    setCashRegisterId(String(register.id))

    if (register.open_session) {

      localStorage.setItem('lynx_sales_store_id', storeId)

      localStorage.setItem('lynx_sales_cash_register_id', String(register.id))

      setStep('sale_form')

    } else {

      setStep('open_session')

      setOpeningBalance('0')

    }

  }



  const handleOpenSession = async () => {

    const val = parseFloat(openingBalance)

    if (isNaN(val) || val < 0) {

      setOpeningError('Solde d\'ouverture invalide.')

      return

    }

    setOpeningSubmitting(true)

    setOpeningError(null)

    try {

      await openCashRegisterSession(Number(cashRegisterId), {

        opening_balance: val,

        note: openingNote.trim() || null,

      })

      localStorage.setItem('lynx_sales_store_id', storeId)

      localStorage.setItem('lynx_sales_cash_register_id', cashRegisterId)

      

      // Refresh register list to get active session preloaded

      if (storeId) {

        const regs = await fetchCashRegisters(1, undefined, storeId)

        setCashRegisters(regs.data)

      }

      setStep('sale_form')

    } catch (e) {

      setOpeningError(getApiErrorMessage(e))

    } finally {

      setOpeningSubmitting(false)

    }

  }



  const handleChangeRegister = async () => {

    if (isEdit && isConfirmed) return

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

    if (!result.isConfirmed) return



    localStorage.removeItem('lynx_sales_store_id')

    localStorage.removeItem('lynx_sales_cash_register_id')

    setStoreId('')

    setCashRegisterId('')

    setStep('select_store')

  }



  // La session est relue au clic : le solde théorique doit inclure les dernières ventes.
  const handleAskCloseSession = async () => {
    setError(null)
    setLoadingSessionToClose(true)
    try {
      const sessions = await fetchCashRegisterSessions(Number(cashRegisterId))
      const openSession = sessions.find(session => session.status === 'open')
      if (!openSession) {
        setError('Aucune session ouverte pour cette caisse.')
        return
      }
      setSessionToClose(openSession)
    } catch (e) {
      setError(getApiErrorMessage(e))
    } finally {
      setLoadingSessionToClose(false)
    }
  }

  // Un avoir ou un rachat ne garde que le numéro de la facture d'origine : on retrouve la vente par ce numéro.
  const handleOpenOriginSale = async (invoiceNumber: string) => {
    setError(null)
    try {
      const page = await fetchSales({ search: invoiceNumber, per_page: 20 })
      const origin = page.data.find(s => s.invoice_number === invoiceNumber)
      if (!origin) {
        setError(`Facture d'origine ${invoiceNumber} introuvable.`)
        return
      }
      navigate(`/sales/${origin.id}/edit`)
    } catch (e) {
      setError(getApiErrorMessage(e))
    }
  }

  const handleSessionClosed = () => {
    setSessionToClose(null)
    if (isConfirmed) handleNewSale()
    localStorage.removeItem('lynx_sales_store_id')
    localStorage.removeItem('lynx_sales_cash_register_id')
    setStoreId('')
    setCashRegisterId('')
    setStep('select_store')
    void successToast('Session fermée')
  }

  const handleNewSale = () => {

    setCustomerId('')

    // Réinitialiser à un seul rang, Espèces par défaut
    const cashMethod = storePaymentMethods.find(m => m.name === 'Espèces')
    setPayments([{ rowId: nextPaymentRowId(), methodId: cashMethod ? String(cashMethod.id) : '', amount: '' }])

    setSaleDate('')

    setNote('')

    setOrderType('')

    setDiscountPct('0')

    setExtraFees('0')

    setStatus('draft')

    setItems([])

    setItemEdits({})

    setPendingItems([])

    setPendingEdits({})

    setCurrentSale(null)

    setError(null)

    setStockErrors([])

    setSuccessMsg(null)

    setSearchQuery('')

    setFilterCategoryId('')

    setSelectedProduct(null)

    setProductSearchQuery('')

    setShowProductDropdown(false)

    setAddQty('1')

    setAddPrice('')

    navigate('/sales/create')

  }



  // ── Recherche serveur des articles (debounce) ───────────────────────────
  useEffect(() => {
    let cancelled = false
    setProductResultsLoading(true)
    const timeout = setTimeout(() => {
      fetchProducts({
        page: 1,
        per_page: 20,
        store_id: storeId ? Number(storeId) : undefined,
        for_sale: true,
        search: productSearchQuery.trim() || undefined,
        category_id: filterCategoryId ? Number(filterCategoryId) : null,
      })
        .then(res => {
          if (cancelled) return
          setProductResults(res.data)
          setProductResultsPage(res.current_page)
          setProductResultsLastPage(res.last_page)
        })
        .catch(console.error)
        .finally(() => { if (!cancelled) setProductResultsLoading(false) })
    }, 300)
    return () => { cancelled = true; clearTimeout(timeout) }
  }, [productSearchQuery, filterCategoryId, storeId])

  // ── Charger la page suivante en arrivant en bas de la liste ────────────────
  function handleProductDropdownScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget
    if (el.scrollHeight - el.scrollTop - el.clientHeight > 40) return
    if (productResultsLoadingMore || productResultsPage >= productResultsLastPage) return
    setProductResultsLoadingMore(true)
    const nextPage = productResultsPage + 1
    fetchProducts({
      page: nextPage,
      per_page: 20,
      store_id: storeId ? Number(storeId) : undefined,
      for_sale: true,
      search: productSearchQuery.trim() || undefined,
      category_id: filterCategoryId ? Number(filterCategoryId) : null,
    })
      .then(res => {
        setProductResults(prev => [...prev, ...res.data])
        setProductResultsPage(res.current_page)
        setProductResultsLastPage(res.last_page)
      })
      .catch(console.error)
      .finally(() => setProductResultsLoadingMore(false))
  }



  // ── Clients filtrés ───────────────────────────────────────────────────────

  const mergeKnownCustomers = useCallback((list: Customer[]) => {
    setCustomers(prev => {
      const known = new Set(prev.map(c => c.id))
      const added = list.filter(c => !known.has(c.id))
      return added.length ? [...prev, ...added] : prev
    })
  }, [])

  // Client sélectionné absent de la liste connue (ex. vente rouverte en modification dont le
  // client n'est pas dans la 1re page) : on le charge par son id.
  useEffect(() => {
    if (!customerId || customers.some(c => String(c.id) === customerId)) return
    let cancelled = false
    fetchCustomer(customerId)
      .then(c => {
        if (!cancelled) mergeKnownCustomers([c])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [customerId, customers, mergeKnownCustomers])



  // ── Items affichés ─────────────────────────────────────────────────────────

  const displayItems: SaleItem[] = isEdit

    ? items.map(i => ({

        ...i,

        description: itemEdits[i.id]?.description ?? i.description ?? null,

        quantity:   parseFloat(itemEdits[i.id]?.quantity   ?? String(i.quantity)),

        unit_price: parseFloat(itemEdits[i.id]?.unit_price ?? String(i.unit_price)),

        total:      parseFloat(itemEdits[i.id]?.quantity   ?? String(i.quantity)) *

                    parseFloat(itemEdits[i.id]?.unit_price ?? String(i.unit_price)),

      }))

    : pendingItems.map(pi => ({

        id: pi.tempId,

        sale_id: 0,

        product_id: pi.productId,

        product_name: pi.productName,

        product_sku: pi.productSku,

        product_category: pi.productCategory,

        description: pendingEdits[pi.tempId]?.description ?? null,

        current_stock: 0,

        quantity:   parseFloat(pendingEdits[pi.tempId]?.quantity   ?? String(pi.quantity)),

        unit_price: parseFloat(pendingEdits[pi.tempId]?.unit_price ?? String(pi.unitPrice)),

        total:      parseFloat(pendingEdits[pi.tempId]?.quantity   ?? String(pi.quantity)) *

                    parseFloat(pendingEdits[pi.tempId]?.unit_price ?? String(pi.unitPrice)),

      }))



  const filteredDisplayItems = displayItems.filter(i => {

    if (!searchQuery) return true

    const q = searchQuery.toLowerCase()

    return searchBy === 'name'

      ? i.product_name.toLowerCase().includes(q) || (i.product_sku ?? '').toLowerCase().includes(q)

      : (i.product_category ?? '').toLowerCase().includes(q)

  })



  // ── Totaux ─────────────────────────────────────────────────────────────────

  const subtotal = displayItems.reduce((s, i) => s + i.total, 0)

  // Création : calcul IDENTIQUE à celui de la caisse (cf. lib/saleCalc.ts) — remise ligne par ligne,
  // arrondis au franc supérieur et AIB pour le Bénin. Les chiffres affichés sont ceux qui sont envoyés.
  // Modification d'une vente existante : calcul historique inchangé.
  const isBeninOrg = isBeninCountry(currentOrganization?.country)

  const calcCustomer = customerId ? customers.find(c => String(c.id) === customerId) : null

  const globalDiscountSpec: GlobalDiscount | null =
    discountMode === 'amount'
      ? ((parseFloat(discountAmount) || 0) > 0 ? { kind: 'amount', value: parseFloat(discountAmount) || 0 } : null)
      : ((parseFloat(discountPct) || 0) > 0 ? { kind: 'percent', value: parseFloat(discountPct) || 0 } : null)

  const calcLines: CalcLineInput[] = pendingItems.map(pi => ({
    unitPrice: parseFloat(pendingEdits[pi.tempId]?.unit_price ?? String(pi.unitPrice)) || pi.unitPrice,
    vatRate:   pi.vatRate,
    quantity:  parseFloat(pendingEdits[pi.tempId]?.quantity ?? String(pi.quantity)) || pi.quantity,
    discount:  lineDiscounts[pi.tempId] ?? null,
  }))

  const calc = computeSale(calcLines, {
    benin:          isBeninOrg,
    globalDiscount: globalDiscountSpec,
    // Client « AIB » au Bénin : taux choisi pour cette vente (1 %, 3 % ou 5 %), comme la caisse.
    aibPercent:     isBeninOrg && calcCustomer?.aib ? aibPercentChoice : 0,
    extraFees:      parseFloat(extraFees) || 0,
  })

  // Réductions proposables maintenant (actives, dans leur créneau de validité).
  const activeNow = activeReductions(reductions)

  const lineDiscountLabel = (d: LineDiscount | undefined): string => {
    if (!d) return 'Remise'
    if (d.kind === 'percent') return `Remise −${d.value} %`
    if (d.kind === 'amount') return `Remise −${d.value.toLocaleString('fr-FR')} F/u`
    return 'Remise ✓'
  }

  // « Commentaire » si le produit n'a ni supplément ni option à choisir, « Personnaliser » sinon.
  const extrasButtonLabel = (tempId: number): string => {
    const pi = pendingItems.find(p => p.tempId === tempId)
    const hasChoices = (pi?.supplements.length ?? 0) > 0 || (pi?.options.length ?? 0) > 0
    const done = lineExtras[tempId] !== undefined
    if (hasChoices) return done ? 'Personnalisée ✓' : 'Personnaliser'
    return done ? 'Commentaire ✓' : 'Commentaire'
  }

  // Une remise sur UNE ligne abandonne la remise globale ; les autres lignes gardent ce qu'elle avait
  // calculé (comme la caisse) : on « fige » la remise globale en remises de ligne avant d'appliquer.
  const lineDiscountsWithoutGlobal = (): Record<number, LineDiscount> => {
    if (!globalDiscountSpec) return { ...lineDiscounts }
    const frozen = freezeDiscounts(calcLines, globalDiscountSpec)
    const base: Record<number, LineDiscount> = {}
    pendingItems.forEach((pi, i) => { base[pi.tempId] = frozen[i] })
    setDiscountPct('0')
    setDiscountAmount('0')
    return base
  }

  const applyLineDiscount = (tempId: number, choice: LineDiscountChoice) => {
    const base = lineDiscountsWithoutGlobal()
    if (choice.type === 'clear') delete base[tempId]
    else if (choice.type === 'manual') base[tempId] = choice.discount
    else base[tempId] = { kind: choice.reduction.type === 'percentage' ? 'percent' : 'amount', value: Number(choice.reduction.value) }
    setLineDiscounts(base)
    setDiscountModalFor(null)
  }

  // Réduction enregistrée : globale -> remise globale ; spécifique -> remise sur les lignes des produits visés.
  // Retourne un message d'erreur, ou null si appliquée.
  const applyReduction = (r: ReductionLike): string | null => {
    const value = Number(r.value)
    if (isGlobalReduction(r)) {
      setLineDiscounts({})
      if (r.type === 'percentage') {
        setDiscountMode('percent'); setDiscountPct(String(value)); setDiscountAmount('0')
      } else {
        setDiscountMode('amount'); setDiscountAmount(String(value)); setDiscountPct('0')
      }
      return null
    }
    const matching = pendingItems.filter(pi => reductionAppliesToProduct(r, pi.productId))
    if (matching.length === 0) return `Aucun produit du ticket concerné par « ${r.name} »`
    const base = lineDiscountsWithoutGlobal()
    matching.forEach(pi => { base[pi.tempId] = { kind: r.type === 'percentage' ? 'percent' : 'amount', value } })
    setLineDiscounts(base)
    return null
  }

  const applyPromoCode = (code: string): string | null => {
    const r = findReductionByCode(code, activeNow)
    return r ? applyReduction(r) : 'Code promo inconnu'
  }

  // Personnalisation d'une ligne : le prix unitaire devient prix de base + suppléments (comme la caisse).
  const applyLineExtras = (tempId: number, extras: LineExtras) => {
    const pi = pendingItems.find(p => p.tempId === tempId)
    if (!pi) return
    const currentPrice = parseFloat(pendingEdits[tempId]?.unit_price ?? String(pi.unitPrice)) || pi.unitPrice
    const base = lineBasePrice[tempId] ?? currentPrice
    setLineBasePrice(prev => ({ ...prev, [tempId]: base }))
    setLineExtras(prev => ({ ...prev, [tempId]: extras }))
    // Seul le prix change : l'option et les suppléments sont enregistrés à part (selected_options /
    // selected_supplements), le champ « Description » reste à la libre saisie de l'utilisateur.
    setPendingEdits(prev => ({
      ...prev,
      [tempId]: {
        ...prev[tempId],
        quantity: prev[tempId]?.quantity ?? String(pi.quantity),
        unit_price: String(extrasUnitPrice(base, pi.supplements, extras)),
      },
    }))
    setExtrasModalFor(null)
  }

  // Vente confirmée : on affiche les chiffres ENREGISTRÉS, sans rien recalculer. Ses lignes portent
  // des prix déjà nets de remise (DGI) : réappliquer `discount_percentage` (calculé sur le brut)
  // comptait la remise deux fois (ex. 40 000 − 10 000 = 30 000 affiché 22 500).
  const storedSale = isEdit && isConfirmed && currentSale?.total != null ? currentSale : null
  const storedTotal = Number(storedSale?.total ?? 0)
  const storedAib = Number(storedSale?.aib_amount ?? 0)
  const storedExtra = Number(storedSale?.extra_fees ?? 0)
  const storedPct = Number(storedSale?.discount_percentage ?? 0)
  // Anciennes ventes sans `discount` : remise déduite du % rapporté au total, comme les stats de l'API.
  const storedDiscount = storedSale?.discount != null
    ? Number(storedSale.discount)
    : storedPct > 0 && storedPct < 100 ? (storedTotal - storedAib - storedExtra) * storedPct / (100 - storedPct) : 0

  // Brouillon en modification : calcul historique inchangé.
  const discount = storedSale ? storedDiscount : isEdit ? subtotal * (parseFloat(discountPct) || 0) / 100 : calc.discount

  const aibAmount = storedSale ? storedAib : isEdit ? 0 : (calc.aib_amount ?? 0)

  const total    = storedSale ? storedTotal : isEdit ? subtotal - discount + (parseFloat(extraFees) || 0) : calc.total

  // Sous-total affiché : le brut avant remise (total − AIB − frais + remise) pour une vente confirmée.
  const displaySubtotal = storedSale ? storedTotal - storedAib - storedExtra + storedDiscount : subtotal

  // ── Paiement par solde client ("Compte client") ───────────────────────────
  const customerAccountPaymentsEnabled = generalSetting?.customer_account_payments ?? false

  const availablePaymentMethods = storePaymentMethods.filter(
    m => !m.category?.deducts_customer_balance || customerAccountPaymentsEnabled
  )

  const paymentMethodFor = (row: PaymentRow) => storePaymentMethods.find(m => String(m.id) === row.methodId)

  // Un seul rang : montant implicite = total (comportement historique, rien à saisir).
  // 2+ rangs (paiement mixte) : chaque montant est saisi manuellement et doit sommer au total.
  const paymentRowAmount = (row: PaymentRow): number =>
    payments.length <= 1 ? total : (parseFloat(row.amount) || 0)

  const paymentsTotal     = payments.reduce((s, p) => s + paymentRowAmount(p), 0)
  const paymentsRemaining = Math.round((total - paymentsTotal) * 100) / 100
  const isMixedPayment    = payments.length > 1

  // Portion du paiement réglée par un moyen qui déduit le solde client (peut n'être
  // qu'une partie du total en cas de paiement mixte, ex: espèces + compte client).
  const customerBalanceRequiredAmount = payments.reduce((s, p) => {
    const method = paymentMethodFor(p)
    return s + (method?.category?.deducts_customer_balance ? paymentRowAmount(p) : 0)
  }, 0)

  const requiresCustomerBalance = customerBalanceRequiredAmount > 0

  const selectedCustomerBalance = customerId
    ? customers.find(c => String(c.id) === customerId)?.account_balance ?? 0
    : 0



  // ── Ajouter un article ─────────────────────────────────────────────────────

  const handleAddItem = useCallback(async () => {

    if (!selectedProduct || !addQty || parseFloat(addQty) <= 0) return

    const product = selectedProduct



    const qty   = parseFloat(addQty) || 1

    const price = parseFloat(addPrice) || 0



    // Réinitialiser immédiatement pour éviter les doubles soumissions

    setSelectedProduct(null)

    setAddQty('1')

    setAddPrice('')



    if (!isEdit) {

      const existingPending = pendingItems.find(pi => pi.productId === product.id)

      if (existingPending) {

        const currentQty = parseFloat(pendingEdits[existingPending.tempId]?.quantity ?? String(existingPending.quantity)) || 0

        setPendingEdits(prev => ({

          ...prev,

          [existingPending.tempId]: { ...prev[existingPending.tempId], quantity: String(currentQty + qty) },

        }))

      } else {

        const tempId = ++tempIdRef.current

        setPendingItems(prev => [...prev, {

          tempId,

          productId: product.id,

          productName: product.name,

          productSku: product.sku,

          productCategory: product.category?.name ?? null,

          quantity: qty,

          unitPrice: price,

          vatRate: Number(product.sales_vat_rate?.rate ?? 0) || 0,

          supplements: (product.supplements ?? []).map(sp => ({ id: String(sp.id), name: sp.supplement_name, price: Number(sp.price) || 0 })),

          options: (product.options ?? []).map(op => ({ id: String(op.id), name: op.name })),

        }])

        setPendingEdits(prev => ({ ...prev, [tempId]: { quantity: String(qty), unit_price: String(price) } }))

      }

    } else {

      const existingItem = items.find(i => i.product_id === product.id)

      if (existingItem) {

        const currentQty = parseFloat(itemEdits[existingItem.id]?.quantity ?? String(existingItem.quantity)) || 0

        setItemEdits(prev => ({

          ...prev,

          [existingItem.id]: { ...prev[existingItem.id], quantity: String(currentQty + qty) },

        }))

      } else {

        try {

          const item = await addSaleItem(id!, { product_id: product.id, quantity: qty, unit_price: price })

          setItems(prev => [...prev, item])

          setItemEdits(prev => ({ ...prev, [item.id]: { quantity: String(item.quantity), unit_price: String(item.unit_price) } }))

        } catch (err) { setError(getApiErrorMessage(err)) }

      }

    }

  }, [selectedProduct, addQty, addPrice, isEdit, id, items, pendingItems, itemEdits, pendingEdits])



  // ── Supprimer un article ───────────────────────────────────────────────────

  const handleRemoveItem = useCallback(async (itemId: number) => {

    if (!isEdit) {

      setPendingItems(prev => prev.filter(i => i.tempId !== itemId))

      setPendingEdits(prev => { const n = { ...prev }; delete n[itemId]; return n })

      setLineDiscounts(prev => { const n = { ...prev }; delete n[itemId]; return n })

      setLineExtras(prev => { const n = { ...prev }; delete n[itemId]; return n })

      setLineBasePrice(prev => { const n = { ...prev }; delete n[itemId]; return n })

      return

    }

    try {

      await removeSaleItem(id!, itemId)

      setItems(prev => prev.filter(i => i.id !== itemId))

      setItemEdits(prev => { const n = { ...prev }; delete n[itemId]; return n })

    } catch (err) { setError(getApiErrorMessage(err)) }

  }, [isEdit, id])



  // ── Créer un nouveau client ───────────────────────────────────────────────

  const handleCreateCustomer = async () => {

    if (!newCustomerName.trim()) {

      setCustomerError('Le nom du client est requis.')

      return

    }

    if (newCustomerIfu.trim()) {

      const ifuDigits = newCustomerIfu.trim().replace(/\D/g, '')
      if (ifuDigits.length !== 13) {
        setCustomerError('L\'IFU doit contenir exactement 13 chiffres.')
        return
      }
    }

    if (newCustomerAib) {
      const ifuDigits = newCustomerIfu.trim().replace(/\D/g, '')
      if (ifuDigits.length !== 13) {
        setCustomerError('Un numéro IFU valide (13 chiffres) est obligatoire pour appliquer l\'AIB.')
        return
      }
    }



    setCreatingCustomer(true)

    setCustomerError(null)



    try {

      const newCustomer = await createCustomer({

        name: newCustomerName.trim(),

        phone: telephoneForApi(newCustomerPhone),

        email: newCustomerEmail.trim() || null,

        tax_id: newCustomerIfu.trim() || null,

        discount_percentage: newCustomerDiscount !== '' ? Number(newCustomerDiscount) : null,

        note: newCustomerNote.trim() || null,

        aib: newCustomerAib,

      })



      // Add the new customer to the list

      setCustomers(prev => [...prev, newCustomer])



      // Select the new customer

      setCustomerId(String(newCustomer.id))



      // Close modal and reset form

      setShowCustomerModal(false)

      setNewCustomerName('')

      setNewCustomerPhone('')

      setNewCustomerEmail('')

      setNewCustomerIfu('')

      setNewCustomerDiscount('')

      setNewCustomerNote('')

      setNewCustomerAib(false)

    } catch (err) {

      setCustomerError(getApiErrorMessage(err))

    } finally {

      setCreatingCustomer(false)

    }

  }



  // ── Enregistrer ───────────────────────────────────────────────────────────

  // Construit les champs payment_method_id / payments à partir de l'état local `payments`.
  // Un seul rang → comportement historique (payment_method_id seul, montant implicite).
  // 2+ rangs → paiement mixte, chaque montant explicite dans `payments`.
  function buildPaymentFields(): Pick<CreateSalePayload, 'payment_method_id' | 'payments'> {
    if (!isMixedPayment) {
      return { payment_method_id: payments[0]?.methodId ? Number(payments[0].methodId) : null }
    }
    return {
      payment_method_id: null,
      payments: payments.map(p => ({ payment_method_id: Number(p.methodId), amount: paymentRowAmount(p) })),
    }
  }

  async function handleSave() {

    if (!storeId) { setError('Veuillez sélectionner un magasin.'); return }

    if (!isEdit && pendingItems.length === 0) { setError('Ajoutez au moins un article avant d\'enregistrer.'); return }

    if (requiresCustomerBalance && !customerId) { setError('Veuillez sélectionner un client pour un paiement par compte client.'); return }

    const selectedCustomer = customerId ? customers.find(c => String(c.id) === customerId) : null
    if (selectedCustomer?.aib && isBeninCountry(currentOrganization?.country)) {
      const ifuDigits = (selectedCustomer.tax_id ?? '').trim().replace(/\D/g, '')
      if (ifuDigits.length !== 13) {
        setError('Impossible d\'appliquer l\'AIB : ce client n\'a pas de numéro IFU valide (13 chiffres). Veuillez modifier sa fiche avant de valider la vente.')
        return
      }
    }

    if (isMixedPayment) {
      const incompleteRow = payments.find(p => !p.methodId || !(parseFloat(p.amount) > 0))
      if (incompleteRow) { setError('Chaque moyen de paiement doit avoir un montant renseigné.'); return }
      if (Math.abs(paymentsRemaining) > 0.01) {
        setError(paymentsRemaining > 0
          ? `Il reste ${paymentsRemaining.toLocaleString('fr-FR')} CFA à répartir sur un moyen de paiement.`
          : `Le total des paiements dépasse le montant de la vente de ${(-paymentsRemaining).toLocaleString('fr-FR')} CFA.`)
        return
      }
    }



    setSaving(true)

    setError(null)

    setStockErrors([])

    setSuccessMsg(null)



    try {

      if (!isEdit) {

        // La route choisie décide seule de la normalisation DGI côté backend (cf.
        // SaleController::applyDgiNormalization) — country n'est plus qu'une info envoyée
        // avec la vente, pour l'affichage/les exports.
        const createFn = isBeninCountry(currentOrganization?.country) ? createSaleDgi : createSale

        const sale = await createFn({

          seller_name:          user?.name ?? null,

          store_id:             Number(storeId),

          customer_id:          customerId ? Number(customerId) : null,

          cash_register_id:     cashRegisterId ? Number(cashRegisterId) : null,

          ...buildPaymentFields(),

          sale_date:            (() => {
            const now = new Date();
            const year = now.getFullYear();
            const month = String(now.getMonth() + 1).padStart(2, '0');
            const day = String(now.getDate()).padStart(2, '0');
            const hours = String(now.getHours()).padStart(2, '0');
            const minutes = String(now.getMinutes()).padStart(2, '0');
            const seconds = String(now.getSeconds()).padStart(2, '0');
            return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
          })(),

          note:                 note.trim() || null,

          order_type:           orderType || null,

          country:              currentOrganization?.country ?? null,

          invoice_number:       nextInvoiceNumber,

          discount_percentage:  discountMode === 'percent' ? (parseFloat(discountPct) || 0) : 0,

          extra_fees:           parseFloat(extraFees) || 0,

          // Chiffres calculés ici, comme la caisse : l'API les enregistre et les additionne.
          total:                calc.total,

          total_ht:             calc.total_ht,

          discount:             calc.discount,

          // Même code AIB que la caisse ('1', '3' ou '5') : c'est lui que l'API transmet à la DGI.
          customer_aib:         calc.aib_amount !== null ? String(aibPercentChoice) : undefined,

          aib_rate:             calc.aib_rate,

          aib_amount:           calc.aib_amount,

          items: pendingItems.map((pi, index) => ({

            product_id: pi.productId,

            quantity:   parseFloat(pendingEdits[pi.tempId]?.quantity   ?? String(pi.quantity))   || pi.quantity,

            // Prix NET de remise (la remise est déjà appliquée : on n'envoie jamais les deux, sinon
            // la DGI la déduirait deux fois), comme la caisse.
            unit_price:    calc.lines[index].unit_price,

            unit_price_ht: calc.lines[index].unit_price_ht,

            discount:      0,

            description: pendingEdits[pi.tempId]?.description?.trim() || null,

            comment: lineExtras[pi.tempId]?.comment.trim() || null,

            selected_supplements: pi.supplements
              .filter(sp => (lineExtras[pi.tempId]?.supplements[sp.id] ?? 0) > 0)
              .map(sp => ({
                supplement_id:    sp.id,
                supplement_name:  sp.name,
                supplement_price: sp.price,
                quantity:         lineExtras[pi.tempId]?.supplements[sp.id] ?? 0,
              })),

            selected_options: pi.options
              .filter(op => op.id === lineExtras[pi.tempId]?.optionId)
              .map(op => ({ option_id: op.id, option_name: op.name, option_price: 0 })),

          })),

        })

        navigate(`/sales/${sale.id}/edit`, { replace: true })

      } else {

        await updateSale(id!, {

          store_id:            Number(storeId),

          customer_id:         customerId ? Number(customerId) : null,

          cash_register_id:    cashRegisterId ? Number(cashRegisterId) : null,

          ...buildPaymentFields(),

          sale_date:           saleDate ? saleDate.slice(0, 16).replace('T', ' ') : null,

          note:                note.trim() || null,

          order_type:          orderType || null,

          discount_percentage: parseFloat(discountPct) || 0,

          extra_fees:          parseFloat(extraFees) || 0,

        })

        const refreshed = await fetchSale(id!)

        setCurrentSale(refreshed)

        setItems(refreshed.items ?? [])

        setItemEdits(prev => {

          const edits: Record<number, { quantity: string; unit_price: string }> = {}

          ;(refreshed.items ?? []).forEach(i => {

            edits[i.id] = prev[i.id] ?? { quantity: String(i.quantity), unit_price: String(i.unit_price) }

          })

          return edits

        })

        setSuccessMsg('Vente enregistrée.')

      }

    } catch (err: unknown) {

      const apiErr = err as { response?: { data?: { message?: string; errors?: string[] } } }

      const data = apiErr?.response?.data

      if (data?.errors?.length) {

        setStockErrors(data.errors)

        setError(data.message ?? 'Stock insuffisant.')

      } else {

        setError(getApiErrorMessage(err))

      }

    } finally {

      setSaving(false)

    }

  }



  async function handlePdf() {
    const sale = currentSale
    if (!sale) return
    setPrinting(true)
    try {
      // QR officiel « F;NIM;SIG;IFU;DT » (reconstruit pour un code de boîtier MCF), niveau de correction M (protocole MECeF).
      const qrValue = dgiQrValue(sale.code_dgi, sale.dgi_date)
      const dgiQrDataUrl = qrValue ? await QRCode.toDataURL(qrValue, { margin: 1, width: 200, errorCorrectionLevel: 'M' }) : null

      let receiptSetting: ReceiptSetting | null = null
      const targetStoreId = sale.store_id || (storeId ? Number(storeId) : null)
      if (targetStoreId) {
        try {
          receiptSetting = await fetchReceiptSetting(targetStoreId)
        } catch {
          /* silent — no receipt setting configured */
        }
      }

      const blob = await pdf(
        <SalePdf
          sale={sale}
          organization={currentOrganization}
          receiptSetting={receiptSetting}
          dgiQrDataUrl={dgiQrDataUrl}
        />
      ).toBlob()

      const url  = URL.createObjectURL(blob)
      window.open(url, '_blank')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } finally {
      setPrinting(false)
    }
  }



  if (loadingMeta || loadingSale || step === 'loading') {

    return (

      <div className="flex min-h-screen items-center justify-center bg-[#EFF6FF]">

        <Loader2 className="h-8 w-8 animate-spin text-[#3B82F6]" />

      </div>

    )

  }



  if (step === 'select_store') {
    return (
      <div className="mx-auto max-w-5xl space-y-6 sm:space-y-8 py-2 sm:py-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Configuration de la caisse</h1>
          <p className="mt-1 text-sm font-medium text-gray-500">Étape 1 sur 3</p>
        </div>

        <div className="rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-6 lg:p-8 shadow-sm">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900">Sélectionnez un magasin</h2>
          <p className="mt-1 text-xs sm:text-sm text-gray-500">Choisissez le magasin où vous souhaitez effectuer la vente.</p>

          <div className="mt-6 sm:mt-8 grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {stores.map(store => (
              <button
                key={store.id}
                type="button"
                onClick={() => handleSelectStore(store.id)}
                className="flex items-center justify-between p-3.5 sm:p-5 rounded-2xl border border-gray-200 bg-white hover:border-[#3B82F6] hover:bg-blue-50/10 hover:shadow-sm transition-all cursor-pointer text-left group active:scale-[0.99]"
              >
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  <div className="flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition-colors group-hover:bg-blue-100">
                    <StoreIcon className="h-5 w-5 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 text-sm sm:text-base leading-tight group-hover:text-blue-600 transition-colors truncate">
                      {store.name}
                    </p>
                    {store.address && (
                      <p className="mt-1 text-xs text-gray-500 truncate">{store.address}</p>
                    )}
                  </div>
                </div>

                <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5 text-gray-400 shrink-0 transition-transform group-hover:translate-x-1 group-hover:text-blue-500 ml-2" />
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (step === 'select_register') {
    const selectedStore = stores.find(s => String(s.id) === storeId)

    return (
      <div className="mx-auto max-w-5xl space-y-6 sm:space-y-8 py-2 sm:py-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setStep('select_store')}
            className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:shadow-sm active:scale-95 transition"
            aria-label="Retour"
          >
            <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Configuration de la caisse</h1>
            <p className="mt-1 text-sm font-medium text-gray-500">Étape 2 sur 3</p>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-6 lg:p-8 shadow-sm">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900">Sélectionnez une caisse</h2>
          <p className="mt-1 text-xs sm:text-sm text-gray-500">
            Magasin : <span className="font-semibold text-gray-800">{selectedStore?.name ?? '—'}</span>
          </p>

          {loadingRegisters ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
            </div>
          ) : (
            <div className="mt-6 sm:mt-8 grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {cashRegisters.map(register => {
                const isActive = register.status === 'active'
                const hasSession = !!register.open_session
                const lockedByOther = hasSession && register.open_session?.is_mine === false
                const selectable = isActive && !lockedByOther

                return (
                  <button
                    key={register.id}
                    type="button"
                    disabled={!selectable}
                    onClick={() => void handleSelectRegister(register)}
                    className={`flex items-center justify-between p-3.5 sm:p-5 rounded-2xl border transition-all text-left group active:scale-[0.99] ${
                      !selectable
                        ? 'border-gray-200 bg-gray-50 opacity-60 cursor-not-allowed'
                        : 'border-gray-200 bg-white hover:border-[#3B82F6] hover:bg-blue-50/10 hover:shadow-sm cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                      <div className={`flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl transition-colors ${
                        lockedByOther
                          ? 'bg-orange-50 text-orange-600'
                          : hasSession
                          ? 'bg-emerald-50 text-emerald-600 group-hover:bg-emerald-100'
                          : 'bg-gray-100 text-gray-500 group-hover:bg-gray-200'
                      }`}>
                        <div className={`h-2.5 w-2.5 sm:h-3 sm:w-3 rounded-full ${lockedByOther ? 'bg-orange-500' : hasSession ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`} />
                      </div>

                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 text-sm sm:text-base leading-tight group-hover:text-blue-600 transition-colors truncate">
                          {register.name}
                        </p>
                        <p className={`mt-0.5 sm:mt-1 text-xs font-medium ${lockedByOther ? 'text-orange-600' : hasSession ? 'text-emerald-600' : 'text-gray-500'}`}>
                          {lockedByOther ? 'Occupée (autre appareil)' : hasSession ? 'Active' : 'Fermée'}
                        </p>
                      </div>
                    </div>

                    <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5 text-gray-400 shrink-0 transition-transform group-hover:translate-x-1 group-hover:text-blue-500 ml-2" />
                  </button>
                )
              })}

              {/* Special card to continue without register */}
              <button
                type="button"
                onClick={() => {
                  setCashRegisterId('')
                  localStorage.setItem('lynx_sales_store_id', storeId)
                  localStorage.setItem('lynx_sales_cash_register_id', 'none')
                  setStep('sale_form')
                }}
                className="flex items-center justify-between p-3.5 sm:p-5 rounded-2xl border border-dashed border-gray-300 bg-gray-50/40 hover:border-[#3B82F6] hover:bg-blue-50/10 hover:shadow-sm cursor-pointer group transition-all text-left active:scale-[0.99]"
              >
                <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                  <div className="flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-500 group-hover:bg-blue-50 group-hover:text-[#3B82F6] transition-colors">
                    <ShoppingBag className="h-5 w-5 sm:h-6 sm:w-6" />
                  </div>

                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 text-sm sm:text-base leading-tight group-hover:text-blue-600 transition-colors truncate">
                      Continuer sans caisse
                    </p>
                    <p className="mt-0.5 sm:mt-1 text-xs text-gray-500 truncate">
                      Vente directe sans session de caisse
                    </p>
                  </div>
                </div>

                <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5 text-gray-400 shrink-0 transition-transform group-hover:translate-x-1 group-hover:text-blue-500 ml-2" />
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  if (step === 'open_session') {
    const selectedStore = stores.find(s => String(s.id) === storeId)
    const selectedRegister = cashRegisters.find(r => String(r.id) === cashRegisterId)

    return (
      <div className="mx-auto max-w-xl space-y-6 sm:space-y-8 py-2 sm:py-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setStep('select_register')}
            className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:shadow-sm active:scale-95 transition"
            aria-label="Retour"
          >
            <ArrowLeft className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Configuration de la caisse</h1>
            <p className="mt-1 text-sm font-medium text-gray-500">Étape 3 sur 3</p>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-6 lg:p-8 shadow-sm space-y-5 sm:space-y-6">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-gray-900">Ouvrir la session de caisse</h2>
            <p className="mt-1 text-xs sm:text-sm text-gray-500 leading-relaxed">
              Magasin : <span className="font-semibold text-gray-800">{selectedStore?.name ?? '—'}</span>
              <br />
              Caisse : <span className="font-semibold text-gray-800">{selectedRegister?.name ?? '—'}</span>
            </p>
          </div>

          {openingError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
              {openingError}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">
                Solde d'ouverture (CFA) <span className="text-red-500">*</span>
              </label>
              <p className="mb-2 text-xs text-gray-500">
                Comptez le montant physiquement présent dans la caisse avant d'ouvrir la session.
              </p>
              <input
                type="number"
                min="0"
                step="1"
                value={openingBalance}
                autoFocus
                onChange={e => setOpeningBalance(e.target.value)}
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm sm:text-base focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20 font-semibold"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">Note (optionnelle)</label>
              <textarea
                value={openingNote}
                onChange={e => setOpeningNote(e.target.value)}
                rows={3}
                placeholder="Observations, remarques…"
                className="w-full rounded-xl border border-gray-300 px-3.5 py-2 text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={openingSubmitting}
            onClick={() => void handleOpenSession()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 shadow-md shadow-emerald-600/10 active:scale-95 transition disabled:opacity-65"
          >
            {openingSubmitting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <LockOpen className="h-5 w-5" />
            )}
            <span>Ouvrir la caisse et commencer à vendre</span>
          </button>
        </div>
      </div>
    )
  }



  // ── Modal de création de client ─────────────────────────────────────────────
  if (showCustomerModal) {
    return (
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

        <form onSubmit={(e) => { e.preventDefault(); void handleCreateCustomer(); }} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="customer-form-name" className="mb-1 block text-sm font-medium text-gray-700">
                Nom <span className="text-red-500">*</span>
              </label>
              <input
                id="customer-form-name"
                required
                value={newCustomerName}
                onChange={(e) => setNewCustomerName(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
                placeholder="Ex. Jean Dupont"
              />
            </div>

            <div>
              <label htmlFor="customer-form-email" className="mb-1 block text-sm font-medium text-gray-700">
                Email
              </label>
              <input
                id="customer-form-email"
                type="email"
                value={newCustomerEmail}
                onChange={(e) => setNewCustomerEmail(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
                placeholder="exemple@mail.com"
              />
            </div>

            <div>
              <label htmlFor="customer-form-phone" className="mb-1 block text-sm font-medium text-gray-700">
                Téléphone
              </label>
              <PhoneInput
                id="customer-form-phone"
                value={newCustomerPhone}
                onChange={setNewCustomerPhone}
                placeholder="01 97 …"
                className="rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="customer-form-tax-id" className="mb-1 block text-sm font-medium text-gray-700">
                IFU
              </label>
              <input
                id="customer-form-tax-id"
                maxLength={13}
                value={newCustomerIfu}
                onChange={(e) => setNewCustomerIfu(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
                placeholder="IFU…"
              />
            </div>

            <div>
              <label htmlFor="sale-customer-form-discount" className="mb-1 block text-sm font-medium text-gray-700">
                Réduction (%)
              </label>
              <input
                id="sale-customer-form-discount"
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={newCustomerDiscount}
                onChange={(e) => setNewCustomerDiscount(e.target.value ? Number(e.target.value) : '')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
                placeholder="Ex. 10"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="customer-form-note" className="mb-1 block text-sm font-medium text-gray-700">
                Note
              </label>
              <textarea
                id="customer-form-note"
                rows={3}
                value={newCustomerNote}
                onChange={(e) => setNewCustomerNote(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-gray-900 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/30"
                placeholder="Remarques…"
              />
            </div>

            <div className="flex items-center sm:col-span-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={newCustomerAib}
                  onChange={(e) => setNewCustomerAib(e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-[#3B82F6] focus:ring-[#3B82F6]"
                />
                AIB
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="submit"
              disabled={creatingCustomer}
              className="rounded-lg bg-[#3B82F6] px-4 py-2 text-sm font-medium text-white hover:bg-[#2563EB] disabled:opacity-60"
            >
              {creatingCustomer ? <Loader2 className="inline h-4 w-4 animate-spin" /> : 'Créer le client'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!creatingCustomer) setShowCustomerModal(false)
              }}
              disabled={creatingCustomer}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Annuler
            </button>
          </div>
        </form>
      </Modal>
    )
  }

  const statusMeta  = STATUS_META[status]

  const selectedStore = stores.find(s => String(s.id) === storeId)

  const selectedRegisterName = selectedCashRegister?.name || (cashRegisterId ? `Caisse #${cashRegisterId}` : '—')

  const selectedStoreName = selectedStore?.name || (storeId ? `Magasin #${storeId}` : '—')

  const hasActiveSession = !!(selectedCashRegister?.open_session)



  return (

    <div className="space-y-5">



      {discountModalFor !== null && (() => {
        const pi = pendingItems.find(p => p.tempId === discountModalFor)
        if (!pi) return null
        return (
          <LineDiscountModal
            key={pi.tempId}
            open
            productName={pi.productName}
            reductions={activeNow.filter(r => reductionAppliesToProduct(r, pi.productId))}
            hasDiscount={!!lineDiscounts[pi.tempId]}
            onClose={() => setDiscountModalFor(null)}
            onChoose={choice => applyLineDiscount(pi.tempId, choice)}
          />
        )
      })()}

      {extrasModalFor !== null && (() => {
        const pi = pendingItems.find(p => p.tempId === extrasModalFor)
        if (!pi) return null
        const currentPrice = parseFloat(pendingEdits[pi.tempId]?.unit_price ?? String(pi.unitPrice)) || pi.unitPrice
        return (
          <LineExtrasModal
            key={pi.tempId}
            open
            productName={pi.productName}
            basePrice={lineBasePrice[pi.tempId] ?? currentPrice}
            supplements={pi.supplements}
            options={pi.options}
            initial={lineExtras[pi.tempId] ?? emptyExtras}
            onClose={() => setExtrasModalFor(null)}
            onApply={extras => applyLineExtras(pi.tempId, extras)}
          />
        )
      })()}

      {showRefund && currentSale && (
        <RefundSaleModal
          saleId={currentSale.id}
          onClose={() => setShowRefund(false)}
          onRefunded={creditNote => {
            setShowRefund(false)
            navigate(`/sales/${creditNote.id}/edit`)
          }}
        />
      )}

      {/* ── Header sticky ─────────────────────────────────────────────────── */}

      <div className="sticky top-0 z-20 rounded-xl border border-gray-200 bg-white/95 shadow-sm backdrop-blur-sm">

        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-3.5">

          <div className="flex items-center gap-3">

            <button type="button" onClick={() => navigate('/sales')}

              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50">

              <ArrowLeft className="h-4 w-4" />

            </button>

            <div className="flex items-center gap-2">

              <h1 className="text-base font-bold text-gray-900">

                {isEdit
                  ? `${isCreditDocument(currentSale?.type_facture) ? invoiceTitle(currentSale?.type_facture) : 'Vente'} #${id!.padStart(4, '0')}`
                  : 'Nouvelle vente'}

              </h1>

              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusMeta.className}`}>

                {statusMeta.label}

              </span>

              {isEdit && isCreditDocument(currentSale?.type_facture) && (
                <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                  {invoiceTitle(currentSale?.type_facture)}
                </span>
              )}

              {isEdit && originInvoiceNumber(currentSale?.type_facture, currentSale?.last_invoice_number) && (
                <span className="text-xs font-bold text-gray-600">
                  Facture d'origine :{' '}
                  <button
                    type="button"
                    onClick={() => void handleOpenOriginSale(originInvoiceNumber(currentSale?.type_facture, currentSale?.last_invoice_number)!)}
                    className="font-semibold text-blue-600 underline hover:text-blue-800"
                    title="Ouvrir la facture d'origine"
                  >
                    {originInvoiceNumber(currentSale?.type_facture, currentSale?.last_invoice_number)}
                  </button>
                </span>
              )}

            </div>

          </div>



          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">

            {isConfirmed ? (

              <>

                <button type="button" onClick={() => navigate('/sales')}

                  className="flex-1 sm:flex-none rounded-lg border border-gray-300 bg-white px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-gray-700 hover:bg-gray-50">

                  Liste des ventes

                </button>

                <button type="button" onClick={handleNewSale}

                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-gray-300 bg-white px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-gray-700 hover:bg-gray-50">

                  <Plus className="h-4 w-4" />

                  Nouvelle vente

                </button>

                <button

                  type="button"

                  onClick={() => void handlePdf()}

                  disabled={printing || !currentSale}

                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#1e40af] disabled:opacity-50"

                >

                  {printing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}

                  Facture

                </button>

                {canRefund && currentSale && isEdit && (currentSale.type_facture ?? 'FV').toUpperCase() === 'FV' && (
                  (currentSale.refunds?.length ?? 0) > 0 ? (
                    <button type="button" disabled title="Cette facture a déjà été remboursée"
                      className="w-full sm:w-auto inline-flex cursor-not-allowed items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-gray-200 bg-gray-100 px-4 py-2 text-xs sm:text-sm font-semibold text-gray-400">
                      <Undo2 className="h-4 w-4" />
                      Remboursée
                    </button>
                  ) : (
                    <button type="button" onClick={() => setShowRefund(true)}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-red-600 hover:bg-red-50">
                      <Undo2 className="h-4 w-4" />
                      Rembourser
                    </button>
                  )
                )}

              </>

            ) : (

              <>

                <button type="button" onClick={() => navigate('/sales')}

                  className="flex-1 sm:flex-none rounded-lg border border-gray-300 bg-white px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-gray-700 hover:bg-gray-50">

                  Annuler

                </button>

                <button

                  type="button"

                  onClick={() => void handleSave()}

                  disabled={saving}

                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-lg bg-[#0F2E4A] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#1a4068] disabled:opacity-50"

                >

                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}

                  Enregistrer la vente

                </button>

              </>

            )}

          </div>

        </div>

      </div>



      <div className="space-y-5">



        {/* Messages */}

        {error && (

          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>

        )}

        {stockErrors.length > 0 && (

          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">

            <p className="mb-2 flex items-center gap-2 font-semibold">

              <AlertTriangle className="h-4 w-4" /> Articles avec stock insuffisant :

            </p>

            <ul className="ml-4 list-disc space-y-1">

              {stockErrors.map((e, i) => <li key={i}>{e}</li>)}

            </ul>

          </div>

        )}

        {successMsg && (

          <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{successMsg}</div>

        )}

        {/* Bandeau magasin + caisse en lecture seule */}

        {storeId && (

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white px-6 py-4 shadow-sm">

            <div className="flex flex-wrap items-center gap-6 text-sm">

              <div className="flex items-center gap-2">

                <span className="font-semibold text-gray-500 uppercase tracking-wider text-xs">Magasin :</span>

                <span className="font-bold text-gray-900">{selectedStoreName}</span>

              </div>

              <div className="h-4 w-px bg-gray-300 hidden sm:block" />

              <div className="flex items-center gap-2">

                <span className="font-semibold text-gray-500 uppercase tracking-wider text-xs">Caisse :</span>

                <span className="font-bold text-gray-900">{selectedRegisterName}</span>

              </div>

              {hasActiveSession && (

                <>

                  <div className="h-4 w-px bg-gray-300 hidden sm:block" />

                  <div className="flex items-center gap-1.5 text-emerald-700">

                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />

                    <span className="font-semibold text-xs">Session active</span>

                  </div>

                </>

              )}

            </div>

            <div className="flex items-center gap-2">
              {!isConfirmed && (

                <button

                  type="button"

                  onClick={() => void handleChangeRegister()}

                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-sm hover:bg-gray-50 transition active:scale-95"

                >

                  Changer

                </button>

              )}
              {!isEdit && hasActiveSession && canCloseSession
                && (isStoreManager || selectedCashRegister?.open_session?.is_mine !== false) && (
                <button
                  type="button"
                  disabled={loadingSessionToClose}
                  onClick={() => void handleAskCloseSession()}
                  className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 shadow-sm hover:bg-red-50 transition active:scale-95 disabled:opacity-60"
                >
                  Fermer la session
                </button>
              )}
            </div>
            {sessionToClose && (
              <CloseSessionModal
                session={sessionToClose}
                cashRegisterId={Number(cashRegisterId)}
                cashRegisterName={selectedRegisterName}
                onClose={() => setSessionToClose(null)}
                onClosed={handleSessionClosed}
              />
            )}

          </div>

        )}



        {/* ══════════════════ EN-TÊTE ══════════════════════════════════════════ */}

        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">

          <div className="flex justify-center pt-8 pb-4">

            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#EFF6FF]">

              <ShoppingBag className="h-10 w-10 text-[#0F2E4A]" />

            </div>

          </div>



          <div className="px-6 pb-6 space-y-4">

            {/* Client + Moyen de paiement sur la même ligne */}

            <div className="grid gap-4 sm:grid-cols-2">

              <div>

                <label className="mb-1.5 block text-sm font-medium text-gray-700">Client</label>

                <ServerSearchSelect<Customer>
                  valueLabel={customerId ? (customers.find(c => String(c.id) === customerId)?.name || '') : ''}
                  placeholder="Anonyme..."
                  searchPlaceholder="Rechercher un client..."
                  emptyText="Aucun client trouvé."
                  disabled={isConfirmed}
                  fetchPage={(page, q) => fetchCustomers(page, q || undefined, false, 20)}
                  onLoaded={mergeKnownCustomers}
                  renderOption={c => <div className="font-medium text-gray-900">{c.name}</div>}
                  onSelect={c => {
                    mergeKnownCustomers([c])
                    setCustomerId(String(c.id))
                  }}
                  clearOption={{ label: '— Anonyme —', onClear: () => setCustomerId('') }}
                  footer={close =>
                    canCreateCustomer ? (
                      <button
                        type="button"
                        onClick={() => {
                          close()
                          setShowCustomerModal(true)
                          setCustomerError(null)
                          setNewCustomerName('')
                          setNewCustomerPhone('')
                          setNewCustomerEmail('')
                          setNewCustomerIfu('')
                          setNewCustomerNote('')
                          setNewCustomerAib(false)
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

                <div className="mb-1.5 flex items-center justify-between">
                  <label className="block text-sm font-medium text-gray-700">Moyen de paiement</label>
                  {!isConfirmed && (
                    <button
                      type="button"
                      onClick={() => setPayments(prev => [...prev, { rowId: nextPaymentRowId(), methodId: '', amount: '' }])}
                      className="text-xs font-medium text-[#3B82F6] hover:underline"
                    >
                      + Ajouter un moyen
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {payments.map(row => {
                    // Un même moyen ne peut pas être choisi sur deux rangs à la fois — ça ne
                    // représenterait rien de plus que ce moyen une seule fois avec un montant
                    // cumulé, juste de façon confuse. On exclut donc les moyens déjà pris par
                    // les AUTRES rangs (le moyen déjà sélectionné sur CE rang reste visible).
                    const usedElsewhere = new Set(
                      payments.filter(p => p.rowId !== row.rowId && p.methodId).map(p => p.methodId)
                    )
                    const optionsForRow = availablePaymentMethods.filter(
                      m => !usedElsewhere.has(String(m.id))
                    )

                    return (
                    <div key={row.rowId} className="flex items-center gap-2">
                      <div className="flex-1">
                        <Sel
                          value={row.methodId}
                          onChange={e => setPayments(prev => prev.map(p => p.rowId === row.rowId ? { ...p, methodId: e.target.value } : p))}
                          disabled={isConfirmed || !storeId}
                        >
                          <option value="">— Choisir —</option>
                          {optionsForRow.map(m => (
                            <option key={m.id} value={m.id}>{m.name}</option>
                          ))}
                        </Sel>
                      </div>

                      {isMixedPayment && (
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={row.amount}
                          onChange={e => setPayments(prev => prev.map(p => p.rowId === row.rowId ? { ...p, amount: e.target.value } : p))}
                          disabled={isConfirmed}
                          placeholder="Montant"
                          className="w-28 shrink-0 rounded-lg border border-gray-300 px-2.5 py-2.5 text-sm text-right placeholder-gray-400 transition focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20 disabled:bg-gray-50 disabled:text-gray-500"
                        />
                      )}

                      {isMixedPayment && !isConfirmed && (
                        <button
                          type="button"
                          onClick={() => setPayments(prev => prev.filter(p => p.rowId !== row.rowId))}
                          className="shrink-0 rounded-lg p-2 text-gray-400 transition hover:bg-red-50 hover:text-red-500"
                          title="Retirer ce moyen de paiement"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    )
                  })}
                </div>

                {isMixedPayment && (
                  <p className={`mt-1.5 text-xs ${Math.abs(paymentsRemaining) > 0.01 ? 'text-red-500' : 'text-emerald-600'}`}>
                    {Math.abs(paymentsRemaining) <= 0.01
                      ? 'Montants équilibrés ✓'
                      : paymentsRemaining > 0
                        ? `Reste à répartir : ${paymentsRemaining.toLocaleString('fr-FR')} CFA`
                        : `Dépasse le total de ${(-paymentsRemaining).toLocaleString('fr-FR')} CFA`}
                  </p>
                )}

                {requiresCustomerBalance && (

                  <p className={`mt-1.5 text-xs ${selectedCustomerBalance < customerBalanceRequiredAmount ? 'text-red-500' : 'text-gray-500'}`}>

                    {customerId

                      ? `Solde du client : ${selectedCustomerBalance.toLocaleString('fr-FR')} CFA${selectedCustomerBalance < customerBalanceRequiredAmount ? ' (insuffisant)' : ''}`

                      : 'Sélectionnez un client pour ce moyen de paiement.'}

                  </p>

                )}

              </div>

            </div>



            {/* Numéro de facture prévu */}

            {nextInvoiceNumber && isDraft && (

              <div className="flex items-center gap-2 rounded-lg border border-blue-100 bg-blue-50 px-4 py-2 text-sm">

                <FileText className="h-4 w-4 shrink-0 text-blue-500" />

                <span className="text-blue-700">N° de facture prévu :</span>

                <span className="font-mono font-semibold text-blue-900">{nextInvoiceNumber}</span>

              </div>

            )}

            {currentSale?.invoice_number && isConfirmed && (

              <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-2 text-sm">

                <FileText className="h-4 w-4 shrink-0 text-gray-500" />

                <span className="text-gray-600">N° de facture :</span>

                <span className="font-mono font-semibold text-gray-900">{currentSale.invoice_number}</span>

              </div>

            )}







            {/* Date + Note */}

            <div className="grid gap-4 sm:grid-cols-2">

              {isEdit && (

                <div>

                  <label className="mb-1.5 block text-sm font-medium text-gray-700">Date et heure de la vente</label>

                  <Inp type="datetime-local" value={saleDate} onChange={e => setSaleDate(e.target.value)} disabled={isConfirmed} />

                </div>

              )}

              <div className={isEdit ? '' : 'sm:col-span-2'}>

                <label className="mb-1.5 block text-sm font-medium text-gray-700">Note</label>

                <Inp

                  type="text"

                  value={note}

                  onChange={e => setNote(e.target.value)}

                  disabled={isConfirmed}

                  placeholder="Remarques, conditions…"

                />

              </div>

            </div>



            {/* Type de commande */}

            <div>

              <label className="mb-1.5 block text-sm font-medium text-gray-700">

                Type de commande <span className="text-xs font-normal text-gray-400">(facultatif)</span>

              </label>

              <div className="flex flex-wrap gap-2">

                <button

                  type="button"

                  disabled={isConfirmed}

                  onClick={() => setOrderType('')}

                  className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${

                    orderType === ''

                      ? 'border-[#3B82F6] bg-[#3B82F6] text-white'

                      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'

                  }`}

                >

                  Non précisé

                </button>

                {restaurantOptions.map(opt => (

                  <button

                    key={opt.id}

                    type="button"

                    disabled={isConfirmed}

                    onClick={() => setOrderType(String(opt.id))}

                    className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${

                      orderType === String(opt.id)

                        ? 'border-[#3B82F6] bg-[#3B82F6] text-white'

                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'

                    }`}

                  >

                    {opt.name}

                  </button>

                ))}

              </div>

            </div>



            {/* Info magasin */}

            {selectedStore && (

              <div className="flex items-center gap-2 rounded-lg bg-blue-50 px-4 py-2.5 text-sm font-medium text-blue-700">

                <Receipt className="h-4 w-4 shrink-0" />

                Vente depuis : <span className="font-semibold">{selectedStore.name}</span>

              </div>

            )}

          </div>

        </div>



        {/* ══════════════════ AJOUT D'ARTICLE ══════════════════════════════════ */}

        {isDraft && (

          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">

            <div className="border-b border-gray-100 px-6 py-3">

              <p className="text-sm font-semibold text-gray-700">Ajout d'un article</p>

            </div>

            <div className="p-4 sm:p-6">

              <div className="flex flex-wrap items-end gap-3">

                {/* Catégorie */}

                <div className="w-full sm:w-44">

                  <label className="mb-1.5 block text-xs font-medium text-gray-600">Catégorie</label>

                  <Sel value={filterCategoryId} onChange={e => { setFilterCategoryId(e.target.value); setSelectedProduct(null); setProductSearchQuery('') }}>

                    <option value="">Toutes</option>

                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}

                  </Sel>

                </div>



                {/* Produit */}

                <div className="w-full sm:flex-1 sm:min-w-[200px] relative" data-product-dropdown>

                  <label className="mb-1.5 block text-xs font-medium text-gray-600">

                    Article <span className="text-red-500">*</span>

                  </label>

                  <input

                    type="text"

                    value={selectedProduct ? selectedProduct.name : ''}

                    readOnly

                    onClick={() => setShowProductDropdown(!showProductDropdown)}

                    placeholder="Sélectionner un produit..."

                    className="w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm placeholder-gray-400 transition focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20 cursor-pointer bg-white"

                  />

                  {showProductDropdown && (

                    <div className="absolute z-[9999] mt-1 max-h-60 w-full overflow-auto rounded-lg border border-gray-200 bg-white shadow-lg" onScroll={handleProductDropdownScroll}>

                      <div className="sticky top-0 bg-white border-b border-gray-100 p-2">

                        <input

                          type="text"

                          value={productSearchQuery}

                          onChange={e => setProductSearchQuery(e.target.value)}

                          placeholder="Rechercher un produit..."

                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm placeholder-gray-400 focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"

                          autoFocus

                        />

                      </div>

                      {productResultsLoading ? (
                        <div className="px-3 py-4 text-center text-sm text-gray-400">Recherche…</div>
                      ) : productResults.length === 0 ? (
                        <div className="px-3 py-4 text-center text-sm text-gray-400">Aucun produit trouvé.</div>
                      ) : (
                        <>
                          {productResults.map(p => (

                            <button

                              key={p.id}

                              type="button"

                              onClick={() => {

                                setSelectedProduct(p)

                                setAddPrice(p.store_selling_price != null ? String(p.store_selling_price) : (p.selling_price != null ? String(p.selling_price) : '0'))

                                setProductSearchQuery('')

                                setShowProductDropdown(false)

                              }}

                              className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 focus:bg-gray-50 focus:outline-none"

                            >

                              <div className="font-medium text-gray-900">{p.name}</div>

                              {p.sku && <div className="text-xs text-gray-500">SKU: {p.sku}</div>}

                            </button>

                          ))}
                          {productResultsLoadingMore && (
                            <div className="px-3 py-2 text-center text-xs text-gray-400">Chargement…</div>
                          )}
                        </>
                      )}

                    </div>

                  )}

                </div>



                {/* Quantité */}

                <div className="flex-1 sm:flex-none sm:w-28">

                  <label className="mb-1.5 block text-xs font-medium text-gray-600">Quantité</label>

                  <Inp type="number" min="0" value={addQty} onChange={e => setAddQty(e.target.value)} placeholder="1" />

                </div>



                {/* Prix unitaire */}

                <div className="flex-1 sm:flex-none sm:w-36">

                  <label className="mb-1.5 block text-xs font-medium text-gray-600">Prix unit. (CFA)</label>

                  <Inp type="number" min="0" value={addPrice} onChange={e => setAddPrice(e.target.value)} placeholder="0.00" />

                </div>



                <button

                  type="button"

                  onClick={() => void handleAddItem()}

                  disabled={!selectedProduct}

                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F2E4A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1a4068] disabled:opacity-40"

                >

                  <Plus className="h-4 w-4" /> Ajouter

                </button>

              </div>

            </div>

          </div>

        )}



        {/* ══════════════════ TABLEAU DES ARTICLES ═════════════════════════════ */}

        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">

          <div className="border-b border-gray-100 px-6 py-3">

            <p className="text-sm font-semibold text-gray-700">Articles de la vente</p>

          </div>



          {/* Barre de recherche */}

          <div className="flex flex-wrap items-center gap-4 border-b border-gray-100 px-6 py-3">

            <input

              type="text"

              value={searchQuery}

              onChange={e => setSearchQuery(e.target.value)}

              placeholder="Rechercher un article…"

              className="w-52 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"

            />

            <div className="flex items-center gap-4 text-sm text-gray-600">

              <span className="font-medium">Par</span>

              {(['name', 'category'] as const).map(opt => (

                <label key={opt} className="flex cursor-pointer items-center gap-1.5">

                  <input

                    type="radio"

                    name="search-by"

                    checked={searchBy === opt}

                    onChange={() => setSearchBy(opt)}

                    className="h-3.5 w-3.5 accent-[#0F2E4A]"

                  />

                  {opt === 'name' ? 'nom' : 'catégorie'}

                </label>

              ))}

            </div>

          </div>



          {/* Table */}

          <div className="overflow-x-auto">

            <table className="w-full text-sm">

              <thead className="bg-gray-50">

                <tr>

                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Article</th>

                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Catégorie</th>

                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">Stock dispo.</th>

                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">Quantité</th>

                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">Stock après</th>

                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap">

                    Stock magasin <span className="block normal-case font-normal text-gray-400">(au moment de la vente)</span>

                  </th>

                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap">

                    Stock global <span className="block normal-case font-normal text-gray-400">(au moment de la vente)</span>

                  </th>

                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">Prix unit.</th>

                  <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">Total</th>

                  {isDraft && <th className="w-10 px-4 py-3" />}

                </tr>

              </thead>

              <tbody className="divide-y divide-gray-100">

                {filteredDisplayItems.length === 0 ? (

                  <tr>

                    <td colSpan={isDraft ? 10 : 9} className="px-4 py-12 text-center">

                      <div className="flex flex-col items-center gap-2 text-gray-400">

                        <ShoppingBag className="h-10 w-10" />

                        <span className="text-sm">Aucun article dans cette vente</span>

                      </div>

                    </td>

                  </tr>

                ) : (

                  filteredDisplayItems.map(item => {

                    const isEditItem = isEdit

                    const edits = isEditItem ? itemEdits[item.id] : pendingEdits[item.id]

                    const currentQty   = edits?.quantity   ?? String(item.quantity)

                    const currentPrice = edits?.unit_price ?? String(item.unit_price)

                    const tracksStock  = item.track_inventory ?? true

                    const stockAfter   = tracksStock ? (item.current_stock ?? 0) - (parseFloat(currentQty) || 0) : null

                    const isInsufficient = isEdit && tracksStock && (item.current_stock ?? 0) < item.quantity



                    return (

                      <tr key={item.id} className={`hover:bg-gray-50 ${isInsufficient ? 'bg-red-50/40' : ''}`}>

                        {/* Article */}

                        <td className="px-4 py-3">

                          <div className="flex items-center gap-2">

                            {isInsufficient && <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />}

                            <div className="min-w-[160px]">

                              <p className="font-medium text-gray-900">{item.product_name}</p>

                              {item.product_sku && <p className="text-xs text-gray-400">{item.product_sku}</p>}

                              {isConfirmed ? (

                                item.description && <p className="mt-0.5 text-xs italic text-gray-500">{item.description}</p>

                              ) : (

                                <input
                                  type="text"
                                  value={edits?.description ?? item.description ?? ''}
                                  placeholder="Description (optionnel)…"
                                  onChange={e => {
                                    const value = e.target.value
                                    if (isEditItem) {
                                      setItemEdits(prev => ({ ...prev, [item.id]: { ...prev[item.id], description: value } }))
                                    } else {
                                      setPendingEdits(prev => ({ ...prev, [item.id]: { ...prev[item.id], description: value } }))
                                    }
                                  }}
                                  onBlur={e => {
                                    if (!isEditItem) return
                                    const value = e.target.value.trim() || null
                                    const original = items.find(i => i.id === item.id)?.description ?? null
                                    if (value === original) return
                                    updateSaleItem(id!, item.id, { description: value })
                                      .then(updated => setItems(prev => prev.map(i => (i.id === item.id ? { ...i, description: updated.description ?? value } : i))))
                                      .catch(err => setError(getApiErrorMessage(err)))
                                  }}
                                  className="mt-1 w-full rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-600 placeholder:text-gray-300 focus:border-[#3B82F6] focus:outline-none"
                                />

                              )}

                            </div>

                          </div>

                        </td>



                        {/* Catégorie */}

                        <td className="px-4 py-3 text-gray-600">

                          {item.product_category ?? <span className="text-gray-400">—</span>}

                        </td>



                        {/* Stock disponible */}

                        <td className="px-4 py-3 text-right">

                          {isEdit && tracksStock && item.current_stock != null

                            ? <span className={`font-medium ${isInsufficient ? 'text-red-600' : 'text-gray-700'}`}>

                                {item.current_stock.toLocaleString('fr-FR')}

                              </span>

                            : <span className="text-gray-400">—</span>}

                        </td>



                        {/* Quantité — éditable si draft */}

                        <td className="px-4 py-3 text-right">

                          {isConfirmed ? (

                            <span className="font-semibold text-gray-800">{item.quantity.toLocaleString('fr-FR')}</span>

                          ) : (

                            <input

                              type="number"

                              min="0.001"

                              value={currentQty}

                              onChange={e => {

                                if (isEditItem) {

                                  setItemEdits(prev => ({ ...prev, [item.id]: { ...prev[item.id], quantity: e.target.value } }))

                                } else {

                                  setPendingEdits(prev => ({ ...prev, [item.id]: { ...prev[item.id], quantity: e.target.value } }))

                                }

                              }}

                              className="w-24 rounded-lg border border-gray-300 px-2 py-1 text-right text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"

                            />

                          )}

                        </td>



                        {/* Stock après vente */}

                        <td className="px-4 py-3 text-right">

                          {isEdit && tracksStock && stockAfter != null ? (

                            <span className={`font-medium ${stockAfter < 0 ? 'text-red-600' : 'text-blue-600'}`}>

                              {stockAfter.toLocaleString('fr-FR')}

                            </span>

                          ) : (

                            <span className="text-gray-400">—</span>

                          )}

                        </td>



                        {/* Stock magasin au moment de la vente */}

                        <td className="px-4 py-3 text-right">

                          {isConfirmed && tracksStock && item.stock_store_at_sale != null ? (

                            <span className="font-medium text-gray-700">

                              {(item.stock_store_at_sale as number).toLocaleString('fr-FR')}

                            </span>

                          ) : (

                            <span className="text-gray-400">—</span>

                          )}

                        </td>



                        {/* Stock global au moment de la vente */}

                        <td className="px-4 py-3 text-right">

                          {isConfirmed && tracksStock && item.stock_global_at_sale != null ? (

                            <span className="font-medium text-gray-700">

                              {(item.stock_global_at_sale as number).toLocaleString('fr-FR')}

                            </span>

                          ) : (

                            <span className="text-gray-400">—</span>

                          )}

                        </td>



                        {/* Prix unitaire — éditable si draft */}

                        <td className="px-4 py-3 text-right">

                          {isConfirmed ? (

                            <span>{item.unit_price.toLocaleString('fr-FR')} CFA</span>

                          ) : (

                            <div className="flex items-center justify-end gap-1">

                              <input

                                type="number"

                                min="0"

                                value={currentPrice}

                                onChange={e => {

                                  if (isEditItem) {

                                    setItemEdits(prev => ({ ...prev, [item.id]: { ...prev[item.id], unit_price: e.target.value } }))

                                  } else {

                                    setPendingEdits(prev => ({ ...prev, [item.id]: { ...prev[item.id], unit_price: e.target.value } }))

                                  }

                                }}

                                className="w-28 rounded-lg border border-gray-300 px-2 py-1 text-right text-sm focus:border-[#3B82F6] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]/20"

                              />

                              <span className="text-xs text-gray-400">CFA</span>

                            </div>

                          )}

                        
                          {!isEdit && !isConfirmed && (

                            <div className="mt-1 flex justify-end gap-3 text-xs">

                              <button
                                type="button"
                                onClick={() => setDiscountModalFor(item.id)}
                                className="font-medium text-[#3B82F6] hover:underline"
                              >
                                {lineDiscountLabel(lineDiscounts[item.id])}
                              </button>

                              <button
                                type="button"
                                onClick={() => setExtrasModalFor(item.id)}
                                className="font-medium text-[#3B82F6] hover:underline"
                              >
                                {extrasButtonLabel(item.id)}
                              </button>

                            </div>

                          )}

                        </td>



                        {/* Total ligne */}

                        <td className="px-4 py-3 text-right font-semibold text-gray-800">

                          {((parseFloat(currentQty) || 0) * (parseFloat(currentPrice) || 0)).toLocaleString('fr-FR')} CFA

                        </td>



                        {isDraft && (

                          <td className="px-4 py-3 text-center">

                            <button

                              type="button"

                              onClick={() => void handleRemoveItem(item.id)}

                              className="rounded-lg p-1.5 text-red-500 hover:bg-red-50"

                            >

                              <Trash2 className="h-4 w-4" />

                            </button>

                          </td>

                        )}

                      </tr>

                    )

                  })

                )}

              </tbody>

            </table>

          </div>



          {/* Footer : remise + frais + totaux */}

          <div className="border-t border-gray-100 p-4 sm:px-6 sm:py-4">

            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">

              {/* Remise et frais */}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full sm:w-auto">

                {isEdit ? (

                <div className="w-full sm:w-52">

                  <label className="mb-1 flex h-7 items-center text-xs font-medium text-gray-600">Remise globale (%)</label>

                  <Inp

                    type="number"

                    min="0"

                    max="100"

                    value={discountPct}

                    onChange={e => setDiscountPct(e.target.value)}

                    disabled={isConfirmed}

                    placeholder="0"

                  />

                </div>

                ) : (

                  <GlobalDiscountFields
                    mode={discountMode}
                    percent={discountPct}
                    amount={discountAmount}
                    reductions={activeNow}
                    disabled={isConfirmed}
                    onModeChange={setDiscountMode}
                    onPercentChange={v => { setDiscountPct(v); if ((parseFloat(v) || 0) > 0) setLineDiscounts({}) }}
                    onAmountChange={v => { setDiscountAmount(v); if ((parseFloat(v) || 0) > 0) setLineDiscounts({}) }}
                    onApplyReduction={applyReduction}
                    onApplyCode={applyPromoCode}
                  />

                )}

                <div className="w-full sm:w-52">

                  <label className="mb-1 flex h-7 items-center text-xs font-medium text-gray-600">Frais supplémentaires (CFA)</label>

                  <Inp

                    type="number"

                    min="0"

                    value={extraFees}

                    onChange={e => setExtraFees(e.target.value)}

                    disabled={isConfirmed}

                    placeholder="0"

                  />

                </div>

              </div>



              {/* Récap totaux */}

              <div className="w-full sm:w-auto sm:min-w-[240px] space-y-1.5 text-sm">

                <div className="flex justify-between text-gray-600">

                  <span>Sous-total</span>

                  <span className="font-medium">{displaySubtotal.toLocaleString('fr-FR')} CFA</span>

                </div>

                {discount > 0 && (

                  <div className="flex justify-between text-red-600">

                    <span>{discountMode === 'percent' && (isEdit || globalDiscountSpec) ? `Remise (${discountPct}%)` : 'Remise'}</span>

                    <span>−{discount.toLocaleString('fr-FR')} CFA</span>

                  </div>

                )}

                {(parseFloat(extraFees) || 0) > 0 && (

                  <div className="flex justify-between text-gray-600">

                    <span>Frais suppl.</span>

                    <span>+{parseFloat(extraFees).toLocaleString('fr-FR')} CFA</span>

                  </div>

                )}

                {aibAmount > 0 && (

                  <div className="flex justify-between text-gray-600">

                    <span className="flex items-center gap-2">

                      AIB

                      {storedSale ? (
                        storedSale.aib_rate != null && <span className="text-xs">{Number(storedSale.aib_rate) * 100} %</span>
                      ) : (
                      <select
                        value={aibPercentChoice}
                        onChange={e => setAibPercentChoice(
                          AIB_PERCENT_CHOICES.find(p => String(p) === e.target.value) ?? 1,
                        )}
                        className="rounded border border-gray-300 bg-white px-1.5 py-0.5 text-xs"
                        aria-label="Taux d'AIB"
                      >
                        {AIB_PERCENT_CHOICES.map(p => (
                          <option key={p} value={p}>{p} %</option>
                        ))}
                      </select>
                      )}

                    </span>

                    <span>+{aibAmount.toLocaleString('fr-FR')} CFA</span>

                  </div>

                )}

                <div className="flex justify-between border-t border-gray-200 pt-1.5 text-base font-bold text-gray-900">

                  <span>Total à encaisser</span>

                  <span>{total.toLocaleString('fr-FR')} CFA</span>

                </div>

              </div>

            </div>

          </div>

        </div>



      </div>

    </div>

  )

}

