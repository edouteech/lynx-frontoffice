import type { Discount, Paginated, ValidityConfig } from '../types/api'
import { api } from './apiClient'

export async function fetchDiscounts(page = 1, store_id?: number, per_page?: number, q?: string): Promise<Paginated<Discount>> {
  const params: Record<string, string | number> = { page }
  if (store_id) params.store_id = store_id
  if (per_page !== undefined) params.per_page = per_page
  if (q?.trim()) params.q = q.trim()
  const { data } = await api.get<Paginated<Discount>>('/discounts', { params })
  return data
}

export async function createDiscount(body: {
  store_ids: number[]
  name: string
  type: 'percentage' | 'amount' | 'variant'
  value: number
  requires_password?: boolean
  scope: 'global' | 'specific'
  is_active?: boolean
  product_ids?: number[]
  validity_slots?: ValidityConfig | null
}): Promise<Discount> {
  const { data } = await api.post<Discount>('/discounts', body)
  return data
}

export async function updateDiscount(
  id: number | string,
  body: {
    store_ids?: number[]
    name?: string
    type?: 'percentage' | 'amount' | 'variant'
    value?: number
    requires_password?: boolean
    scope?: 'global' | 'specific'
    is_active?: boolean
    product_ids?: number[]
    validity_slots?: ValidityConfig | null
  }
): Promise<Discount> {
  const { data } = await api.patch<Discount>(`/discounts/${id}`, body)
  return data
}

export async function deleteDiscount(id: number | string): Promise<void> {
  await api.delete(`/discounts/${id}`)
}
