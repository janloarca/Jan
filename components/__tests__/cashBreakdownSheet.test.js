/**
 * Disponible: el desglose usa la misma regla que cashTotal (isBankLike +
 * getItemValue) y la i explica que son cuentas líquidas.
 */
import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import CashBreakdownSheet, { cashAvailableAccounts, cashIlliquidAccounts } from '../dashboard/CashBreakdownSheet'
import { countsTowardAvailableCash, getItemValue, illiquidToggleKeepsValue } from '../dashboard/utils'

afterEach(cleanup)

const items = [
  { id: 'cash', type: 'Bank', name: 'Caja', institution: 'Banco Demo', quantity: 1, currentPrice: 2000, purchasePrice: 2000 },
  { id: 'save', type: 'Savings', name: 'Ahorro', quantity: 1, currentPrice: 500, purchasePrice: 500 },
  { id: 'fund', type: 'Fund', subtype: 'liquid_fund', name: 'Fondo Líquido', quantity: 1, currentPrice: 9000, purchasePrice: 9000 },
  { id: 'stk', type: 'Stock', symbol: 'VICI', name: 'VICI', quantity: 10, currentPrice: 30 },
]

test('el desglose suma lo mismo que cashTotal y deja fuera el fondo líquido y lo ilíquido', () => {
  const withIlliquid = items.map((it) => (it.id === 'save' ? { ...it, isIlliquid: true } : it))
  const rows = cashAvailableAccounts(withIlliquid)
  const cashTotal = withIlliquid.filter((it) => countsTowardAvailableCash(it)).reduce((s, it) => s + getItemValue(it), 0)
  expect(rows.map((r) => r.label)).toEqual(['Caja'])
  expect(cashIlliquidAccounts(withIlliquid).map((r) => r.label)).toEqual(['Ahorro'])
  expect(rows.reduce((s, r) => s + r.value, 0)).toBe(cashTotal)
  expect(cashTotal).toBe(2000)
})

test('marcar ilíquida una cuenta sin valuación manual no cambia su valor', () => {
  expect(illiquidToggleKeepsValue(items[0], true)).toBe(true)
  expect(illiquidToggleKeepsValue({ ...items[0], lastManualValuation: 50 }, true)).toBe(false)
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

test('tocar una cuenta abre el popup de liquidez y guarda solo ese cambio', async () => {
  const onSetIlliquid = jest.fn(async () => {})
  render(
    <CashBreakdownSheet
      open
      onClose={() => {}}
      lang="es"
      items={items}
      cashTotal={2500}
      cv={(v) => v}
      displayCur="USD"
      onSetIlliquid={onSetIlliquid}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: /Caja/ }))
  const popup = screen.getByRole('dialog', { name: 'Caja' })
  expect(popup.textContent).toMatch(/sigue en tu patrimonio/)
  fireEvent.click(screen.getByRole('button', { name: 'Ilíquida' }))
  expect(onSetIlliquid).toHaveBeenCalledWith('cash', true)
})

test('si guardar falla, el popup lo dice y la cuenta no se da por cambiada', async () => {
  const onSetIlliquid = jest.fn(async () => { throw new Error('offline') })
  render(
    <CashBreakdownSheet
      open
      onClose={() => {}}
      lang="es"
      items={items}
      cashTotal={2500}
      cv={(v) => v}
      displayCur="USD"
      onSetIlliquid={onSetIlliquid}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: /Ahorro/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Ilíquida' }))
  expect((await screen.findByRole('alert')).textContent).toMatch(/No se pudo guardar/)
  expect(screen.getByRole('dialog', { name: 'Ahorro' })).toBeTruthy()
})

test('una cuenta ilíquida aparece aparte y se puede volver a marcar líquida', async () => {
  const onSetIlliquid = jest.fn(async () => {})
  const marked = items.map((it) => (it.id === 'save' ? { ...it, isIlliquid: true } : it))
  render(
    <CashBreakdownSheet
      open
      onClose={() => {}}
      lang="es"
      items={marked}
      cashTotal={2000}
      cv={(v) => v}
      displayCur="USD"
      onSetIlliquid={onSetIlliquid}
    />
  )
  const dialog = screen.getByRole('dialog', { name: 'Disponible' })
  expect(dialog.textContent).toMatch(/Marcadas como ilíquidas/)
  expect(dialog.textContent).toMatch(/Ahorro/)
  fireEvent.click(screen.getByRole('button', { name: /Ahorro/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Líquida' }))
  expect(onSetIlliquid).toHaveBeenCalledWith('save', false)
})
