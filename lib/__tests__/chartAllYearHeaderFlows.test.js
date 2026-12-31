// 27 dic 2026. Gráfica "Todas" + AÑO: mismos aportes que el YTD del encabezado.
// Datos sintéticos.
import fs from 'fs'
import path from 'path'
import { chartFlowsForHeaderYtd, dropInternalLedgerTransfers } from '../ledgerAnchorYtd'
import { computeWindowGrowth, computeModifiedDietz } from '../../components/dashboard/utils'
import { computeSeriesTWR } from '../twrEngine'

const DAY = 86400000
const items = [
  { id: 'bank-1', symbol: 'BANK', institution: 'Banco' },
  { id: 'brk-1', symbol: 'AAA', institution: 'Broker', _ledgerAccount: 'brk' },
  { id: 'brk-2', symbol: 'CASH-USD', institution: 'Broker', _ledgerAccount: 'brk' },
]
const transactions = [
  { type: 'DEPOSIT', _source: 'account_ledger', _ledgerAccount: 'brk', date: '2026-02-10', totalAmount: 500, currency: 'USD' },
  { type: 'TRANSFER', _source: 'manual_transfer', date: '2026-06-15', totalAmount: 200, currency: 'USD', _originItemId: 'bank-1', _linkedItemId: 'brk-1' },
  { type: 'DEPOSIT', _source: 'account_ledger', _ledgerAccount: 'brk', date: '2026-06-15', totalAmount: 200, currency: 'USD' },
  { type: 'DEPOSIT', _source: 'manual_balance_flow', date: '2026-08-01', totalAmount: 300, currency: 'USD', _linkedItemId: 'bank-1' },
]
const ledgerAccounts = { brk: { nav: [{ d: '2026-01-02', v: 1000 }] } }
const base = { shownInst: 'ALL', period: 'YTD', ytdStartTs: Date.UTC(2026, 0, 2), ytdStartValue: 4000, ledgerAccounts }

