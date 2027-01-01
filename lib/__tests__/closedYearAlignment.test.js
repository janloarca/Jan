// Año cerrado en «Por año» (Patrimonio): mismo % que la Hoja (closedYearYtd)
// y desglose que cuadra: inicio + aportes netos + ganancia = cierre.
// Datos sintéticos.
import { computeInvestedByYear } from '../investedByYear'
import { closedYearYtd, closedYearYtdDetail } from '../closedYearYtd'

const convert = (v) => v

// Cuenta abierta el 5 de enero de 2026 con aportes ese día. El ancla del año
// (regla del 2 de enero) cae en el primer dato, que YA incluye esos aportes.
const snapshots = [
  { date: '2026-01-05', totalActivosUSD: 3000, netWorthUSD: 3000, _source: 'daily' },
  { date: '2026-06-30', totalActivosUSD: 3600, netWorthUSD: 3600, _source: 'daily' },
  { date: '2026-12-31', totalActivosUSD: 4200, netWorthUSD: 4200, _source: 'daily' },
]
const items = [
  { id: 'a', type: 'Bank', symbol: 'CTA', name: 'Cuenta', institution: 'Banco', quantity: 1, currentPrice: 4200, currency: 'USD', acquisitionDate: '2026-01-05' },
]
const transactions = [
  { id: 'd1', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 3000, currency: 'USD', symbol: 'CTA', _linkedItemId: 'a', _source: 'manual_new_account' },
  { id: 'd2', type: 'DEPOSIT', date: '2026-06-30', totalAmount: 500, currency: 'USD', symbol: 'CTA', _linkedItemId: 'a' },
]
const series = snapshots.map((s) => ({ ts: Date.parse(s.date + 'T00:00:00Z'), value: s.totalActivosUSD }))
const NOW = Date.parse('2027-01-01T18:00:00Z')

describe('año cerrado alineado con la Hoja', () => {
  const detail = (year) => closedYearYtdDetail({ year, snapshots, items, transactions, convert, baseCurrency: 'USD' })

  test('closedYearYtd sigue devolviendo solo el porcentaje', () => {
    const d = detail(2026)
    expect(d).not.toBeNull()
    expect(closedYearYtd({ year: 2026, snapshots, items, transactions, convert, baseCurrency: 'USD' })).toBe(d.pct)
  })

  test('el desglose del detalle cuadra exacto', () => {
    const d = detail(2026)
    expect(d.startValue + d.netFlows + d.gainAbs).toBeCloseTo(d.endValue, 6)
    // El aporte del 5 de enero ya está en el arranque: no se cuenta otra vez.
    expect(d.deposits).toBeCloseTo(500, 6)
  })

  test('la fila de 2026 usa el % compartido y su desglose cuadra', () => {
    const r = computeInvestedByYear({
      transactions, items, series, convert, baseCurrency: 'USD', nowTs: NOW,
      closedYearDetail: detail,
    })
    const row = r.rows.find((x) => x.year === 2026)
    expect(row).toBeTruthy()
    expect(row.gainPct).toBeCloseTo(closedYearYtd({ year: 2026, snapshots, items, transactions, convert, baseCurrency: 'USD' }), 9)
    expect(row.startValue + row.deposits - row.withdrawals - row.fees + row.gainAbs).toBeCloseTo(row.endValue, 6)
    // Invertido cuenta TODOS los aportes del año calendario, también los que
    // el ancla ya contiene (3,000 del 5 ene + 500 del 30 jun).
    expect(row.invested).toBeCloseTo(3500, 6)
    expect(row.deposits).toBeCloseTo(3500, 6)
    // El arranque mostrado es el valor antes de esos aportes.
    expect(row.startValue == null || row.startValue < 1).toBe(true)
  })

  test('lo aportado en el año no cae en «Sin repartir por año»', () => {
    const base = { transactions, items, series, convert, baseCurrency: 'USD', nowTs: NOW, totalAssets: 4200 }
    const shared = computeInvestedByYear({ ...base, closedYearDetail: detail })
    const legacy = computeInvestedByYear(base)
    expect(shared.totalInvested).toBeCloseTo(legacy.totalInvested, 6)
    if (legacy.unallocated != null) expect(shared.unallocated ?? 0).toBeLessThanOrEqual(legacy.unallocated + 0.01)
  })

  test('sin dato compartido se conserva el cálculo anterior', () => {
    const a = computeInvestedByYear({ transactions, items, series, convert, baseCurrency: 'USD', nowTs: NOW })
    const b = computeInvestedByYear({ transactions, items, series, convert, baseCurrency: 'USD', nowTs: NOW, closedYearDetail: () => null })
    expect(b.rows).toEqual(a.rows)
  })
})
