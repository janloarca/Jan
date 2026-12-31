/**
 * @jest-environment node
 */
// Cambio de año 2026 → 2027. La suite corre en America/Guatemala (jest.config).
// Entre las 18:00 del 31 dic en Guatemala y la medianoche local, UTC ya es
// 1 ene 2027. Las fronteras de YTD van en UTC, igual que las fechas de snapshot.
import { findYearStartAnchor } from '../../components/dashboard/utils'
import { periodRange, buildReportData } from '../reportData'
import { reconciledAccountYtd } from '../ledgerYtdBreakdown'
import { computePortfolioWindowTWR } from '../twrEngine'
import { chartFlowsForHeaderYtd } from '../ledgerAnchorYtd'
import fs from 'fs'
import path from 'path'

const INSTANTS = [
  ['2026-12-31 23:30 Guatemala', '2027-01-01T05:30:00.000Z'],
  ['2027-01-01 00:05 Guatemala', '2027-01-01T06:05:00.000Z'],
  ['2027-01-01 12:00 Guatemala', '2027-01-01T18:00:00.000Z'],
  ['2027-01-02 12:00 Guatemala', '2027-01-02T18:00:00.000Z'],
  ['2027-01-04 12:00 Guatemala', '2027-01-04T18:00:00.000Z'],
]

const snaps2026 = [
  { date: '2026-01-02', totalActivosUSD: 100000, netWorthUSD: 100000, _source: 'daily' },
  { date: '2026-06-15', totalActivosUSD: 112000, netWorthUSD: 112000, _source: 'daily' },
  { date: '2026-12-31', totalActivosUSD: 120000, netWorthUSD: 120000, _source: 'daily' },
]

function at(iso, fn) {
  jest.useFakeTimers()
  jest.setSystemTime(new Date(iso))
  try { return fn() } finally { jest.useRealTimers() }
}

