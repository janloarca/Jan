/**
 * TODO: el $ y el % tienen que tener el mismo signo.
 * Datos sintéticos. El reloj se fija y el día se lee con calendarClock.
 */
import React from 'react'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import PortfolioGrowthChart from '../dashboard/PortfolioGrowthChart'
import { calendarToday, calendarYear } from '../../lib/calendarClock'

jest.mock('../../lib/authFetch', () => ({
  authFetch: jest.fn(),
  safeJson: jest.fn(),
}))
const { authFetch, safeJson } = require('../../lib/authFetch')

class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
global.ResizeObserver = global.ResizeObserver || ResizeObserverStub

afterEach(() => { cleanup(); jest.useRealTimers() })

const CLOCK = '2027-01-01T18:00:00.000Z'

function mockHistory(points) {
  authFetch.mockImplementation(async () => ({ ok: true }))
  safeJson.mockImplementation(async () => ({ dataPoints: points, transactional: false }))
}

function headerChange(text) {
  const m = text.match(/([+\-−])\$([0-9,.]+)\s*\(([+\-−]?)([0-9.]+)%\)/)
  if (!m) return null
  const abs = (m[1] === '-' || m[1] === '−' ? -1 : 1) * Number(m[2].replace(/,/g, ''))
  const pct = (m[3] === '-' || m[3] === '−' ? -1 : 1) * Number(m[4])
  return { abs, pct }
}

function expectSameSign(text) {
  const change = headerChange(text)
  expect(change).toBeTruthy()
  if (Math.abs(change.abs) < 0.005 && Math.abs(change.pct) < 0.005) return
  expect(Math.sign(change.abs)).toBe(Math.sign(change.pct))
}

async function renderChart({ items, transactions, points, convert = (v) => v }) {
  mockHistory(points)
  render(
    <PortfolioGrowthChart
      lang="en"
      convert={convert}
      baseCurrency="USD"
      lots={[]}
      items={items}
      snapshots={[]}
      transactions={transactions}
      ytdStartTs={Date.UTC(2026, 11, 31)}
      ytdStartValue={1000}
    />,
  )
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
}

async function openPeriod(period, institution) {
  fireEvent.click(screen.getByRole('tab', { name: period }))
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  if (institution) {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(institution) }))
    await waitFor(() => expect(document.querySelector('[data-chart-points]')).toBeTruthy())
  }
  return document.querySelector('[data-chart-points]')?.textContent || ''
}

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true })
  jest.setSystemTime(new Date(CLOCK))
  expect(calendarToday()).toBe('2027-01-01')
  expect(calendarYear()).toBe(2027)
})

const other = { id: 'o', type: 'Bank', symbol: 'OTRA', name: 'Otra', institution: 'Otra', quantity: 1, currentPrice: 50, purchasePrice: 50, currency: 'USD', acquisitionDate: '2026-01-05' }

it('TODO de Banco Industrial: cuatro traspasos a IBKR no se leen como pérdida', async () => {
  const startUsd = 12000 / 7.8
  const dropped = 4 * 1624.5 / 7.8
  const endUsd = startUsd - dropped
  const bi = { id: 'bi', type: 'Bank', symbol: 'BI', name: 'BI', institution: 'Banco Industrial', quantity: 1, currentPrice: endUsd, purchasePrice: startUsd, currency: 'USD', _originalCurrency: 'GTQ', acquisitionDate: '2026-01-05' }
  const ib = { id: 'ib', type: 'Stock', symbol: 'VOO', name: 'VOO', institution: 'Interactive Brokers', quantity: 1, currentPrice: 5000, purchasePrice: 5000, currency: 'USD', acquisitionDate: '2026-01-05' }
  const toUsd = (amt, from) => (String(from).toUpperCase() === 'GTQ' ? amt / 7.8 : amt)
  await renderChart({
    items: [bi, ib, other],
    convert: toUsd,
    transactions: [1, 2, 3, 4].map((n) => ({
      id: `tr${n}`, type: 'TRANSFER', date: '2026-09-25',
      totalAmount: 1624.5, currency: 'GTQ', _toAmount: 208.27, _toCurrency: 'USD',
      _originItemId: 'bi', _linkedItemId: 'ib', _source: 'manual_transfer',
    })),
    points: [
      { ts: Date.UTC(2026, 0, 5), total: startUsd },
      { ts: Date.UTC(2026, 8, 24), total: startUsd },
      { ts: Date.UTC(2026, 8, 25), total: endUsd },
      { ts: Date.UTC(2026, 11, 31), total: endUsd },
    ],
  })
  const text = await openPeriod('ALL', 'Banco Industrial')
  const change = headerChange(text)
  expect(change).toBeTruthy()
  expect(Math.abs(change.abs)).toBeLessThan(1)
  expect(Math.abs(change.pct)).toBeLessThan(0.5)
  expectSameSign(text)
})

