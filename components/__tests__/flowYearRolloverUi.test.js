import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import MonthSelector from '@/components/finance/MonthSelector'
import QuickAddRow from '@/components/finance/QuickAddRow'
import AddFinanceTransactionModal from '@/components/finance/AddFinanceTransactionModal'
import YearInViewCard from '@/components/finance/YearInViewCard'
import CategoryDonut from '@/components/finance/CategoryDonut'
import IncomePlanCalendar from '@/components/finance/IncomePlanCalendar'
import WealthProjectionCard from '@/components/dashboard/WealthProjectionCard'
import { EXPENSE_GROUPS, OTHER_GROUP } from '@/lib/financeCategories'
import { yearGroupTotals, computeMonthlyAnalysis } from '@/lib/financeMonth'

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = global.ResizeObserver || ResizeObserverStub

const TXS = [
  { date: '2026-12-01', type: 'INCOME', amount: 10000, currency: 'GTQ', category: 'Salario' },
  { date: '2026-12-15', type: 'EXPENSE', amount: 2500, currency: 'GTQ', category: 'Vivienda' },
  { date: '2027-01-01', type: 'INCOME', amount: 11000, currency: 'GTQ', category: 'Salario' },
  { date: '2027-01-03', type: 'EXPENSE', amount: 400, currency: 'GTQ', category: 'Alimentación' },
]

describe('UI de Flujo en el cambio de año', () => {
  afterEach(() => { cleanup(); jest.useRealTimers() })

  it('MonthSelector: de enero 2027 atrás cae en diciembre 2026, y adelante vuelve', () => {
    const onChange = jest.fn()
    const { rerender } = render(<MonthSelector month={0} year={2027} onChange={onChange} lang="es" />)
    expect(screen.getByText('Enero 2027')).toBeTruthy()
    fireEvent.click(screen.getByText('←'))
    expect(onChange).toHaveBeenCalledWith(11, 2026)
    rerender(<MonthSelector month={11} year={2026} onChange={onChange} lang="es" />)
    expect(screen.getByText('Diciembre 2026')).toBeTruthy()
    fireEvent.click(screen.getByText('→'))
    expect(onChange).toHaveBeenCalledWith(0, 2027)
  })

  it('alta rápida y modal: la noche del 31 dic 2026 prellenan 2026-12-31', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-31T23:30:00-06:00'))
    render(<AddFinanceTransactionModal onClose={() => {}} onAdd={() => {}} month={11} year={2026} />)
    expect(document.querySelector('input[type="date"]').value).toBe('2026-12-31')
    cleanup()
    render(<QuickAddRow onAdd={() => {}} month={11} year={2026} />)
    expect(document.querySelector('input[type="date"]').value).toBe('2026-12-31')
  })

  it('el 1 ene 2027 00:30 GT prellenan 2027-01-01', () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-01T00:30:00-06:00'))
    render(<AddFinanceTransactionModal onClose={() => {}} onAdd={() => {}} month={0} year={2027} />)
    expect(document.querySelector('input[type="date"]').value).toBe('2027-01-01')
  })

  it('Tu año 2026 no pinta enero 2027; Tu año 2027 no pinta diciembre 2026', () => {
    const { rerender } = render(
      <YearInViewCard transactions={TXS} year={2026} month={12} lang="es" />
    )
    expect(screen.getByText(/TU AÑO · 2026/)).toBeTruthy()
    expect(screen.getByLabelText(/dic 2026:.*10,000/)).toBeTruthy()
    rerender(<YearInViewCard transactions={TXS} year={2027} month={1} lang="es" />)
    expect(screen.getByText(/TU AÑO · 2027/)).toBeTruthy()
    expect(screen.getByLabelText(/ene 2027:.*11,000/)).toBeTruthy()
  })

  it('la dona de enero 2027 en modo mes no usa diciembre; en modo año 2027 tampoco', () => {
    const analysis = computeMonthlyAnalysis(TXS, { month: 0, year: 2027 }, null, {
      now: new Date('2027-01-15T12:00:00-06:00'),
    })
    const monthTotals = {}
    for (const g of analysis.groups) {
      for (const c of g.categories) monthTotals[c.category] = (monthTotals[c.category] || 0) + c.amount
    }
    const yearTotals = yearGroupTotals(TXS, 2027, null).byCategory
    render(
      <CategoryDonut
        monthTotals={monthTotals}
        yearTotals={yearTotals}
        groups={[...EXPENSE_GROUPS, OTHER_GROUP]}
        monthLabel="enero 2027"
        year={2027}
        lang="es"
      />
    )
    expect(screen.getAllByText(/Q400/).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('Año'))
    expect(screen.getByText('2027')).toBeTruthy()
    expect(screen.queryByText(/2,?500/)).toBeNull()
  })

  it('el plan de ingresos la noche del 31 dic 2026 sigue en 2026', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-31T23:30:00-06:00'))
    render(
      <IncomePlanCalendar
        plan={{ year: 2026, chips: [{ id: 'a', label: 'Salario', amount: 15000, currency: 'GTQ', repeat: 'monthly', startMonth: 0 }] }}
        onSave={() => {}}
        today={new Date('2026-12-31T23:30:00-06:00')}
        lang="es"
      />
    )
    expect(screen.getByText(/2026/)).toBeTruthy()
    expect(screen.queryByText(/2027/)).toBeNull()
  })
})

