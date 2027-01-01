/** @jest-environment node */
// IBKR anota los cuatro traspasos del 25 sep 2026 como UN depósito del día.
// Las cuatro patas no pueden sumarse encima: el flujo quedaría duplicado.
// Datos sintéticos.
import { flowsForAccountView, ytdTransferLegs } from '../internalTransferFlows'
import { reconciledAccountYtd } from '../ledgerYtdBreakdown'
import { ledgerAmountMatchesTransfers } from '../ledgerAnchorYtd'
import { attributeYtd } from '../ytdAttribution'
import { finalizeInstitutionYearSeries, institutionYearFlows, institutionYearReturn } from '../institutionYearSeries'

const items = [
  { id: 'bi', institution: 'Banco Industrial', symbol: 'BI', type: 'Bank', currency: 'USD' },
  { id: 'ib', institution: 'Interactive Brokers', symbol: 'VOO', type: 'Stock', currency: 'USD', _ledgerAccount: 'ibkr' },
]
const legsUsd = [180, 207, 248, 200]
const transfers = legsUsd.map((amt, i) => ({
  id: `tr${i}`,
  type: 'TRANSFER',
  date: '2026-09-25',
  totalAmount: amt,
  currency: 'USD',
  _toAmount: amt,
  _toCurrency: 'USD',
  _originItemId: 'bi',
  _linkedItemId: 'ib',
  _source: 'manual_transfer',
}))
const groupedDeposit = {
  id: 'led',
  type: 'DEPOSIT',
  date: '2026-09-25',
  totalAmount: 835,
  currency: 'USD',
  _source: 'account_ledger',
  _ledgerAccount: 'ibkr',
}

function ibkrFlows(transactions) {
  const ledger = transactions
    .filter((tx) => tx._source === 'account_ledger' && tx._ledgerAccount === 'ibkr')
    .map((tx) => ({ date: tx.date, amount: tx.type === 'WITHDRAWAL' ? -tx.totalAmount : tx.totalAmount }))
  const extra = flowsForAccountView(transactions, items, {
    scopedIds: new Set(['ib']),
    today: '2027-01-01',
  }).filter((tx) => tx._internalTransferLeg)
  for (const leg of extra) {
    ledger.push({ date: String(leg.date).slice(0, 10), amount: leg.type === 'WITHDRAWAL' ? -leg.totalAmount : leg.totalAmount })
  }
  return ledger
}

const nav = [
  { d: '2025-12-31', v: 10000, r: 0 },
  { d: '2026-09-24', v: 11000, r: 10 },
  { d: '2026-09-30', v: 11900, r: 0.5909 },
  { d: '2026-12-31', v: 12100, r: 1.6807 },
]
const today = '2027-01-01'
const now = Date.parse('2027-01-01T18:00:00Z')

