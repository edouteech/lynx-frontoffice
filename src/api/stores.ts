import type { Paginated, Store } from '../types/api'
import { api } from './apiClient'

export async function fetchStores(
  page = 1,
  statusFilter?: string,
  only_trashed?: boolean,
  all?: boolean,
  per_page?: number,
  q?: string
): Promise<Paginated<Store>> {
  const params: Record<string, string | number | boolean> = { page }
  if (statusFilter) params.status = statusFilter
  if (only_trashed) params.only_trashed = true
  if (all) params.all = true
  if (per_page !== undefined) params.per_page = per_page
  if (q?.trim()) params.q = q.trim()
  const { data } = await api.get<Paginated<Store>>('/stores', { params })
  return data
}

export async function restoreStore(id: number | string): Promise<Store> {
  const { data } = await api.post<Store>(`/stores/${id}/restore`)
  return data
}

export async function fetchStore(id: number | string): Promise<Store> {
  const { data } = await api.get<Store>(`/stores/${id}`)
  return data
}

export async function createStore(body: {
  name: string
  address?: string | null
  phone?: string | null
  token?: string | null
  is_purchasing_center?: boolean
  status?: string
}): Promise<Store> {
  const { data } = await api.post<Store>('/stores', body)
  return data
}

export async function updateStore(
  id: number | string,
  body: {
    name?: string
    address?: string | null
    phone?: string | null
    token?: string | null
    is_purchasing_center?: boolean
    status?: string
  }
): Promise<Store> {
  const { data } = await api.patch<Store>(`/stores/${id}`, body)
  return data
}

export async function deleteStore(id: number | string): Promise<void> {
  await api.delete(`/stores/${id}`)
}
