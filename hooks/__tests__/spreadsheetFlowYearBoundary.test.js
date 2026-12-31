import { renderHook } from '@testing-library/react'
import { useSpreadsheetContext } from '@/hooks/useSpreadsheetContext'
import { evaluateFormula } from '@/lib/spreadsheet/formulaEngine'

// INCOME_MONTHLY / EXPENSES_MONTHLY / SAVINGS_RATE leen Flujo. Un
// `new Date('YYYY-MM-DD')` es medianoche UTC: en Guatemala el día 1 cae el
// mes anterior, y sin tope superior enero se cuela en diciembre.
const TXS = [
  { date: '2026-12-01', type: 'INCOME', amount: 10000 },
  { date: '2026-12-15', type: 'EXPENSE', amount: 2000 },
  { date: '2026-12-31', type: 'EXPENSE', amount: 500 },
  { date: '2027-01-01', type: 'INCOME', amount: 8000 },
  { date: '2027-01-02', type: 'EXPENSE', amount: 300 },
]

function ctxAt(iso) {
  jest.useFakeTimers().setSystemTime(new Date(iso))
  const { result } = renderHook(() => useSpreadsheetContext({
    items: [], netWorth: 0, transactions: [], financeTransactions: TXS, returnYTD: 0,
  }))
  return result.current
}

describe('Hoja: Flujo en el cambio de año 2026-2027', () => {
  afterEach(() => { jest.useRealTimers() })

  it('meta: en Guatemala el 1 de enero leído como Date cae en diciembre', () => {
    expect(new Date('2027-01-01').getMonth()).toBe(11)
    expect(new Date('2026-12-01').getMonth()).toBe(10)
  })

  it('el 31 dic 2026 23:30 GT, INCOME_MONTHLY es diciembre, no enero', () => {
    const ctx = ctxAt('2026-12-31T23:30:00-06:00')
    expect(ctx.incomeMonthly).toBe(10000)
    expect(ctx.expensesMonthly).toBe(2500)
    expect(ctx.savingsRate).toBeCloseTo(75)
    expect(evaluateFormula('=INCOME_MONTHLY', [], ctx)).toBe(10000)
    expect(evaluateFormula('=EXPENSES_MONTHLY', [], ctx)).toBe(2500)
  })

  it('el 1 ene 2027 00:30 GT cuenta el día 1 y deja diciembre atrás', () => {
    const ctx = ctxAt('2027-01-01T00:30:00-06:00')
    expect(ctx.incomeMonthly).toBe(8000)
    // El mes entero, igual que Flujo: el gasto del 2 de enero ya está fechado
    // en enero aunque hoy sea el 1.
    expect(ctx.expensesMonthly).toBe(300)
    expect(evaluateFormula('=SAVINGS_RATE', [], ctx)).toBeCloseTo(((8000 - 300) / 8000) * 100)
  })

  it('el 2 ene 2027 ya suma el gasto de ese día, sin diciembre', () => {
    const ctx = ctxAt('2027-01-02T12:00:00-06:00')
    expect(ctx.incomeMonthly).toBe(8000)
    expect(ctx.expensesMonthly).toBe(300)
    expect(ctx.savingsRate).toBeCloseTo(((8000 - 300) / 8000) * 100)
  })
})