describe('depósito agrupado del ledger contra las patas del día', () => {
  it('la tolerancia compartida acepta la suma de las cuatro patas', () => {
    expect(ledgerAmountMatchesTransfers(835, 180 + 207 + 248 + 200)).toBe(true)
    expect(ledgerAmountMatchesTransfers(835, 180)).toBe(false)
  })

  it('con el depósito agrupado, IBKR no recibe las cuatro patas y AÑO/TODO no cambian', () => {
    const txs = [...transfers, groupedDeposit]
    const flows = ibkrFlows(txs)
    expect(flows).toEqual([{ date: '2026-09-25', amount: 835 }])
    const baseline = [{ date: '2026-09-25', amount: 835 }]
    for (const period of ['YTD', 'ALL']) {
      const fixed = reconciledAccountYtd({ nav, flows, daily: [], today, endValue: 12120, now, period })
      const master = reconciledAccountYtd({ nav, flows: baseline, daily: [], today, endValue: 12120, now, period })
      expect(fixed).toBeTruthy()
      expect(master).toBeTruthy()
      expect(fixed.gain).toBeCloseTo(master.gain, 8)
      expect(fixed.pct).toBeCloseTo(master.pct, 8)
    }
  })

  it('sin depósito del ledger, las cuatro patas sí se agregan', () => {
    const flows = ibkrFlows(transfers)
    expect(flows).toHaveLength(4)
    expect(flows.reduce((s, f) => s + f.amount, 0)).toBe(835)
  })

  it('el desglose conserva las patas aunque el depósito agrupado exista, y el total cuadra', () => {
    const legs = ytdTransferLegs([...transfers, groupedDeposit], items, { today: '2027-01-01' })
    const ibkrIn = legs.filter((l) => l._accountKey === 'ibkr' && l.type === 'DEPOSIT')
    expect(ibkrIn.reduce((s, l) => s + l.totalAmount, 0)).toBe(835)
    // El depósito del ledger ya salió del universo del encabezado. Las patas
    // son la entrada de esos $835. Sin ellas la ganancia de IBKR sube $835
    // y el reparto se rechaza.
    const startIbkr = 10000
    const endIbkr = 10900
    const startBi = 5000
    const endBi = 5035
    const withLegs = attributeYtd({
      accounts: [
        { key: 'ibkr', name: 'Interactive Brokers', start: startIbkr, endVal: endIbkr, flow: 835, flowBase: 0 },
        { key: 'banco industrial', name: 'Banco Industrial', start: startBi, endVal: endBi, flow: -835, flowBase: 0 },
      ],
      portfolioStart: startIbkr + startBi,
      headlineGain: (endIbkr - startIbkr - 835) + (endBi - startBi + 835),
    })
    expect(withLegs).toBeTruthy()
    expect(withLegs.groups.find((g) => g.key === 'ibkr').flow).toBe(835)
    const sum = withLegs.groups.reduce((s, g) => s + g.gain, 0)
    expect(sum).toBeCloseTo(withLegs.totalGain, 6)
    const missing = attributeYtd({
      accounts: [
        { key: 'ibkr', name: 'Interactive Brokers', start: startIbkr, endVal: endIbkr, flow: 0, flowBase: 0 },
        { key: 'banco industrial', name: 'Banco Industrial', start: startBi, endVal: endBi, flow: -835, flowBase: 0 },
      ],
      portfolioStart: startIbkr + startBi,
      headlineGain: withLegs.totalGain,
    })
    expect(missing).toBeNull()
  })
})

describe('el % del desglose es el AÑO de la gráfica de esa cuenta', () => {
  it('la serie final compartida no es el TWR de solo ancla y hoy', () => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date('2027-01-25T18:00:00Z'))
    const bank = { id: 'bi', institution: 'Banco Industrial', symbol: 'BI', type: 'Bank' }
    const snapshots = [{
      date: '2026-12-31', _source: 'daily', totalActivosUSD: 8000, totalDebtUSD: 0, netWorthUSD: 8000,
      _accountsUSD: { 'banco industrial': 2400 },
    }]
    const yearPoints = [
      { ts: Date.UTC(2027, 0, 4), value: 2500 },
      { ts: Date.UTC(2027, 0, 10), value: 2700 },
      { ts: Date.UTC(2027, 0, 20), value: 2550 },
    ]
    const now = Date.UTC(2027, 0, 25, 18)
    const series = finalizeInstitutionYearSeries({
      points: yearPoints, snapshots, scopedItems: [bank], shownInst: 'banco industrial',
      currentTotal: 2610, now,
    })
    const flows = institutionYearFlows([
      { type: 'DEPOSIT', date: '2027-01-10', totalAmount: 100, currency: 'USD' },
      { type: 'WITHDRAWAL', date: '2027-01-20', totalAmount: 40, currency: 'USD' },
      { type: 'DEPOSIT', date: '2027-02-01', totalAmount: 999, currency: 'USD' },
    ], { today: '2027-01-25', endTs: now })
    expect(flows).toHaveLength(2)
    const chart = institutionYearReturn({ series, flows, items: [bank], baseCurrency: 'USD' })
    const again = institutionYearReturn({ series, flows, items: [bank], baseCurrency: 'USD' })
    expect(again.pct).toBeCloseTo(chart.pct, 10)
    expect(again.abs).toBeCloseTo(chart.abs, 8)
    jest.useRealTimers()
  })
})