it('un retiro en TODO suma de vuelta y el $ y el % quedan positivos', async () => {
  await renderChart({
    items: [
      { id: 'b', type: 'Bank', symbol: 'CAJA', name: 'Caja', institution: 'Banco Retiro', quantity: 1, currentPrice: 800, purchasePrice: 1000, currency: 'USD', acquisitionDate: '2026-01-05' },
      other,
    ],
    transactions: [
      { id: 'd', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 1000, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'b' },
      { id: 'w', type: 'WITHDRAWAL', date: '2026-06-01', totalAmount: 250, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'b' },
    ],
    points: [
      { ts: Date.UTC(2026, 0, 5), total: 1000 },
      { ts: Date.UTC(2026, 4, 1), total: 1050 },
      { ts: Date.UTC(2026, 5, 1), total: 800 },
      { ts: Date.UTC(2026, 11, 31), total: 800 },
    ],
  })
  const text = await openPeriod('ALL', 'Banco Retiro')
  expect(text).toMatch(/\+\$50\.00/)
  expectSameSign(text)
})

it('el bono con comisión de entrada no muestra $ positivo y % negativo', async () => {
  await renderChart({
    items: [
      { id: 'bond', type: 'Bond', symbol: 'BONO', name: 'Bono', institution: 'Casa Bono', quantity: 1, currentPrice: 6000, purchasePrice: 6000, currency: 'USD', acquisitionDate: '2026-03-01', entryFee: 98, entryFeeMode: 'separate' },
      { id: 'cash', type: 'Bank', symbol: 'CASHB', name: 'Caja bono', institution: 'Casa Bono', quantity: 1, currentPrice: 300, purchasePrice: 0, currency: 'USD', acquisitionDate: '2026-03-01' },
      other,
    ],
    transactions: [
      { id: 'd', type: 'DEPOSIT', date: '2026-03-01', totalAmount: 6098, currency: 'USD', symbol: 'BONO', _linkedItemId: 'bond', _source: 'manual_new_account' },
    ],
    points: [
      { ts: Date.UTC(2026, 0, 5), total: 100 },
      { ts: Date.UTC(2026, 2, 1), total: 6100 },
      { ts: Date.UTC(2026, 7, 15), total: 6400 },
      { ts: Date.UTC(2026, 11, 31), total: 6300 },
    ],
  })
  const text = await openPeriod('ALL', 'Casa Bono')
  expect(text).not.toMatch(/-\d+\.\d+%/)
  expectSameSign(text)
})

const gtqConvert = (amount, from, to) => {
  const rates = { USD: 1, GTQ: 7.6 }
  if (!from || !to || from === to) return amount
  return (amount / rates[from]) * rates[to]
}

it('banco GTQ visto en USD: depósito y retiro, mismo signo', async () => {
  await renderChart({
    convert: gtqConvert,
    items: [
      { id: 'g', type: 'Bank', symbol: 'QCAJA', name: 'Caja Q', institution: 'Banco GTQ', quantity: 1, currentPrice: 9000 / 7.6, purchasePrice: 8000 / 7.6, currency: 'USD', _originalCurrency: 'GTQ', acquisitionDate: '2026-01-05' },
      other,
    ],
    transactions: [
      { id: 'd1', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 8000, currency: 'GTQ', symbol: 'QCAJA', _linkedItemId: 'g' },
      { id: 'd2', type: 'DEPOSIT', date: '2026-07-01', totalAmount: 2000, currency: 'GTQ', symbol: 'QCAJA', _linkedItemId: 'g' },
      { id: 'w', type: 'WITHDRAWAL', date: '2026-09-01', totalAmount: 1000, currency: 'GTQ', symbol: 'QCAJA', _linkedItemId: 'g' },
    ],
    points: [
      { ts: Date.UTC(2026, 0, 5), total: 8000 / 7.6 },
      { ts: Date.UTC(2026, 6, 1), total: 10000 / 7.6 },
      { ts: Date.UTC(2026, 8, 1), total: 9000 / 7.6 },
      { ts: Date.UTC(2026, 11, 31), total: 9000 / 7.6 },
    ],
  })
  const text = await openPeriod('ALL', 'Banco GTQ')
  expectSameSign(text)
})

