/**
 * Type d'un document de vente, d'après `type_facture` : FV (facture de vente), FA (facture d'avoir, remboursement)
 * ou RA (rachat d'article). Les montants d'un avoir ou d'un rachat sont enregistrés POSITIFS : c'est le type qui dit
 * que l'argent est rendu au client, pas le signe. Module sans dépendance, vérifié par tests/invoiceType.test.ts.
 */

export type InvoiceKind = 'sale' | 'credit_note' | 'buyback'

export function invoiceKind(typeFacture?: string | null): InvoiceKind {
  const type = (typeFacture ?? '').trim().toUpperCase()
  if (type === 'FA') return 'credit_note'
  if (type === 'RA') return 'buyback'
  return 'sale'
}

/** Avoir ou rachat : le magasin rend de l'argent au client. */
export function isCreditDocument(typeFacture?: string | null): boolean {
  return invoiceKind(typeFacture) !== 'sale'
}

/** Titre du document, comme sur la caisse (« Facture », « Avoir », « Rachat »). */
export function invoiceTitle(typeFacture?: string | null): string {
  switch (invoiceKind(typeFacture)) {
    case 'credit_note':
      return 'Avoir'
    case 'buyback':
      return 'Rachat'
    default:
      return 'Facture'
  }
}

/**
 * Libellé du dernier total : ce que le client doit payer, ou ce qui lui est rendu. « À rembourser » est court à
 * dessein : « Montant à rembourser » (libellé de la caisse) ne tient pas sur une ligne dans la boîte de totaux.
 */
export function invoiceTotalLabel(typeFacture?: string | null): string {
  switch (invoiceKind(typeFacture)) {
    case 'credit_note':
      return 'À rembourser'
    case 'buyback':
      return 'À payer'
    default:
      return 'Total TTC'
  }
}

/**
 * Numéro de la facture d'origine à rappeler sur un avoir ou un rachat ; null pour une vente, ou si la vente
 * n'a pas de référence enregistrée.
 */
export function originInvoiceNumber(typeFacture?: string | null, lastInvoiceNumber?: string | null): string | null {
  if (!isCreditDocument(typeFacture)) return null
  const number = (lastInvoiceNumber ?? '').trim()
  return number === '' ? null : number
}
