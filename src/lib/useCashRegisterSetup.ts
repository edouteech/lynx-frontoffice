import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchCashRegisters } from '../api/cashRegisters'
import { openCashRegisterSession } from '../api/cashRegisterSessions'
import { fetchStores } from '../api/stores'
import { getApiErrorMessage } from './apiError'
import type { CashRegister, Store } from '../types/api'

// Parcours « magasin, caisse, session » commun à la vente et au rachat.
// Le choix est mémorisé dans le navigateur sous ces deux clés (historiquement « sales ») : un choix fait dans
// l'un des écrans vaut pour l'autre, et fermer la session ou changer de caisse s'applique aux deux.
export const SETUP_STORE_KEY = 'lynx_sales_store_id'
export const SETUP_REGISTER_KEY = 'lynx_sales_cash_register_id'
/** Valeur mémorisée quand la vente se fait « sans caisse ». */
const NO_REGISTER = 'none'

export type SetupStep = 'loading' | 'select_store' | 'select_register' | 'open_session' | 'ready'

export interface CashRegisterSetupOptions {
  /** false : l'écran ne propose pas « Continuer sans caisse » (le rachat a besoin d'une caisse, l'argent en sort). */
  allowNoRegister: boolean
  /** false : le parcours est ignoré et l'écran est directement prêt (ex. consultation d'une vente existante). */
  enabled?: boolean
}

export function clearStoredCashRegisterSelection() {
  localStorage.removeItem(SETUP_STORE_KEY)
  localStorage.removeItem(SETUP_REGISTER_KEY)
}