describe('YTD en el cambio de año 2026 a 2027', () => {
  it.each(INSTANTS)('%s: el año de la ventana es 2027 y el ancla no es el arranque de 2026', (_label, iso) => {
    at(iso, () => {
      const now = new Date()
      expect(now.getUTCFullYear()).toBe(2027)
      expect(periodRange('ytd', now).startTs).toBe(Date.UTC(2027, 0, 1))
      const anchor = findYearStartAnchor(snaps2026, now.getUTCFullYear())
      expect(anchor).toBeTruthy()
      expect(anchor.date).toBe('2026-12-31')
      expect(anchor.date).not.toBe('2026-01-02')
    })
  })

  it('a las 17:30 del 31 dic en Guatemala el año UTC sigue siendo 2026', () => {
    at('2026-12-31T23:30:00.000Z', () => {
      const now = new Date()
      expect(now.getFullYear()).toBe(2026)
      expect(now.getUTCFullYear()).toBe(2026)
      expect(findYearStartAnchor(snaps2026, now.getUTCFullYear()).date).toBe('2026-01-02')
    })
  })

  it('a las 23:30 del 31 dic en Guatemala el año local sigue en 2026 y UTC ya es 2027', () => {
    at('2027-01-01T05:30:00.000Z', () => {
      const now = new Date()
      expect(now.getFullYear()).toBe(2026)
      expect(now.getUTCFullYear()).toBe(2027)
    })
  })

  it('el 1 ene, con el valor igual al cierre del 31 dic, el TWR es 0 y no el retorno de 2026', () => {
    at('2027-01-01T18:00:00.000Z', () => {
      const twr = computePortfolioWindowTWR({
        snapshots: snaps2026,
        startTs: Date.parse('2026-12-31T00:00:00Z'),
        startValue: 120000,
        endTs: Date.now(),
        endValue: 120000,
        transactions: [],
      })
      expect(twr).toBeTruthy()
      expect(Number.isFinite(twr.pct)).toBe(true)
      expect(twr.pct).toBeCloseTo(0, 6)
      const full2026 = ((120000 - 100000) / 100000) * 100
      expect(Math.abs(twr.pct - full2026)).toBeGreaterThan(1)
    })
  })

  it('la cuenta conciliada ancla AÑO en el NAV del 31 dic y el 1 ene no devuelve el año 2026', () => {
    const nav = [
      { d: '2026-01-02', v: 50000 },
      { d: '2026-12-31', v: 56000 },
    ]
    for (const today of ['2027-01-01', '2027-01-02', '2027-01-04']) {
      const rec = reconciledAccountYtd({
        nav, flows: [], daily: [], today, endValue: 56000,
        now: Date.parse(`${today}T18:00:00Z`),
      })
      expect(rec).toBeTruthy()
      expect(Number.isFinite(rec.pct)).toBe(true)
      expect(rec.pct).toBeCloseTo(0, 6)
      expect(Math.abs(rec.pct - 12)).toBeGreaterThan(1)
    }
  })

  it('el correo y el link compartido, sin cifra del encabezado, miden 2027 desde el 31 dic y no el año 2026', () => {
    at('2027-01-01T18:00:00.000Z', () => {
      const data = buildReportData({
        items: [{ id: 'cash', type: 'Bank', quantity: 1, currentPrice: 120000, currency: 'USD' }],
        snapshots: snaps2026,
        transactions: [],
        now: new Date(),
        period: 'ytd',
        convert: (v) => v,
        baseCurrency: 'USD',
      })
      const ytd = data.performance.find((r) => r.key === 'ytd')
      expect(ytd).toBeTruthy()
      expect(ytd.pct == null || Number.isFinite(ytd.pct)).toBe(true)
      if (ytd.pct != null) {
        expect(ytd.pct).toBeCloseTo(0, 4)
        expect(Math.abs(ytd.pct - 20)).toBeGreaterThan(1)
      }
      expect(data.kpis?.ytd?.pct == null || Number.isFinite(data.kpis.ytd.pct)).toBe(true)
    })
  })

  it('TODO de 2027 sigue aceptando el ancla del año nuevo, sin una fecha de 2026 fija', () => {
    const flows = [{ type: 'DEPOSIT', date: '2027-01-02', totalAmount: 100, currency: 'USD', _source: 'account_ledger', _ledgerAccount: 'brk' }]
    const out = chartFlowsForHeaderYtd(flows, flows, [{ id: 'brk-1', _ledgerAccount: 'brk' }], {
      shownInst: 'ALL',
      period: 'ALL',
      ytdStartTs: Date.UTC(2027, 0, 2),
      ytdStartValue: 120000,
      ledgerAccounts: { brk: { nav: [{ d: '2027-01-02', v: 1000 }] } },
    })
    expect(out).toEqual(flows)
    const src = fs.readFileSync(path.join(__dirname, '../ledgerAnchorYtd.js'), 'utf8')
    const code = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(code).not.toMatch(/2026/)
  })

  it('la gráfica de AÑO antepone el ancla aunque esa fecha sea el 31 dic del año anterior', () => {
    const chart = fs.readFileSync(path.join(__dirname, '../../components/dashboard/PortfolioGrowthChart.jsx'), 'utf8')
    // El 1 de enero el ancla del encabezado es el cierre del 31 dic, anterior
    // al 1 de enero UTC. El recorte de AÑO tira ese cierre, y sin volver a
    // anteponerlo la serie queda con un solo punto y la tarjeta dice
    // "Agrega activos".
    expect(chart).toMatch(/ytdStartTs < Date\.now\(\)/)
    expect(chart).toMatch(/pts\.unshift\(\{ ts: ytdStartTs, date: new Date\(ytdStartTs\), value: ytdStartValue \}\)/)
  })

  it('el rótulo YTD del reporte usa el año UTC, no el año local de Guatemala', () => {
    const report = fs.readFileSync(path.join(__dirname, '../generateReport.js'), 'utf8')
    const print = fs.readFileSync(path.join(__dirname, '../../components/dashboard/PrintSummary.jsx'), 'utf8')
    expect(report).toMatch(/Año \$\{now\.getUTCFullYear\(\)\}/)
    expect(print).toMatch(/Año \$\{now\.getUTCFullYear\(\)\}/)
    const hook = fs.readFileSync(path.join(__dirname, '../../hooks/useDashboardData.js'), 'utf8')
    expect(hook).toMatch(/new Date\(\)\.getUTCFullYear\(\)\n\s*\)/)
  })
})
