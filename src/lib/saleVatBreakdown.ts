/**
 * Détail des totaux d'une facture : Total HT, TVA par groupe de taxe, remise, AIB, Total TTC.
 *
 * Reprend la logique de la caisse (lynx_pos_v2, lib/core/print/receipt_vat_breakdown.dart) pour que la facture web
 * et le ticket affichent les mêmes montants :
 *  - une ligne de TVA par groupe (nom de taxe, sinon le taux) ; montant = somme de (TTC − HT) des lignes ;
 *  - les montants de groupe sont arrondis au franc puis réconciliés avec le total enregistré, pour que
 *    Total HT + TVA + AIB = Total TTC tombe juste (écarts d'arrondi seulement) ;
 *  - différence avec la caisse, demandée pour le web : un groupe à 0 % (ex. « TVA E (0 %) ») est affiché (0).
 *
 * Données : celles que l'API renvoie déjà (lignes : quantité, prix TTC, prix HT, taux et nom de taxe ; vente :
 * total, total HT, AIB, frais, remise). Les lignes d'une vente récente sont NETTES de remise ; celles d'une
 * ancienne vente peuvent être brutes : on le détecte en comparant la somme des lignes à ce qui a été payé.
 *
 * Module volontairement sans dépendance : vérifié par tests/saleVatBreakdown.test.ts.
 */

import type { Sale } from '../types/api'
import { invoiceTotalLabel } from './invoiceType.ts'

export interface VatLine {
  quantity: number | string
  /** Prix unitaire TTC (net de remise pour une vente récente). */
  unitPrice: number | string
  /** Prix unitaire HT enregistré ; absent ou nul sur les anciennes ventes. */
  unitPriceHt?: number | string | null
  /** Taux de TVA en pourcentage. L'API le renvoie parfois sous forme de texte (« 18.0000 »). */
  vatRate?: number | string | null
  vatName?: string | null
}

export interface VatSale {
  /** Total à payer, AIB et frais compris. */
  total?: number | string | null
  /** Total HT enregistré (frais compris) ; 0 ou absent sur les anciennes ventes. */
  totalHt?: number | string | null
  aibAmount?: number | string | null
  /** 0.01, 0.03 ou 0.05 (comme la caisse). */
  aibRate?: number | string | null
  /** Valeur historique de la vente : '1' pour AIB à 1 %, '3' pour 3 %, sinon 5 %. */
  customerAib?: string | boolean | null
  extraFees?: number | string | null
  /** Remise totale enregistrée (TTC). */
  discount?: number | string | null
  discountPercentage?: number | string | null
  /** FV (vente), FA (avoir) ou RA (rachat) : décide seulement du libellé du dernier total. */
  typeFacture?: string | null
}

export interface VatGroup {
  name: string
  rate: number
  amount: number
}

export type TotalsRowKind = 'initial' | 'discount' | 'discount_included' | 'ht' | 'vat' | 'fees' | 'aib' | 'total'

export interface TotalsRow {
  kind: TotalsRowKind
  label: string
  /**
   * Montant positif ; le signe (remise : « − ») est décidé à l'affichage selon `kind`.
   * `null` : rien à chiffrer (remise connue seulement par son pourcentage) : on affiche le libellé seul.
   */
  amount: number | null
}

export interface TotalsView {
  rows: TotalsRow[]
  /** Total TTC à payer. */
  total: number
}

const num = (value: unknown): number => {
  const n = typeof value === 'string' ? Number(value.trim()) : Number(value)
  return Number.isFinite(n) ? n : 0
}

interface Prepared {
  ttc: number
  ht: number
  rate: number
  name: string
}

