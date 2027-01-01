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

const MATCH_TOLERANCE = 0.03

export function dayOfTx(tx) {
  if (!tx || tx.date == null || tx.date === '') return null
  return String(tx.date).slice(0, 10)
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
export function legAlreadyRecorded(leg, transactions, items, { convert = null, baseCurrency = 'USD' } = {}) {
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
  return false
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
    if (type === 'DEPOSIT' || type === 'WITHDRAWAL') out.push(tx)
  }
  if (!scopedIds) return out
  const ids = scopedIds instanceof Set ? scopedIds : new Set(scopedIds)
  for (const tx of list) {
    if (!isAssetTransfer(tx)) continue
    const day = dayOfTx(tx)
    if (dayCap && day && day > dayCap) continue
    for (const leg of transferFlowLegs(tx, items)) {
      if (!leg._linkedItemId || !ids.has(leg._linkedItemId)) continue
      if (legAlreadyRecorded(leg, list, items, { convert, baseCurrency })) continue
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
  for (const tx of list) {
    if (!isAssetTransfer(tx)) continue
    for (const leg of transferFlowLegs(tx, items)) {
      if (legAlreadyRecorded(leg, list, items, opts)) continue
      legs.push(leg)
    }
  }
  return legs
}
