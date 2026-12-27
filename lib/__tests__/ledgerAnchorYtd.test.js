// 24 dic 2026. Datos SINTÉTICOS (repo público).
import { correctLedgerAnchor, correctLedgerSnapshots, dropInternalLedgerTransfers, ledgerNavAsOf } from '../ledgerAnchorYtd'

const nav = [{ d: '2025-12-31', v: 1000 }, { d: '2026-01-02', v: 1010 }, { d: '2026-01-05', v: 1020 }]
const doc = {
  date: '2026-01-02', _source: 'backfill', _transactional: false,
  totalActivosUSD: 3000, netWorthUSD: 3000,
  _accountsUSD: { ibkr: 1600, banco: 1400 },
}

describe('correctLedgerAnchor', () => {
  it('cambia la parte de la cuenta conciliada por el NAV del broker en el ancla', () => {
    const r = correctLedgerAnchor(doc, { ibkr: { nav } })
    expect(r.changed).toBe(true)
    expect(r.doc._accountsUSD.ibkr).toBe(1010)
    expect(r.doc._accountsUSD.banco).toBe(1400)
    expect(r.doc.totalActivosUSD).toBe(2410)
    expect(r.doc.netWorthUSD).toBe(2410)
    expect(doc.totalActivosUSD).toBe(3000)
  })
  it('no toca un backfill compuesto ni una observación', () => {
    expect(correctLedgerAnchor({ ...doc, _transactional: true }, { ibkr: { nav } }).changed).toBe(false)
    expect(correctLedgerAnchor({ ...doc, _source: 'daily' }, { ibkr: { nav } }).changed).toBe(false)
  })
  it('sin NAV cercano, o sin reparto por cuenta, deja el doc igual', () => {
    expect(correctLedgerAnchor(doc, { ibkr: { nav: [{ d: '2025-12-01', v: 900 }] } }).doc).toBe(doc)
    const { _accountsUSD, ...plain } = doc
    expect(correctLedgerAnchor(plain, { ibkr: { nav } }).changed).toBe(false)
  })
  it('arrastra el último cierre hasta 4 días', () => {
    expect(ledgerNavAsOf(nav, '2026-01-04').v).toBe(1010)
    expect(ledgerNavAsOf(nav, '2026-01-10')).toBeNull()
  })
})

describe('dropInternalLedgerTransfers', () => {
  const items = [
    { id: 'bank', symbol: 'BANK' },
    { id: 'stk', symbol: 'STK', _ledgerAccount: 'ibkr' },
  ]
  const transfers = [
    { type: 'TRANSFER', date: '2026-09-25', totalAmount: 400, currency: 'USD', _originItemId: 'bank', _linkedItemId: 'stk' },
    { type: 'TRANSFER', date: '2026-09-25', totalAmount: 440, currency: 'USD', _originItemId: 'bank', _linkedItemId: 'stk' },
  ]
  const dep = { type: 'DEPOSIT', date: '2026-09-25', totalAmount: 835, currency: 'USD', _source: 'account_ledger', _ledgerAccount: 'ibkr' }
  const other = { type: 'DEPOSIT', date: '2026-02-01', totalAmount: 500, currency: 'USD', _source: 'account_ledger', _ledgerAccount: 'ibkr' }
  it('quita el depósito del ledger que es un traspaso desde otra cuenta propia', () => {
    const r = dropInternalLedgerTransfers([dep, other], transfers, items, {})
    expect(r.flows).toEqual([other])
    expect(r.dropped).toHaveLength(1)
  })
  it('deja el depósito si no hay traspaso ese día o el monto no se parece', () => {
    expect(dropInternalLedgerTransfers([dep], [], items, {}).flows).toEqual([dep])
    const small = transfers.map((t) => ({ ...t, totalAmount: 100 }))
    expect(dropInternalLedgerTransfers([dep], small, items, {}).flows).toEqual([dep])
  })
  it('no toca aportes manuales', () => {
    const manual = { ...dep, _source: 'manual_new_account' }
    expect(dropInternalLedgerTransfers([manual], transfers, items, {}).flows).toEqual([manual])
  })
})

describe('correctLedgerSnapshots', () => {
  const nav = [
    { d: '2026-11-13', v: 1000 },
    { d: '2026-11-16', v: 990 },
  ]
  const snaps = [
    { date: '2026-11-13', _source: 'backfill', _transactional: false, totalActivosUSD: 2000, _accountsUSD: { broker: 1000, cash: 1000 } },
    // Salto artificial en backfill no transaccional que inventaría un drawdown grande
    { date: '2026-11-15', _source: 'backfill', _transactional: false, totalActivosUSD: 2500, _accountsUSD: { broker: 1500, cash: 1000 } },
    { date: '2026-11-16', _source: 'backfill', _transactional: false, totalActivosUSD: 1990, _accountsUSD: { broker: 990, cash: 1000 } },
  ]

  it('corrige la serie completa usando el NAV real del broker y elimina el pico falso', () => {
    const fixed = correctLedgerSnapshots(snaps, { broker: { nav } })
    expect(fixed).not.toBe(snaps)
    expect(fixed[0].totalActivosUSD).toBe(2000)
    expect(fixed[1].totalActivosUSD).toBe(2000)
    expect(fixed[2].totalActivosUSD).toBe(1990)
  })

  it('devuelve la misma referencia cuando no hay ledgerAccounts o nada cambia', () => {
    expect(correctLedgerSnapshots(snaps, null)).toBe(snaps)
    expect(correctLedgerSnapshots(snaps, {})).toBe(snaps)
    const plain = [{ date: '2026-11-15', _source: 'daily', totalActivosUSD: 2000 }]
    expect(correctLedgerSnapshots(plain, { broker: { nav } })).toBe(plain)
  })
})
