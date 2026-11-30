// Détail des totaux d'une facture web (lib/saleVatBreakdown.ts) : Total HT, TVA par groupe, remise, AIB, Total TTC.
// Même logique que la caisse (receipt_vat_breakdown.dart) ; les valeurs attendues sont calculées à la main.
// Lancer : npm run test:calc
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTotalsView, type TotalsRow, type VatLine } from '../src/lib/saleVatBreakdown.ts'

const rowsOf = (rows: TotalsRow[], kind: TotalsRow['kind']) => rows.filter((r) => r.kind === kind)
const amount = (rows: TotalsRow[], kind: TotalsRow['kind']) => rowsOf(rows, kind)[0]?.amount

/** Ce que le client lit : Total HT + toutes les TVA + AIB doit faire exactement le Total TTC. */
function assertAdds(rows: TotalsRow[]) {
  const ht = amount(rows, 'ht') ?? 0
  const vat = rowsOf(rows, 'vat').reduce((s, r) => s + r.amount, 0)
  const aib = amount(rows, 'aib') ?? 0
  assert.equal(ht + vat + aib, amount(rows, 'total'))
}

const lineB = (ttc: number, overrides: Partial<VatLine> = {}): VatLine => ({
  quantity: 1, unitPrice: ttc, unitPriceHt: ttc / 1.18, vatRate: 18, vatName: 'B', ...overrides,
})

test("facture sans TVA enregistrée (capture réelle) : seulement le Total TTC", () => {
  const lines: VatLine[] = [
    { quantity: 1, unitPrice: 100 },
    { quantity: 1, unitPrice: 100 },
  ]
  const { rows, total } = buildTotalsView(lines, { total: 200, totalHt: 200 })
  assert.equal(total, 200)
  assert.deepEqual(rows.map((r) => r.kind), ['total'])
  assert.equal(rows[0].label, 'Total TTC')
})

test('TVA B 18 % et E 0 % : une ligne par groupe, le groupe à 0 % est affiché', () => {
  const lines: VatLine[] = [
    lineB(1180, { unitPriceHt: 1000 }),
    { quantity: 1, unitPrice: 500, unitPriceHt: 500, vatRate: 0, vatName: 'E' },
  ]
  const { rows } = buildTotalsView(lines, { total: 1680, totalHt: 1500 })
  assert.deepEqual(rows.map((r) => [r.kind, r.label, r.amount]), [
    ['ht', 'Total HT', 1500],
    ['vat', 'TVA B (18%)', 180],
    ['vat', 'TVA E (0%)', 0],
    ['total', 'Total TTC', 1680],
  ])
  assertAdds(rows)
})

test("taux de TVA renvoyé en texte par l'API (« 18.0000 ») et prix HT absent (ancienne vente)", () => {
  const lines: VatLine[] = [{ quantity: '1', unitPrice: '1180', unitPriceHt: null, vatRate: '18.0000', vatName: 'B' }]
  const { rows } = buildTotalsView(lines, { total: 1180, totalHt: 1000 })
  assert.equal(amount(rows, 'vat'), 180)
  assertAdds(rows)
})

test('AIB : ligne avant le total, les chiffres s’additionnent (HT 1000 + TVA 180 + AIB 10 = 1190)', () => {
  const { rows } = buildTotalsView([lineB(1180, { unitPriceHt: 1000 })], { total: 1190, totalHt: 1000, aibAmount: 10, aibRate: 0.01 })
  assert.deepEqual(rows.map((r) => [r.kind, r.amount]), [['ht', 1000], ['vat', 180], ['aib', 10], ['total', 1190]])
  assert.equal(rowsOf(rows, 'aib')[0].label, 'AIB (1%)')
  assertAdds(rows)
})

test('AIB 5 % : pourcentage lu du taux enregistré, sinon de la valeur historique du client', () => {
  const sale = { total: 1230, totalHt: 1000, aibAmount: 50 }
  const lines = [lineB(1180, { unitPriceHt: 1000 })]
  assert.equal(rowsOf(buildTotalsView(lines, { ...sale, aibRate: 0.05 }).rows, 'aib')[0].label, 'AIB (5%)')
  assert.equal(rowsOf(buildTotalsView(lines, { ...sale, customerAib: '1' }).rows, 'aib')[0].label, 'AIB (1%)')
  assert.equal(rowsOf(buildTotalsView(lines, sale).rows, 'aib')[0].label, 'AIB (5%)')
})

test('AIB 3 % : lu du taux enregistré, sinon du code client « 3 »', () => {
  const sale = { total: 1210, totalHt: 1000, aibAmount: 30 }
  const lines = [lineB(1180, { unitPriceHt: 1000 })]
  assert.equal(rowsOf(buildTotalsView(lines, { ...sale, aibRate: 0.03 }).rows, 'aib')[0].label, 'AIB (3%)')
  assert.equal(rowsOf(buildTotalsView(lines, { ...sale, customerAib: '3' }).rows, 'aib')[0].label, 'AIB (3%)')
})

test("arrondis : trois lignes à 100 TTC, le HT arrondi au franc supérieur ne casse pas l'addition", () => {
  // HT réel de chaque ligne 84,745 ; TVA brute 45,76 -> 46 ; HT enregistré arrondi au supérieur 255 -> TVA = 300 − 255 = 45.
  const lines = [lineB(100), lineB(100), lineB(100)]
  const { rows } = buildTotalsView(lines, { total: 300, totalHt: 255 })
  assert.equal(amount(rows, 'vat'), 45)
  assertAdds(rows)
})

