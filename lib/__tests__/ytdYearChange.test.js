/**
 * @jest-environment node
 */
// Cambio de año 2026 → 2027. La suite corre en America/Guatemala (jest.config).
// MEDIANOCHE LOCAL (31 dic 2026, pedido del usuario): el año del YTD es el del
// calendario del usuario (lib/calendarClock.js). Entre las 18:00 del 31 dic en
// Guatemala y la medianoche local, UTC ya es 1 ene 2027 pero el usuario sigue
// en 2026. La FRONTERA se sigue expresando en UTC (Date.UTC(año, 0, 1)), igual
// que las fechas de snapshot: solo cambia de dónde sale el año.
import { findYearStartAnchor } from '../../components/dashboard/utils'
import { periodRange, buildReportData } from '../reportData'
import { reconciledAccountYtd } from '../ledgerYtdBreakdown'
import { computePortfolioWindowTWR } from '../twrEngine'
import { chartFlowsForHeaderYtd } from '../ledgerAnchorYtd'
import { renderReportPdf } from '../generateReport'
import { calendarYear } from '../calendarClock'
import fs from 'fs'
import path from 'path'

const INSTANTS = [
  ['2027-01-01 00:01 Guatemala', '2027-01-01T06:01:00.000Z'],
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
      expect(calendarYear(now)).toBe(2027)
      expect(periodRange('ytd', now).startTs).toBe(Date.UTC(2027, 0, 1))
      const anchor = findYearStartAnchor(snaps2026, calendarYear(now))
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

  it.each([
    ['31 dic 17:59 GT', '2026-12-31T23:59:00.000Z'],
    ['31 dic 18:01 GT', '2027-01-01T00:01:00.000Z'],
    ['31 dic 23:59 GT', '2027-01-01T05:59:00.000Z'],
  ])('%s: el usuario sigue en 2026 y el YTD mide 2026 desde su arranque', (_label, iso) => {
    at(iso, () => {
      const now = new Date()
      expect(calendarYear(now)).toBe(2026)
      expect(periodRange('ytd', now).startTs).toBe(Date.UTC(2026, 0, 1))
      expect(findYearStartAnchor(snaps2026, calendarYear(now)).date).toBe('2026-01-02')
    })
  })

  it('el año del YTD del encabezado sale del calendario del usuario, no del reloj UTC', () => {
    const hook = fs.readFileSync(path.join(__dirname, '../../hooks/useDashboardData.js'), 'utf8')
    const code = hook.replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/new Date\(\)\.getUTCFullYear\(\)/)
    expect(code).toMatch(/calendarYear\(\)/)
  })

  it.each([
    ['a las 18:01 del 31 dic en Guatemala el PDF dice Año 2026 al 31 de diciembre', '2027-01-01T00:01:00.000Z', /A.o 2026 al 31 de diciembre de 2026/, /A.o 2027/],
    ['a las 00:01 del 1 ene en Guatemala el PDF dice Año 2027 al 1 de enero', '2027-01-01T06:01:00.000Z', /A.o 2027 al 1 de enero de 2027/, /A.o 2027 al 31 de diciembre de 2026/],
  ])('%s', async (_label, iso, want, notWant) => {
    jest.useFakeTimers()
    jest.setSystemTime(new Date(iso))
    try {
      const { buffer } = await renderReportPdf({
        items: [{ id: 'b', type: 'Bank', symbol: 'CAJA', name: 'Caja', institution: 'Banco', quantity: 1, currentPrice: 2600, purchasePrice: 2500, currency: 'USD' }],
        snapshots: [{ date: '2026-12-31', totalActivosUSD: 2600, netWorthUSD: 2600, _source: 'daily' }],
        transactions: [],
        netWorth: 2600,
        totalAssets: 2600,
        lang: 'es',
        baseCurrency: 'USD',
        convert: (v) => v,
        period: 'ytd',
      })
      const raw = buffer.toString('latin1')
      expect(raw).toMatch(want)
      expect(raw).not.toMatch(notWant)
    } finally {
      jest.useRealTimers()
    }
  })
})

describe('servidor (correos y link compartido): la zona del usuario decide el año', () => {
  const base = {
    items: [{ id: 'cash', type: 'Bank', quantity: 1, currentPrice: 120000, currency: 'USD' }],
    snapshots: snaps2026, transactions: [], period: 'ytd', convert: (v) => v, baseCurrency: 'USD',
  }
  it.each([
    ['America/Guatemala', '2027-01-01T05:30:00.000Z', 2026],
    ['America/Guatemala', '2027-01-01T06:30:00.000Z', 2027],
    ['UTC', '2027-01-01T05:30:00.000Z', 2027],
    ['America/Los_Angeles', '2027-01-01T07:30:00.000Z', 2026],
    ['Asia/Tokyo', '2026-12-31T15:30:00.000Z', 2027],
  ])('%s a las %s: el YTD mide el año %s', (tz, iso, year) => {
    const now = new Date(iso)
    expect(periodRange('ytd', now, tz).startTs).toBe(Date.UTC(year, 0, 1))
    const data = buildReportData({ ...base, now, timeZone: tz })
    const ytd = data.performance.find((r) => r.key === 'ytd')
    // El arranque es el ancla del año del USUARIO: el 2 ene 2026 para 2026, el
    // cierre del 31 dic 2026 para 2027.
    expect(ytd.fromTs).toBe(year === 2026 ? Date.UTC(2026, 0, 2) : Date.UTC(2026, 11, 31))
    const years = (data.calendarYears || []).map((y) => y.year)
    if (years.length) expect(Math.max(...years)).toBe(year)
  })
})
