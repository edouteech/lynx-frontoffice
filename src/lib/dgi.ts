/**
 * Le pays de l'organisation choisi via CountrySelect est un libellé ("Bénin"), pas
 * toujours un code ISO ("BJ") — on accepte les deux, en ignorant casse et accents,
 * pour rester cohérent avec ce qu'acceptait le backend avant le passage aux routes
 * dédiées (POST /sales/dgi vs POST /sales, cf. SaleController::applyDgiNormalization).
 */
export function isBeninCountry(country: string | null | undefined): boolean {
  const normalized = (country ?? '').trim().toLowerCase()
  return normalized === 'bj' || normalized === 'benin' || normalized === 'bénin'
}

/**
 * Date en chiffres « AAAAMMJJHHmmss » (format du QR officiel), à partir de la date du boîtier MCF ou de celle
 * enregistrée par l'API : « AAAAMMJJHHmmss », « jj/mm/aaaa HH:mm:ss », « aaaa-mm-jj HH:mm:ss » ou ISO 8601
 * (fraction de seconde et fuseau ignorés : c'est l'heure affichée par l'appareil). Null si illisible.
 */
function qrDateDigits(value: string | null | undefined): string | null {
  const text = (value ?? '').trim()
  if (/^\d{14}$/.test(text)) return text

  const french = text.match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/)
  if (french) return `${french[3]}${french[2]}${french[1]}${french[4]}${french[5]}${french[6]}`

  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/)
  if (iso) return `${iso[1]}${iso[2]}${iso[3]}${iso[4]}${iso[5]}${iso[6]}`

  return null
}

/**
 * Contenu du QR code d'une facture normalisée. Format officiel (protocole MECeF de la DGI, §5) :
 * « F;NIM;SIG;IFU;DT » avec DT = AAAAMMJJHHmmss (66 caractères).
 *  - code du boîtier MCF physique, à 7 champs « FC,TC,FT,DT,NIM,IFU,SIG » : le QR est reconstruit. Si la date du
 *    code est illisible, on prend `dgiDate` (enregistrée par l'API), sinon null ;
 *  - code de la DGI cloud, déjà au format du QR (« F;NIM;SIG;IFU;DT », sans virgule) : tel quel ;
 *  - code à virgules qui n'a pas exactement 7 champs non vides (facture annulée sans SIG, code tronqué) : null.
 * Null = pas de QR : on n'affiche jamais un QR faux sur une facture fiscale.
 */
export function dgiQrValue(codeDgi: string | null | undefined, dgiDate?: string | null): string | null {
  const code = (codeDgi ?? '').trim()
  if (code === '') return null
  if (!code.includes(',')) return code

  const parts = code.split(',').map((part) => part.trim())
  if (parts.length !== 7 || parts.some((part) => part === '')) return null

  const [, , , dt, nim, ifu, signature] = parts
  const date = qrDateDigits(dt) ?? qrDateDigits(dgiDate)

  // Le QR officiel porte la signature sans tirets, en majuscules (même règle que l'API, McfCodeParser::qrPayload).
  const compactSignature = signature.replace(/[-\s]/g, '').toUpperCase()

  return date === null ? null : `F;${nim};${compactSignature};${ifu};${date}`
}
