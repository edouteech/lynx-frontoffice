import type { Paginated, Sale, SaleItem } from '../types/api'

export interface CreateSalePaymentPayload {
  payment_method_id: number
  amount: number
}
import { api } from './apiClient'

export interface FetchSalesParams {
  page?: number
  per_page?: number
  store_id?: number | null
  status?: string | null
  from?: string | null
  to?: string | null
  customer_id?: number | null
  channel?: 'web' | 'pos' | null
  type_facture?: 'FV' | 'FA' | 'RA' | null
  seller_name?: string | null
  search?: string | null
}

export interface SalesStats {
  count: number
  total_subtotal: number
  total_discount: number
}

export async function fetchSales(
  params: FetchSalesParams = {}
): Promise<Paginated<Sale> & { stats?: SalesStats }> {
  const p: Record<string, string | number> = { page: params.page ?? 1 }
  if (params.per_page) p.per_page = params.per_page
  if (params.store_id) p.store_id = params.store_id
  if (params.status) p.status = params.status
  if (params.from) p.from = params.from
  if (params.to) p.to = params.to
  if (params.customer_id) p.customer_id = params.customer_id
  if (params.channel) p.channel = params.channel
  if (params.type_facture) p.type_facture = params.type_facture
  if (params.seller_name) p.seller_name = params.seller_name
  if (params.search) p.search = params.search
  const { data } = await api.get<Paginated<Sale> & { stats?: SalesStats }>('/sales', { params: p })
  return data
}

export async function fetchSale(id: number | string): Promise<Sale> {
  const { data } = await api.get<Sale>(`/sales/${id}`)
  return data
}

export interface CreateSaleItemPayload {
  product_id: number
  quantity: number
  unit_price: number
  unit_price_ht?: number | null
  description?: string | null
  discount?: number
  sold_by?: string | null
  product_category_id?: number | null
  product_vat_rate?: number | null
  product_tax_name?: string | null
  /** Commentaire libre de la ligne (ex. « sans sel »). */
  comment?: string | null
  selected_supplements?: { supplement_id: string; supplement_name: string; supplement_price: number; quantity: number }[]
  selected_options?: { option_id: string; option_name: string; option_price: number }[]
}

export interface CreateSalePayload {
  store_id: number
  customer_id?: number | null
  customer_name?: string | null
  customer_phone?: string | null
  customer_tax_id?: string | null
  customer_ifu?: string | null
  cash_register_id?: number | null
  cash_register_name?: string | null
  payment_method_id?: number | null
  payment_method_name?: string | null
  sale_date?: string | null
  note?: string | null
  order_type?: string | null
  invoice_number?: string | null
  last_invoice_number?: string | null
  server_id?: number | null
  server_name?: string | null
  cashier_name?: string | null
  seller_name?: string | null
  type_facture?: string | null
  country?: string | null
  code_dgi?: string | null
  periode_w?: string | null
  discount_percentage?: number
  extra_fees?: number
  total?: number | null
  total_ht?: number | null
  /** Montant de la remise (TTC), calculé côté client comme la caisse. */
  discount?: number | null
  /** Code AIB du client pour cette vente : '1', '3' ou '5' (transmis à la DGI). */
  customer_aib?: string | null
  aib_rate?: number | null
  aib_amount?: number | null
  paid_amount?: number | null
  change_amount?: number | null
  items?: CreateSaleItemPayload[]
  // Paiement par plusieurs moyens à la fois (ex: espèces + carte) — optionnel, la somme
  // des montants doit égaler le total de la vente. Si omis, payment_method_id ci-dessus
  // reste le comportement historique (un seul moyen).
  payments?: CreateSalePaymentPayload[]
}

export async function createSale(body: CreateSalePayload): Promise<Sale> {
  const { data } = await api.post<Sale>('/sales', body)
  return data
}

export interface RefundSalePayload {
  cash_register_id: number
  payments: CreateSalePaymentPayload[]
}

export interface CreateBuybackPayload {
  cash_register_id: number
  payment_method_id: number
  customer_id?: number | null
  note?: string | null
  items: { product_id: number; quantity: number; unit_price: number; description?: string | null }[]
}

// Rachat d'article : l'API fabrique le document RA (HT = TTC, espèces, sans DGI) ; le client web
// n'envoie que la caisse (session ouverte à nous), le moyen espèces et les articles repris.
export async function createBuyback(body: CreateBuybackPayload): Promise<Sale> {
  const { data } = await api.post<Sale>('/sales/buyback', body)
  return data
}

// Remboursement TOTAL d'une vente : l'API fabrique elle-même la facture d'avoir à partir de la
// facture d'origine ; on n'envoie que la caisse (session ouverte à nous) et la répartition par moyen.
export async function refundSale(id: number | string, body: RefundSalePayload): Promise<Sale> {
  const { data } = await api.post<Sale>(`/sales/${id}/refund`, body)
  return data
}

// Facturation normalisée (Bénin) : même contrat que createSale, mais la normalisation
// DGI est toujours tentée côté backend pour les ventes créées via cette route — cf.
// isBeninCountry() (src/lib/dgi.ts) pour décider laquelle des deux appeler.
export async function createSaleDgi(body: CreateSalePayload): Promise<Sale> {
  const { data } = await api.post<Sale>('/sales/dgi', body)
  return data
}

// Création multiple : envoie plusieurs ventes en une seule requête POST
export async function createSales(sales: CreateSalePayload[]): Promise<Sale[]> {
  const { data } = await api.post<{ sales: Sale[] }>('/sales', { sales })
  return data.sales
}

// Équivalent bulk de createSaleDgi.
export async function createSalesDgi(sales: CreateSalePayload[]): Promise<Sale[]> {
  const { data } = await api.post<{ sales: Sale[] }>('/sales/dgi', { sales })
  return data.sales
}

export async function updateSale(
  id: number | string,
  body: Partial<Omit<CreateSalePayload, 'items'>>
): Promise<Sale> {
  const { data } = await api.patch<Sale>(`/sales/${id}`, body)
  return data
}

export async function deleteSale(id: number | string): Promise<void> {
  await api.delete(`/sales/${id}`)
}

export async function addSaleItem(
  saleId: number | string,
  body: { product_id: number; quantity: number; unit_price: number; description?: string | null }
): Promise<SaleItem> {
  const { data } = await api.post<SaleItem>(`/sales/${saleId}/items`, body)
  return data
}

export async function updateSaleItem(
  saleId: number | string,
  itemId: number | string,
  body: { quantity?: number; unit_price?: number; description?: string | null }
): Promise<SaleItem> {
  const { data } = await api.patch<SaleItem>(`/sales/${saleId}/items/${itemId}`, body)
  return data
}

export async function removeSaleItem(
  saleId: number | string,
  itemId: number | string
): Promise<void> {
  await api.delete(`/sales/${saleId}/items/${itemId}`)
}