describe('chartFlowsForHeaderYtd', () => {
  it('en Todas + AÑO quita el depósito del ledger que es traspaso interno, igual que el encabezado', () => {
    const out = chartFlowsForHeaderYtd(transactions, transactions, items, base)
    const header = dropInternalLedgerTransfers(transactions, transactions, items, {}).flows
    expect(out).toEqual(header)
    expect(out.filter((t) => t.type === 'DEPOSIT').map((t) => t.totalAmount)).toEqual([500, 300])
  })

  it('no toca otras instituciones, otros rangos, ni una vista sin el ancla del encabezado', () => {
    for (const over of [
      { shownInst: 'Broker' },
      { period: 'MTD' }, { period: '1M' }, { period: '1Y' }, { period: 'DAY' },
      { ytdStartValue: null }, { ytdStartTs: null },
      { ledgerAccounts: null },
    ]) {
      expect(chartFlowsForHeaderYtd(transactions, transactions, items, { ...base, ...over })).toBe(transactions)
    }
  })

  it('un traspaso interno de $835 voltea el $ de TODO y no el de AÑO', () => {
    const startAno = 100086
    const end = 123496.48
    const flowsAno = 22896.81
    const internal = 835
    const ano = computeWindowGrowth({ firstVal: startAno, lastVal: end, investedBase: startAno + flowsAno })
    const todoWrong = computeWindowGrowth({ firstVal: 100000, lastVal: end, investedBase: 100000 + flowsAno + internal })
    const todoFixed = computeWindowGrowth({ firstVal: startAno, lastVal: end, investedBase: startAno + flowsAno })
    expect(todoWrong.displayAbs).toBeLessThan(0)
    expect(ano.displayAbs).toBeGreaterThan(0)
    expect(todoFixed.displayAbs).toBeCloseTo(ano.displayAbs, 6)
    expect(Math.sign(todoFixed.displayAbs)).toBe(Math.sign(ano.displayAbs))
    expect(todoWrong.displayAbs).toBeCloseTo(-235.33, 2)
    expect(ano.displayAbs).toBeCloseTo(513.67, 2)

    // Con el mismo arranque y los mismos aportes, el $ de la ventana y el %
    // del motor compartido quedan del mismo lado. El traspaso de $835, si se
    // resta como aporte, es lo que dejaba el $ de TODO en negativo.
    const day = (iso) => Date.parse(`${iso}T00:00:00Z`)
    const series = [
      { ts: day('2026-01-02'), value: startAno },
      { ts: day('2026-12-31'), value: end },
    ]
    const pctOf = (amount) => computeSeriesTWR({
      series,
      transactions: [{ type: 'DEPOSIT', date: '2026-06-15', totalAmount: amount, currency: 'USD' }],
    })?.pct
    const pctFixed = pctOf(flowsAno)
    const pctIfTransferCounted = pctOf(flowsAno + internal)
    expect(Math.sign(todoFixed.displayAbs)).toBe(Math.sign(pctFixed))
    expect(pctFixed).toBeGreaterThan(0)
    expect(pctIfTransferCounted).toBeLessThan(pctFixed)
  })

  it('en Todas + TODO quita el mismo traspaso interno que AÑO', () => {
    const out = chartFlowsForHeaderYtd(transactions, transactions, items, { ...base, period: 'ALL' })
    expect(out.filter((t) => t.type === 'DEPOSIT').map((t) => t.totalAmount)).toEqual([500, 300])
  })

  it('sin traspaso interno devuelve los mismos flujos', () => {
    const noTransfer = transactions.filter((t) => t.type !== 'TRANSFER')
    expect(chartFlowsForHeaderYtd(noTransfer, noTransfer, items, base)).toEqual(noTransfer)
  })

  it('con los mismos flujos y el mismo arranque, el $ y el % de la gráfica igualan al encabezado', () => {
    const startTs = Date.UTC(2026, 0, 2)
    const endTs = startTs + 300 * DAY
    const start = 4000
    const end = 5300
    const flows = chartFlowsForHeaderYtd(transactions, transactions, items, base)
    const ev = (list) => list.filter((t) => t.type === 'DEPOSIT' || t.type === 'WITHDRAWAL')
      .map((t) => ({ ts: new Date(t.date).getTime(), amt: (t.type === 'DEPOSIT' ? 1 : -1) * t.totalAmount }))
      .filter((e) => e.ts > startTs)
    const span = endTs - startTs
    const growth = (list) => {
      const e = ev(list)
      return computeWindowGrowth({
        firstVal: start, lastVal: end,
        investedBase: start + e.reduce((s, x) => s + x.amt, 0),
        entryFeesInScope: 0,
        weightedNewCapital: e.reduce((s, x) => s + x.amt * ((endTs - x.ts) / span), 0),
      })
    }
    const before = growth(transactions)
    const after = growth(flows)
    const header = computeModifiedDietz({ startValue: start, endValue: end, startTs, endTs, transactions: flows, convert: null, baseCurrency: 'USD' })
    expect(before.displayAbs).toBeCloseTo(header.abs - 200, 6)
    expect(after.displayAbs).toBeCloseTo(header.abs, 6)
    expect(after.newCapitalPrincipal).toBeCloseTo(before.newCapitalPrincipal - 200, 6)
    expect(after.growthPct).toBeCloseTo(header.pct, 6)
  })

  it('la gráfica usa esa lista solo para la línea de aportes', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../components/dashboard/PortfolioGrowthChart.jsx'), 'utf8')
    expect(src).toMatch(/const contributionFlows = chartFlowsForHeaderYtd\(scopedTransactions \|\| \[\], transactions, items/)
    expect(src).toMatch(/const txEvents = \(contributionFlows \|\| \[\]\)/)
    expect(src).toMatch(/return chartFlowsForHeaderYtd\(base, transactions, items/)
    expect(src).toMatch(/computeSeriesTWR\(/)
  })
})