/** Groupes de TVA (déjà réconciliés avec le total) ; null si rien à détailler (aucune ligne taxée ni nommée). */
function computeGroups(
  lines: VatLine[],
  total: number,
  totalHt: number,
  aib: number,
  extraFees: number,
): { groups: VatGroup[]; factor: number; sumTtc: number } {
  const itemsPaid = total - aib - extraFees
  const prepared: Prepared[] = lines.map((line) => {
    const quantity = num(line.quantity)
    const unitPrice = num(line.unitPrice)
    const rate = Math.max(0, num(line.vatRate))
    const ttc = quantity * unitPrice
    const unitHt = num(line.unitPriceHt)
    const ht = unitHt > 0 || ttc === 0 ? quantity * unitHt : rate > 0 ? ttc / (1 + rate / 100) : ttc
    return { ttc, ht, rate, name: (line.vatName ?? '').trim() }
  })

  // Lignes brutes (ancienne vente avec remise) : on ramène leur TVA à ce qui a été réellement payé.
  const sumTtc = prepared.reduce((s, l) => s + l.ttc, 0)
  const tolerance = Math.max(1, lines.length)
  const factor = sumTtc > 0 && itemsPaid > 0 && sumTtc - itemsPaid > tolerance ? itemsPaid / sumTtc : 1

  const byKey = new Map<string, { key: string; name: string; rate: number; raw: number }>()
  for (const l of prepared) {
    // Une ligne sans taux ni nom de taxe n'appartient à aucun groupe.
    if (l.rate <= 0 && l.name === '') continue
    const key = l.name !== '' ? l.name : `${l.rate.toFixed(0)}%`
    const current = byKey.get(key) ?? { key, name: l.name, rate: l.rate, raw: 0 }
    current.raw += (l.ttc - l.ht) * factor
    if (current.rate <= 0 && l.rate > 0) current.rate = l.rate
    byKey.set(key, current)
  }
  if (byKey.size === 0) return { groups: [], factor, sumTtc }

  const entries = [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  const adjusted = entries.map((e) => Math.round(e.raw))

  // Réconciliation avec le total enregistré : Total HT + TVA + AIB = Total TTC (écarts d'arrondi seulement).
  if (total > 0 && totalHt > 0) {
    const target = Math.max(0, Math.round(total) - Math.round(aib) - Math.round(totalHt))
    let diff = target - adjusted.reduce((s, v) => s + v, 0)
    const adjustable = entries.flatMap((e, i) => (e.rate > 0 ? [i] : []))

    if (diff !== 0 && adjustable.length > 0 && Math.abs(diff) <= lines.length + entries.length) {
      const step = diff > 0 ? 1 : -1
      // On ajuste d'abord les groupes dont l'arrondi a perdu le plus (même règle que la caisse).
      adjustable.sort((a, b) => {
        const resA = entries[a].raw - adjusted[a]
        const resB = entries[b].raw - adjusted[b]
        return step > 0 ? resB - resA : resA - resB
      })
      let safety = 0
      while (diff !== 0 && safety < entries.length * 4) {
        let progressed = false
        for (const i of adjustable) {
          if (diff === 0) break
          if (step < 0 && adjusted[i] <= 0) continue
          adjusted[i] += step
          diff -= step
          progressed = true
        }
        if (!progressed) break
        safety++
      }
    }
  }

  return {
    groups: entries.map((e, i) => ({ name: e.name, rate: e.rate, amount: adjusted[i] })),
    factor,
    sumTtc,
  }
}

/** Pourcentage d'AIB à afficher : taux enregistré, sinon la valeur historique du client (1 %, 3 % ou 5 %). */
function aibPercent(sale: VatSale): number {
  const rate = num(sale.aibRate)
  if (rate > 0) return Math.round(rate * 100)
  const code = String(sale.customerAib ?? '')
  return code === '1' ? 1 : code === '3' ? 3 : 5
}

/**
 * Lignes de totaux à afficher sous le tableau des articles, dans l'ordre de la caisse :
 * Total initial / Remise (lignes brutes), Total HT, TVA par groupe, frais, AIB, Total TTC.
 * Sans total enregistré ou sans ligne taxée, le détail HT/TVA est omis (repli sur remise, frais et total).
 */
export function buildTotalsView(lines: VatLine[], sale: VatSale): TotalsView {
  const extraFees = num(sale.extraFees)
  const aib = Math.max(0, num(sale.aibAmount))
  const sumTtc = lines.reduce((s, l) => s + num(l.quantity) * num(l.unitPrice), 0)
  // 2 décimales en base : « 10.00 » -> 10, et pas de bruit de virgule flottante dans le libellé.
  const discountPercentage = Number(num(sale.discountPercentage).toFixed(2))
  const discountLabel = `Remise${discountPercentage > 0 ? ` (${discountPercentage}%)` : ''}`

  const hasTotal = sale.total !== undefined && sale.total !== null && num(sale.total) > 0
  // Repli (ancienne vente sans total) : mêmes règles qu'avant, remise dérivée du pourcentage.
  const total = hasTotal ? num(sale.total) : sumTtc * (1 - discountPercentage / 100) + extraFees

  const totalHtStored = num(sale.totalHt)
  const { groups, factor } = hasTotal
    ? computeGroups(lines, total, totalHtStored, aib, extraFees)
    : { groups: [] as VatGroup[], factor: 1 }

  const rows: TotalsRow[] = []
  const itemsPaid = total - aib - extraFees

  if (factor < 1) {
    // Lignes brutes : la remise est la différence entre les lignes et ce qui a été payé.
    rows.push({ kind: 'initial', label: 'Total initial', amount: sumTtc })
    rows.push({ kind: 'discount', label: discountLabel, amount: sumTtc - itemsPaid })
  } else if (hasTotal) {
    // Lignes nettes : la remise est déjà dans les prix du tableau, on la rappelle sans la soustraire.
    // Montant enregistré (depuis le 21/10/2026) : on l'affiche. Sinon, si le pourcentage est connu (ventes de la
    // caisse du 03/09 au 21/10/2026), on affiche le pourcentage seul : jamais de montant déduit ou estimé.
    const stored = num(sale.discount)
    if (stored > 0) rows.push({ kind: 'discount_included', label: discountLabel, amount: stored })
    else if (discountPercentage > 0) rows.push({ kind: 'discount_included', label: discountLabel, amount: null })
  } else {
    const derived = sumTtc - total + extraFees
    if (derived > 0) rows.push({ kind: 'discount', label: discountLabel, amount: derived })
  }

  if (groups.length > 0) {
    // HT enregistré ; à défaut (ancienne vente), HT déduit du total moins la TVA et l'AIB.
    const totalHt = totalHtStored > 0 ? totalHtStored : total - aib - groups.reduce((s, g) => s + g.amount, 0)
    rows.push({ kind: 'ht', label: 'Total HT', amount: totalHt })
    for (const g of groups) {
      rows.push({ kind: 'vat', label: g.name !== '' ? `TVA ${g.name} (${g.rate.toFixed(0)}%)` : `TVA ${g.rate.toFixed(0)}%`, amount: g.amount })
    }
    // Les frais sont déjà dans le Total HT (sans TVA) : simple rappel.
    if (extraFees > 0) rows.push({ kind: 'fees', label: 'dont frais supplémentaires (sans TVA)', amount: extraFees })
  } else if (extraFees > 0) {
    rows.push({ kind: 'fees', label: 'Frais supplémentaires', amount: extraFees })
  }

  if (aib > 0) rows.push({ kind: 'aib', label: `AIB (${aibPercent(sale)}%)`, amount: aib })
  rows.push({ kind: 'total', label: invoiceTotalLabel(sale.typeFacture), amount: total })

  return { rows, total }
}

/** Totaux d'une vente telle que la renvoie l'API (utilisé par la facture à l'écran et par le PDF). */
export function buildSaleTotalsView(sale: Sale): TotalsView {
  const lines: VatLine[] = (sale.items ?? []).map((item) => ({
    quantity: item.quantity,
    unitPrice: item.unit_price,
    unitPriceHt: item.unit_price_ht,
    vatRate: item.product_vat_rate,
    vatName: item.product_tax_name,
  }))

  return buildTotalsView(lines, {
    total: sale.total,
    totalHt: sale.total_ht,
    aibAmount: sale.aib_amount,
    aibRate: sale.aib_rate,
    customerAib: sale.customer_aib,
    extraFees: sale.extra_fees,
    discount: sale.discount,
    discountPercentage: sale.discount_percentage,
    typeFacture: sale.type_facture,
  })
}