it('Bam con saldo chico y depósito grande el mismo día no muestra cientos de por ciento', async () => {
  await renderChart({
    convert: gtqConvert,
    items: [
      { id: 'g', type: 'Bank', symbol: 'BAM', name: 'Bam', institution: 'Bam', quantity: 1, currentPrice: 20000 / 7.6, purchasePrice: 50 / 7.6, currency: 'USD', _originalCurrency: 'GTQ', acquisitionDate: '2026-02-01' },
      other,
    ],
    transactions: [
      { id: 'd1', type: 'DEPOSIT', date: '2026-02-01', totalAmount: 50, currency: 'GTQ', symbol: 'BAM', _linkedItemId: 'g' },
      { id: 'd2', type: 'DEPOSIT', date: '2026-02-01', totalAmount: 15000, currency: 'GTQ', symbol: 'BAM', _linkedItemId: 'g' },
      { id: 'd3', type: 'DEPOSIT', date: '2026-08-01', totalAmount: 4950, currency: 'GTQ', symbol: 'BAM', _linkedItemId: 'g' },
    ],
    points: [
      { ts: Date.UTC(2026, 1, 1), total: 50 / 7.6 },
      { ts: Date.UTC(2026, 1, 8), total: 15050 / 7.6 },
      { ts: Date.UTC(2026, 7, 1), total: 20000 / 7.6 },
      { ts: Date.UTC(2026, 11, 31), total: 20000 / 7.6 },
    ],
  })
  const text = await openPeriod('ALL', 'Bam')
  const change = headerChange(text)
  expect(change).toBeTruthy()
  expect(Math.abs(change.pct)).toBeLessThan(5)
  expectSameSign(text)
})

it.each(['YTD', 'MTD'])('Bam en %s: reproducir signo del $ y del %', async (period) => {
  jest.setSystemTime(new Date('2026-09-15T18:00:00.000Z'))
  expect(calendarToday()).toBe('2026-09-15')
  await renderChart({
    convert: gtqConvert,
    items: [
      { id: 'g', type: 'Bank', symbol: 'BAM', name: 'Bam', institution: 'Bam', quantity: 1, currentPrice: 8200 / 7.6, purchasePrice: 8000 / 7.6, currency: 'USD', _originalCurrency: 'GTQ', acquisitionDate: '2025-06-01' },
      other,
    ],
    transactions: [
      { id: 'd', type: 'DEPOSIT', date: '2026-03-10', totalAmount: 1500, currency: 'GTQ', symbol: 'BAM', _linkedItemId: 'g' },
      { id: 'w', type: 'WITHDRAWAL', date: '2026-08-20', totalAmount: 400, currency: 'GTQ', symbol: 'BAM', _linkedItemId: 'g' },
      { id: 'i', type: 'DEPOSIT', date: '2026-12-31', totalAmount: 80, currency: 'GTQ', symbol: 'BAM', _linkedItemId: 'g', _source: 'manual_yield' },
    ],
    points: [
      { ts: Date.UTC(2026, 0, 2), total: 8000 / 7.6 },
      { ts: Date.UTC(2026, 2, 10), total: 9500 / 7.6 },
      { ts: Date.UTC(2026, 7, 20), total: 9100 / 7.6 },
      { ts: Date.UTC(2026, 8, 1), total: 8120 / 7.6 },
      { ts: Date.UTC(2026, 8, 15, 12), total: 8200 / 7.6 },
    ],
  })
  const text = await openPeriod(period, 'Bam')
  // eslint-disable-next-line no-console
  const card = document.querySelector('[data-chart-points]')
  expect(card).toBeTruthy()
  expectSameSign(text)
})

