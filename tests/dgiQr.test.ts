// Contenu du QR code d'une facture normalisée (lib/dgi.ts, dgiQrValue).
// Règle officielle : protocole MECeF de la DGI, §5 (page 25) : « F;NIM;SIG;IFU;DT », DT = AAAAMMJJHHmmss, 66 caractères.
// Cas de référence : l'exemple du protocole (réponse 38h page 24 -> QR page 25).
// Lancer : npm run test:calc
import test from 'node:test'
import assert from 'node:assert/strict'
import { dgiQrValue } from '../src/lib/dgi.ts'

test("exemple officiel du protocole : réponse 38h -> QR de 66 caractères", () => {
  const qr = dgiQrValue('42,70,FV,20180401122547,AB01000001,9999900000005,D357MYBKF6QSMSD2XWSEFT6S')
  assert.equal(qr, 'F;AB01000001;D357MYBKF6QSMSD2XWSEFT6S;9999900000005;20180401122547')
  assert.equal(qr?.length, 66)
})

test('date du boîtier en d/m/Y H:i:s, Y-m-d H:i:s ou ISO 8601 : convertie en chiffres', () => {
  const sig = 'ABCD-EFGH'
  for (const dt of ['25/11/2026 14:30:00', '2026-11-25 14:30:00', '2026-11-25T14:30:00', '2026-11-25T14:30:00.000Z']) {
    assert.equal(
      dgiQrValue(`12,4,FV,${dt},EM01234567,3202510770133,${sig}`),
      'F;EM01234567;ABCDEFGH;3202510770133;20261125143000',
      dt,
    )
  }
})

test('signature groupée avec tirets ou en minuscules : le QR la porte sans tirets, en majuscules', () => {
  assert.equal(
    dgiQrValue('12,4,FV,20261125143000,EM01234567,3202510770133,abcd-efgh-ijkl-mnop-qrst-uvwx'),
    'F;EM01234567;ABCDEFGHIJKLMNOPQRSTUVWX;3202510770133;20261125143000',
  )
})

test('date du boîtier illisible : on prend la date enregistrée par l\'API, sinon pas de QR (jamais un QR faux)', () => {
  const code = '12,4,FV,date-bizarre,EM01234567,3202510770133,ABCD'
  assert.equal(dgiQrValue(code, '2026-11-25 14:30:00'), 'F;EM01234567;ABCD;3202510770133;20261125143000')
  assert.equal(dgiQrValue(code), null)
  assert.equal(dgiQrValue(code, 'pas une date'), null)
})

test('code de la DGI cloud (déjà au format du QR) : inchangé', () => {
  const cloud = 'F;TS01518302;TESTM72P4L2IM2XGEYGDR5YI;3202510770133;20260627045240'
  assert.equal(dgiQrValue(cloud), cloud)
  assert.equal(dgiQrValue(`  ${cloud}  `), cloud)
})

test('code du boîtier mal formé (virgules mais pas 7 champs, champ vide) : pas de QR', () => {
  assert.equal(dgiQrValue('12,4,FV,25/11/2026 14:30:00,EM01234567,3202510770133'), null) // 6 champs (facture annulée : pas de SIG)
  assert.equal(dgiQrValue('12,4,FV,25/11/2026 14:30:00,EM01234567,3202510770133,ABCD,EXTRA'), null)
  assert.equal(dgiQrValue('12,4,FV,25/11/2026 14:30:00,,3202510770133,ABCD'), null)
})

test('pas de code : pas de QR', () => {
  assert.equal(dgiQrValue(null), null)
  assert.equal(dgiQrValue(undefined), null)
  assert.equal(dgiQrValue('   '), null)
})
