// HOY el 1 de enero: la última sesión de las acciones es la del 31 de
// diciembre y su movimiento ya está en el cierre anterior. No es de hoy.
import { computeDayChange } from '../utils'

const usd = (a) => a

describe('computeDayChange con sesión anterior al día local', () => {
  const stock = { id: 's', quantity: 10, currentPrice: 100, change1d: -2, _change1dWindow: 'session', _change1dAsOf: '2026-12-31' }

  test('una sesión del 31 dic no cuenta como movimiento del 1 ene', () => {
    const r = computeDayChange({ items: [stock], transactions: [], netWorth: 1000, convert: usd, today: '2027-01-01' })
    expect(r).not.toBeNull()
    expect(r.abs).toBeCloseTo(0, 9)
    expect(r.pct).toBeCloseTo(0, 9)
  })

  test('la sesión del mismo día sí cuenta', () => {
    const r = computeDayChange({ items: [{ ...stock, _change1dAsOf: '2026-12-31' }], transactions: [], netWorth: 1000, convert: usd, today: '2026-12-31' })
    expect(r.abs).toBeCloseTo(-20, 6)
  })

  test('la cripto (24 h rodantes) sigue contando', () => {
    const crypto = { id: 'c', quantity: 1, currentPrice: 1000, change1d: -1, _change1dWindow: 'rolling24h' }
    const r = computeDayChange({ items: [stock, crypto], transactions: [], netWorth: 2000, convert: usd, today: '2027-01-01' })
    expect(r.abs).toBeCloseTo(-10, 6)
  })

  test('sin fecha de sesión se conserva el comportamiento anterior', () => {
    const r = computeDayChange({ items: [{ id: 's', quantity: 10, currentPrice: 100, change1d: -2 }], transactions: [], netWorth: 1000, convert: usd, today: '2027-01-01' })
    expect(r.abs).toBeCloseTo(-20, 6)
  })
})