it('Banco Industrial en TODO: magnitud del $ y del %', async () => {
  await renderChart({
    convert: gtqConvert,
    items: [
      { id: 'g', type: 'Bank', symbol: 'BI', name: 'BI', institution: 'Banco Industrial', quantity: 1, currentPrice: 24000 / 7.6, purchasePrice: 10000 / 7.6, currency: 'USD', _originalCurrency: 'GTQ', acquisitionDate: '2025-01-10' },
      other,
    ],
    transactions: [
      { id: 'd1', type: 'DEPOSIT', date: '2025-01-10', totalAmount: 10000, currency: 'GTQ', symbol: 'BI', _linkedItemId: 'g' },
      { id: 'd2', type: 'DEPOSIT', date: '2026-02-01', totalAmount: 8000, currency: 'GTQ', symbol: 'BI', _linkedItemId: 'g' },
      { id: 'w1', type: 'WITHDRAWAL', date: '2026-05-01', totalAmount: 3000, currency: 'GTQ', symbol: 'BI', _linkedItemId: 'g' },
      { id: 'd3', type: 'DEPOSIT', date: '2026-09-01', totalAmount: 9000, currency: 'GTQ', symbol: 'BI', _linkedItemId: 'g' },
    ],
    points: [
      { ts: Date.UTC(2025, 0, 10), total: 10000 / 7.6 },
      { ts: Date.UTC(2026, 1, 1), total: 18000 / 7.6 },
      { ts: Date.UTC(2026, 4, 1), total: 15000 / 7.6 },
      { ts: Date.UTC(2026, 8, 1), total: 24000 / 7.6 },
      { ts: Date.UTC(2026, 11, 31), total: 24000 / 7.6 },
    ],
  })
  const text = await openPeriod('ALL', 'Banco Industrial')
  // eslint-disable-next-line no-console
  const change = headerChange(text)
  expect(change).toBeTruthy()
  expectSameSign(text)
  // Con la misma tasa, el saldo en quetzales solo se movió por depósitos y
  // retiros: el $ queda cerca de cero y el TWR también. Un hueco grande
  // sería un flujo que una de las dos cuentas no vio.
  expect(Math.abs(change.abs)).toBeLessThan(1)
  expect(Math.abs(change.pct)).toBeLessThan(1)
})

it.each(['1W', 'MTD', '1M', '3M', 'YTD', '1Y', 'ALL'])('en %s el $ y el % del banco con retiro tienen el mismo signo', async (period) => {
  await renderChart({
    items: [
      { id: 'b', type: 'Bank', symbol: 'CAJA', name: 'Caja', institution: 'Banco Retiro', quantity: 1, currentPrice: 800, purchasePrice: 1000, currency: 'USD', acquisitionDate: '2026-01-05' },
      other,
    ],
    transactions: [
      { id: 'd', type: 'DEPOSIT', date: '2026-01-05', totalAmount: 1000, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'b' },
      { id: 'w', type: 'WITHDRAWAL', date: '2026-12-15', totalAmount: 250, currency: 'USD', symbol: 'CAJA', _linkedItemId: 'b' },
    ],
    points: [
      { ts: Date.UTC(2026, 0, 5), total: 1000 },
      { ts: Date.UTC(2026, 11, 1), total: 1050 },
      { ts: Date.UTC(2026, 11, 15), total: 800 },
      { ts: Date.UTC(2026, 11, 31), total: 800 },
      { ts: Date.UTC(2027, 0, 1, 12), total: 800 },
    ],
  })
  fireEvent.click(screen.getByRole('button', { name: /Banco Retiro/ }))
  await waitFor(() => expect(document.querySelector('[data-chart-points]')).toBeTruthy())
  fireEvent.click(screen.getByRole('tab', { name: period }))
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  const card = document.querySelector('[data-chart-points]')
  if (!card) {
    expect(screen.getByText('Add assets to see the chart.')).toBeTruthy()
    return
  }
  const text = card.textContent || ''
  if (!headerChange(text)) return
  expectSameSign(text)
})

