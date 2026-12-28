/**
 * Resumen del patrimonio: HOY y YTD en una línea, detalle al tocar, ganadores
 * y perdedores, composición aparte.
 */
import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import NetWorthCard from '../dashboard/NetWorthCard'

afterEach(cleanup)

const items = [
  { id: '1', type: 'Stock', symbol: 'VICI', name: 'VICI', quantity: 10, currentPrice: 30, change1d: 1.2, _change1dAsOf: '2026-12-24' },
  { id: '2', type: 'Stock', symbol: 'GOOG', name: 'Alphabet', quantity: 5, currentPrice: 180, change1d: 0.8, _change1dAsOf: '2026-12-24' },
  { id: '3', type: 'Stock', symbol: 'XYZ', name: 'Loser Co', quantity: 20, currentPrice: 40, change1d: -1.5, _change1dAsOf: '2026-12-24' },
  { id: '4', type: 'Bond', symbol: 'BONO', name: 'Bono', quantity: 1, currentPrice: 8000, purchasePrice: 8000 },
  { id: '5', type: 'Bank', symbol: 'CASH', name: 'Caja', quantity: 1, currentPrice: 2000, purchasePrice: 2000 },
]

const breakdown = {
  groups: [
    { key: 'ibkr', name: 'Interactive Brokers', gain: 1661.32, ret: 4.56, internal: 848.73 },
    { key: 'ledger', name: 'Ledger', gain: -725.17, ret: -46.76, internal: 0 },
  ],
}

const base = {
  lang: 'es',
  convert: (v) => v,
  netWorth: 36474.91,
  returnYTD: 3.3,
  ytdChange: 941.16,
  dailyChange: { abs: 95.23, pct: 0.26 },
  cashTotal: 2834.78,
  items,
  ytdBreakdown: breakdown,
  ytdStartValue: 13332.24,
  ytdStartTs: Date.UTC(2026, 0, 2),
  ytdStartSrc: 'backfill',
}

test('HOY y YTD van en una línea, solo con el porcentaje', () => {
  render(<NetWorthCard {...base} />)
  expect(screen.getByRole('button', { name: /HOY/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /YTD/ })).toBeTruthy()
  expect(screen.queryByText(/HOY \(TOTAL\)/)).toBeNull()
  expect(screen.queryByText(/Ver desglose del YTD/)).toBeNull()
  expect(screen.queryByText(/\+\$95\.23/)).toBeNull()
  expect(screen.getByText('+0.26%')).toBeTruthy()
  expect(screen.getByText('+3.30%')).toBeTruthy()
})

test('el arranque del año no se ve en el resumen', () => {
  const { container } = render(<NetWorthCard {...base} />)
  const hidden = container.querySelector('[hidden]')
  expect(hidden).toBeTruthy()
  expect(hidden.textContent).toMatch(/Arranque del año \(solo activos\)/)
  expect(hidden.hasAttribute('hidden')).toBe(true)
})

test('composición es un bloque aparte y Disponible sigue en el resumen', () => {
  render(<NetWorthCard {...base} />)
  expect(screen.getByRole('heading', { name: 'Composición' })).toBeTruthy()
  expect(screen.getByText('Disponible')).toBeTruthy()
  expect(screen.queryByText(/Movimientos del último cierre|Mayores movimientos/)).toBeNull()
})

test('tocar HOY abre ganadores y perdedores, con el monto del día', () => {
  render(<NetWorthCard {...base} />)
  fireEvent.click(screen.getByRole('button', { name: /HOY/ }))
  const dialog = screen.getByRole('dialog')
  expect(dialog.textContent).toMatch(/Ganadores/)
  expect(dialog.textContent).toMatch(/Perdedores/)
  expect(dialog.textContent).toMatch(/VICI/)
  expect(dialog.textContent).toMatch(/XYZ/)
  expect(dialog.textContent).toMatch(/\+\$95\.23/)
})

test('si solo hay ganadores, la hoja lo dice y no inventa perdedores', () => {
  const onlyUp = items.filter((it) => it.symbol !== 'XYZ')
  render(<NetWorthCard {...base} items={onlyUp} />)
  fireEvent.click(screen.getByRole('button', { name: /HOY/ }))
  expect(screen.getByRole('dialog').textContent).toMatch(/Ningún activo bajó/)
})

test('sin movimientos, la hoja lo dice', () => {
  const quiet = items.map((it) => ({ ...it, change1d: 0 }))
  render(<NetWorthCard {...base} items={quiet} />)
  fireEvent.click(screen.getByRole('button', { name: /HOY/ }))
  expect(screen.getByRole('dialog').textContent).toMatch(/No hay movimientos para mostrar/)
})

test('el detalle es un popup centrado en el body y bloquea el scroll de fondo', () => {
  render(<NetWorthCard {...base} />)
  fireEvent.click(screen.getByRole('button', { name: /YTD/ }))
  const dialog = screen.getByRole('dialog', { name: /Rendimiento YTD/ })
  expect(dialog.parentElement).toBe(document.body)
  expect(dialog.className).toMatch(/items-center/)
  expect(dialog.className).not.toMatch(/items-end/)
  expect(document.body.style.position).toBe('fixed')
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.position).not.toBe('fixed')
})

test('tocar YTD abre el desglose; la i revela el arranque y las transferencias', () => {
  render(<NetWorthCard {...base} />)
  fireEvent.click(screen.getByRole('button', { name: /YTD/ }))
  const dialog = screen.getByRole('dialog', { name: /Rendimiento YTD/ })
  expect(dialog.textContent).toMatch(/Interactive Brokers/)
  expect(dialog.textContent).toMatch(/Ledger/)
  expect(dialog.textContent).toMatch(/Total YTD/)
  expect(dialog.textContent).not.toMatch(/Valor inicial del año/)
  fireEvent.click(screen.getByRole('button', { name: /Cómo se calcula este desglose/ }))
  expect(dialog.textContent).toMatch(/Arranque del año \(solo activos\)/)
  expect(dialog.textContent).toMatch(/Valor inicial del año/)
})
