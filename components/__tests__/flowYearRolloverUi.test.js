import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import MonthSelector from '@/components/finance/MonthSelector'
import QuickAddRow from '@/components/finance/QuickAddRow'
import AddFinanceTransactionModal from '@/components/finance/AddFinanceTransactionModal'
import YearInViewCard from '@/components/finance/YearInViewCard'
import CategoryDonut from '@/components/finance/CategoryDonut'
import IncomePlanCalendar from '@/components/finance/IncomePlanCalendar'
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
