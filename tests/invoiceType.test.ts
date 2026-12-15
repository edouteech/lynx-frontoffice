// Type de document de vente (lib/invoiceType.ts) : titre, libellé du total et facture d'origine d'un avoir ou d'un rachat.
// Les montants d'un avoir (FA) et d'un rachat (RA) sont positifs en base : seul le type dit que l'argent est rendu.
// Lancer : npm run test:calc
import test from 'node:test'
import assert from 'node:assert/strict'
import { invoiceKind, invoiceTitle, invoiceTotalLabel, isCreditDocument, originInvoiceNumber } from '../src/lib/invoiceType.ts'
import { buildTotalsView } from '../src/lib/saleVatBreakdown.ts'

test('FV, FA et RA : type, titre et libellé du total', () => {
  assert.deepEqual(['FV', 'FA', 'RA'].map(invoiceKind), ['sale', 'credit_note', 'buyback'])
  assert.deepEqual(['FV', 'FA', 'RA'].map(invoiceTitle), ['Facture', 'Avoir', 'Rachat'])
  assert.deepEqual(['FV', 'FA', 'RA'].map(invoiceTotalLabel), ['Total TTC', 'À rembourser', 'À payer'])
  assert.deepEqual(['FV', 'FA', 'RA'].map(isCreditDocument), [false, true, true])
})

test('type absent, vide, en minuscules ou inconnu : tolérant, une vente par défaut (les ventes anciennes n’ont pas de type)', () => {
  for (const t of [null, undefined, '', '  ', 'XX', 'fv']) assert.equal(invoiceKind(t), 'sale')
  assert.equal(invoiceKind('fa'), 'credit_note')
  assert.equal(invoiceKind(' ra '), 'buyback')
})

test("facture d'origine : seulement pour un avoir ou un rachat qui en a une", () => {
  assert.equal(originInvoiceNumber('FA', 'FAC-0001'), 'FAC-0001')
  assert.equal(originInvoiceNumber('RA', ' FAC-0002 '), 'FAC-0002')
  assert.equal(originInvoiceNumber('FA', null), null)
  assert.equal(originInvoiceNumber('FA', '  '), null)
  assert.equal(originInvoiceNumber('FV', 'FAC-0003'), null)
  assert.equal(originInvoiceNumber(null, 'FAC-0003'), null)
})

test("avoir : montants positifs comme la vente d'origine, seul le dernier libellé change", () => {
  const lines = [{ quantity: 2, unitPrice: 1180, unitPriceHt: 1000, vatRate: '18.0000', vatName: 'B' }]
  const sale = { total: 2360, totalHt: 2000 }
  const fv = buildTotalsView(lines, { ...sale, typeFacture: 'FV' })
  const fa = buildTotalsView(lines, { ...sale, typeFacture: 'FA' })
  assert.deepEqual(fa.rows.map((r) => r.amount), fv.rows.map((r) => r.amount))
  assert.deepEqual(fv.rows.map((r) => r.label), ['Total HT', 'TVA B (18%)', 'Total TTC'])
  assert.deepEqual(fa.rows.map((r) => r.label), ['Total HT', 'TVA B (18%)', 'À rembourser'])
  assert.equal(fa.total, 2360)
})

test('avoir sans TVA : une seule ligne « À rembourser »', () => {
  const { rows } = buildTotalsView([{ quantity: 1, unitPrice: 5000 }], { total: 5000, totalHt: 5000, typeFacture: 'FA' })
  assert.deepEqual(rows.map((r) => [r.kind, r.label, r.amount]), [['total', 'À rembourser', 5000]])
})

test('rachat sans TVA : une seule ligne « À payer »', () => {
  const { rows } = buildTotalsView([{ quantity: 1, unitPrice: 5000 }], { total: 5000, totalHt: 5000, typeFacture: 'RA' })
  assert.deepEqual(rows.map((r) => [r.kind, r.label, r.amount]), [['total', 'À payer', 5000]])
})
