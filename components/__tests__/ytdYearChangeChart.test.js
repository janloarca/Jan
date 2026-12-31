/**
 * Cambio de año en la gráfica de AÑO y en el rótulo del reporte.
 * La suite corre en America/Guatemala. 2026-12-31 18:01 GT = 2027-01-01 00:01 UTC.
 * Medianoche local: el año nuevo empieza a las 00:00 del usuario (06:00 UTC en
 * Guatemala); entre las 18:00 y las 24:00 del 31 dic la gráfica sigue en 2026.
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
  ['1 ene 00:01 GT', '2027-01-01T06:01:00.000Z'],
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
// Los NAV reales de IBKR se guardan SIN institution (lib/ibkrSnapshotPlan.js).
const ibkrNavSnap = {
  date: '2026-12-31',
  totalActivosUSD: 7500,
  netWorthUSD: 7500,
  _source: 'ibkr',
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
    const card = document.querySelector('[data-chart-points]')
    const secondTs = Number(card.getAttribute('data-chart-second-ts'))
    expect(new Date(secondTs).toISOString().slice(0, 10)).not.toBe('2026-12-31')
  })
})

describe('NAV de IBKR sin institution', () => {
  const iso = '2027-01-01T18:00:00.000Z'
  // Banco: 2500 → 2523.50 = +0.94%. Si toma el NAV de IBKR (2187.50), sale +15.36%.
  const bancoLive = { ...banco, currentPrice: 2523.5 }
  const ibkrLive = { ...ibkr, quantity: 1, currentPrice: 2200, purchasePrice: 2187.5 }
  const snap = {
    date: '2026-12-31',
    totalActivosUSD: 4687.5,
    netWorthUSD: 4687.5,
    _source: 'daily',
    _accountsUSD: { banco: 2500, ibkr: 2187.5 },
  }
  const navSinInstitucion = {
    date: '2026-12-31',
    totalActivosUSD: 2187.5,
    netWorthUSD: 2187.5,
    _source: 'ibkr',
  }

  beforeEach(() => {
    jest.useFakeTimers({ advanceTimers: true })
    jest.setSystemTime(new Date(iso))
  })

  it('la vista del banco ignora ese NAV y muestra su cambio real', async () => {
    mockHistory([{ ts: Date.UTC(2027, 0, 1, 15), total: 2523.5 }])
    await renderChart({
      items: [bancoLive, ibkrLive],
      snapshots: [snap, navSinInstitucion],
      ytdStartTs: DEC31,
      ytdStartValue: 4687.5,
    })
    fireEvent.click(screen.getByRole('button', { name: /Banco/ }))
    await waitFor(() => {
      const card = document.querySelector('[data-chart-points]')
      expect(card).toBeTruthy()
      expect(Number(card.getAttribute('data-chart-first-value'))).toBeCloseTo(2500, 4)
    })
    assertChart(2500, DEC31)
    const text = document.body.textContent || ''
    expect(text).toMatch(/\+0\.94%/)
    expect(text).not.toMatch(/\+15\.36%/)
  })

  it('la vista de IBKR sí usa ese NAV sin institution', async () => {
    mockHistory([{ ts: Date.UTC(2027, 0, 1, 15), total: 2200 }])
    await renderChart({
      items: [bancoLive, ibkrLive],
      snapshots: [snap, navSinInstitucion],
      ytdStartTs: DEC31,
      ytdStartValue: 4687.5,
    })
    fireEvent.click(screen.getByRole('button', { name: /Interactive Brokers/ }))
    await waitFor(() => {
      const card = document.querySelector('[data-chart-points]')
      expect(card).toBeTruthy()
      expect(Number(card.getAttribute('data-chart-first-value'))).toBeCloseTo(2187.5, 4)
    })
    assertChart(2187.5, DEC31)
  })

  it('el 15 de junio el banco sigue arrancando en su propio 31 dic', async () => {
    jest.setSystemTime(new Date('2027-06-15T18:00:00.000Z'))
    mockHistory([
      { ts: Date.UTC(2027, 5, 14, 15), total: 2510 },
      { ts: Date.UTC(2027, 5, 15, 15), total: 2523.5 },
    ])
    await renderChart({
      items: [bancoLive, ibkrLive],
      snapshots: [snap, navSinInstitucion],
      ytdStartTs: DEC31,
      ytdStartValue: 4687.5,
    })
    fireEvent.click(screen.getByRole('button', { name: /Banco/ }))
    await waitFor(() => {
      const card = document.querySelector('[data-chart-points]')
      expect(card).toBeTruthy()
      expect(Number(card.getAttribute('data-chart-first-value'))).toBeCloseTo(2500, 4)
    })
    const card = document.querySelector('[data-chart-points]')
    expect(Number(card.getAttribute('data-chart-first-value'))).not.toBeCloseTo(2187.5, 1)
    expect(screen.queryByText('Agrega activos para ver la gráfica.')).toBeNull()
    const text = document.body.textContent || ''
    expect(text).not.toMatch(/NaN/)
    expect(text).toMatch(/\+0\.94%/)
    expect(text).not.toMatch(/\+15\.36%/)
  })
})

describe.each([
  ['31 dic 17:59 GT', '2026-12-31T23:59:00.000Z'],
  ['31 dic 18:01 GT', '2027-01-01T00:01:00.000Z'],
  ['31 dic 23:59 GT', '2027-01-01T05:59:00.000Z'],
])('gráfica AÑO %s: el usuario sigue en 2026', (_label, iso) => {
  beforeEach(() => {
    jest.useFakeTimers({ advanceTimers: true })
    jest.setSystemTime(new Date(iso))
  })

  it('arranca en el 2 ene 2026 y no se reinicia al 31 dic', async () => {
    const jan2 = { date: '2026-01-02', totalActivosUSD: 9000, netWorthUSD: 9000, _source: 'daily', _accountsUSD: { banco: 2400, ibkr: 6600 } }
    mockHistory([
      { ts: Date.UTC(2026, 0, 2, 15), total: 9000 },
      { ts: Date.UTC(2026, 6, 1, 15), total: 9500 },
      { ts: Date.UTC(2026, 11, 31, 15), total: 10000 },
    ])
    await renderChart({
      items: [banco, ibkr],
      snapshots: [jan2, portfolioSnap, ibkrNavSnap],
      ytdStartTs: Date.UTC(2026, 0, 2),
      ytdStartValue: 9000,
    })
    const card = document.querySelector('[data-chart-points]')
    expect(card).toBeTruthy()
    const firstTs = Number(card.getAttribute('data-chart-first-ts'))
    expect(new Date(firstTs).getUTCFullYear()).toBe(2026)
    expect(new Date(firstTs).toISOString().slice(0, 10)).not.toBe('2026-12-31')
    expect(Number(card.getAttribute('data-chart-first-value'))).toBeCloseTo(9000, 4)
    expect(Number(card.getAttribute('data-chart-points'))).toBeGreaterThanOrEqual(2)
    expect(document.body.textContent || '').not.toMatch(/NaN/)
  })
})

describe.each([
  ['31 dic 18:01 GT', '2027-01-01T00:01:00.000Z', /Año 2026 al/, /diciembre/, /2027/],
  ['31 dic 23:59 GT', '2027-01-01T05:59:00.000Z', /Año 2026 al/, /diciembre/, /2027/],
  ['1 ene 00:01 GT', '2027-01-01T06:01:00.000Z', /Año 2027 al/, /enero/, /2026/],
])('rótulo YTD del reporte %s', (_label, iso, labelRe, monthRe, notYearRe) => {
  it('la vista previa usa el año y el día del calendario del usuario', async () => {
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
    const label = await screen.findByText(labelRe)
    expect(label.textContent).toMatch(monthRe)
    expect(label.textContent).not.toMatch(notYearRe)
  })
})
