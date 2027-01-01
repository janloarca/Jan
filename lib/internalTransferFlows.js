// Traspasos entre cuentas propias, vistos como flujos de cada cuenta.
//
// Un TRANSFER no es DEPOSIT ni WITHDRAWAL, así que el TWR y el Dietz de una
// cuenta lo ignoran: la que envía lee una pérdida y la que recibe, una
// ganancia. Cada pata registrada es un flujo de ESA cuenta (sale del origen,
// entra al destino). Si solo una pata resuelve, esa pata igual es flujo de su
// cuenta: el saldo se movió, y no contarlo lo deja como rendimiento.
//
// Entre monedas, el origen usa totalAmount/currency y el destino usa
// transferCredit (_toAmount/_toCurrency). Las dos patas no tienen por qué
// ser el mismo número.
//
// Un pago de deuda o el desembolso de un préstamo ya llega convertido en
// WITHDRAWAL/DEPOSIT (lib/assetReturns.js). No se vuelve a emitir acá.

import { transferCredit } from './transferTx.js'
import { accountKeyOfItem } from '../components/dashboard/utils.js'
import { calendarToday } from './calendarClock.js'
import { ledgerAmountMatchesTransfers } from './ledgerAnchorYtd.js'

const MATCH_TOLERANCE = 0.03

export function dayOfTx(tx) {
  if (!tx || tx.date == null || tx.date === '') return null
  return String(tx.date).slice(0, 10)
}

const UNSETTLED = new Set(['pending', 'scheduled', 'projected', 'expected'])

// Un flujo que todavía no movió el saldo no puede entrar a un rendimiento:
// restarlo de un valor que no lo contiene inventa una ganancia en la cuenta
// que "pagó" y una pérdida en la que "recibió".
//
// Queda fuera si:
//   - está marcado pendiente, programado, proyectado o esperado;
//   - su día es posterior a HOY según lib/calendarClock.js (no según el
//     instante UTC: de noche en Guatemala el día UTC ya es el siguiente);
//   - su instante es posterior al último punto de valuación. Esa es la misma
//     regla que el encabezado de la gráfica aplica desde #677 (`ts <= endTs`):
//     un flujo que el valor final todavía no contiene no se resta.
export function flowSettledBy(tx, { today = null, endTs = null } = {}) {
  if (!tx) return false
  if (tx._pending || tx._scheduled || tx._projected || tx._expected) return false
  const status = String(tx.status || tx._status || '').toLowerCase()
  if (UNSETTLED.has(status)) return false
  const day = dayOfTx(tx)
  const cap = today || calendarToday()
  if (cap && day && day > cap) return false
  if (endTs != null && Number.isFinite(Number(endTs)) && tx.date) {
    const ts = typeof tx.ts === 'number' && Number.isFinite(tx.ts) ? tx.ts : new Date(tx.date).getTime()
    if (Number.isFinite(ts) && ts > Number(endTs)) return false
  }
  return true
}

export function settledFlows(transactions, opts = {}) {
  return (Array.isArray(transactions) ? transactions : []).filter((tx) => flowSettledBy(tx, opts))
}

export function isAssetTransfer(tx) {
  if (!tx || String(tx.type || '').toUpperCase() !== 'TRANSFER') return false
  if (tx._debtItemId || tx._loanItemId) return false
  return true
}

function accountOfItems(items) {
  const byId = new Map()
  for (const it of items || []) {
    if (!it || !it.id || it.isDebt) continue
    const key = accountKeyOfItem(it)
    if (key) byId.set(it.id, key)
  }
  return byId
}

function amountOf(tx) {
  const n = Math.abs(Number(tx?.totalAmount ?? tx?.amount ?? 0))
  return Number.isFinite(n) ? n : 0
}

// Patas de UN traspaso. Cada pata es un DEPOSIT o WITHDRAWAL efímero, con
// la forma que ya leen el TWR y el reparto del YTD.
export function transferFlowLegs(tx, items) {
  if (!isAssetTransfer(tx)) return []
  const accounts = accountOfItems(items)
  const fromKey = tx._originItemId ? accounts.get(tx._originItemId) || null : null
  const toKey = tx._linkedItemId ? accounts.get(tx._linkedItemId) || null : null
  // Las dos puntas en la misma cuenta: el total de esa cuenta no cambió.
  if (fromKey && toKey && fromKey === toKey) return []

  const legs = []
  const outAmt = amountOf(tx)
  if (fromKey && outAmt > 0) {
    legs.push({
      type: 'WITHDRAWAL',
      date: tx.date,
      totalAmount: outAmt,
      currency: tx.currency || 'USD',
      symbol: tx.symbol || '',
      _linkedItemId: tx._originItemId,
      _source: tx._source || 'manual_transfer',
      _internalTransferLeg: 'out',
      _accountKey: fromKey,
    })
  }
  const credit = transferCredit(tx)
  const inAmt = Math.abs(Number(credit.amount) || 0)
  if (toKey && inAmt > 0) {
    legs.push({
      type: 'DEPOSIT',
      date: tx.date,
      totalAmount: inAmt,
      currency: credit.currency || tx.currency || 'USD',
      symbol: tx.symbol || '',
      _linkedItemId: tx._linkedItemId,
      _source: tx._source || 'manual_transfer',
      _internalTransferLeg: 'in',
      _accountKey: toKey,
    })
  }
  return legs
}

function baseAmount(tx, convert, baseCurrency) {
  const raw = amountOf(tx)
  const cur = tx.currency || 'USD'
  const v = convert ? convert(raw, cur, baseCurrency || 'USD') : raw
  return Number.isFinite(v) ? Math.abs(v) : 0
}