it('HOY termina en el valor vivo, no en el snapshot de medianoche', async () => {
  const today = calendarToday()
  expect(today).toBe('2027-01-01')
  mockHistory([
    { ts: Date.parse('2027-01-01T14:30:00Z'), total: 9800 },
    { ts: Date.parse('2027-01-01T19:00:00Z'), total: 9700 },
  ])
  render(
    <PortfolioGrowthChart
      lang="en"
      convert={(v) => v}
      baseCurrency="USD"
      lots={[]}
      items={[
        { id: 's', type: 'Stock', symbol: 'VOO', name: 'VOO', institution: 'Broker', _source: 'ibkr', quantity: 1, currentPrice: 9700, purchasePrice: 9000, currency: 'USD' },
        other,
      ]}
      snapshots={[
        { date: '2026-12-31', totalActivosUSD: 10000, netWorthUSD: 10000, _source: 'daily' },
        { date: '2027-01-01', totalActivosUSD: 9900, netWorthUSD: 9900, _source: 'daily' },
      ]}
      transactions={[]}
    />,
  )
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  fireEvent.click(screen.getByRole('tab', { name: 'DAY' }))
  await waitFor(() => expect(screen.queryByText('Loading data...')).toBeNull())
  const text = document.querySelector('[data-chart-points]')?.textContent || document.body.textContent || ''
  const change = headerChange(text)
  expect(change).toBeTruthy()
  // El vivo es 9700 contra un cierre previo de 10000: el % tiene que ser
  // negativo, igual que el $. Si el punto de medianoche se corre detrás del
  // vivo, el motor termina en 9900 y el signo se da vuelta.
  expect(change.abs).toBeLessThan(0)
  expect(change.pct).toBeLessThan(0)
  expect(text).toMatch(/\$9,750\.00/)
})

it('un salto de +110% en 3 días sigue filtrado como en master', async () => {
  await renderChart({
    items: [
      { id: 'b', type: 'Bank', symbol: 'CAJA', name: 'Caja', institution: 'Banco Salto', quantity: 1, currentPrice: 2100, purchasePrice: 1000, currency: 'USD', acquisitionDate: '2026-06-01' },
      other,
    ],
    transactions: [],
    points: [
      { ts: Date.UTC(2026, 5, 1), total: 1000 },
      { ts: Date.UTC(2026, 5, 4), total: 2100 },
      { ts: Date.UTC(2026, 5, 20), total: 2100 },
      { ts: Date.UTC(2026, 11, 31), total: 2100 },
    ],
  })
  const text = await openPeriod('ALL', 'Banco Salto')
  const change = headerChange(text)
  expect(change).toBeTruthy()
  expect(Math.abs(change.pct)).toBeLessThan(1)
})

it('el bono con comisión sigue en un % positivo', async () => {
  await renderChart({
    items: [
      { id: 'bond', type: 'Bond', symbol: 'BONO', name: 'Bono', institution: 'Casa Bono', quantity: 1, currentPrice: 6000, purchasePrice: 6000, currency: 'USD', acquisitionDate: '2026-03-01', entryFee: 98, entryFeeMode: 'separate' },
      { id: 'cash', type: 'Bank', symbol: 'CASHB', name: 'Caja bono', institution: 'Casa Bono', quantity: 1, currentPrice: 300, purchasePrice: 0, currency: 'USD', acquisitionDate: '2026-03-01' },
      other,
    ],
    transactions: [
      { id: 'd', type: 'DEPOSIT', date: '2026-03-01', totalAmount: 6098, currency: 'USD', symbol: 'BONO', _linkedItemId: 'bond', _source: 'manual_new_account' },
    ],
    points: [
      { ts: Date.UTC(2026, 0, 5), total: 100 },
      { ts: Date.UTC(2026, 2, 1), total: 6100 },
      { ts: Date.UTC(2026, 7, 15), total: 6400 },
      { ts: Date.UTC(2026, 11, 31), total: 6300 },
    ],
  })
  const text = await openPeriod('ALL', 'Casa Bono')
  const change = headerChange(text)
  expect(change.pct).toBeGreaterThan(0)
  expectSameSign(text)
})
