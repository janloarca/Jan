/**
 * Cambio de año en la gráfica de AÑO y en el rótulo del reporte.
 * La suite corre en America/Guatemala. 2026-12-31 18:01 GT = 2027-01-01 00:01 UTC.
 */
import React from 'react'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import PortfolioGrowthChart from '../dashboard/PortfolioGrowthChart'
import PrintSummary from '../dashboard/PrintSummary'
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

const DEC31 = Date.UTC(2026, 11, 31)
const INSTANTS = [
  ['31 dic 18:01 GT', '2027-01-01T00:01:00.000Z'],
  ['1 ene', '2027-01-01T18:00:00.000Z'],
  ['2 ene', '2027-01-02T18:00:00.000Z'],
  ['3 ene', '2027-01-03T18:00:00.000Z'],
]

const banco = { id: 'b', type: 'Bank', symbol: 'CAJA', name: 'Caja', institution: 'Banco', quantity: 1, currentPrice: 2600, purchasePrice: 2500, currency: 'USD' }
const ibkr = { id: 'i', type: 'Stock', symbol: 'VOO', name: 'VOO', institution: 'Interactive Brokers', _source: 'ibkr', quantity: 10, currentPrice: 810, purchasePrice: 800, currency: 'USD' }
const ibkrLedger = { ...ibkr, _ledgerAccount: 'ibkr', currentPrice: 810 }

const portfolioSnap = {
  date: '2026-12-31',
  totalActivosUSD: 10000,
  netWorthUSD: 10000,
  _source: 'daily',
  _accountsUSD: { banco: 2500, ibkr: 7500 },
}
const ibkrNavSnap = {
  date: '2026-12-31',
  totalActivosUSD: 7500,
  netWorthUSD: 7500,
  _source: 'ibkr',
  institution: 'Interactive Brokers',
}

function historyFor(count, day) {
  if (count <= 0) return []
  const pts = []
  for (let i = 0; i < count; i++) {
    const ts = Date.UTC(2027, 0, 1 + i, 15)
    if (ts > Date.parse(day) + 86400000) break
    pts.push({ ts, total: 10000 + i * 10 })
  }
  // 2+ puntos: si el instante todavía es 1 ene, el segundo punto es el mismo día más tarde
  // solo cuando el reloj ya pasó; si no alcanza, se repite con otro total el mismo día no sirve
  // porque el filtro YTD exige ts >= 1 ene. Con un solo día disponible, el segundo punto
  // se fecha unas horas después del primero, sin pasar el reloj.
  if (count >= 2 && pts.length < 2) {
    pts.push({ ts: Date.UTC(2027, 0, 1, 16), total: 10040 })
  }
  return pts
}

function mockHistory(points) {
  authFetch.mockImplementation(async () => ({ ok: true }))
  safeJson.mockImplementation(async () => ({ dataPoints: points, transactional: false }))
}

async function renderChart(props) {
  render(
    <PortfolioGrowthChart
      lang="es"
      convert={(v) => v}
      baseCurrency="USD"
      lots={[]}
      transactions={[]}
      {...props}
    />,
  )
  await waitFor(() => {
    expect(screen.queryByText('Cargando datos...')).toBeNull()
  })
}

function assertChart(anchorValue, anchorTs) {
  expect(screen.queryByText('Agrega activos para ver la gráfica.')).toBeNull()
  const card = document.querySelector('[data-chart-points]')
  expect(card).toBeTruthy()
  const text = document.body.textContent || ''
  expect(text).not.toMatch(/NaN/)
  expect(text).not.toMatch(/-100(\.0+)?%/)
  expect(Number(card.getAttribute('data-chart-points'))).toBeGreaterThanOrEqual(2)
  expect(Number(card.getAttribute('data-chart-first-value'))).toBeCloseTo(anchorValue, 4)
  const firstTs = Number(card.getAttribute('data-chart-first-ts'))
  expect(Math.abs(firstTs - anchorTs)).toBeLessThan(13 * 3600000)
  expect(new Date(firstTs).toISOString().slice(0, 10)).toBe('2026-12-31')
}

describe.each(INSTANTS)('gráfica AÑO %s', (_label, iso) => {
  beforeEach(() => {
    jest.useFakeTimers({ advanceTimers: true })
    jest.setSystemTime(new Date(iso))
  })

  it.each([0, 1, 2])('Todas con %s punto(s) de historia arranca en el 31 dic', async (count) => {
    mockHistory(historyFor(count, iso))
    await renderChart({
      items: [banco, ibkr],
      snapshots: [portfolioSnap, ibkrNavSnap],
      ytdStartTs: DEC31,
      ytdStartValue: 10000,
    })
    assertChart(10000, DEC31)
  })

  it.each([0, 1, 2])('institución sin conciliar con %s punto(s) usa su propio 31 dic', async (count) => {
    mockHistory(historyFor(count, iso).map((p) => ({ ...p, total: 2600 })))
    await renderChart({
      items: [banco, ibkr],
      snapshots: [portfolioSnap, ibkrNavSnap],
      ytdStartTs: DEC31,
      ytdStartValue: 10000,
    })
    fireEvent.click(screen.getByRole('button', { name: /Banco/ }))
    await waitFor(() => {
      const card = document.querySelector('[data-chart-points]')
      expect(card).toBeTruthy()
      expect(Number(card.getAttribute('data-chart-first-value'))).toBeCloseTo(2500, 4)
    })
    assertChart(2500, DEC31)
  })

  it.each([0, 1, 2])('IBKR conciliado con %s punto(s) arranca en el NAV del 31 dic', async (count) => {
    mockHistory(historyFor(count, iso).map((p) => ({ ...p, total: 8100 })))
    await renderChart({
      items: [banco, ibkrLedger],
      snapshots: [portfolioSnap, ibkrNavSnap],
      ytdStartTs: DEC31,
      ytdStartValue: 10000,
      ledgerAccounts: {
        ibkr: {
          nav: [
            { d: '2026-12-30', v: 7900 },
            { d: '2026-12-31', v: 8000 },
          ],
        },
      },
    })
    fireEvent.click(screen.getByRole('button', { name: /Interactive Brokers/ }))
    await waitFor(() => {
      const card = document.querySelector('[data-chart-points]')
      expect(card).toBeTruthy()
      expect(Number(card.getAttribute('data-chart-first-value'))).toBeCloseTo(8000, 4)
    })
    assertChart(8000, Date.parse('2026-12-31T12:00:00Z'))
  })
})

describe('rótulo YTD del reporte a las 18:01 del 31 dic en Guatemala', () => {
  const iso = '2027-01-01T00:01:00.000Z'

  it('la vista previa dice año 2027 y 1 de enero, no 31 de diciembre de 2026', async () => {
    jest.useFakeTimers({ advanceTimers: true })
    jest.setSystemTime(new Date(iso))
    render(
      <PrintSummary
        items={[banco]}
        transactions={[]}
        snapshots={[portfolioSnap]}
        netWorth={2600}
        totalAssets={2600}
        returnYTD={1}
        ytdChange={10}
        baseCurrency="USD"
        convert={(v) => v}
        lang="es"
        onClose={() => {}}
      />,
    )
    const label = await screen.findByText(/Año 2027 al/)
    expect(label.textContent).toMatch(/enero/)
    expect(label.textContent).not.toMatch(/diciembre/)
    expect(label.textContent).not.toMatch(/2026/)
  })
})
