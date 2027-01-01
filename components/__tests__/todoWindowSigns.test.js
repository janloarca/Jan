/**
 * TODO que empieza el año anterior: el $ y el % tienen que medir la misma
 * ventana. Reloj: 1 ene 2027 00:40 UTC (31 dic 18:40 en Guatemala).
 */
import React from 'react'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import PortfolioGrowthChart from '../dashboard/PortfolioGrowthChart'

jest.mock('../../lib/authFetch', () => ({
  authFetch: jest.fn(),
  safeJson: jest.fn(),
}))

const { authFetch, safeJson } = require('../../lib/authFetch')

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = global.ResizeObserver || ResizeObserverStub

afterEach(() => {
  cleanup()
  jest.useRealTimers()
})

const bank = {
  id: 'bank-1', type: 'Bank', symbol: 'CAJA', name: 'Banco Prueba Hoja',
  institution: 'Banco Prueba Hoja', quantity: 1, currentPrice: 1000, purchasePrice: 500,
  currency: 'USD', acquisitionDate: '2026-01-05',
}
const broker = {
  id: 'brk-1', type: 'Stock', symbol: 'VOO', name: 'Broker',
  institution: 'Broker Prueba Hoja', _source: 'ibkr', quantity: 1, currentPrice: 3370,
  purchasePrice: 3000, currency: 'USD', acquisitionDate: '2026-02-28',
}

function mockHistory(points) {
  authFetch.mockImplementation(async () => ({ ok: true }))
  safeJson.mockImplementation(async () => ({ dataPoints: points, transactional: false }))
}

it('TODO del banco con depósito no puede decir +$500 y -50%', async () => {
  jest.useFakeTimers({ advanceTimers: true })
  jest.setSystemTime(new Date('2027-01-01T00:40:00.000Z'))
  mockHistory([
    { ts: Date.UTC(2026, 0, 5), total: 500 },
    { ts: Date.UTC(2026, 5, 15), total: 500 },
    { ts: Date.UTC(2026, 6, 1), total: 1000 },
    { ts: Date.UTC(2026, 11, 31), total: 1000 },
  ])
  render(
    <PortfolioGrowthChart
      lang="en"
      convert={(v) => v}
      baseCurrency="USD"
      lots={[]}
      items={[bank, broker]}
      snapshots={[
        { date: '2026-01-05', totalActivosUSD: 3500, netWorthUSD: 3500, _source: 'daily', _accountsUSD: { 'banco prueba hoja': 500, ibkr: 3000 } },
        { date: '2026-12-31', totalActivosUSD: 4370, netWorthUSD: 4370, _source: 'daily', _accountsUSD: { 'banco prueba hoja': 1000, ibkr: 3370 } },
      ]}
      transactions={[
        { id: 'd1', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 500, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'bank-1' },
        { id: 'd2', type: 'DEPOSIT', date: '2026-07-01', totalAmount: 500, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'bank-1' },
      ]}
      ytdStartTs={Date.UTC(2026, 11, 31)}
      ytdStartValue={4370}
    />,
  )
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  fireEvent.click(screen.getByRole('tab', { name: 'ALL' }))
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: /Banco Prueba Hoja/ }))
  await waitFor(() => {
    expect(document.querySelector('[data-chart-points]')).toBeTruthy()
  })
  const header = document.querySelector('[data-chart-points]')?.textContent || ''
  expect(header).toMatch(/\+\$0\.00/)
  expect(header).toMatch(/\(0\.00%\)|\(\+0\.00%\)/)
  expect(header).not.toMatch(/-50\.00%/)
  expect(header).not.toMatch(/\+\$500\.00/)
  expect(header).toMatch(/Jan 5, 2026/)
  expect(header).not.toMatch(/≈/)
  const axis = [...document.querySelectorAll('svg text')].filter((n) => /Jan|Jun|Dec/.test(n.textContent || ''))
  expect(axis.length).toBeGreaterThan(1)
  expect(axis[axis.length - 1].getAttribute('text-anchor')).toBe('end')
})