// Un depósito o retiro ya registrado en la misma cuenta, el mismo día y por
// un monto parecido, ES esta pata. Volver a emitirla contaría el movimiento
// dos veces (retiro del banco + TRANSFER, o depósito del ledger de IBKR).
export function legAlreadyRecorded(leg, transactions, items, { convert = null, baseCurrency = 'USD', groupedLedger = false } = {}) {
  if (!leg) return false
  const day = dayOfTx(leg)
  const want = baseAmount(leg, convert, baseCurrency)
  if (!day || !(want > 0)) return false
  const accounts = accountOfItems(items)
  const legKey = leg._accountKey || (leg._linkedItemId ? accounts.get(leg._linkedItemId) : null)
  if (!legKey) return false
  const wantType = String(leg.type || '').toUpperCase()
  for (const tx of transactions || []) {
    if (!tx || tx._internalTransferLeg) continue
    if (String(tx.type || '').toUpperCase() !== wantType) continue
    if (dayOfTx(tx) !== day) continue
    const txKey = tx._ledgerAccount
      ? String(tx._ledgerAccount)
      : (tx._linkedItemId ? accounts.get(tx._linkedItemId) : null)
    if (txKey !== legKey) continue
    const got = baseAmount(tx, convert, baseCurrency)
    if (!(got > 0)) continue
    if (Math.abs(got - want) <= Math.max(got, want) * MATCH_TOLERANCE) return true
  }
  // Solo donde los flujos del ledger SÍ están en la lista (gráfica conciliada
  // y fila conciliada). En el desglose Dietz el depósito del ledger ya se
  // excluyó como traspaso interno: ahí las patas son la única entrada de ese
  // dinero, y quitarlas infla la ganancia.
  if (!groupedLedger) return false
  return groupedLedgerCoversLeg(leg, transactions, items, { convert, baseCurrency })
}

function ledgerKeyOfLeg(leg, items) {
  const it = (items || []).find((row) => row && row.id === leg?._linkedItemId)
  return it && it._ledgerAccount ? String(it._ledgerAccount) : null
}

function groupedLedgerCoversLeg(leg, transactions, items, { convert = null, baseCurrency = 'USD' } = {}) {
  const ledgerKey = ledgerKeyOfLeg(leg, items)
  const day = dayOfTx(leg)
  const wantType = String(leg?.type || '').toUpperCase()
  if (!ledgerKey || !day || (wantType !== 'DEPOSIT' && wantType !== 'WITHDRAWAL')) return false
  let legSum = 0
  for (const tx of transactions || []) {
    if (!isAssetTransfer(tx) || dayOfTx(tx) !== day) continue
    for (const other of transferFlowLegs(tx, items)) {
      if (String(other.type || '').toUpperCase() !== wantType) continue
      if (ledgerKeyOfLeg(other, items) !== ledgerKey) continue
      legSum += baseAmount(other, convert, baseCurrency)
    }
  }
  if (!(legSum > 0)) return false
  let ledgerSum = 0
  for (const tx of transactions || []) {
    if (!tx || tx._internalTransferLeg) continue
    if (String(tx._source || '') !== 'account_ledger') continue
    if (String(tx._ledgerAccount || '') !== ledgerKey) continue
    if (String(tx.type || '').toUpperCase() !== wantType) continue
    if (dayOfTx(tx) !== day) continue
    const got = baseAmount(tx, convert, baseCurrency)
    if (ledgerAmountMatchesTransfers(got, legSum)) return true
    ledgerSum += got
  }
  return ledgerAmountMatchesTransfers(ledgerSum, legSum)
}

// Flujos de la vista de UNA cuenta: depósitos y retiros que ya son de ella,
// más las patas de traspaso que la tocan y que todavía no están registradas
// como depósito o retiro. `scopedIds` acota las patas a los ítems de la vista.
// Sin `scopedIds`, no se agregan patas: en el portafolio entero las dos patas
// se cancelan y el encabezado no debe verlas como aporte.
export function flowsForAccountView(transactions, items, {
  scopedIds = null,
  convert = null,
  baseCurrency = 'USD',
  today = null,
} = {}) {
  const list = Array.isArray(transactions) ? transactions : []
  const dayCap = today || calendarToday()
  const out = []
  for (const tx of list) {
    const type = String(tx?.type || '').toUpperCase()
    if ((type === 'DEPOSIT' || type === 'WITHDRAWAL') && flowSettledBy(tx, { today: dayCap })) out.push(tx)
  }
  if (!scopedIds) return out
  const ids = scopedIds instanceof Set ? scopedIds : new Set(scopedIds)
  for (const tx of list) {
    if (!isAssetTransfer(tx)) continue
    if (!flowSettledBy(tx, { today: dayCap })) continue
    for (const leg of transferFlowLegs(tx, items)) {
      if (!leg._linkedItemId || !ids.has(leg._linkedItemId)) continue
      if (legAlreadyRecorded(leg, list, items, { convert, baseCurrency, groupedLedger: true })) continue
      out.push(leg)
    }
  }
  return out
}

// Patas que el reparto del YTD tiene que netear, ya sin las que un depósito
// o retiro de la misma cuenta ya cubre.
export function ytdTransferLegs(transactions, items, opts = {}) {
  const list = Array.isArray(transactions) ? transactions : []
  const legs = []
  const today = opts.today || calendarToday()
  for (const tx of list) {
    if (!isAssetTransfer(tx)) continue
    if (!flowSettledBy(tx, { today, endTs: opts.endTs })) continue
    for (const leg of transferFlowLegs(tx, items)) {
      if (legAlreadyRecorded(leg, list, items, opts)) continue
      legs.push(leg)
    }
  }
  return legs
}