// suggestSavingsRate mira meses CERRADOS: el mes en curso no entra. El par
// año/mes tiene que ser el local. A las 18:30 GT del último día, UTC ya es el
// mes siguiente: año local + mes UTC arma una ventana que no existe.
const monthTx = (ym, income, expense) => ([
  { date: `${ym}-05`, type: 'INCOME', amount: income, currency: 'GTQ', category: 'Salario' },
  { date: `${ym}-10`, type: 'EXPENSE', amount: expense, currency: 'GTQ', category: 'Vivienda' },
])
const PLAN = { chips: [{ id: 'a', label: 'Salario', amount: 15000, currency: 'GTQ', repeat: 'monthly', startMonth: 0 }] }

describe('proyección: año local y mes local a las 18:30 del último día', () => {
  afterEach(() => { cleanup(); jest.useRealTimers() })

  it('el 31 dic 2026 18:30 GT mide jun-nov 2026, no jul-dic 2025', () => {
    const today = new Date('2026-12-31T18:30:00-06:00')
    expect(today.getFullYear()).toBe(2026)
    expect(today.getMonth()).toBe(11)
    expect(today.getUTCMonth()).toBe(0) // la lectura UTC, la que armaba el par inválido
    const txs = [
      ...['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].flatMap((m) => monthTx(m, 10000, 5000)),
      ...['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12'].flatMap((m) => monthTx(m, 10000, 9000)),
    ]
    render(
      <WealthProjectionCard
        netWorth={100000}
        plan={PLAN}
        financeTransactions={txs}
        today={today}
        lang="es"
        convert={(n) => n}
        baseCurrency="GTQ"
      />
    )
    expect(screen.getByText(/Proyección a diciembre 2026/)).toBeTruthy()
    expect(screen.getByLabelText('Porcentaje de ahorro por defecto').value).toBe('50')
    expect(screen.getByText(/lo que ahorraste en 6 meses/)).toBeTruthy()
  })

  it('el 31 ene 2027 18:30 GT mide jul-dic 2026 y deja enero 2027 fuera', () => {
    const today = new Date('2027-01-31T18:30:00-06:00')
    expect(today.getFullYear()).toBe(2027)
    expect(today.getMonth()).toBe(0)
    expect(today.getUTCMonth()).toBe(1)
    const txs = [
      ...['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'].flatMap((m) => monthTx(m, 10000, 6000)),
      // Si el mes UTC (febrero) entrara, enero 2027 contaría como cerrado y
      // el 1% de ese mes bajaría la tasa medida.
      ...monthTx('2027-01', 10000, 9900),
    ]
    render(
      <WealthProjectionCard
        netWorth={100000}
        plan={PLAN}
        financeTransactions={txs}
        today={today}
        lang="es"
        convert={(n) => n}
        baseCurrency="GTQ"
      />
    )
    expect(screen.getByText(/Proyección a diciembre 2027/)).toBeTruthy()
    expect(screen.getByLabelText('Porcentaje de ahorro por defecto').value).toBe('40')
    expect(screen.getByText(/lo que ahorraste en 6 meses/)).toBeTruthy()
  })
})