// El ancla que pasa el tablero corresponde al año LOCAL del usuario.
// En Guatemala, el 1 ene 00:40 UTC todavía es 31 dic 2026.
it.each([
  ['antes de la medianoche UTC', '2026-12-31T23:59:00.000Z'],
  ['entre la medianoche UTC y la local', '2027-01-01T00:40:00.000Z'],
  ['después de la medianoche local', '2027-01-01T06:40:00.000Z'],
])('TODO de Todas que empieza el año anterior usa el mismo arranque para el $ y el % (%s)', async (_label, iso) => {
  jest.useFakeTimers({ advanceTimers: true })
  jest.setSystemTime(new Date(iso))
  const previousClose = Date.UTC(new Date().getFullYear() - 1, 11, 31)

  mockHistory([
    { ts: Date.UTC(2026, 0, 5), total: 3500 },
    { ts: Date.UTC(2026, 6, 1), total: 4000 },
    { ts: Date.UTC(2026, 11, 31), total: 4370 },
  ])
  render(
    <PortfolioGrowthChart
      lang="en"
      convert={(v) => v}
      baseCurrency="USD"
      lots={[]}
      items={[bank, broker]}
      snapshots={[
        { date: '2026-01-05', totalActivosUSD: 3500, netWorthUSD: 3500, _source: 'daily' },
        { date: '2026-07-01', totalActivosUSD: 4000, netWorthUSD: 4000, _source: 'daily' },
        { date: '2026-12-31', totalActivosUSD: 4370, netWorthUSD: 4370, _source: 'daily' },
      ]}
      transactions={[
        { id: 'd1', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 500, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'bank-1' },
        { id: 'd2', type: 'DEPOSIT', date: '2026-07-01', totalAmount: 500, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'bank-1' },
      ]}
      ytdStartTs={previousClose}
      ytdStartValue={previousClose === Date.UTC(2026, 11, 31) ? 4370 : 3500}
    />,
  )
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  fireEvent.click(screen.getByRole('tab', { name: 'ALL' }))
  await waitFor(() => expect(document.querySelector('[data-chart-points]')).toBeTruthy())
  const header = document.querySelector('[data-chart-points]')?.textContent || ''
  expect(header).toMatch(/since Jan 5, 2026/)
  expect(header).not.toMatch(/-\d+\.\d+%/)
  expect(header).not.toMatch(/≈/)
})

it('AÑO recién empezado no muestra cero negativo y avisa que el año acaba de empezar', async () => {
  jest.useFakeTimers({ advanceTimers: true })
  jest.setSystemTime(new Date('2027-01-01T00:40:00.000Z'))
  mockHistory([])
  render(
    <PortfolioGrowthChart
      lang="es"
      convert={(v) => v}
      baseCurrency="USD"
      lots={[]}
      items={[bank, broker]}
      snapshots={[{ date: '2026-12-31', totalActivosUSD: 4370, netWorthUSD: 4370, _source: 'daily' }]}
      transactions={[]}
      ytdStartTs={Date.UTC(2026, 11, 31)}
      ytdStartValue={4370}
    />,
  )
  await waitFor(() => expect(screen.queryByText('Cargando datos...')).toBeNull())
  const card = document.querySelector('[data-chart-points]')
  expect(card).toBeTruthy()
  const text = card.textContent || ''
  expect(text).toMatch(/\+\$0\.00/)
  expect(text).not.toMatch(/-\$0\.00/)
  expect(text).not.toMatch(/-0\.00%/)
  expect(text).toMatch(/El año acaba de empezar/)
})

it('al cambiar de cuenta no dibuja la serie anterior mientras llega la nueva', async () => {
  jest.useFakeTimers({ advanceTimers: true })
  jest.setSystemTime(new Date('2027-01-01T00:40:00.000Z'))
  let release
  const held = new Promise((resolve) => { release = resolve })
  authFetch.mockImplementation(async () => ({ ok: true }))
  safeJson.mockImplementation(async () => {
    await held
    return { dataPoints: [{ ts: Date.UTC(2026, 0, 5), total: 500 }, { ts: Date.UTC(2026, 11, 31), total: 1000 }], transactional: false }
  })
  render(
    <PortfolioGrowthChart
      lang="en"
      convert={(v) => v}
      baseCurrency="USD"
      lots={[]}
      items={[bank, broker]}
      snapshots={[
        { date: '2026-12-31', totalActivosUSD: 4370, netWorthUSD: 4370, _source: 'daily' },
        { date: '2026-12-31', totalActivosUSD: 3370, netWorthUSD: 3370, _source: 'ibkr' },
      ]}
      transactions={[]}
      ytdStartTs={Date.UTC(2026, 11, 31)}
      ytdStartValue={4370}
    />,
  )
  release()
  await waitFor(() => expect(document.querySelector('[data-chart-points]')).toBeTruthy())
  let releaseNext
  const heldNext = new Promise((resolve) => { releaseNext = resolve })
  safeJson.mockImplementation(async () => {
    await heldNext
    return { dataPoints: [{ ts: Date.UTC(2027, 0, 1, 1), total: 3370 }, { ts: Date.UTC(2027, 0, 1, 2), total: 3370 }], transactional: false }
  })
  fireEvent.click(screen.getByRole('button', { name: /Broker Prueba Hoja/ }))
  await waitFor(() => {
    const card = document.querySelector('[data-chart-points]')
    expect(card).toBeTruthy()
    expect(card.textContent).toMatch(/\$3,370\.00/)
  })
  const text = document.body.textContent || ''
  expect(text).not.toMatch(/Dec 84/)
  expect(text).not.toMatch(/\$4,370\.00/)
  expect(text).not.toMatch(/≈/)
  releaseNext()
})
