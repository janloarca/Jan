/** @jest-environment node */
// IBKR anota los cuatro traspasos del 25 sep 2026 como UN depósito del día.
// Las cuatro patas no pueden sumarse encima: el flujo quedaría duplicado.
// Datos sintéticos.
import { flowsForAccountView } from '../internalTransferFlows'
import { reconciledAccountYtd } from '../ledgerYtdBreakdown'
import { computeSeriesTWR } from '../twrEngine'
import { ledgerAmountMatchesTransfers } from '../ledgerAnchorYtd'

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
})

describe('el % del desglose es el TWR encadenado de la gráfica', () => {
  it('con puntos intermedios y un flujo, el % coincide con computeSeriesTWR', () => {
    const series = [
      { ts: Date.UTC(2026, 0, 2), value: 1000 },
      { ts: Date.UTC(2026, 5, 1), value: 1100 },
      { ts: Date.UTC(2026, 8, 25), value: 900 },
      { ts: Date.UTC(2026, 11, 31), value: 980 },
      { ts: Date.UTC(2027, 0, 1, 18), value: 990 },
    ]
    const flows = [{ type: 'WITHDRAWAL', date: '2026-09-25', totalAmount: 250, currency: 'USD', ts: Date.UTC(2026, 8, 25) }]
    const chart = computeSeriesTWR({ series, transactions: flows, baseCurrency: 'USD' })
    const twoPoint = computeSeriesTWR({
      series: [series[0], series[series.length - 1]],
      transactions: flows,
      baseCurrency: 'USD',
    })
    expect(chart.pct).not.toBeCloseTo(twoPoint.pct, 2)
    const breakdown = computeSeriesTWR({ series, transactions: flows, baseCurrency: 'USD' })
    expect(breakdown.pct).toBeCloseTo(chart.pct, 10)
    const src = require('fs').readFileSync(require('path').join(__dirname, '../../hooks/useDashboardData.js'), 'utf8')
    const i = src.indexOf('const accountTwrPct')
    const block = src.slice(i, i + 1400)
    expect(block).toMatch(/computeSeriesTWR\(/)
    expect(block).toMatch(/_accountsUSD/)
    expect(block).not.toMatch(/points: \[\{ ts: ytdStartTs/)
  })
})
