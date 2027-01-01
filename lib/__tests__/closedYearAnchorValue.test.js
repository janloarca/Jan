import { computeInvestedByYear } from '../investedByYear'
import { closedYearYtd, closedYearYtdDetail } from '../closedYearYtd'

const convert = (v) => v
const NOW = Date.parse('2027-01-01T18:00:00Z')

describe('aporte posterior al 2 de enero valorado a otro precio en el ancla', () => {
  // El ancla del 2 ene valora AAPL en 1,050; se compró el 5 ene por 1,000.
  const snaps = [
    { date: '2026-01-02', totalActivosUSD: 1550, netWorthUSD: 1550, _source: 'backfill', _transactional: false, _accountsUSD: { broker: 1050, banco: 500 } },
    { date: '2026-03-01', totalActivosUSD: 2000, netWorthUSD: 2000, _source: 'backfill', _accountsUSD: { broker: 1000, banco: 1000 } },
    { date: '2026-12-31', totalActivosUSD: 2800, netWorthUSD: 2800, _source: 'daily', _accountsUSD: { broker: 1800, banco: 1000 } },
  ]
  const its = [
    { id: 'aapl', type: 'Stock', symbol: 'AAPL', name: 'Apple', institution: 'Broker', quantity: 10, currentPrice: 180, purchasePrice: 100, currency: 'USD', acquisitionDate: '2026-01-05' },
    { id: 'bank', type: 'Bank', symbol: 'BANCO', name: 'Banco', institution: 'Banco', quantity: 1, currentPrice: 1000, purchasePrice: 500, currency: 'USD', acquisitionDate: '2026-01-05' },
  ]
  const tx = [
    { id: 't1', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 1000, currency: 'USD', symbol: 'AAPL', _linkedItemId: 'aapl', _source: 'manual_new_account' },
    { id: 't2', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 500, currency: 'USD', symbol: 'BANCO', _linkedItemId: 'bank', _source: 'manual_new_account' },
    { id: 't3', type: 'DEPOSIT', date: '2026-03-01', totalAmount: 500, currency: 'USD', symbol: 'BANCO', _linkedItemId: 'bank' },
  ]
  const run = (s, i, t, total) => {
    const args = { year: 2026, snapshots: s, items: i, transactions: t, convert, baseCurrency: 'USD' }
    const data = computeInvestedByYear({
      transactions: t, items: i, convert, baseCurrency: 'USD', nowTs: NOW, totalAssets: total,
      series: s.map((x) => ({ ts: Date.parse(x.date + 'T00:00:00Z'), value: x.totalActivosUSD })),
      closedYearDetail: (year) => (year === 2026 ? closedYearYtdDetail(args) : null),
    })
    return { data, row: data.rows.find((x) => x.year === 2026), args }
  }

  test('si no había nada antes, el inicio es 0 y la diferencia de valuación es ganancia', () => {
    const { data, row, args } = run(snaps, its, tx, 2800)
    expect(row.startValue).toBe(0)
    expect(row.invested).toBeCloseTo(2000, 2)
    expect(row.gainAbs).toBeCloseTo(800, 2)
    expect(row.endValue).toBeCloseTo(2800, 2)
    expect(row.startValue + row.invested + row.gainAbs).toBeCloseTo(row.endValue, 6)
    expect(row.gainPct).toBe(closedYearYtd(args))
    expect(data.unallocated).toBeNull()
  })

  test('en un portafolio existente solo se saca el valor del ancla de la cuenta nueva', () => {
    const old = { id: 'old', type: 'Bank', symbol: 'OLD', name: 'Anterior', institution: 'Anterior', quantity: 1, currentPrice: 1000, currency: 'USD', acquisitionDate: '2024-05-01' }
    const s = [
      { date: '2025-12-31', totalActivosUSD: 1000, netWorthUSD: 1000, _source: 'daily', _accountsUSD: { anterior: 1000 } },
      ...snaps.map((x) => ({ ...x, totalActivosUSD: x.totalActivosUSD + 1000, netWorthUSD: x.netWorthUSD + 1000, _accountsUSD: { ...x._accountsUSD, anterior: 1000 } })),
    ]
    const prior = { id: 'p', type: 'DEPOSIT', date: '2024-05-01', totalAmount: 1000, currency: 'USD', symbol: 'OLD', _linkedItemId: 'old' }
    const { row, args } = run(s, [old, ...its], [prior, ...tx], 3800)
    expect(row.startValue).toBeCloseTo(1000, 2)
    expect(row.invested).toBeCloseTo(2000, 2)
    expect(row.gainAbs).toBeCloseTo(800, 2)
    expect(row.gainPct).toBe(closedYearYtd(args))
  })
})
