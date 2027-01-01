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