export function useCashRegisterSetup({ allowNoRegister, enabled = true }: CashRegisterSetupOptions) {
  const [step, setStep] = useState<SetupStep>('loading')
  const [stores, setStores] = useState<Store[]>([])
  const [cashRegisters, setCashRegisters] = useState<CashRegister[]>([])
  const [loadingRegisters, setLoadingRegisters] = useState(false)
  const [storeId, setStoreId] = useState('')
  const [cashRegisterId, setCashRegisterId] = useState('')
  const [setupError, setSetupError] = useState<string | null>(null)

  const [openingBalance, setOpeningBalance] = useState('0')
  const [openingNote, setOpeningNote] = useState('')
  const [openingSubmitting, setOpeningSubmitting] = useState(false)
  const [openingError, setOpeningError] = useState<string | null>(null)

  // Magasin pour lequel la liste des caisses est déjà chargée : évite un second appel identique.
  const loadedForStore = useRef<string | null>(null)

  const loadRegisters = useCallback(async (forStoreId: string) => {
    const regs = await fetchCashRegisters(1, undefined, forStoreId)
    loadedForStore.current = forStoreId
    setCashRegisters(regs.data)
    return regs.data
  }, [])

  // Démarrage : magasins, puis reprise du choix mémorisé s'il est encore valable.
  useEffect(() => {
    let cancelled = false
    if (!enabled) {
      // Consultation d'une vente existante : pas de parcours, mais les noms de magasins restent nécessaires.
      setStep('ready')
      fetchStores(1)
        .then(strs => { if (!cancelled) setStores(strs.data) })
        .catch(console.error)
      return () => { cancelled = true }
    }
    async function bootstrap() {
      try {
        const strs = await fetchStores(1)
        if (cancelled) return
        setStores(strs.data)

        const storedStoreId = localStorage.getItem(SETUP_STORE_KEY)
        const storedRegisterId = localStorage.getItem(SETUP_REGISTER_KEY)
        if (!storedStoreId || !storedRegisterId) {
          setStep('select_store')
          return
        }

        if (storedRegisterId === NO_REGISTER) {
          if (allowNoRegister) {
            setStoreId(storedStoreId)
            setCashRegisterId('')
            setStep('ready')
          } else {
            // Un rachat a besoin d'une caisse : on redemande magasin et caisse (le nouveau choix vaut aussi pour la vente).
            setStep('select_store')
          }
          return
        }

        setLoadingRegisters(true)
        try {
          const regs = await loadRegisters(storedStoreId)
          if (cancelled) return
          const stored = regs.find(r => String(r.id) === storedRegisterId)
          if (!stored) {
            clearStoredCashRegisterSelection()
            setStep('select_store')
            return
          }
          setStoreId(storedStoreId)
          setCashRegisterId(storedRegisterId)
          if (!stored.open_session) {
            setStep('open_session')
          } else if (stored.open_session.is_mine === false) {
            // Session ouverte sur un autre appareil : inutile de remplir un formulaire qui sera refusé.
            setSetupError('Cette caisse est en cours d\'utilisation sur un autre appareil.')
            setStep('select_register')
          } else {
            setStep('ready')
          }
        } finally {
          if (!cancelled) setLoadingRegisters(false)
        }
      } catch (e) {
        console.error('Persistence validation failed', e)
        if (!cancelled) setStep('select_store')
      }
    }
    void bootstrap()
    return () => { cancelled = true }
  }, [enabled, allowNoRegister, loadRegisters])

  // Les caisses suivent le magasin choisi (écran « caisse » et consultation d'une vente existante).
  useEffect(() => {
    if (!storeId) {
      loadedForStore.current = null
      setCashRegisters([])
      return
    }
    if (loadedForStore.current === storeId) return
    let cancelled = false
    setLoadingRegisters(true)
    loadRegisters(storeId)
      .catch(console.error)
      .finally(() => { if (!cancelled) setLoadingRegisters(false) })
    return () => { cancelled = true }
  }, [storeId, loadRegisters])

  const selectStore = useCallback((id: number) => {
    setSetupError(null)
    setStoreId(String(id))
    setStep('select_register')
  }, [])

  const selectRegister = useCallback((register: CashRegister) => {
    if (register.open_session && register.open_session.is_mine === false) {
      setSetupError('Cette caisse est en cours d\'utilisation sur un autre appareil.')
      return
    }
    setSetupError(null)
    setCashRegisterId(String(register.id))
    if (register.open_session) {
      localStorage.setItem(SETUP_STORE_KEY, storeId)
      localStorage.setItem(SETUP_REGISTER_KEY, String(register.id))
      setStep('ready')
    } else {
      setOpeningBalance('0')
      setStep('open_session')
    }
  }, [storeId])

  const continueWithoutRegister = useCallback(() => {
    setCashRegisterId('')
    localStorage.setItem(SETUP_STORE_KEY, storeId)
    localStorage.setItem(SETUP_REGISTER_KEY, NO_REGISTER)
    setStep('ready')
  }, [storeId])

  const openSession = useCallback(async () => {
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
      localStorage.setItem(SETUP_STORE_KEY, storeId)
      localStorage.setItem(SETUP_REGISTER_KEY, cashRegisterId)
      // Relit les caisses pour avoir la session ouverte (numéro de facture prévu, etc.).
      if (storeId) await loadRegisters(storeId)
      setStep('ready')
    } catch (e) {
      setOpeningError(getApiErrorMessage(e))
    } finally {
      setOpeningSubmitting(false)
    }
  }, [openingBalance, openingNote, cashRegisterId, storeId, loadRegisters])

  /** Oublie le magasin et la caisse (mémoire comprise) et revient au choix du magasin. */
  const resetSelection = useCallback(() => {
    clearStoredCashRegisterSelection()
    setStoreId('')
    setCashRegisterId('')
    setSetupError(null)
    setStep('select_store')
  }, [])

  return {
    step, setStep,
    stores,
    cashRegisters, setCashRegisters,
    loadingRegisters,
    storeId, setStoreId,
    cashRegisterId, setCashRegisterId,
    setupError,
    allowNoRegister,
    openingBalance, setOpeningBalance,
    openingNote, setOpeningNote,
    openingSubmitting, openingError,
    selectStore, selectRegister, continueWithoutRegister, openSession, resetSelection,
  }
}

export type CashRegisterSetup = ReturnType<typeof useCashRegisterSetup>
