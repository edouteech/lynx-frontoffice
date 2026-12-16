import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react'
import { isAxiosError } from 'axios'
import { api } from '../api/apiClient'
import { getApiErrorMessage } from '../lib/apiError'
import type { Store } from '../types/api'

interface RecipeImportModalProps {
  onClose: () => void
  onSuccess: () => void
}

interface RecipeImportResult {
  ingredients: { created: number; updated: number }
  dishes: { created: number; updated: number }
  recipe_lines: number
  warnings: string[]
}

/**
 * Import de fiches techniques (onglets Ingredients, Plats, Recettes). Le fichier est envoyé tel quel :
 * l'API le contrôle en entier et n'importe rien s'il contient une erreur.
 */
export default function RecipeImportModal({ onClose, onSuccess }: RecipeImportModalProps) {
  const [file, setFile] = useState<File | null>(null)
  const [storeId, setStoreId] = useState('')
  const [stores, setStores] = useState<Store[]>([])
  const [uploading, setUploading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorDetails, setErrorDetails] = useState<string[]>([])
  const [result, setResult] = useState<RecipeImportResult | null>(null)

  useEffect(() => {
    api.get<{ data: Store[] }>('/stores', { params: { page: 1 } })
      .then(res => setStores(res.data.data))
      .catch(() => setError('Erreur lors du chargement des magasins'))
  }, [])

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null
    setError(null)
    setErrorDetails([])
    setResult(null)
    if (selected && !selected.name.match(/\.(xlsx|xls)$/i)) {
      setError('Veuillez sélectionner un fichier Excel (.xlsx, .xls)')
      setFile(null)
      return
    }
    setFile(selected)
  }

  const handleImport = async () => {
    if (!file) return
    setUploading(true)
    setError(null)
    setErrorDetails([])
    try {
      const form = new FormData()
      form.append('file', file)
      if (storeId) form.append('store_id', storeId)
      const res = await api.post<RecipeImportResult>('/items/import-recipes', form)
      setResult(res.data)
      onSuccess()
    } catch (err) {
      // Fichier refusé : l'API renvoie un message général et la liste des lignes en erreur.
      const data = isAxiosError(err) ? err.response?.data : null
      if (Array.isArray(data?.errors)) {
        setError(String(data.message ?? "Le fichier contient des erreurs : rien n'a été importé."))
        setErrorDetails(data.errors.map(String))
      } else {
        setError(getApiErrorMessage(err, "Erreur lors de l'import"))
      }
    } finally {
      setUploading(false)
    }
  }

  const handleDownloadTemplate = async () => {
    setDownloading(true)
    try {
      const response = await api.get('/items/import-recipes/template', { responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([response.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', 'modele_fiches_techniques.xlsx')
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch {
      setError('Impossible de télécharger le modèle')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <div>
            <p className="text-base font-semibold text-gray-900">Importer des fiches techniques</p>
            <p className="text-xs text-gray-500">Ingrédients, plats composés et recettes</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              disabled={downloading || uploading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50 transition-colors"
            >
              {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Modèle
            </button>
            <button type="button" onClick={onClose} disabled={uploading} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-5">
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700">Fichier Excel</label>
            <input type="file" id="recipe-file" accept=".xlsx,.xls" onChange={handleFileChange} className="hidden" disabled={uploading} />
            <label
              htmlFor="recipe-file"
              className={`flex cursor-pointer items-center gap-3.5 rounded-xl border-2 border-dashed p-4 transition-colors ${
                file ? 'border-green-300 bg-green-50/70' : 'justify-center border-gray-300 bg-gray-50 hover:border-gray-400 hover:bg-gray-100'
              } ${uploading ? 'cursor-not-allowed opacity-50' : ''}`}
            >
              {file ? (
                <>
                  <FileSpreadsheet className="h-6 w-6 shrink-0 text-green-700" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-900" title={file.name}>{file.name}</p>
                    <p className="text-xs text-blue-600">Changer de fichier</p>
                  </div>
                </>
              ) : (
                <>
                  <Upload className="h-8 w-8 shrink-0 text-gray-400" />
                  <div>
                    <p className="text-sm font-medium text-gray-700">Cliquez pour sélectionner un fichier</p>
                    <p className="text-xs text-gray-500">.xlsx, .xls</p>
                  </div>
                </>
              )}
            </label>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium text-gray-700">
              Affecter à un magasin spécifique <span className="font-normal text-gray-400">(optionnel)</span>
            </label>
            <select
              value={storeId}
              onChange={e => setStoreId(e.target.value)}
              disabled={uploading}
              className="h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50"
            >
              <option value="">Tous les magasins</option>
              {stores.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
            </select>
          </div>

          {!result && (
            <div className="rounded-lg bg-blue-50/70 p-3.5 text-xs text-blue-800">
              <p className="mb-1.5 font-semibold">Trois onglets attendus :</p>
              <ul className="list-inside list-disc space-y-0.5 text-blue-700">
                <li><strong>Ingredients</strong> : ingredient_code, ingredient_nom, unite_recette, prix_unitaire</li>
                <li><strong>Plats</strong> : plat_code, plat_nom, categorie, prix_vente</li>
                <li><strong>Recettes</strong> : plat_code, ingredient_code, quantite</li>
              </ul>
              <p className="mt-2 text-blue-700">
                Les grammes sont enregistrés en kg (vendu au poids), les ml en litres. Les ingrédients sont suivis en stock
                mais n'apparaissent pas en caisse (sauf a_vendre = 1). Le coût d'un plat est calculé depuis sa recette.
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <p>{error}</p>
              </div>
              {errorDetails.length > 0 && (
                <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs">
                  {errorDetails.map((d, i) => <li key={i}>{d}</li>)}
                </ul>
              )}
            </div>
          )}

          {result && (
            <div className={`rounded-xl border p-4 text-sm ${result.warnings.length ? 'border-amber-200 bg-amber-50/70' : 'border-green-200 bg-green-50'}`}>
              <div className="mb-2 flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-green-600" />
                <p className="font-semibold text-gray-900">Import terminé</p>
              </div>
              <ul className="space-y-0.5 text-gray-700">
                <li>Ingrédients : {result.ingredients.created} créé(s), {result.ingredients.updated} mis à jour</li>
                <li>Plats : {result.dishes.created} créé(s), {result.dishes.updated} mis à jour</li>
                <li>Lignes de recette : {result.recipe_lines}</li>
              </ul>
              {result.warnings.length > 0 && (
                <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs text-amber-800">
                  {result.warnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4">
          <button type="button" onClick={onClose} disabled={uploading} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            Fermer
          </button>
          {!result && (
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={!file || uploading}
              className="inline-flex items-center gap-2 rounded-lg bg-[#3B82F6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
            >
              {uploading && <Loader2 className="h-4 w-4 animate-spin" />}
              Importer
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
