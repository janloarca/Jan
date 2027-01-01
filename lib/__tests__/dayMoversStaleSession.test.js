// El popup de HOY usa la misma regla que computeDayChange: una sesión de
// acciones anterior al día local no es movimiento de hoy.
import { computeDayMovers } from '../dayMovers'
import { computeDayChange } from '../../components/dashboard/utils'

const items = [
  { id: 'a', symbol: 'AAPL', name: 'Apple', quantity: 10, currentPrice: 438, change1d: -0.6, _change1dWindow: 'session', _change1dAsOf: '2026-12-31' },
  { id: 'b', symbol: 'BTC', name: 'Bitcoin', quantity: 1, currentPrice: 1000, change1d: -1, _change1dWindow: 'rolling24h' },
]
const opts = { items, getValue: (it) => it.quantity * it.currentPrice, isEligible: () => true, minWeight: 0 }

test('el 1 de enero AAPL no aparece como perdedor; la cripto sí', () => {
  const m = computeDayMovers({ ...opts, today: '2027-01-01' })
  const labels = [...m.gainers, ...m.losers].map((r) => r.label)
  expect(labels).not.toContain('AAPL')
  expect(labels).toContain('BTC')
  const day = computeDayChange({ items, transactions: [], netWorth: 5380, convert: (v) => v, today: '2027-01-01' })
  expect(day.abs).toBeCloseTo(-10, 6)
})

test('en el día de la sesión AAPL sí aparece', () => {
  const m = computeDayMovers({ ...opts, today: '2026-12-31' })
  expect([...m.gainers, ...m.losers].map((r) => r.label)).toContain('AAPL')
})