test('remise : lignes BRUTES (ancienne vente) -> Total initial, Remise, HT, TVA ramenée au payé', () => {
  // 2 × 1180 TTC, remise 10 % : payé 2124, HT enregistré 1800 ; TVA = (2360 − 2000) × 0,9 = 324.
  const lines = [lineB(1180, { unitPriceHt: 1000 }), lineB(1180, { unitPriceHt: 1000 })]
  const { rows } = buildTotalsView(lines, { total: 2124, totalHt: 1800, discountPercentage: 10 })
  assert.deepEqual(rows.map((r) => [r.kind, r.label, r.amount]), [
    ['initial', 'Total initial', 2360],
    ['discount', 'Remise (10%)', 236],
    ['ht', 'Total HT', 1800],
    ['vat', 'TVA B (18%)', 324],
    ['total', 'Total TTC', 2124],
  ])
  assertAdds(rows)
})

test('remise : lignes NETTES (vente récente) -> remise rappelée sans être soustraite une 2e fois', () => {
  // Prix nets 1062 × 2 = 2124 : le tableau montre déjà les prix remisés.
  const lines = [lineB(1062, { unitPriceHt: 900 }), lineB(1062, { unitPriceHt: 900 })]
  const { rows } = buildTotalsView(lines, { total: 2124, totalHt: 1800, discount: 236, discountPercentage: 10 })
  assert.equal(rowsOf(rows, 'initial').length, 0)
  assert.equal(rowsOf(rows, 'discount').length, 0)
  assert.equal(amount(rows, 'discount_included'), 236)
  assert.equal(amount(rows, 'vat'), 324)
  assert.equal(amount(rows, 'total'), 2124)
  assertAdds(rows)
})

test('remise récente : libellé « Remise (10%) » avec le montant enregistré, sans signe moins (déjà dans les prix)', () => {
  const lines = [lineB(1062, { unitPriceHt: 900 }), lineB(1062, { unitPriceHt: 900 })]
  const { rows } = buildTotalsView(lines, { total: 2124, totalHt: 1800, discount: 236, discountPercentage: '10.00' })
  assert.deepEqual(rowsOf(rows, 'discount_included').map((r) => [r.label, r.amount]), [['Remise (10%)', 236]])
})

test('remise connue seulement par son pourcentage (caisse du 03/09 au 21/10/2026) : libellé seul, aucun montant calculé', () => {
  const lines = [lineB(1062, { unitPriceHt: 900 }), lineB(1062, { unitPriceHt: 900 })]
  const { rows, total } = buildTotalsView(lines, { total: 2124, totalHt: 1800, discount: null, discountPercentage: 10 })
  assert.deepEqual(rowsOf(rows, 'discount_included').map((r) => [r.label, r.amount]), [['Remise (10%)', null]])
  assert.equal(total, 2124)
  assertAdds(rows)
})

test('ni montant ni pourcentage de remise : aucune ligne de remise', () => {
  const lines = [lineB(1180, { unitPriceHt: 1000 })]
  for (const sale of [{ discount: null, discountPercentage: 0 }, { discount: 0, discountPercentage: '0.00' }, {}]) {
    const { rows } = buildTotalsView(lines, { total: 1180, totalHt: 1000, ...sale })
    assert.equal(rowsOf(rows, 'discount_included').length, 0)
    assert.equal(rowsOf(rows, 'discount').length, 0)
  }
})

test('frais supplémentaires : inclus dans le HT (sans TVA), simple rappel', () => {
  const { rows } = buildTotalsView([lineB(1180, { unitPriceHt: 1000 })], { total: 1680, totalHt: 1500, extraFees: 500 })
  assert.equal(amount(rows, 'vat'), 180)
  assert.equal(amount(rows, 'fees'), 500)
  assert.equal(amount(rows, 'ht'), 1500)
  assertAdds(rows)
})

test("groupe sans nom de taxe : libellé « TVA 18% » (pas de doublon)", () => {
  const lines = [lineB(1180, { unitPriceHt: 1000, vatName: null })]
  const { rows } = buildTotalsView(lines, { total: 1180, totalHt: 1000 })
  assert.equal(rowsOf(rows, 'vat')[0].label, 'TVA 18%')
})

test("ancienne vente sans total HT enregistré : HT déduit du total moins la TVA", () => {
  const { rows } = buildTotalsView([lineB(1180, { unitPriceHt: null })], { total: 1180, totalHt: 0 })
  assert.equal(amount(rows, 'ht'), 1000)
  assert.equal(amount(rows, 'vat'), 180)
  assertAdds(rows)
})

test('vente sans total enregistré : aucun détail HT/TVA, remise dérivée du pourcentage comme avant', () => {
  const { rows, total } = buildTotalsView([{ quantity: 2, unitPrice: 1000, vatRate: 18, vatName: 'B' }], { discountPercentage: 10 })
  assert.equal(total, 1800)
  assert.deepEqual(rows.map((r) => r.kind), ['discount', 'total'])
  assert.equal(amount(rows, 'discount'), 200)
})
