import type { Customer, Paginated, CustomerTransaction } from '../types/api'
import { api } from './apiClient'

export async function fetchCustomers(
  page = 1,
  q?: string,
  only_trashed?: boolean,
  per_page?: number
): Promise<Paginated<Customer>> {
  const params: Record<string, string | number | boolean> = { page }
  if (q) params.q = q
  if (only_trashed) params.only_trashed = true
  if (per_page !== undefined) params.per_page = per_page
  const { data } = await api.get<Paginated<Customer>>('/customers', { params })
  return data
}

export async function fetchCustomer(id: number | string): Promise<Customer> {
  const { data } = await api.get<Customer>(`/customers/${id}`)
  return data
}

export async function restoreCustomer(id: number | string): Promise<Customer> {
  const { data } = await api.post<Customer>(`/customers/${id}/restore`)
  return data
}

export async function createCustomer(body: {
  name: string
  email?: string | null
  phone?: string | null
  note?: string | null
  special_info?: string | null
  tax_id?: string | null
  discount_percentage?: number | null
  aib?: boolean
}): Promise<Customer> {
  const { data } = await api.post<Customer>('/customers', {
    name: body.name,
    email: body.email,
    phone: body.phone,
    note: body.note,
    special_info: body.special_info,
    tax_id: body.tax_id,
    discount_percentage: body.discount_percentage,
    aib: body.aib,
  })
  return data
}

export async function updateCustomer(
  id: number | string,
  body: {
    name?: string
    email?: string | null
    phone?: string | null
    note?: string | null
    special_info?: string | null
    tax_id?: string | null
    discount_percentage?: number | null
    aib?: boolean
  }
): Promise<Customer> {
  const { data } = await api.patch<Customer>(`/customers/${id}`, {
    name: body.name,
    email: body.email,
    phone: body.phone,
    note: body.note,
    special_info: body.special_info,
    tax_id: body.tax_id,
    discount_percentage: body.discount_percentage,
    aib: body.aib,
  })
  return data
}

export async function deleteCustomer(id: number | string): Promise<void> {
  await api.delete(`/customers/${id}`)
}

export async function downloadCustomerTemplate(): Promise<void> {
  const response = await api.get('/customers/import/template', { responseType: 'blob' })
  const url = window.URL.createObjectURL(new Blob([response.data]))
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', 'modele_import_clients.xlsx')
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}

export type CustomerImportResults = {
  /** Créés + mis à jour (ancien compteur, gardé pour compatibilité). */
  success: number
  created?: number
  updated?: number
  skipped?: number
  duplicates_in_file?: number
  errors: number
  error_details: string[]
  rows_read?: number
  sheet?: string
  ignored_sheets?: { name: string; rows: number }[]
}

export async function importCustomers(file: File): Promise<CustomerImportResults> {
  const formData = new FormData()
  formData.append('file', file)
  
  const { data } = await api.post('/customers/import', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return data.results
}

export async function fetchCustomerTransactions(
  customerId: number | string,
  page = 1,
  from?: string,
  to?: string,
): Promise<Paginated<CustomerTransaction>> {
  const { data } = await api.get<Paginated<CustomerTransaction>>(`/customers/${customerId}/transactions`, {
    params: { page, from, to },
  })
  return data
}

export async function createCustomerTransaction(
  customerId: number | string,
  body: { type: 'deposit' | 'withdrawal'; amount: number; description?: string }
): Promise<CustomerTransaction> {
  const { data } = await api.post<CustomerTransaction>(`/customers/${customerId}/transactions`, body)
  return data
}

