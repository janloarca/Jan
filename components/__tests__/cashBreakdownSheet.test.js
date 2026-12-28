/**
 * Disponible: el desglose usa la misma regla que cashTotal (isBankLike +
 * getItemValue) y la i explica que son cuentas líquidas.
 */
import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import CashBreakdownSheet, { cashAvailableAccounts } from '../dashboard/CashBreakdownSheet'
import { getItemValue, isBankLike } from '../dashboard/utils'

afterEach(cleanup)

const items = [
  { id: 'cash', type: 'Bank', name: 'Caja', institution: 'Banco Demo', quantity: 1, currentPrice: 2000, purchasePrice: 2000 },
  { id: 'save', type: 'Savings', name: 'Ahorro', quantity: 1, currentPrice: 500, purchasePrice: 500 },
  { id: 'fund', type: 'Fund', subtype: 'liquid_fund', name: 'Fondo Líquido', quantity: 1, currentPrice: 9000, purchasePrice: 9000 },
  { id: 'stk', type: 'Stock', symbol: 'VICI', name: 'VICI', quantity: 10, currentPrice: 30 },
]

test('el desglose suma lo mismo que cashTotal y deja fuera el fondo líquido', () => {
  const rows = cashAvailableAccounts(items)
  const cashTotal = items.filter((it) => isBankLike(it)).reduce((s, it) => s + getItemValue(it), 0)
  expect(rows.map((r) => r.label)).toEqual(['Caja', 'Ahorro'])
  expect(rows.reduce((s, r) => s + r.value, 0)).toBe(cashTotal)
  expect(cashTotal).toBe(2500)
})

test('la hoja muestra las cuentas y el total; la i abre el popup de cuentas líquidas', () => {
  render(
    <CashBreakdownSheet
      open
      onClose={() => {}}
      lang="es"
      items={items}
      cashTotal={2500}
      cv={(v) => v}
      displayCur="USD"
    />
  )
  const dialog = screen.getByRole('dialog', { name: 'Disponible' })
  expect(dialog.textContent).toMatch(/Caja/)
  expect(dialog.textContent).toMatch(/Ahorro/)
  expect(dialog.textContent).toMatch(/Banco Demo/)
  expect(dialog.textContent).not.toMatch(/Fondo Líquido/)
  expect(dialog.textContent).toMatch(/\$2,500\.00/)
  fireEvent.click(screen.getByRole('button', { name: /Qué cuentas entran en Disponible/ }))
  const info = screen.getByRole('dialog', { name: /Cuentas líquidas/ }).textContent
  expect(info).toMatch(/cuentas líquidas/)
  expect(info).toMatch(/banco y ahorro/)
  expect(info).not.toMatch(/Chispu las reconoce/)
  expect(info).not.toMatch(/fondo líquido/)
})
