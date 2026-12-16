import { ArrowLeft, ArrowRight, Loader2, LockOpen, ShoppingBag, Store as StoreIcon } from 'lucide-react'
import type { CashRegisterSetup } from '../lib/useCashRegisterSetup'

// Écrans du parcours « magasin, caisse, session » partagé par la vente et le rachat.
// Rend null quand le parcours est terminé (step « ready ») ou en cours de démarrage.
export default function CashRegisterSetupScreens({
  setup,
  action = 'vendre',
}: {
  setup: CashRegisterSetup
  /** Verbe du bouton d'ouverture : « commencer à vendre », « commencer à racheter »… */
  action?: string
}) {
  const {
    step, setStep, stores, cashRegisters, loadingRegisters, storeId, cashRegisterId, setupError, allowNoRegister,
    openingBalance, setOpeningBalance, openingNote, setOpeningNote, openingSubmitting, openingError,
    selectStore, selectRegister, continueWithoutRegister, openSession,
  } = setup

  if (step === 'select_store') {
    return (
      <div className="mx-auto max-w-5xl space-y-6 sm:space-y-8 py-2 sm:py-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900">Configuration de la caisse</h1>
          <p className="mt-1 text-sm font-medium text-gray-500">Étape 1 sur 3</p>
        </div>

        <div className="rounded-2xl border border-gray-200/80 bg-white p-4 sm:p-6 lg:p-8 shadow-sm">
          <h2 className="text-lg sm:text-xl font-bold text-gray-900">Sélectionnez un magasin</h2>
          <p className="mt-1 text-xs sm:text-sm text-gray-500">Choisissez le magasin où vous souhaitez travailler.</p>

          <div className="mt-6 sm:mt-8 grid gap-3 sm:gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
            {stores.map(store => (
              <button
                key={store.id}
                type="button"
                onClick={() => selectStore(store.id)}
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

          {setupError && (
            <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
              {setupError}
            </div>
          )}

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
                    onClick={() => selectRegister(register)}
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

              {allowNoRegister && (
                <button
                  type="button"
                  onClick={continueWithoutRegister}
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
              )}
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
            onClick={() => void openSession()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white hover:bg-emerald-700 shadow-md shadow-emerald-600/10 active:scale-95 transition disabled:opacity-65"
          >
            {openingSubmitting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <LockOpen className="h-5 w-5" />
            )}
            <span>Ouvrir la caisse et commencer à {action}</span>
          </button>
        </div>
      </div>
    )
  }

  return null
}
